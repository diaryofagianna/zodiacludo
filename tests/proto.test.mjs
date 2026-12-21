import assert from 'node:assert/strict';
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

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

check('protocol constants match docs/30 v2 contract', () => {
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

check('test-proto-001: envelopes accept v2 with extra fields and reject invalid shapes', () => {
  const hello = parseClientEnvelope({
    v: 2,
    type: 'hello',
    roomCode: 'K7M2QX',
    intent: 'create',
    clientVersion: '1.1.0',
    rulesVersion: '1.0.0',
    extraUnknownField: { ignored: true },
  });
  assert.ok(hello);
  assert.equal(hello.type, 'hello');

  assert.equal(parseClientEnvelope(null), null);
  assert.equal(parseClientEnvelope('hello'), null);
  assert.equal(parseClientEnvelope([]), null);
  assert.equal(parseClientEnvelope({ v: 1, type: 'ping', t: 1 }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'unknown_cmd' }), null);

  const pong = parseServerEnvelope({
    v: 2,
    type: 'pong',
    t: 123,
    serverTime: 456,
    futureField: 'ok',
  });
  assert.ok(pong);
  assert.equal(pong.type, 'pong');

  assert.equal(parseServerEnvelope(null), null);
  assert.equal(parseServerEnvelope([]), null);
  assert.equal(parseServerEnvelope({ v: 1, type: 'pong', t: 1, serverTime: 2 }), null);
  assert.equal(parseServerEnvelope({ v: 2, type: 'unknown_evt' }), null);
});

check('test-proto-002: hello and welcome enforce required handshake fields', () => {
  assert.ok(
    parseClientEnvelope({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'join',
      resumeToken: 'secret-token-in-payload',
      clientVersion: '1.1.0',
      rulesVersion: '1.0.0',
    }),
  );
  assert.equal(
    parseClientEnvelope({
      v: 2,
      type: 'hello',
      roomCode: '',
      intent: 'join',
      clientVersion: '1.1.0',
      rulesVersion: '1.0.0',
    }),
    null,
  );
  assert.equal(
    parseClientEnvelope({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'spectate',
      clientVersion: '1.1.0',
      rulesVersion: '1.0.0',
    }),
    null,
  );
  assert.equal(
    parseClientEnvelope({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'create',
      clientVersion: '',
      rulesVersion: '1.0.0',
    }),
    null,
  );
  assert.equal(
    parseClientEnvelope({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'create',
      clientVersion: '1.1.0',
      rulesVersion: '   ',
    }),
    null,
  );

  assert.ok(
    parseServerEnvelope({
      v: 2,
      type: 'welcome',
      matchId: 'match-01',
      seat: 0,
      seq: 1,
      room: {},
    }),
  );
  assert.equal(
    parseServerEnvelope({
      v: 2,
      type: 'welcome',
      matchId: '',
      seat: 0,
      seq: 1,
    }),
    null,
  );
  assert.equal(
    parseServerEnvelope({
      v: 2,
      type: 'welcome',
      matchId: 'match-01',
      seat: 0,
      seq: -1,
    }),
    null,
  );
  assert.equal(
    parseServerEnvelope({
      v: 2,
      type: 'welcome',
      matchId: 'match-01',
      seat: 0,
      seq: 1.5,
    }),
    null,
  );
});

check('test-proto-007: seq continuity check and requestsnapshot helper', () => {
  assert.equal(isNextExpectedSeq(0, 1), true);
  assert.equal(isNextExpectedSeq(5, 6), true);
  assert.equal(isNextExpectedSeq(5, 5), false); // duplicate
  assert.equal(isNextExpectedSeq(5, 4), false); // out of order
  assert.equal(isNextExpectedSeq(5, 7), false); // gap
  assert.equal(isNextExpectedSeq(-1, 0), false);
  assert.equal(isNextExpectedSeq(1.2, 2.2), false);

  assert.deepEqual(createRequestSnapshotMessage(5), {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 5,
  });
  assert.deepEqual(createRequestSnapshotMessage(-3), {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 0,
  });
  assert.deepEqual(createRequestSnapshotMessage(7.9), {
    v: 2,
    type: 'requestsnapshot',
    fromSeq: 7,
  });
});

check('test-proto-010: error codes are prefix-free and validated on error envelopes', () => {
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
  assert.equal(parseServerEnvelope({ v: 2, type: 'error', code: 'room_full', message: 42 }), null);
});

check('test-proto-012: mutating commands require cmdId and enforce field bounds', () => {
  const validCommands = [
    { v: 2, type: 'roll', cmdId: 'c1', controllerEpoch: 0 },
    { v: 2, type: 'take_control', cmdId: 'c2', controllerEpoch: 1 },
    { v: 2, type: 'move', cmdId: 'c3', rollId: 'r1', controllerEpoch: 1, pieceId: 2, die: 1 },
    { v: 2, type: 'move', cmdId: 'c4', rollId: 'r1', controllerEpoch: 1, pieceId: 0, die: 2 },
    { v: 2, type: 'move', cmdId: 'c5', rollId: 'r1', controllerEpoch: 1, pieceId: 3, die: 'sum' },
    { v: 2, type: 'ready', cmdId: 'c6', characterId: 'classic' },
    { v: 2, type: 'startmatch', cmdId: 'c7' },
    { v: 2, type: 'updatesettings', cmdId: 'c8', settings: { turnTimerSeconds: 30 } },
    { v: 2, type: 'leave', cmdId: 'c9' },
    { v: 2, type: 'chat', cmdId: 'c10', text: 'a'.repeat(MAX_CHAT_LENGTH) },
    { v: 2, type: 'reaction', cmdId: 'c11', emoji: '🎉' },
    { v: 2, type: 'report', cmdId: 'c12', seq: 4, reason: 'spam' },
    { v: 2, type: 'requestsnapshot', fromSeq: 0 },
    { v: 2, type: 'ping', t: Date.now() },
  ];
  for (const msg of validCommands) {
    assert.ok(parseClientEnvelope(msg), `expected valid: ${msg.type}`);
  }

  // Missing or empty cmdId rejected for all mutating commands
  assert.equal(parseClientEnvelope({ v: 2, type: 'roll', controllerEpoch: 0 }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'take_control', cmdId: '', controllerEpoch: 0 }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'ready', cmdId: ' ', characterId: 'classic' }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'startmatch' }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'leave' }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'updatesettings', cmdId: 'c', settings: [] }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'reaction', cmdId: 'c', emoji: '' }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'report', cmdId: 'c', seq: -1 }), null);

  // Move validation
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'move', cmdId: 'c', rollId: 'r1', controllerEpoch: 0, pieceId: 0, die: 3 }),
    null,
  );
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'move', cmdId: 'c', rollId: 'r1', controllerEpoch: -1, pieceId: 0, die: 1 }),
    null,
  );
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'move', cmdId: 'c', rollId: '', controllerEpoch: 0, pieceId: 0, die: 1 }),
    null,
  );

  // Chat bounds (non-empty and <= 120 chars)
  assert.equal(parseClientEnvelope({ v: 2, type: 'chat', cmdId: 'c', text: '   ' }), null);
  assert.equal(
    parseClientEnvelope({ v: 2, type: 'chat', cmdId: 'c', text: 'a'.repeat(MAX_CHAT_LENGTH + 1) }),
    null,
  );

  // ping / requestsnapshot bounds
  assert.equal(parseClientEnvelope({ v: 2, type: 'ping', t: Number.NaN }), null);
  assert.equal(parseClientEnvelope({ v: 2, type: 'requestsnapshot', fromSeq: -1 }), null);
});

console.log(`\nproto.test.mjs: ${passed} passed`);
