/**
 * Server-side E2E for the seat-hold lifecycle (docs/31, ac-23, ac-24).
 *
 * Uses RoomCore with an injected clock so the 45s heartbeat and 60s seat hold
 * are exercised deterministically instead of waiting 105 real seconds in a
 * browser. Wired into `npm run test:proto` → CI via test:all.
 */
import assert from 'node:assert/strict';
import { HEARTBEAT_TIMEOUT_MS, SEAT_HOLD_MS } from '../src/game/protocol.ts';
import { RULES_VERSION } from '../src/game/rules.ts';
import { RoomCore } from '../workers/room/core.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

/** One host + one guest in a started match; returns the room and the last host contact time. */
function playingRoom(code) {
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const hello = (connectionId, guestId, intent, ip, at) =>
    room.handleRawMessage(
      connectionId,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: code,
        intent,
        guestId,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
      ip,
      at,
    );

  const created = hello('c1', 'g-host', 'create', 'ip1', t0);
  assert.equal(created.direct[0].type, 'welcome');
  const joined = hello('c2', 'g-guest', 'join', 'ip2', t0 + 10);
  assert.equal(joined.direct[0].seat, 1);

  room.handleRawMessage('c1', JSON.stringify({ v: 2, type: 'ready', cmdId: 'rd-1', characterId: 'ty' }), 'ip1', t0 + 20);
  room.handleRawMessage('c2', JSON.stringify({ v: 2, type: 'ready', cmdId: 'rd-2', characterId: 'dan' }), 'ip2', t0 + 30);
  room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } }),
    'ip1',
    t0 + 40,
  );
  const started = room.handleRawMessage('c1', JSON.stringify({ v: 2, type: 'startmatch', cmdId: 'st-1' }), 'ip1', t0 + 50);
  assert.equal(started.broadcast[0].type, 'matchstarted');

  return { room, lastHostContactAt: t0 + 50, hostToken: created.direct[0].resumeToken };
}

check('test-e2e-008 [ac-23][req-seat-004][req-be-007] 45s disconnected, 60s bot takeover', () => {
  const { room, lastHostContactAt } = playingRoom('HB45S2');

  const tDisconnected = lastHostContactAt + HEARTBEAT_TIMEOUT_MS;
  const disc = room.processTimers(tDisconnected);
  const discEvt = disc.broadcast.find((m) => m.type === 'seatstatechanged' && m.seat === 0);
  assert.ok(discEvt, '45s without a valid frame emits seatstatechanged');
  assert.equal(discEvt.humanStatus, 'disconnected');
  assert.equal(discEvt.controller, 'human', 'seat hold starts before bot takeover');
  assert.equal(discEvt.seatHoldDeadlineAt, tDisconnected + SEAT_HOLD_MS);

  // The 60s hold only accepts a valid resume; an ordinary frame does not reset it
  // (docs/30, docs/31). With no resume, the bot takes over at the deadline.
  const tTakeover = tDisconnected + SEAT_HOLD_MS;
  const takeover = room.processTimers(tTakeover);
  const botEvt = takeover.broadcast.find((m) => m.type === 'seatstatechanged' && m.seat === 0);
  assert.ok(botEvt, '60s hold expiry emits takeover');
  assert.equal(botEvt.controller, 'bot');
  assert.equal(botEvt.botReason, 'disconnect');
  assert.equal(room.buildSnapshotPayload().room.seats[0].controller, 'bot');
});

check('test-e2e-009 [ac-24][req-seat-007][req-cli-016] take_control returns control from the next roll', () => {
  const { room, lastHostContactAt, hostToken } = playingRoom('TC6S2X');

  const tDisconnected = lastHostContactAt + HEARTBEAT_TIMEOUT_MS;
  const tTakeover = tDisconnected + SEAT_HOLD_MS;
  room.processTimers(tDisconnected);
  room.processTimers(tTakeover);

  const before = room.buildSnapshotPayload();
  assert.equal(before.room.seats[0].controller, 'bot');
  const epoch = before.controllerEpoch[0];

  // A resume alone must NOT reclaim control (docs/30, docs/31).
  const resume = room.handleRawMessage(
    'c1-new',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'TC6S2X',
      intent: 'join',
      resumeToken: hostToken,
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    tTakeover + 1,
  );
  assert.equal(resume.direct[0].type, 'welcome');
  assert.equal(resume.replaceConnectionId, 'c1');
  assert.equal(room.buildSnapshotPayload().room.seats[0].controller, 'bot');

  // Explicit take_control with the current epoch restores the human seat.
  // The resume replaced the old socket, so commands now arrive on c1-new.
  const reclaimed = room.handleRawMessage(
    'c1-new',
    JSON.stringify({ v: 2, type: 'take_control', cmdId: 'tc-1', controllerEpoch: epoch }),
    'ip1',
    tTakeover + 2,
  );
  const tcEvt = reclaimed.broadcast.find((m) => m.type === 'seatstatechanged' && m.seat === 0);
  assert.ok(tcEvt, 'take_control emits seatstatechanged');
  assert.equal(tcEvt.controller, 'human');
  assert.equal(tcEvt.controllerEpoch, epoch + 1);
  assert.equal(room.buildSnapshotPayload().room.seats[0].controller, 'human');

  // The reclaimed epoch is accepted by the guard. The bot completed its own
  // turn during takeover, so the roll may be refused as `not_your_turn` — but
  // never as `stale_controller_epoch` (which is what a stale human would get).
  const nextRoll = room.handleRawMessage(
    'c1-new',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'roll-after-tc', controllerEpoch: epoch + 1 }),
    'ip1',
    tTakeover + 3,
  );
  const rollCode = nextRoll.direct[0]?.code;
  assert.ok(rollCode === undefined || rollCode === 'not_your_turn', `unexpected roll rejection: ${rollCode}`);

  // A stale epoch still fails, proving the guard is active after take_control.
  const staleRoll = room.handleRawMessage(
    'c1-new',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'roll-stale', controllerEpoch: epoch }),
    'ip1',
    tTakeover + 4,
  );
  assert.equal(staleRoll.direct[0].code, 'stale_controller_epoch');
});

console.log(`\nroomTimers.test.mjs: ${passed} passed`);
