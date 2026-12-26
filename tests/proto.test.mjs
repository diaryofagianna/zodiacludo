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
import { RULES_VERSION, legalMoves } from '../src/game/rules.ts';
import { buildOnlineMoveMessage } from '../src/game/onlineCommands.ts';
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

check('test-proto-005 / 008 / 009 / 011 / 012 / 013 [req-proto-005][req-proto-006][req-proto-008][req-proto-009][req-proto-012][req-proto-013][req-seat-002][req-seat-004]: epoch, rollId, cmdId idempotency, snapshot fields, character_taken, resume token closing the old connection', () => {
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

  // ADR-0039 unique zodiac lock inside the started-match flow (own coverage: test-proto-015)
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

  // Reconnect with resumeToken replaces old socket (req-proto-012) & returns snapshot (req-proto-007)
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

check('test-proto-015 [req-seat-010]: duplicate zodiac is refused with character_taken, the zodiac is free again once its holder leaves, classic never locks', () => {
  const room = new RoomCore('ABCD77');
  const t0 = 1_700_000_000_000;
  const hello = (connectionId, intent, guestId, ip, at) =>
    room.handleRawMessage(
      connectionId,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: 'ABCD77',
        intent,
        guestId,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
      ip,
      at,
    );
  hello('c1', 'create', 'g1', 'ip1', t0);
  hello('c2', 'join', 'g2', 'ip2', t0 + 10);
  const ready = (connectionId, cmdId, characterId, at) =>
    room.handleRawMessage(
      connectionId,
      JSON.stringify({ v: 2, type: 'ready', cmdId, characterId }),
      connectionId === 'c1' ? 'ip1' : 'ip2',
      at,
    );

  assert.equal(ready('c1', 'z-1', 'ngo-ngua', t0 + 20).mutated, true);

  const duplicate = ready('c2', 'z-2', 'ngo-ngua', t0 + 30);
  assert.equal(duplicate.mutated, false);
  assert.equal(duplicate.direct[0].code, 'character_taken');

  assert.equal(ready('c2', 'z-3', 'classic', t0 + 40).mutated, true);

  const left = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'leave', cmdId: 'z-4' }),
    'ip1',
    t0 + 50,
  );
  assert.equal(left.mutated, true);
  assert.ok(left.broadcast.some((m) => m.type === 'playerleft'));

  const released = ready('c2', 'z-5', 'ngo-ngua', t0 + 60);
  assert.equal(released.mutated, true);
  assert.notEqual(released.direct[0]?.code, 'character_taken');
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

check('test-proto-006 [ac-25][req-prod-003][req-proto-007] reconnect bằng resume token nhận snapshot khớp trạng thái server', () => {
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

  // risk-016: token from the HttpOnly cookie (6th arg) instead of the payload;
  // welcome must not echo it back to JavaScript.
  const cookieResumed = room.handleRawMessage(
    'c5',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'RS6QX2',
      intent: 'join',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip1',
    t0 + 70,
    null,
    token,
  );
  assert.equal(cookieResumed.direct[0].type, 'welcome');
  assert.equal(cookieResumed.direct[0].seat, 0);
  assert.equal(cookieResumed.direct[0].resumeToken, undefined, 'cookie token never reaches JS');
  assert.equal(cookieResumed.replaceConnectionId, 'c3');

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

check('test-proto-014 [req-proto-013]: pending command retires only on the event that acknowledges it', () => {
  let ws = null;
  const client = new ZodiacNetClient({
    wsBaseUrl: 'wss://api.zodiac.example',
    roomCode: 'PND234',
    intent: 'create',
    clientVersion: '1.1.0',
    webSocketFactory: (url, proto) => {
      ws = new MockWebSocket(url, proto);
      return ws;
    },
  });

  client.connect();
  ws.emitOpen();
  ws.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 0, seq: 1, room: {} });
  assert.equal(client.getLastReceivedSeq(), 1);

  // Send a roll and leave it pending.
  assert.equal(client.sendCommand({ v: 2, type: 'roll', cmdId: 'cmd-roll', controllerEpoch: 0 }), 'cmd-roll');

  // An unrelated event (another player's chat) must NOT clear the pending roll.
  ws.emitMessage({ v: 2, type: 'chat', seq: 2, seat: 1, text: 'hi', at: 1 });
  assert.equal(client.getLastReceivedSeq(), 2);

  // Resending the same cmdId still counts against MAX_CMD_RETRIES: 4th resend is
  // dropped and falls back to requestsnapshot, proving the entry survived the chat.
  for (let i = 0; i < 3; i++) {
    assert.equal(client.sendCommand({ v: 2, type: 'roll', cmdId: 'cmd-roll', controllerEpoch: 0 }), 'cmd-roll');
  }
  assert.equal(client.sendCommand({ v: 2, type: 'roll', cmdId: 'cmd-roll', controllerEpoch: 0 }), null);
  assert.deepEqual(ws.sent[ws.sent.length - 1], { v: 2, type: 'requestsnapshot', fromSeq: 2 });

  // A move pending entry is retired by `moved`: the same cmdId can be sent again
  // with a fresh retry budget instead of being treated as an exhausted retry.
  assert.equal(
    client.sendCommand({ v: 2, type: 'move', cmdId: 'cmd-move', rollId: '1', controllerEpoch: 0, pieceId: 0, die: 1 }),
    'cmd-move',
  );
  ws.emitMessage({ v: 2, type: 'moved', seq: 3, seat: 0, rollId: '1', pieceId: 0, from: 0, to: 1, captured: false, diceUsed: [1], remainingDice: [] });
  assert.equal(client.getLastReceivedSeq(), 3);
  for (let i = 0; i < 4; i++) {
    assert.equal(
      client.sendCommand({ v: 2, type: 'move', cmdId: 'cmd-move', rollId: '1', controllerEpoch: 0, pieceId: 0, die: 1 }),
      'cmd-move',
    );
  }

  // A chat event from another seat must not retire our pending chat.
  assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat-other', text: 'hi' }), 'cmd-chat-other');
  ws.emitMessage({ v: 2, type: 'chat', seq: 4, seat: 1, text: 'yo', at: 2 });
  for (let i = 0; i < 3; i++) {
    assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat-other', text: 'hi' }), 'cmd-chat-other');
  }
  assert.equal(
    client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat-other', text: 'hi' }),
    null,
    'another seat chat did not retire our pending chat'
  );

  // Our own chat event retires a fresh pending chat (new retry budget).
  assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat-own', text: 'hey' }), 'cmd-chat-own');
  ws.emitMessage({ v: 2, type: 'chat', seq: 5, seat: 0, text: 'hey', at: 3 });
  for (let i = 0; i < 4; i++) {
    assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat-own', text: 'hey' }), 'cmd-chat-own');
  }

  // The host sets another seat's character: `playerjoined` for that seat retires it
  // even though the event's seat is not ours; a `playerjoined` for a third seat does not.
  assert.equal(
    client.sendCommand({ v: 2, type: 'setcharacter', cmdId: 'cmd-char', seat: 2, characterId: 'horse' }),
    'cmd-char',
  );
  ws.emitMessage({ v: 2, type: 'playerjoined', seq: 6, seat: 1, displayName: 'B', characterId: 'classic' });
  assert.equal(client.sendCommand({ v: 2, type: 'setcharacter', cmdId: 'cmd-char', seat: 2, characterId: 'horse' }), 'cmd-char');
  for (let i = 0; i < 2; i++) {
    assert.equal(
      client.sendCommand({ v: 2, type: 'setcharacter', cmdId: 'cmd-char', seat: 2, characterId: 'horse' }),
      'cmd-char',
    );
  }
  assert.equal(
    client.sendCommand({ v: 2, type: 'setcharacter', cmdId: 'cmd-char', seat: 2, characterId: 'horse' }),
    null,
    'a playerjoined for another seat did not retire the pending setcharacter'
  );

  // `leave` during a live match is acknowledged by seatstatechanged (not playerleft).
  assert.equal(client.sendCommand({ v: 2, type: 'leave', cmdId: 'cmd-leave' }), 'cmd-leave');
  ws.emitMessage({
    v: 2,
    type: 'seatstatechanged',
    seq: 7,
    seat: 0,
    seatType: 'human',
    controller: 'bot',
    humanStatus: 'forfeited',
    botReason: 'forfeited',
    controllerEpoch: 1,
  });
  for (let i = 0; i < 4; i++) {
    assert.equal(client.sendCommand({ v: 2, type: 'leave', cmdId: 'cmd-leave' }), 'cmd-leave');
  }

  client.disconnect();
});


check('test-proto-016 [req-proto-015][req-proto-006]: server pushes a full snapshot after every game-event batch', () => {
  const code = 'SNAP24';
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
  const conns = ['c1'];
  for (let seat = 1; seat < 4; seat += 1) {
    const conn = `c${seat + 1}`;
    conns.push(conn);
    const joined = send(
      conn,
      {
        type: 'hello',
        roomCode: code,
        intent: 'join',
        guestId: `g-${seat}`,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      },
      t0 + seat,
    );
    assert.equal(joined.direct[0].seat, seat);
  }
  for (let seat = 0; seat < 4; seat += 1) {
    send(conns[seat], { type: 'ready', cmdId: `rd-${seat}`, characterId: 'classic' }, t0 + 10 + seat);
  }
  send('c1', { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 0 } }, t0 + 20);

  const assertBatchEndsWithSnapshot = (outcome, label) => {
    assert.ok(outcome.broadcast.length >= 2, `${label}: expected at least one event plus snapshot`);
    const snapMsg = outcome.broadcast[outcome.broadcast.length - 1];
    assert.equal(snapMsg.type, 'snapshot', `${label}: snapshot is the last frame of the batch`);
    const events = outcome.broadcast.slice(0, -1);
    const lastEvent = events[events.length - 1];
    assert.equal(snapMsg.seq, lastEvent.seq, `${label}: snapshot seq matches the last event`);
    assert.equal(snapMsg.snapshot.seq, lastEvent.seq, `${label}: snapshot payload seq matches`);
    assert.deepEqual(
      snapMsg.snapshot.gameState,
      room.buildSnapshotPayload().gameState,
      `${label}: snapshot carries the post-batch authoritative state`,
    );
    assert.deepEqual(
      snapMsg.snapshot.room.seats,
      room.buildSnapshotPayload().room.seats,
      `${label}: snapshot carries the post-batch seats`,
    );
    return snapMsg.snapshot;
  };

  const started = send('c1', { type: 'startmatch', cmdId: 'st-1' }, t0 + 30);
  assert.equal(started.broadcast[0].type, 'matchstarted');
  const startSnap = assertBatchEndsWithSnapshot(started, 'startmatch');
  assert.ok(startSnap.gameState, 'startmatch snapshot includes the initial board');

  // Roll through the four human seats until one roll has a legal move, then move.
  let moved = false;
  let rolled = false;
  for (let i = 0; i < 40 && !moved; i += 1) {
    const before = room.buildSnapshotPayload();
    const seat = before.gameState.currentSeat;
    assert.equal(before.gameState.phase, 'ROLL');
    const rollOutcome = send(
      conns[seat],
      { type: 'roll', cmdId: `roll-${i}`, controllerEpoch: before.controllerEpoch[seat] },
      t0 + 40 + i * 2,
    );
    assert.equal(rollOutcome.direct.length, 0, `roll ${i} accepted`);
    const rollSnap = assertBatchEndsWithSnapshot(rollOutcome, `roll ${i}`);
    assert.ok(rollOutcome.broadcast.some((m) => m.type === 'rolled'), `roll ${i} emits rolled`);
    const rolledMsg = rollOutcome.broadcast.find((m) => m.type === 'rolled');
    assert.equal(typeof rolledMsg.skipped, 'boolean', 'rolled carries skipped for the no-moves sound');
    rolled = true;
    if (!rollSnap.gameState || rollSnap.gameState.phase !== 'MOVE') continue;
    const moves = legalMoves(rollSnap.gameState);
    if (moves.length === 0) continue;
    const move = moves[0];
    const die = move.dieIndices.length === 2 ? 'sum' : move.dieIndices[0] === 0 ? 1 : 2;
    const moveOutcome = send(
      conns[seat],
      {
        type: 'move',
        cmdId: `move-${i}`,
        rollId: rollSnap.activeRollId,
        controllerEpoch: before.controllerEpoch[seat],
        pieceId: move.pieceId,
        die,
      },
      t0 + 41 + i * 2,
    );
    assert.equal(moveOutcome.direct.length, 0, 'move accepted');
    assert.ok(moveOutcome.broadcast.some((m) => m.type === 'moved'), 'move emits moved');
    const movedMsg = moveOutcome.broadcast.find((m) => m.type === 'moved');
    assert.ok(
      ['deploy', 'track', 'home-enter', 'home-move'].includes(movedMsg.kind),
      'moved carries kind so the client can pick hop/deploy/finish sounds',
    );
    assert.equal(typeof movedMsg.finishes, 'boolean', 'moved carries finishes');
    const moveSnap = assertBatchEndsWithSnapshot(moveOutcome, `move ${i}`);
    assert.notDeepEqual(
      moveSnap.gameState,
      rollSnap.gameState,
      'move snapshot reflects the moved piece instead of the pre-move state',
    );
    moved = true;
  }
  assert.ok(rolled, 'host rolled at least once');
  assert.ok(moved, 'one of the 40 rolls produced a legal move and was applied');
});

check('test-proto-017 [req-proto-015]: client applies pushed snapshots and ignores stale snapshots', () => {
  let ws = null;
  const snapshots = [];
  const events = [];
  const client = new ZodiacNetClient({
    wsBaseUrl: 'wss://api.zodiac.example',
    roomCode: 'PUSH24',
    intent: 'create',
    clientVersion: '1.1.0',
    webSocketFactory: (url, proto) => {
      ws = new MockWebSocket(url, proto);
      return ws;
    },
    onSnapshot: (snap) => snapshots.push(snap),
    onEvent: (ev) => events.push(ev),
  });

  client.connect();
  ws.emitOpen();
  ws.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 0, seq: 1, room: {} });
  assert.equal(client.getLastReceivedSeq(), 1);

  const room = { roomCode: 'PUSH24' };
  const makeSnap = (seq, phase) => ({
    seq,
    room,
    gameState: { phase, seq },
    controllerEpoch: { 0: 0, 1: 0, 2: 0, 3: 0 },
    seatHoldDeadlineAt: { 0: null, 1: null, 2: null, 3: null },
    activeRollId: null,
    currentTurnDeadline: null,
    rulesVersion: RULES_VERSION,
  });

  // Batch: rolled event (seq 2) followed by the pushed snapshot (seq 2).
  ws.emitMessage({
    v: 2,
    type: 'rolled',
    seq: 2,
    seat: 0,
    rollId: '1',
    dice: [6],
    rollIndex: 1,
    bonusGranted: false,
  });
  ws.emitMessage({ v: 2, type: 'snapshot', seq: 2, snapshot: makeSnap(2, 'MOVE') });
  assert.equal(events.length, 1);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].gameState.phase, 'MOVE');
  assert.equal(client.getLastReceivedSeq(), 2);
  assert.equal(
    ws.sent.some((m) => m.type === 'requestsnapshot'),
    false,
    'a pushed snapshot is not a seq gap'
  );

  // Stale snapshot (older than the last applied event) must not rewind the client.
  ws.emitMessage({ v: 2, type: 'snapshot', seq: 1, snapshot: makeSnap(1, 'ROLL') });
  assert.equal(snapshots.length, 1, 'stale snapshot ignored');
  assert.equal(client.getLastReceivedSeq(), 2);

  // The next event after the batch snapshot is still continuous.
  ws.emitMessage({
    v: 2,
    type: 'moved',
    seq: 3,
    seat: 0,
    rollId: '1',
    pieceId: 0,
    from: 0,
    to: 6,
    captured: false,
    diceUsed: [6],
    remainingDice: [],
  });
  ws.emitMessage({ v: 2, type: 'snapshot', seq: 3, snapshot: makeSnap(3, 'ROLL') });
  assert.equal(events.length, 2);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1].gameState.phase, 'ROLL');
  assert.equal(client.getLastReceivedSeq(), 3);

  // A batch snapshot at the same seq (already applied events) keeps pending retry state.
  assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat', text: 'hi' }), 'cmd-chat');
  ws.emitMessage({ v: 2, type: 'snapshot', seq: 3, snapshot: makeSnap(3, 'ROLL') });
  for (let i = 0; i < 3; i += 1) {
    assert.equal(client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat', text: 'hi' }), 'cmd-chat');
  }
  assert.equal(
    client.sendCommand({ v: 2, type: 'chat', cmdId: 'cmd-chat', text: 'hi' }),
    null,
    'batch snapshot did not discard the pending command retry budget'
  );

  client.disconnect();
});


check('test-proto-018 [req-proto-015]: lobby state changes push a snapshot so settings and ready flags update', () => {
  const code = 'LBB224';
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);

  send(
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

  const assertSnapshot = (outcome, label) => {
    assert.ok(outcome.broadcast.length >= 2, `${label}: event plus snapshot`);
    const snap = outcome.broadcast[outcome.broadcast.length - 1];
    assert.equal(snap.type, 'snapshot', `${label}: snapshot last`);
    assert.equal(snap.seq, outcome.broadcast[outcome.broadcast.length - 2].seq, `${label}: seq matches`);
    assert.deepEqual(snap.snapshot.room, room.buildSnapshotPayload().room, `${label}: room state current`);
    return snap.snapshot;
  };

  const ready = send('c1', { type: 'ready', cmdId: 'rd-1', characterId: 'classic' }, t0 + 1);
  assert.equal(ready.broadcast[0].type, 'playerjoined');
  const readySnap = assertSnapshot(ready, 'ready');
  assert.equal(readySnap.room.seats[0].ready, true, 'ready snapshot exposes ready flag');

  const settings = send(
    'c1',
    {
      type: 'updatesettings',
      cmdId: 'set-1',
      settings: { diceMode: 'two', turnTimerSeconds: 60, startingSeatMode: 0 },
    },
    t0 + 2,
  );
  assert.equal(settings.broadcast[0].type, 'settingsupdated');
  const settingsSnap = assertSnapshot(settings, 'updatesettings');
  assert.equal(settingsSnap.room.diceMode, 'two');
  assert.equal(settingsSnap.room.turnTimerSeconds, 60);
  assert.equal(settingsSnap.room.startingSeatMode, 0);

  const joined = send(
    'c2',
    {
      type: 'hello',
      roomCode: code,
      intent: 'join',
      guestId: 'g-second',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    },
    t0 + 3,
  );
  assert.equal(joined.direct[0].type, 'welcome');
  const joinSnap = assertSnapshot(joined, 'join');
  assert.equal(joinSnap.room.seats[1].control, 'human');
  assert.equal(joinSnap.room.seats[1].connected, true);

  const setChar = send(
    'c2',
    { type: 'setcharacter', cmdId: 'ch-1', seat: 1, characterId: 'dan' },
    t0 + 31,
  );
  assert.equal(setChar.broadcast[0].type, 'playerjoined');
  const setCharSnap = assertSnapshot(setChar, 'setcharacter');
  assert.equal(setCharSnap.room.seats[1].character, 'dan');

  const claimed = send('c2', { type: 'claimseat', cmdId: 'cs-1', seat: 2 }, t0 + 32);
  assert.equal(claimed.broadcast[0].type, 'playerleft');
  assert.equal(claimed.broadcast[1].type, 'playerjoined');
  const claimedSnap = assertSnapshot(claimed, 'claimseat');
  assert.equal(claimedSnap.room.seats[1].occupantClientId, null, 'old seat released');
  assert.equal(claimedSnap.room.seats[2].occupantClientId, 'g-second', 'player moved to seat 2');
  assert.equal(claimedSnap.room.seats[2].character, 'dan', 'character moved with the player');

  const left = send('c2', { type: 'leave', cmdId: 'lv-1' }, t0 + 33);
  assert.equal(left.broadcast[0].type, 'playerleft');
  const leftSnap = assertSnapshot(left, 'leave');
  assert.equal(leftSnap.room.seats[2].control, 'bot');
  assert.equal(leftSnap.room.seats[2].occupantClientId, null);
});

check('test-proto-019 [req-proto-015][req-proto-006]: seat 1 move command carries pieceId (seat*4+horseId) and is accepted', () => {
  const code = 'SEATBM';
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);
  const conns = ['c1'];
  send(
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
  for (let seat = 1; seat < 4; seat += 1) {
    const conn = `c${seat + 1}`;
    conns.push(conn);
    const joined = send(
      conn,
      {
        type: 'hello',
        roomCode: code,
        intent: 'join',
        guestId: `g-${seat}`,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      },
      t0 + seat,
    );
    assert.equal(joined.direct[0].seat, seat);
  }
  for (let seat = 0; seat < 4; seat += 1) {
    send(conns[seat], { type: 'ready', cmdId: `rd-${seat}`, characterId: 'classic' }, t0 + 10 + seat);
  }
  send('c1', { type: 'updatesettings', cmdId: 'set-1', settings: { startingSeatMode: 1 } }, t0 + 20);
  const started = send('c1', { type: 'startmatch', cmdId: 'st-1' }, t0 + 30);
  assert.equal(started.broadcast[0].type, 'matchstarted');
  assert.equal(started.broadcast[0].firstSeat, 1);

  let seat1Moved = false;
  let sawSeat1Turn = false;
  for (let step = 0; step < 200 && !seat1Moved; step += 1) {
    const snap = room.buildSnapshotPayload();
    const gs = snap.gameState;
    if (!gs) break;
    const seat = gs.currentSeat;
    const epoch = snap.controllerEpoch[seat];
    const at = t0 + 100 + step * 100;
    if (gs.phase === 'ROLL') {
      const out = send(conns[seat], { type: 'roll', cmdId: `roll-${step}`, controllerEpoch: epoch }, at);
      assert.equal(out.direct.length, 0, `roll step ${step} accepted for seat ${seat}`);
      if (seat === 1) sawSeat1Turn = true;
      continue;
    }
    const moves = legalMoves(gs);
    assert.ok(moves.length > 0, `phase MOVE has legal moves at step ${step}`);
    const move = moves[0];
    const msg = buildOnlineMoveMessage({
      move,
      rollId: snap.activeRollId ?? null,
      controllerEpoch: epoch,
      cmdId: `move-${step}`,
    });
    if (seat === 1) {
      assert.equal(msg.pieceId, move.pieceId, 'command carries MoveOption.pieceId');
      assert.ok(msg.pieceId >= 4 && msg.pieceId <= 7, 'seat 1 pieceId is in 4..7');
      assert.notEqual(msg.pieceId, move.horseId, 'pieceId is not the seat-local horseId');
      const out = room.handleRawMessage('c2', JSON.stringify(msg), 'ip2', at);
      assert.equal(out.direct.length, 0, 'seat 1 move accepted (no illegal_move)');
      assert.ok(
        out.broadcast.some((m) => m.type === 'moved' && m.seat === 1 && m.pieceId === move.pieceId),
        'moved event echoes seat 1 pieceId'
      );
      seat1Moved = true;
    } else {
      const out = send(conns[seat], msg, at);
      assert.equal(out.direct.length, 0, `seat ${seat} move accepted`);
    }
  }
  assert.ok(sawSeat1Turn, 'seat 1 got a turn (startingSeatMode=1)');
  assert.ok(seat1Moved, 'seat 1 completed a legal move using pieceId');
});

check('test-proto-020 [req-proto-013]: commands issued offline or before welcome queue and flush once with the same cmdId', () => {
  const sockets = [];
  const client = new ZodiacNetClient({
    wsBaseUrl: 'wss://api.zodiac.example',
    roomCode: 'QFL224',
    intent: 'join',
    clientVersion: '1.1.0',
    resumeToken: 'resume-token-for-test',
    random: () => 0.5,
    webSocketFactory: (url, proto) => {
      const ws = new MockWebSocket(url, proto);
      sockets.push(ws);
      return ws;
    },
  });

  const chat = (cmdId, text) => ({ v: 2, type: 'chat', cmdId, text });

  client.connect();
  const first = sockets[0];
  // Socket not open yet: a command is queued instead of silently dropped.
  assert.equal(client.sendCommand(chat('cmd-pre-open', 'a')), 'cmd-pre-open');
  assert.equal(first.sent.length, 0, 'no frame can leave a closed socket');
  assert.equal(client.sendCommand(chat('cmd-pre-open', 'a')), 'cmd-pre-open');
  assert.equal(first.sent.length, 0, 're-sending a queued command does not duplicate it');

  first.emitOpen();
  assert.equal(first.sent.length, 1);
  assert.equal(first.sent[0].type, 'hello');
  assert.equal(first.sent[0].resumeToken, 'resume-token-for-test');
  assert.equal(first.sent.some((m) => m.type === 'chat'), false, 'no command before welcome');
  // Caller retries while hello is in flight: still queued, no frame, no retry spent.
  assert.equal(client.sendCommand(chat('cmd-pre-open', 'a')), 'cmd-pre-open');
  assert.equal(first.sent.length, 1);

  first.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 1, seq: 1, room: {} });
  assert.equal(first.sent.length, 2);
  assert.deepEqual(first.sent[1], chat('cmd-pre-open', 'a'), 'flushed after welcome with original cmdId');

  // Socket drops: commands issued while reconnecting wait in the queue.
  first.readyState = 3;
  first.onclose?.({ code: 1006 });
  assert.equal(client.getStatus(), 'reconnecting');
  assert.equal(client.sendCommand(chat('cmd-offline-1', 'one')), 'cmd-offline-1');
  assert.equal(client.sendCommand(chat('cmd-offline-2', 'two')), 'cmd-offline-2');
  assert.equal(client.sendCommand(chat('cmd-offline-1', 'one')), 'cmd-offline-1');
  assert.equal(first.sent.length, 2, 'offline commands never touch the dead socket');

  client.retryNow();
  assert.equal(sockets.length, 2);
  const second = sockets[1];
  assert.equal(second.sent.length, 0);
  second.emitOpen();
  assert.equal(second.sent.length, 1);
  assert.equal(second.sent[0].type, 'hello');
  assert.equal(second.sent[0].resumeToken, 'resume-token-for-test');
  assert.equal(second.sent.some((m) => m.type === 'chat'), false, 'still nothing before welcome');

  second.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 1, seq: 5, room: {} });
  assert.deepEqual(
    second.sent.slice(1),
    [
      chat('cmd-pre-open', 'a'),
      chat('cmd-offline-1', 'one'),
      chat('cmd-offline-2', 'two'),
    ],
    'unacked and queued commands flush once each in order, reusing cmdIds'
  );

  // Our own chat events acknowledge them (seat matches); a later reconnect replays none.
  second.emitMessage({ v: 2, type: 'chat', seq: 6, seat: 1, text: 'a', at: 1 });
  second.emitMessage({ v: 2, type: 'chat', seq: 7, seat: 1, text: 'one', at: 2 });
  second.emitMessage({ v: 2, type: 'chat', seq: 8, seat: 1, text: 'two', at: 3 });

  const reconnect = (seq) => {
    const current = sockets[sockets.length - 1];
    current.readyState = 3;
    current.onclose?.({ code: 1006 });
    client.retryNow();
    const next = sockets[sockets.length - 1];
    next.emitOpen();
    next.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 1, seq, room: {} });
    return next;
  };

  const third = reconnect(8);
  assert.equal(third.sent.some((m) => m.type === 'chat'), false, 'acknowledged commands are not replayed');

  // A command whose ack never arrives is replayed by each reconnect flush with the
  // same cmdId; after MAX_CMD_RETRIES replays it is dropped for requestsnapshot.
  assert.equal(
    client.sendCommand({ v: 2, type: 'roll', cmdId: 'cmd-roll', controllerEpoch: 0 }),
    'cmd-roll'
  );
  assert.equal(third.sent[third.sent.length - 1].cmdId, 'cmd-roll');
  for (let i = 1; i <= 3; i += 1) {
    const next = reconnect(8);
    assert.deepEqual(
      next.sent.filter((m) => m.type === 'roll').map((m) => m.cmdId),
      ['cmd-roll'],
      `reconnect ${i} replays the unacked roll once with the same cmdId`
    );
  }
  const exhausted = reconnect(8);
  assert.equal(exhausted.sent.some((m) => m.type === 'roll'), false, 'retry budget is bounded');
  assert.deepEqual(exhausted.sent[exhausted.sent.length - 1], {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 8,
  });

  // Explicit disconnect drops queued commands so a discarded client cannot replay them.
  exhausted.readyState = 3;
  exhausted.onclose?.({ code: 1006 });
  assert.equal(client.sendCommand(chat('cmd-discarded', 'queued')), 'cmd-discarded');
  client.disconnect();
  assert.equal(client.getStatus(), 'disconnected');
  assert.equal(
    client.sendCommand(chat('cmd-discarded', 'queued')),
    null,
    'a deliberately discarded client rejects commands instead of queueing them'
  );
  client.retryNow();
  const afterDiscard = sockets[sockets.length - 1];
  afterDiscard.emitOpen();
  afterDiscard.emitMessage({ v: 2, type: 'welcome', matchId: 'm_1', seat: 1, seq: 8, room: {} });
  assert.equal(afterDiscard.sent.some((m) => m.type === 'chat'), false, 'disconnect dropped queued commands');
  client.disconnect();
});

check('test-proto-021 [DIA-184][req-proto-015]: ready accepts an optional boolean flag so a seat can cancel readiness', () => {
  const base = { v: 2, type: 'ready', cmdId: 'rd', characterId: 'ty' };
  assert.ok(parseClientEnvelope(base), 'legacy ready without flag is valid');
  assert.ok(parseClientEnvelope({ ...base, ready: true }), 'ready:true is valid');
  assert.ok(parseClientEnvelope({ ...base, ready: false }), 'ready:false is valid');
  for (const bad of ['false', 0, 1, null, {}]) {
    assert.equal(
      parseClientEnvelope({ ...base, ready: bad }),
      null,
      `non-boolean ready (${String(bad)}) is rejected`,
    );
  }

  const code = 'RDY284';
  const room = new RoomCore(code);
  const t0 = 1_700_000_000_000;
  const send = (conn, payload, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, ...payload }), 'ip1', at);
  const lastSnapshot = (outcome, label) => {
    const snap = outcome.broadcast[outcome.broadcast.length - 1];
    assert.equal(snap.type, 'snapshot', `${label}: authoritative snapshot pushed`);
    return snap.snapshot;
  };

  send(
    'c1',
    { type: 'hello', roomCode: code, intent: 'create', guestId: 'g-host', clientVersion: '1.2.0', rulesVersion: RULES_VERSION },
    t0,
  );
  send(
    'c2',
    { type: 'hello', roomCode: code, intent: 'join', guestId: 'g-guest', clientVersion: '1.2.0', rulesVersion: RULES_VERSION },
    t0 + 1,
  );

  const r1 = send('c1', { type: 'ready', cmdId: 'rd-1', characterId: 'ty', ready: true }, t0 + 2);
  assert.equal(lastSnapshot(r1, 'ready true').room.seats[0].ready, true);

  const r2 = send('c2', { type: 'ready', cmdId: 'rd-2', characterId: 'dan' }, t0 + 3);
  assert.equal(lastSnapshot(r2, 'implicit ready').room.seats[1].ready, true, 'v2 default still marks ready');

  // Cancelling readiness must not be blocked by another seat holding the same mascot,
  // and must preserve the seat's existing mascot.
  const cancel = send('c2', { type: 'ready', cmdId: 'rd-3', characterId: 'ty', ready: false }, t0 + 4);
  assert.equal(cancel.direct.length, 0, 'unready produces no error even with a taken characterId');
  assert.equal(cancel.broadcast[0].type, 'playerjoined', 'unready is acknowledged by playerjoined');
  const cancelSnap = lastSnapshot(cancel, 'ready false');
  assert.equal(cancelSnap.room.seats[1].ready, false);
  assert.equal(cancelSnap.room.seats[1].character, 'dan', 'unready keeps the existing mascot');

  const blockedStart = send('c1', { type: 'startmatch', cmdId: 'sm-blocked' }, t0 + 5);
  assert.equal(blockedStart.direct[0]?.code, 'illegal_move', 'lobby returned to waiting when a seat cancelled ready');
  assert.equal(blockedStart.broadcast.some((m) => m.type === 'matchstarted'), false);

  const reReady = send('c2', { type: 'ready', cmdId: 'rd-4', characterId: 'dan', ready: true }, t0 + 6);
  assert.equal(lastSnapshot(reReady, 're-ready').room.seats[1].ready, true);

  const started = send('c1', { type: 'startmatch', cmdId: 'sm-ok' }, t0 + 7);
  assert.equal(started.broadcast.some((m) => m.type === 'matchstarted'), true, 're-ready restores the ready lifecycle');
});

console.log(`\nproto.test.mjs: ${passed} passed`);
