import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildRoomWebSocketUrl } from '../src/game/netClient.ts';
import { MAX_CHAT_LENGTH } from '../src/game/protocol.ts';
import { RULES_VERSION } from '../src/game/rules.ts';
import { RoomCore } from '../workers/room/core.ts';
import {
  RateLimiter,
  generateResumeToken,
  hasClientSuppliedDice,
  hashResumeToken,
  isAllowedOrigin,
  isWorkerFlagEnabled,
  normalizeRoomCode,
  redactForLog,
  sanitizeChatText,
  timingSafeEqualHex,
  urlContainsForbiddenTokenParam,
  validateCspHeader,
} from '../workers/room/security.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

check('test-sec-001 [req-sec-001][req-cli-002]: production bundle has no obvious hardcoded secret patterns when dist exists', () => {
  const distDir = path.resolve('dist');
  if (!fs.existsSync(distDir)) return;
  const patterns = [/sk-[a-zA-Z0-9]{24,}/, /ghp_[a-zA-Z0-9]{30,}/, /AIza[0-9A-Za-z_-]{35}/];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs|html|css)$/i.test(entry.name)) {
        const content = fs.readFileSync(full, 'utf8');
        for (const re of patterns) {
          assert.equal(re.test(content), false, `secret-like token matched ${re} in ${full}`);
        }
      }
    }
  };
  walk(distDir);
});

check('test-sec-002 [req-sec-002]: WebSocket origin allowlist enforces exact origin + dev localhost', () => {
  const allow = ['https://diaryofagianna.github.io'];
  assert.equal(isAllowedOrigin('https://diaryofagianna.github.io', allow, false), true);
  assert.equal(isAllowedOrigin('https://evil.example', allow, false), false);
  assert.equal(isAllowedOrigin('https://diaryofagianna.github.io.evil.example', allow, false), false);
  assert.equal(isAllowedOrigin(null, allow, true), false);
  assert.equal(isAllowedOrigin('http://localhost:3000', allow, true), true);
  assert.equal(isAllowedOrigin('http://localhost:3000', allow, false), false);
});

check('test-sec-003 [req-sec-003]: CSP validator rejects unsafe-eval and unsafe-inline script-src', () => {
  assert.equal(
    validateCspHeader("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';").valid,
    true,
  );
  assert.equal(
    validateCspHeader("default-src 'self'; script-src 'self' 'unsafe-eval';").valid,
    false,
  );
  assert.equal(
    validateCspHeader("default-src 'self'; script-src 'self' 'unsafe-inline';").valid,
    false,
  );
});

check('test-sec-004 [req-sec-004][req-sec-011]: resume token never appears in URL and is hashed with constant-time compare', () => {
  const token = generateResumeToken();
  assert.ok(token.length >= 43);
  const hash = hashResumeToken(token);
  assert.equal(timingSafeEqualHex(hash, hashResumeToken(token)), true);
  assert.equal(timingSafeEqualHex(hash, hashResumeToken('wrong-token')), false);

  const wsUrl = buildRoomWebSocketUrl('wss://worker.example', 'k7m2qx');
  assert.equal(urlContainsForbiddenTokenParam(wsUrl), false);
  assert.equal(urlContainsForbiddenTokenParam('wss://worker.example/room/K7M2QX?token=abc'), true);
  assert.equal(urlContainsForbiddenTokenParam('wss://worker.example/room/K7M2QX?resumeToken=abc'), true);
});

check('test-sec-005 / 006 [req-sec-005][req-sec-006][req-proto-010]: chat sanitization blocks HTML, links, blocked words, and enforces 5/10s rate limit', () => {
  assert.deepEqual(sanitizeChatText('Xin chào!'), { ok: true, value: 'Xin chào!' });
  assert.equal(sanitizeChatText('<script>alert(1)</script>').ok, false);
  assert.equal(sanitizeChatText('check https://spam.example').ok, false);
  assert.equal(sanitizeChatText('địt mẹ').ok, false);
  assert.equal(sanitizeChatText('a'.repeat(MAX_CHAT_LENGTH + 1)).ok, false);

  const limiter = new RateLimiter();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check('guest-1', 'chat_10s', t0 + i * 100).allowed, true);
  }
  const blocked = limiter.check('guest-1', 'chat_10s', t0 + 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  // After 10s window expires, allowed again
  assert.equal(limiter.check('guest-1', 'chat_10s', t0 + 10_500).allowed, true);
});

check('test-sec-009 [req-sec-007][req-sec-009]: log redactor strips tokens, seed, email, raw IP, and chat text', () => {
  const safe = redactForLog({
    traceId: 't1',
    matchId: 'm1',
    resumeToken: 'secret',
    accessToken: 'jwt',
    seed: 'deadbeef',
    email: 'a@b.com',
    ip: '1.2.3.4',
    text: 'private chat',
    nested: { token: 'nested-secret', ok: true },
  });
  assert.equal(safe.traceId, 't1');
  assert.equal(safe.resumeToken, '[REDACTED]');
  assert.equal(safe.accessToken, '[REDACTED]');
  assert.equal(safe.seed, '[REDACTED]');
  assert.equal(safe.email, '[REDACTED]');
  assert.equal(safe.ip, '[REDACTED]');
  assert.equal(safe.text, '[REDACTED]');
  assert.equal(safe.nested.token, '[REDACTED]');
  assert.equal(safe.nested.ok, true);
});

check('test-sec-010 [req-sec-010]: room-code probing is rate limited and creates zero durable state', () => {
  assert.equal(normalizeRoomCode('k7m2qx'), 'K7M2QX');
  assert.equal(normalizeRoomCode('0O1I23'), null);

  const room = new RoomCore('K7M2QX');
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 20; i++) {
    const res = room.handleRawMessage(
      `probe-${i}`,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: 'K7M2QX',
        intent: 'join',
        guestId: 'prober',
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
      'ip-prober',
      t0 + i * 10,
    );
    assert.equal(res.mutated, false);
    assert.equal(res.direct[0].code, 'room_not_found');
  }
  const limited = room.handleRawMessage(
    'probe-21',
    JSON.stringify({
      v: 2,
      type: 'hello',
      roomCode: 'K7M2QX',
      intent: 'join',
      guestId: 'prober',
      clientVersion: '1.1.0',
      rulesVersion: RULES_VERSION,
    }),
    'ip-prober',
    t0 + 250,
  );
  assert.equal(limited.direct[0].code, 'rate_limited');
  assert.equal(room.hasPersistedData(), false);
});

check('test-sec-011 [req-sec-012]: client-supplied dice values and seeds are rejected', () => {
  assert.equal(hasClientSuppliedDice({ v: 2, type: 'roll', dice: [6] }), true);
  assert.equal(hasClientSuppliedDice({ v: 2, type: 'roll', seed: 'abc' }), true);
  assert.equal(hasClientSuppliedDice({ v: 2, type: 'roll', cmdId: 'c1', controllerEpoch: 0 }), false);

  const room = new RoomCore('K7M2QX');
  const res = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'roll', cmdId: 'c1', controllerEpoch: 0, dice: [6] }),
    'ip1',
    1_700_000_000_000,
  );
  assert.equal(res.mutated, false);
  assert.equal(res.direct[0].code, 'illegal_move');
});

check('test-sec-012 [req-ops-005]: online kill switch is a default-on Worker var, never KV', () => {
  assert.equal(isWorkerFlagEnabled(undefined), true);
  assert.equal(isWorkerFlagEnabled(''), true);
  assert.equal(isWorkerFlagEnabled('true'), true);
  assert.equal(isWorkerFlagEnabled('TRUE'), true);
  assert.equal(isWorkerFlagEnabled('1'), true);
  assert.equal(isWorkerFlagEnabled('false'), false);
  assert.equal(isWorkerFlagEnabled('OFF'), false);
  assert.equal(isWorkerFlagEnabled(' 0 '), false);
  assert.equal(isWorkerFlagEnabled(undefined, false), false);
});

check('test-sec-013 [req-sec-005]: chat kill switch rejects chat without changing the v2 error contract', () => {
  const now = 1_700_000_000_000;
  const hello = JSON.stringify({
    v: 2,
    type: 'hello',
    roomCode: 'K7M2QX',
    intent: 'create',
    guestId: 'chat-drill-guest',
    clientVersion: '1.1.0',
    rulesVersion: RULES_VERSION,
    displayName: 'ChatDrill',
  });
  const chatFrame = JSON.stringify({ v: 2, type: 'chat', cmdId: 'chat-drill-1', text: 'xin chao' });

  const disabled = new RoomCore('K7M2QX', null, { chatEnabled: false });
  const handshake = disabled.handleRawMessage('c1', hello, 'ip1', now);
  assert.equal(handshake.direct[0].type, 'welcome');
  const blocked = disabled.handleRawMessage('c1', chatFrame, 'ip1', now);
  assert.equal(blocked.mutated, false);
  assert.equal(blocked.direct[0].code, 'unsupported_type');
  assert.match(blocked.direct[0].message, /Chat is temporarily disabled/);

  // Default-on: an absent flag must not silently mute chat.
  const defaultRoom = new RoomCore('K7M2QX');
  defaultRoom.handleRawMessage('c1', hello, 'ip1', now);
  const allowed = defaultRoom.handleRawMessage('c1', chatFrame, 'ip1', now);
  assert.notEqual(allowed.direct[0]?.message, 'Chat is temporarily disabled');
});

check('test-sec-014 [r-adr-0008]: leaderboard flag is default-off and only an explicit true enables the v1.2 read model', () => {
  assert.equal(isWorkerFlagEnabled(undefined, false), false);
  assert.equal(isWorkerFlagEnabled('', false), false);
  assert.equal(isWorkerFlagEnabled('false', false), false);
  assert.equal(isWorkerFlagEnabled('true', false), true);
});

console.log(`\nsec.test.mjs: ${passed} passed`);
