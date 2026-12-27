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
import { RoomDurableObject } from '../workers/room/index.ts';
import { RateLimitShardDurableObject } from '../workers/room/rateShard.ts';

let passed = 0;
function check(name, fn) {
  const result = fn();
  if (result && typeof result.then === 'function') {
    return result.then(() => {
      passed += 1;
      console.log(`ok  - ${name}`);
    });
  }
  passed += 1;
  console.log(`ok  - ${name}`);
  return undefined;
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

check('test-e2e-018 [ac-23][req-seat-004][req-be-007] native-bot seat fill plays its own turn through the alarm chain', () => {
  const code = 'BT234X';
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);

  const created = send(
    'c1',
    {
      type: 'hello',
      roomCode: code,
      intent: 'create',
      guestId: 'g-host',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    },
    t0,
  );
  assert.equal(created.direct[0].type, 'welcome');
  send('c1', { type: 'ready', cmdId: 'rd-1', characterId: 'ty' }, t0 + 10);
  send('c1', { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 1 } }, t0 + 20);
  const started = send('c1', { type: 'startmatch', cmdId: 'st-1' }, t0 + 30);
  assert.equal(started.broadcast[0].type, 'matchstarted');
  assert.equal(started.broadcast[0].firstSeat, 1);
  assert.equal(room.buildSnapshotPayload().room.seats[1].seatType, 'native-bot');
  // Seat 1 is a bot: the alarm is armed for "now" instead of the 30s turn deadline.
  assert.equal(started.nextAlarmAt, t0 + 30);

  const seen = [];
  let now = t0 + 30;
  let returnedToHuman = false;
  let outcome = started;
  for (let tick = 0; tick < 40; tick++) {
    outcome = room.processTimers(now);
    for (const m of outcome.broadcast) {
      if (m.type === 'rolled' || m.type === 'moved') seen.push(m);
    }
    if (outcome.broadcast.length > 0) {
      const last = outcome.broadcast[outcome.broadcast.length - 1];
      assert.equal(last.type, 'snapshot', 'timer batch ends with the pushed snapshot (adr-0044)');
      const lastEvent = outcome.broadcast[outcome.broadcast.length - 2];
      assert.equal(last.seq, lastEvent.seq, 'timer snapshot seq matches the last event of the batch');
      assert.deepEqual(last.snapshot.gameState, room.buildSnapshotPayload().gameState);
    }
    if (room.buildSnapshotPayload().gameState.currentSeat === 0) {
      returnedToHuman = true;
      assert.ok(outcome.nextAlarmAt > now, 'human turn waits for the turn deadline, not an immediate alarm');
      break;
    }
    assert.equal(outcome.nextAlarmAt, now, 'a bot-driven seat re-arms the alarm immediately');
    now += 1;
  }

  assert.ok(returnedToHuman, 'turn came back to the human seat');
  assert.ok(seen.some((m) => m.type === 'rolled' && m.seat !== 0), 'a native bot rolled the dice');
  // Bots may roll a combination with no legal move (skipped turn), so movement is
  // asserted in the live Durable Object test below where the roll is repeated.
});

await check('test-e2e-019 [ac-23][req-be-007] Durable Object alarm keeps live connections while driving bot turns', async () => {
  const code = 'ADP234';
  const store = new Map();
  const alarms = [];
  const state = {
    storage: {
      get: async (key) => store.get(key),
      put: async (key, value) => {
        store.set(key, value);
      },
      deleteAll: async () => store.clear(),
      setAlarm: async (at) => {
        alarms.push(at);
      },
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  const room = new RoomDurableObject(state, env);
  const sent = [];
  const ws = {
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    deserializeAttachment: () => ({ connectionId: 'conn-1', roomCode: code, clientIpKey: 'ip_test' }),
  };
  const send = async (payload) => {
    await room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));
  };

  await send({
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Host',
  });
  assert.equal(sent[0].type, 'welcome');
  await send({ type: 'ready', cmdId: 'rd-1', characterId: 'ty' });
  await send({ type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 1 } });
  await send({ type: 'startmatch', cmdId: 'st-1' });
  assert.ok(sent.some((m) => m.type === 'matchstarted'), 'match started with seat 1 as a native bot');

  const alarmsBefore = alarms.length;
  await room.alarm();
  assert.ok(alarms.length > alarmsBefore, 'the alarm re-arms itself for the next bot step');
  assert.ok(
    sent.some((m) => m.type === 'rolled' && m.seat === 1),
    'the alarm drove the native-bot roll',
  );

  // The socket that opened the room is still connected: after the alarm the DO must
  // not have rebuilt RoomCore from storage (which would drop `connections`).
  sent.length = 0;
  await send({ type: 'chat', cmdId: 'chat-1', text: 'xin chao' });
  assert.equal(
    sent.some((m) => m.type === 'error'),
    false,
    'commands from an existing socket still work after an alarm',
  );
  assert.ok(
    sent.some((m) => m.type === 'chat'),
    'the chat command is accepted after the alarm ran',
  );
});

await check('test-e2e-020 [req-sec-005][req-be-007] global shard stops room-creation spam across fresh room codes', async () => {
  // One shared shard store keyed by actor; a new shard instance per request
  // mirrors Durable Object eviction between attempts.
  const shardStores = new Map();
  const shardNamespace = {
    idFromName: (name) => ({ toString: () => name }),
    get: (id) => ({
      fetch: async (request) => {
        const key = id.toString();
        const store = shardStores.get(key) ?? new Map();
        shardStores.set(key, store);
        const state = {
          storage: {
            get: async (k) => store.get(k),
            put: async (k, v) => {
              store.set(k, v);
            },
          },
          blockConcurrencyWhile: async (fn) => fn(),
        };
        return new RateLimitShardDurableObject(state).fetch(request);
      },
    }),
  };

  const openRoom = (code, guestId, ipKey = 'ip_hashed') => {
    const store = new Map();
    const state = {
      storage: {
        get: async (key) => store.get(key),
        put: async (key, value) => {
          store.set(key, value);
        },
        deleteAll: async () => store.clear(),
        setAlarm: async () => {},
      },
      blockConcurrencyWhile: async (fn) => fn(),
    };
    const env = {
      CHAT_ENABLED: 'true',
      RATE_SHARD: shardNamespace,
      DB: {
        prepare: () => ({
          bind() {
            return this;
          },
          run: async () => ({}),
          all: async () => ({ results: [] }),
        }),
        batch: async () => [],
      },
    };
    const room = new RoomDurableObject(state, env);
    const sent = [];
    const ws = {
      send: (data) => sent.push(JSON.parse(data)),
      close: () => {},
      deserializeAttachment: () => ({ connectionId: `conn-${code}`, roomCode: code, clientIpKey: ipKey }),
    };
    const send = async (payload) => {
      await room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));
    };
    return { send, sent, store };
  };

  const letters = 'ABCDEF';
  for (let i = 0; i < 5; i++) {
    const room = openRoom(`RATE${letters[i]}2`, 'g-spammer');
    await room.send({
      type: 'hello',
      roomCode: `RATE${letters[i]}2`,
      intent: 'create',
      guestId: 'g-spammer',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
      displayName: 'Spammer',
    });
    assert.equal(room.sent[0].type, 'welcome', `room ${i + 1} created within the 5/10m budget`);
  }

  // Sixth fresh room code: room-scoped counters would start at zero, the shard does not.
  const blockedRoom = openRoom('RATEF2', 'g-spammer');
  await blockedRoom.send({
    type: 'hello',
    roomCode: 'RATEF2',
    intent: 'create',
    guestId: 'g-spammer',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Spammer',
  });
  assert.equal(blockedRoom.sent[0].type, 'error');
  assert.equal(blockedRoom.sent[0].code, 'rate_limited');
  assert.match(blockedRoom.sent[0].message, /Room creation limit reached/);
  assert.ok(blockedRoom.sent[0].retryAfter > 0);
  assert.equal(blockedRoom.store.size, 0, 'rejected create writes nothing to room storage');

  // Resume handshakes are exempt from the shard (guarded by reconnect_1m in the room).
  const resumeRoom = openRoom('RATEF3', 'g-spammer');
  await resumeRoom.send({
    type: 'hello',
    roomCode: 'RATEF3',
    intent: 'create',
    guestId: 'g-spammer',
    resumeToken: 'not-a-real-token',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
  });
  assert.equal(resumeRoom.sent[0].type, 'error');
  assert.notEqual(resumeRoom.sent[0].code, 'rate_limited', 'resume path is not rate limited by the shard');

  // Rotating guestId from the same IP does not mint a fresh bucket: the hashed IP
  // bucket is always checked, so a self-declared guestId cannot bypass the limit.
  const rotatedRoom = openRoom('RATEF5', 'g-rotated-new', 'ip_hashed');
  await rotatedRoom.send({
    type: 'hello',
    roomCode: 'RATEF5',
    intent: 'create',
    guestId: 'g-rotated-new',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Rotated',
  });
  assert.equal(rotatedRoom.sent[0].type, 'error');
  assert.equal(rotatedRoom.sent[0].code, 'rate_limited', 'fresh guestId on a capped IP is blocked');

  // Same guestId from fresh IPs is still capped by the guest bucket.
  for (let i = 0; i < 5; i++) {
    const freshIpRoom = openRoom(`RATE${letters[i]}2`, 'g-same-guest', `ip_fresh_${i}`);
    await freshIpRoom.send({
      type: 'hello',
      roomCode: `RATE${letters[i]}2`,
      intent: 'create',
      guestId: 'g-same-guest',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
      displayName: 'SameGuest',
    });
    assert.equal(freshIpRoom.sent[0].type, 'welcome', `same guest create ${i + 1} allowed`);
  }
  const sameGuestBlocked = openRoom('RATEH2', 'g-same-guest', 'ip_fresh_9');
  await sameGuestBlocked.send({
    type: 'hello',
    roomCode: 'RATEH2',
    intent: 'create',
    guestId: 'g-same-guest',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'SameGuest',
  });
  assert.equal(sameGuestBlocked.sent[0].type, 'error');
  assert.equal(sameGuestBlocked.sent[0].code, 'rate_limited', 'guest bucket caps id reuse across IPs');

  // A different actor on a different IP keeps its own bucket.
  const otherRoom = openRoom('RATEF4', 'g-innocent', 'ip_hashed_other');
  await otherRoom.send({
    type: 'hello',
    roomCode: 'RATEF4',
    intent: 'create',
    guestId: 'g-innocent',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Innocent',
  });
  assert.equal(otherRoom.sent[0].type, 'welcome');
});

await check('test-e2e-022 [req-be-007] Durable Object wake-up keeps an open socket usable without a new handshake', async () => {
  const code = 'WAKE22';
  const store = new Map();
  const makeState = () => ({
    storage: {
      get: async (key) => store.get(key),
      put: async (key, value) => {
        store.set(key, value);
      },
      deleteAll: async () => store.clear(),
      setAlarm: async () => {},
    },
    blockConcurrencyWhile: async (fn) => fn(),
  });
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  const attachment = { connectionId: 'conn-wake', roomCode: code, clientIpKey: 'ip_wake' };
  const openSocket = (sent) => ({
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    deserializeAttachment: () => attachment,
  });

  // First instance handles the handshake and persists the room.
  const firstSent = [];
  const first = new RoomDurableObject(makeState(), env);
  await first.webSocketMessage(
    openSocket(firstSent),
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: code,
      intent: 'create',
      guestId: 'g-wake',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
      displayName: 'Host',
    }),
  );
  assert.equal(firstSent[0].type, 'welcome');

  // Second instance = DO evicted/hibernated and woken with the socket still open.
  const wakeSent = [];
  const woken = new RoomDurableObject(makeState(), env);
  await woken.webSocketMessage(openSocket(wakeSent), JSON.stringify({ v: 2, type: 'requestsnapshot', fromSeq: 0 }));
  assert.equal(wakeSent[0].type, 'snapshot', 'commands from the surviving socket are accepted after wake-up');
  assert.equal(
    wakeSent.some((m) => m.type === 'error' && m.code === 'invalid_token'),
    false
  );

  // A socket id that never handshook is still rejected.
  const strangerSent = [];
  const stranger = new RoomDurableObject(makeState(), env);
  await stranger.webSocketMessage(
    {
      send: (data) => strangerSent.push(JSON.parse(data)),
      close: () => {},
      deserializeAttachment: () => ({ connectionId: 'conn-other', roomCode: code, clientIpKey: 'ip_x' }),
    },
    JSON.stringify({ v: 2, type: 'requestsnapshot', fromSeq: 0 }),
  );
  assert.equal(strangerSent[0].code, 'invalid_token');
});

await check('test-e2e-028 [req-be-007][req-seat-004] a non-mutating ping still re-arms the single Durable Object alarm slot', async () => {
  const code = 'PNG28A';
  const store = new Map();
  const alarms = [];
  const state = {
    storage: {
      get: async (key) => store.get(key),
      put: async (key, value) => {
        store.set(key, value);
      },
      deleteAll: async () => store.clear(),
      setAlarm: async (at) => {
        alarms.push(at);
      },
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  const room = new RoomDurableObject(state, env);
  const openSocket = (name, sent) => ({
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    deserializeAttachment: () => ({ connectionId: `conn-${name}`, roomCode: code, clientIpKey: `ip_${name}` }),
  });
  const hostSent = [];
  const guestSent = [];
  const host = openSocket('host', hostSent);
  const guest = openSocket('guest', guestSent);
  const send = async (ws, payload) => {
    await room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));
  };

  await send(host, {
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Host',
  });
  await send(guest, {
    type: 'hello',
    roomCode: code,
    intent: 'join',
    guestId: 'g-guest',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Guest',
  });
  await send(host, { type: 'ready', cmdId: 'rd-1', characterId: 'ty' });
  await send(guest, { type: 'ready', cmdId: 'rd-2', characterId: 'dan' });
  await send(host, { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } });
  await send(host, { type: 'startmatch', cmdId: 'st-1' });
  assert.ok(
    hostSent.some((m) => m.type === 'matchstarted'),
    'two human seats started the match, so no bot-driven immediate alarm candidate exists',
  );

  const armedAfterStart = alarms.length;
  await send(host, { type: 'ping', t: Date.now() });
  assert.ok(
    hostSent.some((m) => m.type === 'pong'),
    'the ping is answered',
  );
  assert.ok(
    alarms.length > armedAfterStart,
    'a read-only ping re-arms the alarm; otherwise the turn and heartbeat deadlines sleep with the object',
  );
  const armed = alarms[alarms.length - 1];
  assert.ok(armed > Date.now(), `the re-armed alarm waits for a real deadline (+${armed - Date.now()}ms)`);

  // Repeated heartbeats must not turn the object into a busy loop.
  const beforeRepeat = alarms.length;
  for (let i = 0; i < 3; i++) await send(host, { type: 'ping', t: Date.now() });
  assert.equal(alarms.length, beforeRepeat + 3, 'each ping refreshes the armed deadline once');
  assert.ok(
    alarms.slice(beforeRepeat).every((at) => at > Date.now()),
    'no read-only batch arms an alarm in the past',
  );
});

/** Storage that clones on put/get like a real DO serialising to disk (in-memory references must not leak). */
function clonedStore() {
  const store = new Map();
  const state = () => ({
    storage: {
      get: async (key) => {
        const value = store.get(key);
        return value === undefined ? undefined : structuredClone(value);
      },
      put: async (key, value) => {
        store.set(key, structuredClone(value));
      },
      deleteAll: async () => store.clear(),
      setAlarm: async () => {},
    },
    blockConcurrencyWhile: async (fn) => fn(),
  });
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  return { store, state, env };
}

function timerSocket(connectionId, roomCode, sent, resumeToken = null) {
  return {
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    deserializeAttachment: () => ({
      connectionId,
      roomCode,
      clientIpKey: `ip-${connectionId}`,
      ...(resumeToken ? { resumeToken } : {}),
    }),
  };
}

/** Host + guest in a started match through a real RoomDurableObject at deterministic timestamps. */
async function startedDurableRoom(code, store, state, env, nowRef) {
  const hostSent = [];
  const guestSent = [];
  const room = new RoomDurableObject(state(), env);
  const hostToken = 'HOST_RESUME_TOKEN_0123456789abcdefghijklmnopqrstuvwxyz';
  const host = timerSocket('conn-host', code, hostSent, hostToken);
  const guest = timerSocket('conn-guest', code, guestSent);
  const t0 = 1_700_000_000_000;
  const at = (offset) => {
    nowRef.now = t0 + offset;
  };
  const send = (ws, payload) => room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));

  at(0);
  await send(host, {
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Host',
  });
  assert.equal(hostSent[0]?.type, 'welcome', 'create welcome reaches the host');
  at(1_000);
  await send(guest, {
    type: 'hello',
    roomCode: code,
    intent: 'join',
    guestId: 'g-guest',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Guest',
  });
  at(2_000);
  await send(host, { type: 'ready', cmdId: 'rd-h', characterId: 'ty' });
  at(3_000);
  await send(guest, { type: 'ready', cmdId: 'rd-g', characterId: 'dan' });
  at(4_000);
  await send(host, { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } });
  at(5_000);
  await send(host, { type: 'startmatch', cmdId: 'st-1' });
  assert.ok(hostSent.some((m) => m.type === 'matchstarted'), 'match started');
  return { room, host, guest, hostSent, guestSent, hostToken, t0, send };
}

await check('test-e2e-029 [req-be-007][req-seat-004]: ping and requestsnapshot persist lastContactAt so an evicted room does not disconnect an active seat', async () => {
  const code = 'PST29A';
  const { store, state, env } = clonedStore();
  const nowRef = { now: 0 };
  const realNow = Date.now;
  Date.now = () => nowRef.now;
  try {
    const { guest, guestSent, t0, send } = await startedDurableRoom(code, store, state, env, nowRef);
    assert.equal(
      store.get('room_state_v2').seats[1].lastContactAt,
      t0 + 3_000,
      'guest contact starts at its last mutating frame (ready)',
    );

    // A connected guest keeps heartbeating: ping, then snapshot. Both used to return
    // mutated=false, so the refreshed lastContactAt only lived in memory.
    nowRef.now = t0 + 25_000;
    await send(guest, { type: 'ping', t: nowRef.now });
    assert.equal(guestSent.at(-1).type, 'pong');
    assert.equal(store.get('room_state_v2').seats[1].lastContactAt, t0 + 25_000, 'ping persists lastContactAt');

    nowRef.now = t0 + 30_000;
    await send(guest, { type: 'requestsnapshot', fromSeq: 0 });
    assert.equal(guestSent.at(-1).type, 'snapshot');
    assert.equal(
      store.get('room_state_v2').seats[1].lastContactAt,
      t0 + 30_000,
      'requestsnapshot persists lastContactAt',
    );

    // Evict the DO and fire the alarm at t0+49s. The host's last frame is 44s old
    // (inside 45s). The guest's durable contact is 19s old; the stale pre-P0-2 value
    // (t0+3s) would be 46s old and the alarm would mark the active guest disconnected,
    // handing its seat to a bot after the 60s hold.
    nowRef.now = t0 + 49_000;
    const woken = new RoomDurableObject(state(), env);
    await woken.alarm();
    const saved = store.get('room_state_v2');
    assert.equal(saved.seats[1].humanStatus, 'connected', 'actively heartbeating guest stays connected after eviction + alarm');
    assert.equal(saved.seats[0].humanStatus, 'connected', 'host within 45s stays connected');

    // The same alarm still disconnects a seat that really goes silent past 45s.
    nowRef.now = t0 + 75_001;
    const wokenAgain = new RoomDurableObject(state(), env);
    await wokenAgain.alarm();
    assert.equal(store.get('room_state_v2').seats[1].humanStatus, 'disconnected', 'silent seat still times out at 45s');
  } finally {
    Date.now = realNow;
  }
});

await check('test-e2e-030 [req-be-007][req-seat-004]: resume on a still-connected seat persists the new connectionId across eviction', async () => {
  const code = 'RSN3XA';
  const { store, state, env } = clonedStore();
  const nowRef = { now: 0 };
  const realNow = Date.now;
  Date.now = () => nowRef.now;
  try {
    const { room, hostSent, hostToken, t0 } = await startedDurableRoom(code, store, state, env, nowRef);
    assert.equal(store.get('room_state_v2').seats[0].connectionId, 'conn-host', 'host connection persisted at start');

    // A new socket resumes the host while the old socket has not been noticed as gone
    // (e.g. mobile network switch). The seat was never marked disconnected.
    nowRef.now = t0 + 6_000;
    const newHostSent = [];
    const newHost = timerSocket('conn-host-new', code, newHostSent);
    await room.webSocketMessage(
      newHost,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: code,
        intent: 'join',
        resumeToken: hostToken,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
    );
    assert.equal(newHostSent[0]?.type, 'welcome', 'resume returns a welcome to the new socket');
    assert.equal(newHostSent[0].seat, 0);
    assert.ok(
      hostSent.some((m) => m.type === 'error' && m.code === 'session_replaced'),
      'old socket is told it was replaced',
    );
    assert.equal(
      store.get('room_state_v2').seats[0].connectionId,
      'conn-host-new',
      'new connectionId is persisted even though the seat was not disconnected',
    );
    assert.equal(store.get('room_state_v2').seats[0].lastContactAt, t0 + 6_000);

    // Evict, wake from storage, and use the resumed socket without another handshake.
    nowRef.now = t0 + 7_000;
    const wokenSent = [];
    const woken = new RoomDurableObject(state(), env);
    await woken.webSocketMessage(
      timerSocket('conn-host-new', code, wokenSent),
      JSON.stringify({ v: 2, type: 'requestsnapshot', fromSeq: 0 }),
    );
    assert.equal(wokenSent[0]?.type, 'snapshot', 'resumed socket is rehydrated after eviction');
    assert.equal(
      wokenSent.some((m) => m.type === 'error' && m.code === 'invalid_token'),
      false,
      'no invalid_token after eviction',
    );
  } finally {
    Date.now = realNow;
  }
});

check('test-e2e-033 [req-be-007][req-sec-005]: bot step failure backs off the alarm instead of hot-looping and recovers when fixed', () => {
  const code = 'B7T429';
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);

  const created = send('c1', {
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
  }, t0);
  assert.equal(created.direct[0].type, 'welcome');
  send('c1', { type: 'ready', cmdId: 'rd-1', characterId: 'ty' }, t0 + 10);
  send('c1', { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 1 } }, t0 + 20);
  const started = send('c1', { type: 'startmatch', cmdId: 'st-1' }, t0 + 30);
  assert.equal(started.broadcast[0].firstSeat, 1, 'seat 1 is a native bot');
  assert.equal(started.nextAlarmAt, t0 + 30, 'healthy bot arms the alarm immediately');

  // Corrupt the deterministic RNG state so `apply(roll)` throws on every bot step.
  const validRng = { ...room.gameState.rng };
  room.gameState.rng = { ...validRng, state: 'not-hex' };

  let now = started.nextAlarmAt;
  const delays = [];
  const errors = [];
  const realError = console.error;
  console.error = (line) => errors.push(JSON.parse(line));
  try {
    for (let tick = 0; tick < 6; tick++) {
      const outcome = room.processTimers(now);
      assert.ok(
        outcome.nextAlarmAt > now,
        `tick ${tick}: a failing bot step must schedule a future alarm (got ${outcome.nextAlarmAt} at ${now})`,
      );
      delays.push(outcome.nextAlarmAt - now);
      now = outcome.nextAlarmAt;
    }
  } finally {
    console.error = realError;
  }
  assert.equal(errors.length, 6, 'each failed bot step is logged once');
  assert.deepEqual(errors.map((e) => e.failures), [1, 2, 3, 4, 5, 6], 'log records the failure streak');
  assert.deepEqual(
    delays.slice(0, 5),
    [250, 500, 1000, 2000, 4000],
    'consecutive bot failures back off exponentially',
  );
  assert.equal(room.serialize().botBackoff.failures, 6, 'backoff is persisted for DO eviction');
  const evicted = new RoomCore(code, room.serialize());
  assert.equal(evicted.serialize().botBackoff?.failures, 6, 'backoff survives an eviction');
  assert.equal(
    evicted.getNextAlarmAt(now),
    evicted.currentTurnDeadline,
    'an evicted room does not reset to an immediate bot alarm',
  );

  // After 6 consecutive failures the immediate bot alarm is dropped entirely; the
  // turn timer drives the seat and every subsequent failure still backs off rather
  // than re-arming at `now`.
  let exhausted;
  console.error = (line) => errors.push(JSON.parse(line));
  try {
    exhausted = room.processTimers(now);
  } finally {
    console.error = realError;
  }
  assert.ok(exhausted.nextAlarmAt > now, 'the alarm is still in the future after the deadline batch');
  now = exhausted.nextAlarmAt;

  // Repair the engine state: the next bot step succeeds and clears the backoff.
  room.gameState.rng = validRng;
  const recovered = room.processTimers(now);
  assert.equal(room.serialize().botBackoff, null, 'successful bot step clears the backoff');
  assert.ok(recovered.broadcast.some((m) => m.type === 'rolled'), 'the repaired bot rolls again');
});

await check('test-e2e-035 [req-be-007][req-sec-006]: chat writes a bounded delta without rewriting full room state', async () => {
  const code = 'CH7235';
  const store = new Map();
  const writeCounts = new Map();
  const alarms = [];
  const state = {
    storage: {
      get: async (key) => store.get(key),
      put: async (key, value) => {
        writeCounts.set(key, (writeCounts.get(key) ?? 0) + 1);
        store.set(key, structuredClone(value));
      },
      delete: async (key) => store.delete(key),
      deleteAll: async () => store.clear(),
      setAlarm: async (at) => alarms.push(at),
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  const room = new RoomDurableObject(state, env);
  const sent = [];
  const ws = {
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    serializeAttachment: () => {},
    deserializeAttachment: () => ({ connectionId: 'conn-1', roomCode: code, clientIpKey: 'ip_test' }),
  };
  const send = (payload) => room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));
  await send({
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Host',
  });
  assert.equal(sent[0].type, 'welcome');
  await send({ type: 'ready', cmdId: 'rd-1', characterId: 'ty' });
  await send({ type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 1 } });
  await send({ type: 'startmatch', cmdId: 'st-1' });

  const fullBefore = writeCounts.get('room_state_v2') ?? 0;
  const chatBefore = writeCounts.get('room_chat_v1') ?? 0;
  const alarmsBefore = alarms.length;
  for (let i = 1; i <= 3; i++) {
    await send({ type: 'chat', cmdId: `chat-${i}`, text: `hello ${i}` });
  }
  assert.equal(writeCounts.get('room_state_v2') ?? 0, fullBefore, 'chat never rewrites the full room state');
  assert.equal(writeCounts.get('room_chat_v1') ?? 0, chatBefore + 3, 'one bounded chat delta per message');
  assert.equal(alarms.length, alarmsBefore, 'chat does not re-arm an immediate bot alarm');
  assert.equal(store.get('room_chat_v1').chat.length, 3);
  assert.ok(store.get('room_chat_v1').chatEvents.length >= 3, 'chat events kept for the match archive');
  const chatSeq = store.get('room_chat_v1').seq;

  // Evict the DO and rehydrate from storage: chat history and seq survive.
  const revived = new RoomDurableObject(state, env);
  const revivedSent = [];
  await revived.webSocketMessage(
    { ...ws, send: (data) => revivedSent.push(JSON.parse(data)) },
    JSON.stringify({ v: 2, type: 'requestsnapshot', fromSeq: 0 }),
  );
  const snap = revivedSent.find((m) => m.type === 'snapshot');
  assert.ok(snap, 'snapshot served after eviction');
  assert.equal(snap.snapshot.room.chat.length, 3, 'chat survives eviction via the delta key');
  assert.ok(snap.snapshot.seq >= chatSeq, 'seq stays monotonic');
});

/** Host + native-bot seat 3 in a started match, with deterministic dice forced via `rngState`. */
function splitBotRoom(code, rngState, RoomClass = RoomCore) {
  const room = new RoomClass(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);
  const created = send('c1', {
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
  }, t0);
  assert.equal(created.direct[0].type, 'welcome');
  send('c1', { type: 'ready', cmdId: 'rd-1', characterId: 'ty' }, t0 + 10);
  send(
    'c1',
    { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 3, seatBotDifficulty: { 3: 'smart' } } },
    t0 + 20,
  );
  const started = send('c1', { type: 'startmatch', cmdId: 'st-1' }, t0 + 30);
  assert.equal(started.broadcast[0].type, 'matchstarted');
  assert.equal(room.gameState.currentSeat, 3);
  assert.equal(room.gameState.phase, 'ROLL');
  // Two horses already on track so dice 2+3 offer a real two-step split chain.
  const g = room.gameState;
  g.horses[3][0] = { ...g.horses[3][0], zone: 'TRACK', progress: 1 };
  g.horses[3][1] = { ...g.horses[3][1], zone: 'TRACK', progress: 2 };
  g.rng = { ...g.rng, state: rngState, draws: 0 };
  return { room, now: t0 + 30, started };
}

check('test-e2e-037 [req-be-007][req-seat-004] native-bot completes its roll and two-step split chain in one alarm', () => {
  const { room, now } = splitBotRoom('SPL237', '1715609f7c746c69');
  const outcome = room.processTimers(now);
  const rolled = outcome.broadcast.filter((m) => m.type === 'rolled');
  const moved = outcome.broadcast.filter((m) => m.type === 'moved');
  assert.equal(rolled.length, 1, 'the bot rolls once');
  assert.deepEqual(rolled[0].dice, [2, 3], 'forced deterministic dice');
  assert.equal(moved.length, 2, 'both split steps execute in the same alarm');
  assert.deepEqual(moved.map((m) => m.diceUsed), [[3], [2]], 'chain order is chosen once and preserved');
  assert.equal(room.gameState.currentSeat, 0, 'the turn returns to the human host');
  assert.ok(outcome.nextAlarmAt > now, 'a human turn waits for the deadline, not an immediate bot alarm');
  assert.equal(outcome.broadcast.at(-1).type, 'snapshot', 'one snapshot closes the batch');
});

await check('test-e2e-038 [req-be-007] a split bot turn writes room state once across one Durable Object alarm', async () => {
  const code = 'SPL238';
  const store = new Map();
  const writeCounts = new Map();
  const state = {
    storage: {
      get: async (key) => store.get(key),
      put: async (key, value) => {
        writeCounts.set(key, (writeCounts.get(key) ?? 0) + 1);
        store.set(key, structuredClone(value));
      },
      delete: async (key) => store.delete(key),
      deleteAll: async () => store.clear(),
      setAlarm: async () => {},
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const env = {
    CHAT_ENABLED: 'true',
    DB: {
      prepare: () => ({
        bind() {
          return this;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      }),
      batch: async () => [],
    },
  };
  const room = new RoomDurableObject(state, env);
  const sent = [];
  const ws = {
    send: (data) => sent.push(JSON.parse(data)),
    close: () => {},
    serializeAttachment: () => {},
    deserializeAttachment: () => ({ connectionId: 'conn-1', roomCode: code, clientIpKey: 'ip_test' }),
  };
  const send = (payload) => room.webSocketMessage(ws, JSON.stringify({ v: 2, ...payload }));
  await send({
    type: 'hello',
    roomCode: code,
    intent: 'create',
    guestId: 'g-host',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'Host',
  });
  await send({ type: 'ready', cmdId: 'rd-1', characterId: 'ty' });
  await send({
    type: 'updatesettings',
    cmdId: 'set-1',
    settings: { startingSeatMode: 3, seatBotDifficulty: { 3: 'smart' } },
  });
  await send({ type: 'startmatch', cmdId: 'st-1' });

  const core = room.core;
  assert.ok(core?.gameState, 'DO keeps its live core after startmatch');
  assert.equal(core.gameState.currentSeat, 3, 'seat 3 native bot starts');
  core.gameState.horses[3][0] = { ...core.gameState.horses[3][0], zone: 'TRACK', progress: 1 };
  core.gameState.horses[3][1] = { ...core.gameState.horses[3][1], zone: 'TRACK', progress: 2 };
  core.gameState.rng = { ...core.gameState.rng, state: '1715609f7c746c69', draws: 0 };

  sent.length = 0;
  const writesBefore = writeCounts.get('room_state_v2') ?? 0;
  await room.alarm();
  const moved = sent.filter((m) => m.type === 'moved');
  assert.equal(moved.length, 2, 'the single alarm broadcasts both split steps');
  assert.equal(
    (writeCounts.get('room_state_v2') ?? 0) - writesBefore,
    1,
    'one alarm commits the full room state exactly once',
  );
  assert.equal(core.gameState.currentSeat, 0, 'turn passed back to the human host in the same alarm');
});

class MidChainFailureRoom extends RoomCore {
  failOnMoved = true;

  translateEngineEvents(events, prevSeat, prevTurn, actor, nowMs, reason) {
    if (this.failOnMoved && events.some((ev) => ev.type === 'moved')) {
      this.failOnMoved = false;
      throw new Error('injected mid-chain failure');
    }
    return super.translateEngineEvents(events, prevSeat, prevTurn, actor, nowMs, reason);
  }
}

check('test-e2e-039 [req-be-007] a bot failure during the split chain still backs off and recovers', () => {
  const { room, now } = splitBotRoom('SPL239', '1715609f7c746c69', MidChainFailureRoom);
  const errors = [];
  const realError = console.error;
  console.error = (line) => errors.push(JSON.parse(line));
  let failed;
  try {
    failed = room.processTimers(now);
  } finally {
    console.error = realError;
  }
  assert.equal(errors.length, 1, 'the mid-chain failure is logged once');
  assert.equal(errors[0].event, 'bot_step_failed');
  assert.equal(errors[0].failures, 1, 'failure streak starts at one');
  assert.equal(room.serialize().botBackoff.failures, 1, 'backoff is persisted');
  assert.equal(failed.nextAlarmAt, now + 250, 'the alarm backs off instead of retrying immediately');
  assert.ok(failed.broadcast.some((m) => m.type === 'rolled'), 'the earlier roll in the same turn was kept');
  assert.equal(failed.broadcast.some((m) => m.type === 'moved'), false, 'the failed move is not broadcast');

  const recovered = room.processTimers(failed.nextAlarmAt);
  assert.equal(room.serialize().botBackoff, null, 'a successful retry clears the backoff');
  assert.equal(recovered.broadcast.filter((m) => m.type === 'moved').length, 1, 'remaining chain step completes');
  assert.equal(room.gameState.currentSeat, 0, 'the turn eventually finishes on the human seat');
});

console.log(`\nroomTimers.test.mjs: ${passed} passed`);
