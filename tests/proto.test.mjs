import assert from 'node:assert/strict';
import {
  CLOCK_EWMA_ALPHA,
  ZodiacNetClient,
  buildRoomWebSocketUrl,
  computeReconnectDelayMs,
  updateClockOffsetEwma,
} from '../src/game/netClient.ts';
import {
  CMD_DEDUPE_TTL_MS,
  CMD_DEDUPE_WINDOW_SIZE,
  HEARTBEAT_TIMEOUT_MS,
  MAX_CHAT_LENGTH,
  MAX_MESSAGE_BYTES,
  PING_INTERVAL_MS,
  PROTOCOL_ERROR_CODES,
  PROTOCOL_SUBPROTOCOL,
  PROTOCOL_VERSION,
  ROOM_CODE_ALPHABET,
  SEAT_HOLD_MS,
  SUPPORTED_PROTOCOL_VERSIONS,
  createRequestSnapshotMessage,
  isNextExpectedSeq,
  isProtocolErrorCode,
  parseClientEnvelope,
  parseServerEnvelope,
} from '../src/game/protocol.ts';
import { RULES_VERSION } from '../src/game/rules.ts';
import { RoomCore } from '../workers/room/core.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

class MockWebSocket {
  constructor(url, protocol) {
    this.url = url;
    this.protocol = protocol;
    this.readyState = 1;
    this.sent = [];
    this.closed = false;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
  }
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code: 1000 });
  }
  emitOpen() {
    this.onopen?.({});
  }
  emitMessage(obj) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
}

check('test-proto-000 [req-proto-001] protocol constants match docs/30 v2 contract', () => {
  assert.equal(PROTOCOL_VERSION, 2);
  assert.deepEqual(SUPPORTED_PROTOCOL_VERSIONS, [2]);
  assert.equal(PROTOCOL_SUBPROTOCOL, 'zodiac-ludo.v2');
  assert.equal(MAX_MESSAGE_BYTES, 4096);
  assert.equal(MAX_CHAT_LENGTH, 120);
  assert.equal(PING_INTERVAL_MS, 20_000);
  assert.equal(HEARTBEAT_TIMEOUT_MS, 45_000);
  assert.equal(SEAT_HOLD_MS, 60_000);
  assert.equal(CMD_DEDUPE_WINDOW_SIZE, 256);
  assert.equal(CMD_DEDUPE_TTL_MS, 600_000);
  assert.equal(ROOM_CODE_ALPHABET.length, 32);
  for (const ambiguous of ['0', '1', 'I', 'O']) {
    assert.equal(ROOM_CODE_ALPHABET.includes(ambiguous), false);
  }
});

check('test-proto-001 [req-proto-001]: envelopes accept v2 with extra fields and reject invalid shapes', () => {
  const hello = parseClientEnvelope({
    v: 2,
    type: 'hello',
    roomCode: 'K7M2QX',
    intent: 'create',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    extraUnknownField: { ignored: true },
  });
  assert.ok(hello);
  assert.equal(hello.type, 'hello');
  assert.equal(parseClientEnvelope(null), null);
  assert.equal(parseClientEnvelope([]), null);
  assert.equal(parseClientEnvelope({ v: 1, type: 'ping', t: 1 }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'unknown_cmd' }), null);

  const pong = parseServerEnvelope({ v: 2, type: 'pong', t: 1, serverTime: 2, future: true });
  assert.ok(pong);
  assert.equal(parseServerEnvelope({ v: 1, type: 'pong', t: 1, serverTime: 2 }), null);
});

check('test-proto-002 / 003 / 004 [req-proto-002][req-proto-003][req-proto-004][req-sec-010]: RoomCore hello, rulesVersion mismatch, room_exists, room_not_found', () => {
  const room = new RoomCore('K7M2QX');
  const now = 1_700_000_000_000;

  // Join non-existent room writes nothing (req-proto-004, req-sec-010)
  const miss = room.handleRawMessage(
    'c0',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'join',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    now,
  );
  assert.equal(miss.mutated, false);
  assert.equal(miss.direct[0].code, 'room_not_found');
  assert.equal(room.hasPersistedData(), false);

  // Mismatched rulesVersion rejected (req-proto-003)
  const mismatch = room.handleRawMessage(
    'c0',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'create',
      clientVersion: '1.1.0',
      rulesVersion: '9.9.9',
    }),
    'ip1',
    now,
  );
  assert.equal(mismatch.mutated, false);
  assert.equal(mismatch.direct[0].code, 'rules_version_mismatch');

  // Create succeeds and returns resumeToken (req-proto-002)
  const created = room.handleRawMessage(
    'c1',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'create',
      guestId: 'g-host',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
      displayName: 'Host',
    }),
    'ip1',
    now,
  );
  assert.equal(created.mutated, true);
  assert.equal(created.direct[0].type, 'welcome');
  assert.ok(created.direct[0].resumeToken);
  assert.equal(created.direct[0].seat, 0);

  // Duplicate create rejected without mutating (req-proto-004)
  const dup = room.handleRawMessage(
    'c2',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'create',
      guestId: 'g-other',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip2',
    now,
  );
  assert.equal(dup.mutated, false);
  assert.equal(dup.direct[0].code, 'room_exists');
});

check('test-proto-005 / 008 / 009 / 012 / 013 [req-proto-005][req-proto-006][req-proto-008][req-proto-009][req-proto-012][req-proto-013][req-seat-002][req-seat-004]: epoch, rollId, cmdId idempotency, snapshot fields, character_taken', () => {
  const room = new RoomCore('ABCD23');
  const t0 = 1_700_000_000_000;

  const hostRes = room.handleRawMessage(
    'c1',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'ABCD23',
      intent: 'create',
      guestId: 'g1',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    t0,
  );
  const hostToken = hostRes.direct[0].resumeToken;

  const p2Res = room.handleRawMessage(
    'c2',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'ABCD23',
      intent: 'join',
      guestId: 'g2',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip2',
    t0 + 10,
  );
  assert.equal(p2Res.direct[0].seat, 1);

  // ADR-0039 unique zodiac lock (test-proto-015)
  const r1 = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'ready', cmdId: 'r-1', characterId: 'ngo-ngua' }),
    'ip1',
    t0 + 20,
  );
  assert.equal(r1.mutated, true);
  const r2Taken = room.handleRawMessage(
    'c2',
    JSON.stringify({ v: 2, type: 'ready', cmdId: 'r-2', characterId: 'ngo-ngua' }),
    'ip2',
    t0 + 30,
  );
  assert.equal(r2Taken.direct[0].code, 'character_taken');
  const r2Ok = room.handleRawMessage(
    'c2',
    JSON.stringify({ v: 2, type: 'ready', cmdId: 'r-3', characterId: 'classic' }),
    'ip2',
    t0 + 40,
  );
  assert.equal(r2Ok.mutated, true);

  // Force startingSeatMode = 0 so host rolls first
  room.handleRawMessage(
    'c1',
    JSON.stringify({
      v: 2,
      type: 'updatesettings',
      cmdId: 'set-1',
      settings: { startingSeatMode: 0, turnTimerSeconds: 30 },
    }),
    'ip1',
    t0 + 50,
  );

  const started = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'startmatch', cmdId: 'start-1' }),
    'ip1',
    t0 + 60,
  );
  assert.equal(started.broadcast[0].type, 'matchstarted');
  assert.ok(started.broadcast[0].seedCommitment);

  // Snapshot contains all required docs/30 fields (req-proto-006 / test-proto-008)
  const snap = room.buildSnapshotPayload();
  assert.equal(typeof snap.seq, 'number');
  assert.equal(snap.rulesVersion, RULES_VERSION);
  assert.ok(snap.gameState);
  assert.ok(snap.controllerEpoch);
  assert.ok(snap.seatHoldDeadlineAt);

  // Stale controllerEpoch rejected (req-proto-008 / test-proto-005)
  const staleEpoch = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'roll-bad', controllerEpoch: 99 }),
    'ip1',
    t0 + 70,
  );
  assert.equal(staleEpoch.direct[0].code, 'stale_controller_epoch');

  // cmdId idempotency (req-proto-013 / test-proto-012): replay returns same seq, no re-apply
  const roll1 = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'roll-1', controllerEpoch: 0 }),
    'ip1',
    t0 + 80,
  );
  const seqBeforeRetry = room.buildSnapshotPayload().seq;
  const rollRetry = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'roll-1', controllerEpoch: 0 }),
    'ip1',
    t0 + 90,
  );
  assert.equal(rollRetry.mutated, false);
  assert.deepEqual(rollRetry.direct, roll1.broadcast);
  assert.equal(room.buildSnapshotPayload().seq, seqBeforeRetry);

  // Stale rollId rejected (req-proto-009 / test-proto-009)
  if (room.buildSnapshotPayload().activeRollId) {
    const staleRoll = room.handleRawMessage(
      'c1',
      JSON.stringify({
        v: 2,
        type: 'move',
        cmdId: 'mv-stale',
        rollId: '999999',
        controllerEpoch: 0,
        pieceId: 0,
        die: 1,
      }),
      'ip1',
      t0 + 100,
    );
    assert.equal(staleRoll.direct[0].code, 'stale_roll');
  }

  // Reconnect with resumeToken replaces old socket (req-proto-012 / test-proto-011) & returns snapshot (req-proto-007)
  const resumed = room.handleRawMessage(
    'c1-new',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'ABCD23',
      intent: 'join',
      resumeToken: hostToken,
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    t0 + 1000,
  );
  assert.equal(resumed.replaceConnectionId, 'c1');
  assert.equal(resumed.direct[0].type, 'welcome');
  assert.ok(resumed.direct[0].snapshot);

  // 45s no frame → disconnected with seatHoldDeadlineAt = +60s; +60s → bot takeover (req-seat-004)
  const t45 = t0 + 1000 + HEARTBEAT_TIMEOUT_MS;
  const disc = room.processTimers(t45);
  const discEvt = disc.broadcast.find((m) => m.type === 'seatstatechanged' && m.seat === 0);
  assert.ok(discEvt);
  assert.equal(discEvt.humanStatus, 'disconnected');
  assert.equal(discEvt.controller, 'human');
  assert.equal(discEvt.seatHoldDeadlineAt, t45 + SEAT_HOLD_MS);

  const takeover = room.processTimers(t45 + SEAT_HOLD_MS);
  const botEvt = takeover.broadcast.find((m) => m.type === 'seatstatechanged' && m.seat === 0);
  assert.ok(botEvt);
  assert.equal(botEvt.controller, 'bot');
  assert.equal(botEvt.botReason, 'disconnect');

  // Resume does NOT auto-reclaim controller; explicit take_control restores control (docs/30, docs/31)
  const postBotSnap = room.buildSnapshotPayload();
  assert.equal(postBotSnap.room.seats[0].controller, 'bot');
  const tc = room.handleRawMessage(
    'c1-new',
    JSON.stringify({
      v: 2,
      type: 'take_control',
      cmdId: 'tc-1',
      controllerEpoch: postBotSnap.controllerEpoch[0],
    }),
    'ip1',
    t45 + SEAT_HOLD_MS + 100,
  );
  assert.equal(tc.broadcast[0].controller, 'human');
  assert.equal(tc.broadcast[0].controllerEpoch, postBotSnap.controllerEpoch[0] + 1);
});

check('test-proto-007 [req-proto-007][req-proto-011]: seq continuity check, requestsnapshot helper, and ZodiacNetClient resync', () => {
  assert.equal(isNextExpectedSeq(0, 1), true);
  assert.equal(isNextExpectedSeq(5, 6), true);
  assert.equal(isNextExpectedSeq(5, 5), false);
  assert.equal(isNextExpectedSeq(5, 7), false);
  assert.deepEqual(createRequestSnapshotMessage(5), {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 5,
  });

  let createdWs = null;
  const receivedEvents = [];
  const client = new ZodiacNetClient({
    wsBaseUrl: 'wss://api.zodiac.example',
    roomCode: 'k7m2qx',
    intent: 'create',
    clientVersion: '1.1.0',
    webSocketFactory: (url, proto) => {
      createdWs = new MockWebSocket(url, proto);
      return createdWs;
    },
    onEvent: (ev) => receivedEvents.push(ev),
  });

  client.connect();
  assert.equal(createdWs.url, 'wss://api.zodiac.example/room/K7M2QX');
  assert.equal(createdWs.url.includes('token'), false);
  assert.equal(createdWs.protocol, PROTOCOL_SUBPROTOCOL);

  createdWs.emitOpen();
  assert.equal(createdWs.sent[0].type, 'hello');
  assert.equal(createdWs.sent[0].v, 2);

  createdWs.emitMessage({
    v: 2,
    type: 'welcome',
    matchId: 'm_1',
    seat: 0,
    seq: 1,
    resumeToken: 'secret-rt',
    room: {},
  });
  assert.equal(client.getStatus(), 'connected');
  assert.equal(client.getLastReceivedSeq(), 1);

  // Gap (seq 3 instead of 2) triggers requestsnapshot and does NOT apply event
  createdWs.emitMessage({ v: 2, type: 'hostchanged', seq: 3, seat: 1 });
  assert.equal(receivedEvents.length, 0);
  assert.deepEqual(createdWs.sent[createdWs.sent.length - 1], {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 1,
  });

  // Backoff schedule and EWMA clock sync checks
  assert.equal(computeReconnectDelayMs(0, 0.5), 1_000);
  assert.equal(computeReconnectDelayMs(1, 0.5), 2_000);
  assert.equal(computeReconnectDelayMs(4, 0.0), 12_000);
  assert.equal(computeReconnectDelayMs(4, 1.0), 18_000);
  assert.equal(updateClockOffsetEwma(null, 1050, 1000), 50);
  assert.equal(updateClockOffsetEwma(50, 1150, 1000, CLOCK_EWMA_ALPHA), 70);
  assert.equal(buildRoomWebSocketUrl('wss://host/', 'ab12cd'), 'wss://host/room/AB12CD');

  client.disconnect();
});

check('test-proto-010 [req-proto-010]: error codes are prefix-free and validated on error envelopes', () => {
  const expected = [
    'rules_version_mismatch',
    'room_exists',
    'room_not_found',
    'room_full',
    'character_taken',
    'room_closed',
    'invalid_token',
    'session_replaced',
    'match_finished',
    'stale_controller_epoch',
    'stale_roll',
    'not_your_turn',
    'illegal_move',
    'rate_limited',
    'message_too_large',
    'unsupported_type',
    'internal_error',
  ];
  assert.deepEqual([...PROTOCOL_ERROR_CODES], expected);
  for (const code of expected) {
    assert.equal(isProtocolErrorCode(code), true);
    assert.equal(/^(ERR_|ERROR_|PROTO_)/.test(code), false);
    assert.ok(parseServerEnvelope({ v: 2, type: 'error', code, message: 'msg' }));
  }
  assert.equal(isProtocolErrorCode('ERR_ROOM_FULL'), false);
  assert.equal(parseServerEnvelope({ v: 2, type: 'error', code: 'unknown', message: 'x' }), null);
});

check('test-proto-012 [req-proto-013]: mutating commands require cmdId and enforce field bounds', () => {
  assert.equal(parseClientEnvelope({ v: 2, type: 'roll', controllerEpoch: 0 }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'chat', cmdId: 'c', text: '   ' }), null);
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'chat', cmdId: 'c', text: 'a'.repeat(MAX_CHAT_LENGTH + 1) }),
    null,
  );
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'move', cmdId: 'c', rollId: 'r1', controllerEpoch: 0, pieceId: 0, die: 3 }),
    null,
  );
  assert.ok(
    parseClientEnvelope({ v: 2, type: 'move', cmdId: 'c', rollId: 'r1', controllerEpoch: 0, pieceId: 0, die: 'sum' }),
  );
});

check('test-proto-006 [ac-25][req-proto-007] reconnect bằng resume token nhận snapshot khớp trạng thái server', () => {
  const room = new RoomCore('RS6QX2');
  const t0 = 1_700_000_000_000;

  const created = room.handleRawMessage(
    'c1',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'RS6QX2',
      intent: 'create',
      guestId: 'g-host',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    t0,
  );
  const token = created.direct[0].resumeToken;
  assert.ok(token);

  const joined = room.handleRawMessage(
    'c2',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'RS6QX2',
      intent: 'join',
      guestId: 'g-guest',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip2',
    t0 + 10,
  );
  assert.equal(joined.direct[0].seat, 1);
  room.handleRawMessage('c1', JSON.stringify({ v: 2, type: 'ready', cmdId: 'rd-1', characterId: 'ty' }), 'ip1', t0 + 20);
  room.handleRawMessage('c2', JSON.stringify({ v: 2, type: 'ready', cmdId: 'rd-2', characterId: 'dan' }), 'ip2', t0 + 30);
  room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } }),
    'ip1',
    t0 + 40,
  );
  room.handleRawMessage('c1', JSON.stringify({ v: 2, type: 'startmatch', cmdId: 'st-1' }), 'ip1', t0 + 50);

  // Snapshot of the live server state immediately before reconnecting.
  const serverSnapshot = room.buildSnapshotPayload();
  const resumed = room.handleRawMessage(
    'c3',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'RS6QX2',
      intent: 'join',
      resumeToken: token,
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    t0 + 60,
  );
  assert.equal(resumed.direct[0].type, 'welcome');
  assert.equal(resumed.direct[0].seat, 0);
  assert.equal(resumed.replaceConnectionId, 'c1');
  assert.deepEqual(resumed.direct[0].snapshot, serverSnapshot);

  // A forged token must not disclose any snapshot (req-proto-007 / risk-012).
  const forged = room.handleRawMessage(
    'c4',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'RS6QX2',
      intent: 'join',
      resumeToken: 'f4k3-t0k3n',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip9',
    t0 + 70,
  );
  assert.equal(forged.direct[0].code, 'invalid_token');
  assert.equal(forged.direct[0].snapshot, undefined);
});

console.log(`\nproto.test.mjs: ${passed} passed`);
