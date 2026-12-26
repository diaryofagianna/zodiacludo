import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildRoomWebSocketUrl } from '../src/game/netClient.ts';
import { MAX_CHAT_LENGTH } from '../src/game/protocol.ts';
import { RULES_VERSION } from '../src/game/rules.ts';
import { RoomCore } from '../workers/room/core.ts';
import worker, { RoomDurableObject } from '../workers/room/index.ts';
import * as workerEntry from '../workers/room/index.ts';
import { RateLimitShardDurableObject, checkGlobalRateLimit } from '../workers/room/rateShard.ts';
import {
  E2E_RATE_LIMIT_MULTIPLIER,
  RATE_LIMIT_RULES,
  RateLimiter,
  containsBlockedTerm,
  generateResumeToken,
  hasClientSuppliedDice,
  hashIpForRateLimit,
  hashResumeToken,
  isAllowedOrigin,
  isDevLocalhostOrigin,
  isE2eRateRelaxed,
  isWorkerFlagEnabled,
  isWorkerOriginGatedRoute,
  normalizeForModeration,
  normalizeRoomCode,
  redactForLog,
  sanitizeChatText,
  timingSafeEqualHex,
  urlContainsForbiddenTokenParam,
  validateCspHeader,
} from '../workers/room/security.ts';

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

check('test-sec-001 [req-sec-001][req-cli-002]: production bundle exists and has no hardcoded secret patterns', () => {
  const distDir = path.resolve('dist');
  assert.equal(fs.existsSync(path.join(distDir, 'index.html')), true, 'dist/index.html must exist — build before test:sec');
  const patterns = [
    /sk-[a-zA-Z0-9]{24,}/,
    /gh[pousr]_[A-Za-z0-9]{30,}/,
    /github_pat_[A-Za-z0-9_]{20,}/,
    /AIza[0-9A-Za-z_-]{35}/,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  ];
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

check('test-sec-002 [req-sec-002]: WebSocket origin allowlist enforces exact origin, localhost only when opted in', () => {
  const allow = ['https://diaryofagianna.github.io'];
  assert.equal(isAllowedOrigin('https://diaryofagianna.github.io', allow), true);
  assert.equal(isAllowedOrigin('https://evil.example', allow), false);
  assert.equal(isAllowedOrigin('https://diaryofagianna.github.io.evil.example', allow), false);
  assert.equal(isAllowedOrigin(null, allow, true), false);
  // The dev bypass is opt-in and the default is the production-safe one (P0-1).
  assert.equal(isAllowedOrigin('http://localhost:3000', allow), false);
  assert.equal(isAllowedOrigin('http://127.0.0.1:8787', allow), false);
  assert.equal(isAllowedOrigin('http://localhost:3000', allow, true), true);
  assert.equal(isWorkerFlagEnabled(undefined, false), false, 'missing ALLOW_LOCALHOST_ORIGINS means off');
  assert.equal(isWorkerFlagEnabled('true', false), true);
  assert.equal(isDevLocalhostOrigin('http://localhost:4173'), true);
  assert.equal(isDevLocalhostOrigin('https://localhost:4173'), false);
  assert.equal(isDevLocalhostOrigin('http://localhost.evil.example'), false);

  // Which paths the Worker-level origin gate covers (test-sec-030 proves the behaviour).
  assert.equal(isWorkerOriginGatedRoute('/api/rooms/AB23CD'), true);
  assert.equal(isWorkerOriginGatedRoute('/room/AB23CD'), true);
  assert.equal(isWorkerOriginGatedRoute('/api/matches/m-1/replay'), true);
  assert.equal(isWorkerOriginGatedRoute('/api/leaderboard'), true);
  assert.equal(isWorkerOriginGatedRoute('/health'), false, 'monitors must keep polling');
  assert.equal(isWorkerOriginGatedRoute('/api/auth/config'), false, 'auth routes carry their own checks');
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

check('test-sec-004 [req-prod-003][req-sec-004][req-sec-011]: resume token never appears in URL and is hashed with constant-time compare', () => {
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

  // Báo cáo tin chat tạo hàng đợi kiểm duyệt ở D1 (docs/40, req-sec-006).
  const room = new RoomCore('RPT234');
  const t = 1_700_000_000_000;
  const hello = (conn, intent, guestId, at) =>
    room.handleRawMessage(
      conn,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: 'RPT234',
        intent,
        guestId,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
      `ip-${guestId}`,
      at,
    );
  hello('c0', 'create', 'g0', t);
  hello('c1', 'join', 'g1', t + 1);
  const chatted = room.handleRawMessage(
    'c0',
    JSON.stringify({ v: 2, type: 'chat', cmdId: 'chat-1', text: 'xin chào' }),
    'ip-g0',
    t + 2,
  );
  const chatEvent = chatted.broadcast.find((m) => m.type === 'chat');
  assert.ok(chatEvent, 'chat is broadcast');
  const reported = room.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'report', cmdId: 'rep-1', seq: chatEvent.seq, reason: 'spam' }),
    'ip-g1',
    t + 3,
  );
  assert.equal(reported.direct.length, 0, 'report does not reveal the reporter');
  assert.ok(reported.reportReady, 'report row is handed to the Durable Object for D1');
  assert.equal(reported.reportReady.messageSeq, chatEvent.seq);
  assert.equal(reported.reportReady.messageText, 'xin chào');
  assert.equal(reported.reportReady.category, 'chat');
  assert.match(reported.reportReady.matchId, /^m/);
  const selfReport = room.handleRawMessage(
    'c0',
    JSON.stringify({ v: 2, type: 'report', cmdId: 'rep-2', seq: chatEvent.seq }),
    'ip-g0',
    t + 4,
  );
  assert.equal(selfReport.direct[0].code, 'illegal_move', 'cannot report your own message');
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

  // Xoay guestId không mở bucket mới: guest id do client khai, nên bucket IP
  // luôn được kiểm cùng (docs/40) và đã chạm ngưỡng thì vẫn bị chặn.
  const rotating = new RoomCore('K7M2QX');
  const hello = (conn, guestId, at) =>
    rotating.handleRawMessage(
      conn,
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: 'K7M2QX',
        intent: 'join',
        guestId,
        clientVersion: '1.1.0',
        rulesVersion: RULES_VERSION,
      }),
      'ip-rotating',
      at,
    );
  for (let i = 0; i < 20; i++) {
    assert.equal(hello(`rot-${i}`, `rot-${i}`, t0 + i * 10).direct[0].code, 'room_not_found');
  }
  const rotatedLimited = hello('rot-21', 'rot-fresh', t0 + 250);
  assert.equal(
    rotatedLimited.direct[0].code,
    'rate_limited',
    'fresh guestId on a capped IP is blocked',
  );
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

await check('test-sec-015 [req-sec-005][req-sec-007]: global rate-limit shard enforces create/join per actor across rooms and survives eviction', async () => {
  // Actor keys are hashes of the raw IP: stable across sockets/rooms, never the raw IP.
  const a = hashIpForRateLimit('203.0.113.7');
  assert.equal(a, hashIpForRateLimit(' 203.0.113.7 '));
  assert.notEqual(a, hashIpForRateLimit('203.0.113.8'));
  assert.equal(a.includes('203.0.113.7'), false);
  assert.equal(hashIpForRateLimit(null), 'anon');
  assert.equal(hashIpForRateLimit(''), 'anon');

  // Snapshot round-trip keeps counters and penalty state.
  const limiter = new RateLimiter();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < 5; i++) limiter.check('guest-x', 'create_10m', t0 + i);
  assert.equal(limiter.check('guest-x', 'create_10m', t0 + 10).allowed, false);
  const restored = new RateLimiter();
  restored.restore(JSON.parse(JSON.stringify(limiter.serialize())));
  assert.equal(restored.check('guest-x', 'create_10m', t0 + 20).allowed, false);
  assert.equal(restored.check('guest-y', 'create_10m', t0 + 20).allowed, true);

  // Shard DO: a fresh instance per request simulates eviction between attempts.
  const stores = new Map();
  const callShard = async (actorKey, kind) => {
    const store = stores.get(actorKey) ?? new Map();
    stores.set(actorKey, store);
    const state = {
      storage: {
        get: async (k) => store.get(k),
        put: async (k, v) => {
          store.set(k, v);
        },
      },
      blockConcurrencyWhile: async (fn) => fn(),
    };
    const shard = new RateLimitShardDurableObject(state);
    const res = await shard.fetch(
      new Request('https://rate-shard.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actorKey, kind }),
      }),
    );
    return res.json();
  };

  for (let i = 0; i < 5; i++) {
    const ok = await callShard('g-spammer', 'create');
    assert.equal(ok.allowed, true, `create ${i + 1} allowed`);
  }
  const sixth = await callShard('g-spammer', 'create');
  assert.equal(sixth.allowed, false);
  assert.equal(sixth.rule, 'create_10m');
  assert.ok(sixth.retryAfterSeconds > 0);
  assert.equal((await callShard('g-other', 'create')).allowed, true, 'other actors keep their own bucket');

  for (let i = 0; i < 20; i++) {
    assert.equal((await callShard('g-joiner', 'join')).allowed, true, `join ${i + 1} allowed`);
  }
  const joinDenied = await callShard('g-joiner', 'join');
  assert.equal(joinDenied.allowed, false);
  assert.equal(joinDenied.rule, 'join_10m');

  // Malformed shard input is rejected rather than silently counted.
  const state = {
    storage: { get: async () => undefined, put: async () => {} },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const bad = await new RateLimitShardDurableObject(state).fetch(
    new Request('https://rate-shard.internal/check', { method: 'POST', body: 'not-json' }),
  );
  assert.equal(bad.status, 400);

  // Buckets older than the 24h create_day window are pruned before persisting, so a
  // one-off actor's hashed key/timestamps do not stay in DO storage forever (req-sec-007).
  const pruneStore = new Map();
  const staleAt = t0 - 25 * 60 * 60 * 1000;
  pruneStore.set('rate_shard_v1', {
    buckets: {
      'create_day:ghost-actor': { timestamps: [staleAt], strikes: 0, blockedUntil: 0 },
    },
  });
  const pruneState = {
    storage: {
      get: async (k) => pruneStore.get(k),
      put: async (k, v) => {
        pruneStore.set(k, v);
      },
      delete: async (k) => {
        pruneStore.delete(k);
      },
    },
    blockConcurrencyWhile: async (fn) => fn(),
  };
  const pruned = await new RateLimitShardDurableObject(pruneState).fetch(
    new Request('https://rate-shard.internal/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actorKey: 'fresh-actor', kind: 'create' }),
    }),
  );
  assert.equal((await pruned.json()).allowed, true);
  const saved = pruneStore.get('rate_shard_v1');
  assert.ok(saved && saved.buckets, 'fresh actor bucket is persisted');
  assert.equal(
    Object.keys(saved.buckets).some((key) => key.includes('ghost-actor')),
    false,
    'stale 24h+ bucket was pruned before persisting'
  );
  assert.equal(
    Object.keys(saved.buckets).some((key) => key.includes('fresh-actor')),
    true
  );
});


await check('test-sec-016 [req-sec-011][req-be-004][r-adr-0042]: replay endpoint is fail-closed and participant-gated even if the flag is enabled', async () => {
  const token = 'A'.repeat(43);
  const tokenHash = hashResumeToken(token);
  const matchId = 'm_failclosed';
  const sql = [];
  const db = {
    prepare(query) {
      sql.push(query);
      return {
        bind(...values) {
          return {
            async all() {
              if (query.includes('FROM match_players')) {
                return { results: values[0] === matchId && values[1] === tokenHash ? [{ 1: 1 }] : [] };
              }
              if (query.includes('FROM matches')) return { results: [{ id: matchId, rules_version: '1.0.0', replay_expires_at: null }] };
              if (query.includes('FROM match_events')) return { results: [{ seq: 1, type: 'matchended' }] };
              return { results: [] };
            },
            async run() {
              return {};
            },
          };
        },
      };
    },
    async batch(stmts) {
      return stmts.map(() => ({}));
    },
  };
  const env = { DB: db, PUBLIC_REPLAY_ENABLED: 'true', ALLOWED_ORIGINS: 'https://diaryofagianna.github.io' };
  const url = `https://api.zodiac.example/api/matches/${matchId}/replay`;

  // Flag off: nobody.
  const off = await worker.fetch(new Request(url), { ...env, PUBLIC_REPLAY_ENABLED: 'false' });
  assert.equal(off.status, 403);
  assert.equal((await off.json()).error, 'replay_forbidden');

  // Flag on, but no token / wrong token: nobody (risk-012 / ADR-0042).
  const anonymous = await worker.fetch(new Request(url), env);
  assert.equal(anonymous.status, 403);
  assert.equal((await anonymous.json()).error, 'replay_forbidden');
  const wrong = await worker.fetch(new Request(url, { headers: { authorization: `Bearer ${'B'.repeat(43)}` } }), env);
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).error, 'replay_forbidden');
  const inUrl = await worker.fetch(new Request(`${url}?token=${token}`), env);
  assert.equal(inUrl.status, 403, 'token in URL is never accepted');

  // Flag on + participant token in Authorization header: served, token never in SQL params as raw.
  const ok = await worker.fetch(new Request(url, { headers: { authorization: `Bearer ${token}` } }), env);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.match.id, matchId);
  assert.equal(body.events.length, 1);
  assert.equal(sql.some((q) => q.includes('participant_token_hash')), true);
  assert.equal(sql.join(' ').includes(token), false, 'raw token never reaches D1');
});

await check('test-sec-017 [r-adr-0008]: leaderboard read query matches documented limit 100', async () => {
  const sql = [];
  const db = {
    prepare(query) {
      sql.push(query);
      return {
        bind() {
          return { async all() { return { results: [] }; } };
        },
        async all() {
          return { results: [] };
        },
      };
    },
    async batch(stmts) {
      return stmts.map(() => ({}));
    },
  };
  const url = 'https://api.zodiac.example/api/leaderboard';
  const off = await worker.fetch(new Request(url), { DB: db });
  assert.equal(off.status, 403);
  assert.equal((await off.json()).error, 'leaderboard_disabled');
  const ok = await worker.fetch(new Request(url), { DB: db, LEADERBOARD_ENABLED: 'true' });
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).entries, []);
  assert.equal(sql.some((q) => q.includes('LIMIT 100')), true, 'worker query uses documented limit 100');
});

await check('test-sec-024 [req-sec-002]: CORS preflight from the Pages origin allows auth POST requests', async () => {
  const env = { ALLOWED_ORIGINS: 'https://diaryofagianna.github.io' };
  const preflight = (path, origin) =>
    worker.fetch(
      new Request(`https://api.zodiac.example${path}`, {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      }),
      env,
    );

  // The Pages bundle POSTs JSON to /api/auth/token with credentials; a preflight that
  // does not list POST makes the browser drop sign-in silently (popup closes, no session).
  for (const path of ['/api/auth/token', '/api/auth/link-guest', '/api/auth/ws-ticket']) {
    const res = await preflight(path, 'https://diaryofagianna.github.io');
    assert.equal(res.status, 204, `${path} preflight status`);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://diaryofagianna.github.io');
    const methods = (res.headers.get('access-control-allow-methods') ?? '').split(',').map((m) => m.trim());
    assert.ok(methods.includes('POST'), `${path} preflight must allow POST, got ${methods.join(',')}`);
    assert.ok(methods.includes('OPTIONS'), `${path} preflight must allow OPTIONS`);
    assert.equal(
      res.headers.get('access-control-allow-credentials'),
      'true',
      `${path} preflight must allow credentials (fetch uses credentials: 'include')`,
    );
  }

  const foreign = await preflight('/api/auth/token', 'https://evil.example');
  assert.equal(foreign.status, 403, 'unknown origin preflight is rejected');
  assert.equal(foreign.headers.get('access-control-allow-origin'), null);
});

/** Durable Object state whose storage reads are counted, to prove the origin gate runs first. */
function lookupState(store = new Map()) {
  const reads = [];
  return {
    reads,
    state: {
      storage: {
        get: async (key) => {
          reads.push(key);
          return store.get(key);
        },
        put: async (key, value) => {
          store.set(key, value);
        },
        deleteAll: async () => store.clear(),
        setAlarm: async () => {},
      },
      blockConcurrencyWhile: async (fn) => fn(),
    },
  };
}

await check('test-sec-027 [req-sec-002][req-be-009]: room lookup is origin-gated before any state read and loopback needs the dev flag', async () => {
  const baseEnv = { ALLOWED_ORIGINS: 'https://diaryofagianna.github.io' };
  const lookup = (env, origin) => {
    const { reads, state } = lookupState();
    const room = new RoomDurableObject(state, { ...baseEnv, ...env });
    const request = new Request('https://api.zodiac.example/api/rooms/AB23CD', {
      headers: origin ? { origin } : {},
    });
    return room.fetch(request).then(async (res) => ({ status: res.status, body: await res.json(), reads }));
  };

  const pages = await lookup({}, 'https://diaryofagianna.github.io');
  assert.equal(pages.status, 200);
  assert.equal(pages.body.exists, false);

  // The lookup branch used to answer before the origin check ran (P0-1); now nothing is read.
  for (const origin of [null, 'https://evil.example', 'http://localhost:3000']) {
    const denied = await lookup({}, origin);
    assert.equal(denied.status, 403, `${origin} must be rejected`);
    assert.equal(denied.body.error, 'origin_not_allowed');
    assert.deepEqual(denied.reads, [], 'rejected lookup reads no room state');
  }

  // Same loopback origin, explicitly opted in for a local Worker (dev + online E2E).
  const dev = await lookup({ ALLOW_LOCALHOST_ORIGINS: 'true' }, 'http://localhost:3000');
  assert.equal(dev.status, 200, 'ALLOW_LOCALHOST_ORIGINS=true trusts loopback');
});

await check('test-sec-028 [req-sec-002][req-sec-010][req-be-009]: room lookup is capped per hashed IP without waking the room object', async () => {
  const shardStores = new Map();
  let roomFetches = 0;
  const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const codeFor = (i) => `AB${CODE_ALPHABET[i % 32]}${CODE_ALPHABET[Math.floor(i / 32) % 32]}CD`;
  const env = {
    ALLOWED_ORIGINS: 'https://diaryofagianna.github.io',
    RATE_SHARD: {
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
              delete: async (k) => {
                store.delete(k);
              },
            },
            blockConcurrencyWhile: async (fn) => fn(),
          };
          return new RateLimitShardDurableObject(state).fetch(request);
        },
      }),
    },
    ROOM: {
      idFromName: (name) => ({ toString: () => name }),
      get: () => ({
        fetch: async () => {
          roomFetches += 1;
          return new Response(JSON.stringify({ exists: false }), {
            status: 404,
            headers: { 'content-type': 'application/json' },
          });
        },
      }),
    },
  };
  const probe = (ip, index) =>
    worker.fetch(
      new Request(`https://api.zodiac.example/api/rooms/${codeFor(index)}`, {
        headers: { origin: 'https://diaryofagianna.github.io', 'cf-connecting-ip': ip },
      }),
      env,
    );

  for (let i = 0; i < 60; i++) {
    const res = await probe('203.0.113.7', i);
    assert.equal(res.status, 404, `lookup ${i + 1} stays inside the per-IP budget`);
  }
  assert.equal(roomFetches, 60);

  const blocked = await probe('203.0.113.7', 60);
  assert.equal(blocked.status, 429, 'the 61st lookup from one IP is refused');
  assert.equal((await blocked.json()).error, 'rate_limited');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0, '429 carries Retry-After');
  assert.equal(roomFetches, 60, 'a refused lookup never instantiates the room object');

  // Sweeping fresh codes on the capped address stays capped: the bucket is per IP, not per room.
  const stillBlocked = await probe('203.0.113.7', 61);
  assert.equal(stillBlocked.status, 429, 'a new room code does not reset the budget');

  // The ceiling is per IP, so an unrelated client on another address is unaffected.
  const otherIp = await probe('203.0.113.8', 0);
  assert.equal(otherIp.status, 404, 'a fresh IP keeps its own budget');
});

await check('test-sec-026 [req-sec-002]: auth routes never echo a loopback origin unless the dev flag is on', async () => {
  const baseEnv = { ALLOWED_ORIGINS: 'https://diaryofagianna.github.io' };
  const config = (env, origin) =>
    worker.fetch(new Request('https://api.zodiac.example/api/auth/config', { headers: { origin } }), {
      ...baseEnv,
      ...env,
    });

  const prod = await config({}, 'http://localhost:3000');
  assert.equal(prod.status, 200);
  assert.equal(
    prod.headers.get('access-control-allow-origin'),
    null,
    'production must not grant CORS to an origin the user own machine controls',
  );

  const dev = await config({ ALLOW_LOCALHOST_ORIGINS: 'true' }, 'http://127.0.0.1:3000');
  assert.equal(dev.headers.get('access-control-allow-origin'), 'http://127.0.0.1:3000');

  const pages = await config({}, 'https://diaryofagianna.github.io');
  assert.equal(pages.headers.get('access-control-allow-origin'), 'https://diaryofagianna.github.io');
});

await check('test-sec-029 [req-sec-002]: OAuth redirect + complete postMessage never trust loopback unless the dev flag is on', async () => {
  // P0-1 follow-up: the origin gate was fixed in 1a317d3; this locks the two
  // redirect sinks (`safeRedirect` and `/api/auth/complete`'s postMessage target)
  // so a production Worker cannot hand the one-time exchange code to a loopback page.
  const wranglerToml = fs.readFileSync(path.resolve('wrangler.toml'), 'utf8');
  assert.match(
    wranglerToml,
    /^\s*ALLOW_LOCALHOST_ORIGINS\s*=\s*"false"\s*$/m,
    'production wrangler.toml must keep ALLOW_LOCALHOST_ORIGINS="false"',
  );

  const PAGES = 'https://diaryofagianna.github.io';
  const WORKER_ORIGIN = 'https://api.zodiac.example';
  const pendingInserts = [];
  const stubDb = {
    prepare(sql) {
      return {
        bind(...values) {
          if (/INSERT INTO auth_pending/i.test(sql)) pendingInserts.push(values);
          return {
            run: async () => ({ success: true }),
            all: async () => ({ results: [] }),
          };
        },
      };
    },
  };
  const baseEnv = {
    ALLOWED_ORIGINS: PAGES,
    OIDC_GOOGLE_CLIENT_ID: 'test-google-client-id',
    OIDC_GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    DB: stubDb,
  };
  const start = (env, redirect) => {
    const url = `${WORKER_ORIGIN}/api/auth/start?provider=google&redirect=${encodeURIComponent(redirect)}`;
    return worker.fetch(new Request(url, { headers: { origin: PAGES } }), { ...baseEnv, ...env });
  };
  const complete = (env, to, code = 'exchange_code_0123456789abcdef') =>
    worker.fetch(
      new Request(`${WORKER_ORIGIN}/api/auth/complete?code=${encodeURIComponent(code)}&to=${encodeURIComponent(to)}`, {
        headers: { origin: PAGES },
      }),
      { ...baseEnv, ...env },
    );

  // Production: loopback and foreign redirect targets are rejected before any DB write.
  for (const bad of [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://localhost:3000',
    'http://localhost.evil.example',
    'https://evil.example',
    'https://diaryofagianna.github.io.evil.example',
  ]) {
    const res = await start({}, bad);
    assert.equal(res.status, 400, `redirect ${bad} must be rejected`);
    assert.equal((await res.json()).error, 'invalid_redirect');
  }
  const explicitOff = await start({ ALLOW_LOCALHOST_ORIGINS: 'false' }, 'http://localhost:3000');
  assert.equal(explicitOff.status, 400, 'even an explicit "false" flag stays closed');
  assert.equal(pendingInserts.length, 0, 'rejected redirects never reach auth_pending');

  // Allowed targets: the Pages origin, the Worker's own origin, and (dev only) loopback.
  const pagesStart = await start({}, PAGES);
  assert.equal(pagesStart.status, 302);
  assert.ok(pagesStart.headers.get('location').startsWith('https://accounts.google.com/'));
  assert.equal(pendingInserts.length, 1);
  assert.equal(pendingInserts[0].at(-3), `${PAGES}/`, 'stored redirect_uri is the allowlisted Pages origin');

  const sameOrigin = await start({}, `${WORKER_ORIGIN}/play`);
  assert.equal(sameOrigin.status, 302, 'same-origin redirect stays allowed');

  const devStart = await start({ ALLOW_LOCALHOST_ORIGINS: 'true' }, 'http://localhost:3000');
  assert.equal(devStart.status, 302, 'dev flag opts loopback redirects in');
  assert.equal(pendingInserts.at(-1).at(-3), 'http://localhost:3000/');

  // `/api/auth/complete`: the postMessage target is strict-origin validated.
  const prodLoopback = await complete({}, 'http://localhost:3000');
  assert.equal(prodLoopback.status, 200);
  const prodLoopbackHtml = await prodLoopback.text();
  assert.ok(prodLoopbackHtml.includes('target=""'), 'production loopback target must collapse to empty');
  assert.equal(prodLoopbackHtml.includes('localhost:3000'), false, 'loopback target never reaches the page script');

  const prodPages = await complete({}, `${PAGES}/some/path?x=1`);
  const prodPagesHtml = await prodPages.text();
  assert.ok(prodPagesHtml.includes(`target=${JSON.stringify(PAGES)}`), 'Pages origin is allowed');
  assert.equal(prodPagesHtml.includes('/some/path'), false, 'only the origin survives, not the path');

  for (const bad of ['https://evil.example', 'https://diaryofagianna.github.io.evil.example', 'http://127.0.0.1:8787']) {
    const body = await (await complete({}, bad)).text();
    assert.ok(body.includes('target=""'), `${bad} must not become a postMessage target`);
  }

  const devComplete = await complete({ ALLOW_LOCALHOST_ORIGINS: 'true' }, 'http://localhost:3000/play');
  const devHtml = await devComplete.text();
  assert.ok(devHtml.includes('target="http://localhost:3000"'), 'dev flag opts loopback postMessage in');

  // The exchange code is regex-validated, so a crafted value cannot break out of the script.
  const badCode = await complete({}, PAGES, '");alert(1);//');
  const badCodeHtml = await badCode.text();
  assert.ok(badCodeHtml.includes('code=""'), 'non-matching code collapses to empty');
  assert.equal(badCodeHtml.includes('alert(1)'), false, 'crafted code is not reflected');
});

await check('test-sec-030 [req-sec-002][req-be-009]: the Worker refuses a foreign origin before waking a room object or reading D1', async () => {
  const PAGES = 'https://diaryofagianna.github.io';
  const EVIL = 'https://evil.example';
  let roomWakeups = 0;
  let shardFetches = 0;
  let prepares = 0;
  const env = {
    ALLOWED_ORIGINS: PAGES,
    PUBLIC_REPLAY_ENABLED: 'true',
    LEADERBOARD_ENABLED: 'true',
    DB: {
      prepare() {
        prepares += 1;
        return {
          bind() {
            return { all: async () => ({ results: [] }), run: async () => ({ success: true }) };
          },
        };
      },
    },
    RATE_SHARD: {
      idFromName: (name) => ({ toString: () => name }),
      get: () => ({
        fetch: async () => {
          shardFetches += 1;
          return new Response(JSON.stringify({ allowed: true, retryAfterSeconds: 0 }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      }),
    },
    ROOM: {
      idFromName: (name) => ({ toString: () => name }),
      get: () => ({
        fetch: async () => {
          roomWakeups += 1;
          return new Response(JSON.stringify({ error: 'room_reached' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        },
      }),
    },
  };
  const call = (pathname, origin) =>
    worker.fetch(
      new Request(`https://api.zodiac.example${pathname}`, {
        headers: origin === undefined ? {} : { origin },
      }),
      env,
    );

  // Room lookup, room upgrade, replay and leaderboard all answered from D1 or a Room object
  // for a foreign origin; now the router itself closes them.
  for (const pathname of ['/api/rooms/AB23CD', '/room/AB23CD', '/api/matches/m1/replay', '/api/leaderboard']) {
    const res = await call(pathname, EVIL);
    assert.equal(res.status, 403, `${pathname} must be refused at the edge`);
    assert.equal((await res.json()).error, 'origin_not_allowed');
    assert.equal(res.headers.get('access-control-allow-origin'), null, `${pathname} must not grant CORS`);
  }
  assert.equal(roomWakeups, 0, 'a foreign origin never instantiates a Room object');
  assert.equal(shardFetches, 0, 'a foreign origin never pays for a rate-limit shard either');
  assert.equal(prepares, 0, 'a foreign origin never reaches D1');

  // The gate is route-scoped: /health stays observable and the public auth config still
  // answers every origin (the CORS header is what test-sec-026 locks).
  const health = await call('/health', EVIL);
  assert.equal(health.status, 200, '/health must stay reachable for monitors');
  assert.equal((await call('/api/auth/config', EVIL)).status, 200, 'auth routes keep their own checks');
  assert.equal(roomWakeups, 0);

  // An allowed origin is unaffected. The room response is forwarded verbatim, so the room
  // object owns its CORS header; the Worker-built routes show it directly.
  const allowed = await call('/room/AB23CD', PAGES);
  assert.equal(allowed.status, 200, 'an allowed origin still reaches the room object');
  assert.equal(roomWakeups, 1);

  const board = await call('/api/leaderboard', PAGES);
  assert.equal(board.status, 200, 'an allowed origin still reads the leaderboard');
  assert.equal(board.headers.get('access-control-allow-origin'), PAGES);
  assert.equal(prepares, 1, 'the D1 read runs for an allowed origin');

  // A request with no Origin header (non-browser tooling) is not newly refused by the hoist:
  // it still falls through to the room object, which keeps its own check (test-sec-027).
  await call('/api/rooms/AB23CD', undefined);
  assert.equal(roomWakeups, 2, 'a missing Origin still reaches the room object gate');
  assert.equal(shardFetches, 1, 'the unauthenticated lookup is still rate limited');
});

check('test-sec-033 [req-sec-001][req-sec-003][req-cli-002]: GitHub Pages SPA fallback 404.html is built with base-aware CSP-safe redirect', () => {
  const fallback = path.resolve('public/404.html');
  const script = path.resolve('public/spa-fallback.js');
  const built = path.resolve('dist/404.html');
  assert.equal(fs.existsSync(fallback), true, 'public/404.html exists for GitHub Pages deep links');
  assert.equal(fs.existsSync(script), true, 'public/spa-fallback.js exists');
  const html = fs.readFileSync(fallback, 'utf8');
  assert.match(html, /<base href="\/zodiacludo\/"\s*\/?>/, 'fallback resolves relative assets from the Pages root');
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'), 'fallback carries strict CSP meta');
  assert.ok(!/'unsafe-inline'/.test(html.match(/Content-Security-Policy"\s+content="([^"]+)"/)?.[1] ?? ''), 'fallback CSP does not allow inline scripts');
  assert.equal(fs.existsSync(built), true, 'Vite copies 404.html into dist/');
  assert.equal(fs.readFileSync(built, 'utf8'), html, 'built fallback matches source');
  const js = fs.readFileSync(script, 'utf8');
  assert.ok(js.includes('location.replace') && js.includes('location.search'), 'redirect preserves deep-link query');
});

check('test-sec-036 [req-be-001]: worker entry module exports only handlers and Durable Object classes', () => {
  // workerd treats every value export of the entry module as a handler; a plain
  // constant crashes startup ("Incorrect type for map entry", CI #150/#151).
  // Constants belong in non-entry modules such as workers/room/limits.ts.
  for (const [name, value] of Object.entries(workerEntry)) {
    if (name === 'default') {
      assert.equal(typeof value, 'object', 'default export is an ExportedHandler object');
      assert.equal(typeof value.fetch, 'function', 'default export implements fetch');
      continue;
    }
    assert.equal(
      typeof value,
      'function',
      `entry export "${name}" must be a handler function or DO class, not a plain value`,
    );
  }
});

await check('test-sec-037 [req-sec-005][req-sec-002]: dev-only E2E rate relaxation is gated behind ALLOW_LOCALHOST_ORIGINS and never changes production limits', async () => {
  // Truth table: relaxation needs BOTH flags explicitly on; ALLOW_LOCALHOST_ORIGINS
  // is itself dev-only, so production (flag absent) can never relax.
  assert.equal(isE2eRateRelaxed({}), false);
  assert.equal(isE2eRateRelaxed({ E2E_RATE_LIMIT_RELAXED: 'true' }), false, 'relaxed flag alone is inert');
  assert.equal(isE2eRateRelaxed({ ALLOW_LOCALHOST_ORIGINS: 'true' }), false, 'localhost alone is inert');
  assert.equal(isE2eRateRelaxed({ ALLOW_LOCALHOST_ORIGINS: 'true', E2E_RATE_LIMIT_RELAXED: 'true' }), true);
  assert.equal(isE2eRateRelaxed({ ALLOW_LOCALHOST_ORIGINS: 'true', E2E_RATE_LIMIT_RELAXED: 'false' }), false);
  assert.equal(isE2eRateRelaxed({ ALLOW_LOCALHOST_ORIGINS: 'false', E2E_RATE_LIMIT_RELAXED: 'true' }), false);

  // RateLimiter.check: an override raises the ceiling but never the window.
  const t0 = 1_700_000_000_000;
  const strict = new RateLimiter();
  for (let i = 0; i < RATE_LIMIT_RULES.create_10m.limit; i++) {
    assert.equal(strict.check('a', 'create_10m', t0 + i).allowed, true);
  }
  assert.equal(strict.check('a', 'create_10m', t0 + 10).allowed, false, 'production ceiling unchanged');
  const relaxedLimiter = new RateLimiter();
  const relaxedCeiling = RATE_LIMIT_RULES.create_10m.limit * E2E_RATE_LIMIT_MULTIPLIER;
  for (let i = 0; i < relaxedCeiling; i++) {
    assert.equal(relaxedLimiter.check('a', 'create_10m', t0 + i, relaxedCeiling).allowed, true, `relaxed create ${i + 1}`);
  }
  assert.equal(relaxedLimiter.check('a', 'create_10m', t0 + relaxedCeiling, relaxedCeiling).allowed, false, 'relaxed ceiling still bounded');

  // Shard DO: relaxed=false keeps the production budget; relaxed=true multiplies it.
  const stores = new Map();
  const callShard = async (actorKey, kind, relaxed) => {
    const store = stores.get(actorKey) ?? new Map();
    stores.set(actorKey, store);
    const state = {
      storage: { get: async (k) => store.get(k), put: async (k, v) => store.set(k, v) },
      blockConcurrencyWhile: async (fn) => fn(),
    };
    const res = await new RateLimitShardDurableObject(state).fetch(
      new Request('https://rate-shard.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actorKey, kind, relaxed }),
      }),
    );
    return res.json();
  };
  for (let i = 0; i < RATE_LIMIT_RULES.create_10m.limit; i++) {
    assert.equal((await callShard('prod-actor', 'create', false)).allowed, true);
  }
  assert.equal((await callShard('prod-actor', 'create', false)).allowed, false, 'shard without relaxed enforces 5/10m');
  for (let i = 0; i < relaxedCeiling; i++) {
    assert.equal((await callShard('e2e-actor', 'create', true)).allowed, true, `relaxed shard create ${i + 1}`);
  }
  const denied = await callShard('e2e-actor', 'create', true);
  assert.equal(denied.allowed, false);
  assert.equal(denied.rule, 'create_10m');

  // checkGlobalRateLimit derives `relaxed` from env and forwards it to the shard.
  const bodies = [];
  const namespace = {
    idFromName: (name) => ({ toString: () => name }),
    get: () => ({
      fetch: async (req) => {
        bodies.push(await req.json());
        return new Response(JSON.stringify({ allowed: true, retryAfterSeconds: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    }),
  };
  await checkGlobalRateLimit({ RATE_SHARD: namespace, ALLOW_LOCALHOST_ORIGINS: 'true', E2E_RATE_LIMIT_RELAXED: 'true' }, 'x', 'create');
  assert.equal(bodies.at(-1).relaxed, true);
  await checkGlobalRateLimit({ RATE_SHARD: namespace, E2E_RATE_LIMIT_RELAXED: 'true' }, 'x', 'create');
  assert.equal(bodies.at(-1).relaxed, false, 'no localhost flag → never relaxed');
  await checkGlobalRateLimit({ RATE_SHARD: namespace }, 'x', 'create');
  assert.equal(bodies.at(-1).relaxed, false, 'production env → never relaxed');
});

check('test-sec-039 [DIA-188][req-sec-005][req-sec-006]: chat and reaction limits check both IP and guestId, so a second guest on a capped IP is refused', () => {
  const t = 1_700_000_000_000;
  const makeRoom = (code, sharedIp, guestIp = sharedIp) => {
    const room = new RoomCore(code);
    const hello = (conn, intent, guestId, ip, at) =>
      room.handleRawMessage(
        conn,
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
    hello('c0', 'create', 'g0', sharedIp, t);
    hello('c1', 'join', 'g1', guestIp, t + 1);
    return room;
  };
  const chat = (room, conn, cmdId, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, type: 'chat', cmdId, text: 'hello' }), 'ip-shared', at);
  const reaction = (room, conn, cmdId, at) =>
    room.handleRawMessage(conn, JSON.stringify({ v: 2, type: 'reaction', cmdId, emoji: '👍' }), 'ip-shared', at);

  // chat_10s = 5/10s: seat 0 (guest g0) fills the shared IP bucket.
  const chatRoom = makeRoom('CHT288', 'ip-shared');
  for (let i = 0; i < RATE_LIMIT_RULES.chat_10s.limit; i++) {
    assert.equal(chat(chatRoom, 'c0', `chat-${i}`, t + 2 + i).broadcast[0]?.type, 'chat', `chat ${i + 1} allowed`);
  }
  // A different guestId on the same IP previously opened a fresh guestId bucket and
  // bypassed the IP cap; checkActorRate checks the IP bucket first.
  const chatBypass = chatRoom.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'chat', cmdId: 'chat-rotated', text: 'hello' }),
    'ip-shared',
    t + 8,
  );
  assert.equal(chatBypass.direct[0]?.code, 'rate_limited', 'fresh guestId on a capped IP is blocked');
  assert.ok(chatBypass.direct[0].retryAfter > 0, 'rate_limited carries retryAfter');

  // reaction_10s = 10/10s: same dual-key rule.
  const reactionRoom = makeRoom('RCT288', 'ip-shared');
  for (let i = 0; i < RATE_LIMIT_RULES.reaction_10s.limit; i++) {
    assert.equal(reaction(reactionRoom, 'c0', `react-${i}`, t + 2 + i).broadcast[0]?.type, 'reaction', `reaction ${i + 1} allowed`);
  }
  const reactionBypass = reaction(reactionRoom, 'c1', 'react-rotated', t + 13);
  assert.equal(reactionBypass.direct[0]?.code, 'rate_limited', 'reaction fresh guestId on a capped IP is blocked');

  // A client on another IP is unaffected by the shared-IP cap.
  const otherIpRoom = makeRoom('NTH288', 'ip-shared', 'ip-other');
  for (let i = 0; i < RATE_LIMIT_RULES.chat_10s.limit; i++) {
    assert.equal(chat(otherIpRoom, 'c0', `ochat-${i}`, t + 2 + i).broadcast[0]?.type, 'chat');
  }
  const otherIp = otherIpRoom.handleRawMessage(
    'c1',
    JSON.stringify({ v: 2, type: 'chat', cmdId: 'ochat-other', text: 'hello' }),
    'ip-other',
    t + 8,
  );
  assert.equal(otherIp.broadcast[0]?.type, 'chat', 'an unrelated IP keeps its own budget');
});

check('test-sec-040 [DIA-188][req-sec-004][req-sec-006]: expanded blocklist catches separator, diacritic, leet and homoglyph evasion without false positives', () => {
  const blocked = [
    'địt mẹ', 'ĐỊT MẸ', 'dịt mé', 'dit me', 'd.i.t m.e', 'd-i-t m-e',
    'd ị t  m ẹ', 'd1t m3', 'f u c k', 'f*u*c*k', 'F.U.C.K',
    'dm', 'd.m', 'd m', 'd*m', 'vl', 'v.l', 'v l', 'v1',
    'vãi lồn', 'vãi loz', 'сука', 'с у к а', 'cука', 'блять', 'б л я т ь',
  ];
  for (const text of blocked) {
    assert.equal(containsBlockedTerm(text), true, `must block: ${text}`);
    assert.equal(sanitizeChatText(text).reason, 'blocked_term', `sanitize must reject: ${text}`);
  }
  const allowed = [
    'Xin chào!', 'Chúc mừng bạn thắng ván này', 'admin', 'dim light',
    'Huy và Huỳnh cùng chơi', 'Tôi tên là Dmytro', 'video call', 'điểm số rất cao',
  ];
  for (const text of allowed) {
    assert.equal(containsBlockedTerm(text), false, `false positive: ${text}`);
    assert.equal(sanitizeChatText(text).ok, true, `sanitize must accept: ${text}`);
  }
  assert.equal(normalizeForModeration('ĐỊT MẸ'), 'dit me');
});

check('test-sec-041 [DIA-188][req-sec-006]: operator runbook for reports_open and 7-day report handling exists in docs/40 and docs/41', () => {
  const docs40 = fs.readFileSync(path.resolve('docs/40-security-fair-play-privacy.md'), 'utf8');
  const docs41 = fs.readFileSync(path.resolve('docs/41-operations-delivery.md'), 'utf8');
  assert.ok(docs41.includes('<a id="runbook-p2-bao-cao"></a>'), 'docs/41 keeps the p2 report runbook anchor');
  assert.match(docs41, /SELECT count\(\*\) AS reports_open FROM reports WHERE status = 'open'/);
  assert.match(docs41, /created_at < .*7/);
  assert.match(docs41, /UPDATE reports SET status = '(actioned|dismissed)'/);
  assert.match(docs40, /7 ngày/);
  assert.match(docs40, /report_1m/);
});

console.log(`\nsec.test.mjs: ${passed} passed`);
