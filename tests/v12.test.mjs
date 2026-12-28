/**
 * v1.2 gates: account/OIDC + guest linking, refresh rotation & reuse detection,
 * signing-key rotation, account deletion/purge, leaderboard scoring pipeline,
 * anti-farming, and online replay reconstruction (test-e2e-013).
 *
 * Uses a real in-memory SQLite D1 adapter loaded from migrations 0001..0003 so
 * every SQL statement is checked against the actual schema.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  consumeWsTicket,
  ensureActiveSigningKey,
  generateSigningKeyPair,
  handleAuthRequest,
  parseJwksCacheTtlMs,
  verifyOidcIdToken,
  mergeGuestProfile,
  purgeDeletedAccounts,
  REFRESH_TOKEN_TTL_MS,
  RETIRING_KEY_GRACE_MS,
  tokenHash,
} from '../workers/room/auth.ts';
import { RoomCore } from '../workers/room/core.ts';
import { isRankedEligible } from '../workers/room/coreTypes.ts';
import { authClient } from '../src/game/authClient.ts';
import { flushArchiveToD1, isoWeekKey, passesAntiFarmingGate } from '../workers/room/db.ts';
import worker, { RateLimitShardDurableObject } from '../workers/room/index.ts';
import { LEADERBOARD_CACHE_EDGE_S, REPLAY_EVENT_LIMIT } from '../workers/room/limits.ts';
import { generateResumeToken, hashResumeToken } from '../workers/room/security.ts';
import { buildOnlineReplay } from '../src/game/onlineReplay.ts';
import { legalMoves, RULES_VERSION } from '../src/game/rules.ts';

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

function sqlParams(values) {
  return values.map((v) => (v === undefined ? null : v));
}

/** D1-compatible adapter over node:sqlite with the real migration files. */
export function createMemoryD1() {
  const sqlite = new DatabaseSync(':memory:');
  const dir = path.resolve('workers/migrations');
  for (const file of fs.readdirSync(dir).sort()) {
    if (file.endsWith('.sql')) sqlite.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  const db = {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      const makeBound = (values) => ({
        async all() {
          return { results: stmt.all(...sqlParams(values)).map((row) => ({ ...row })) };
        },
        async run() {
          return stmt.run(...sqlParams(values));
        },
      });
      return {
        bind(...values) {
          return makeBound(values);
        },
        async all() {
          return { results: stmt.all().map((row) => ({ ...row })) };
        },
        async run() {
          return stmt.run();
        },
      };
    },
    async batch(statements) {
      const out = [];
      for (const s of statements) {
        out.push(typeof s.run === 'function' ? await s.run() : {});
      }
      return out;
    },
  };
  return db;
}

async function makeAuthEnv(db, extra = {}) {
  const k1 = await generateSigningKeyPair('k1');
  const k2 = await generateSigningKeyPair('k2');
  return {
    DB: db,
    ALLOWED_ORIGINS: 'https://diaryofagianna.github.io',
    AUTH_SIGNING_KEYS: JSON.stringify({ k1: k1.privateJwk, k2: k2.privateJwk }),
    AUTH_SIGNING_KEY_ID: 'k1',
    OIDC_GOOGLE_CLIENT_ID: 'google-client-id',
    OIDC_GOOGLE_CLIENT_SECRET: 'google-client-secret',
    ...extra,
  };
}

/** Mock OIDC provider: issues a signed RS256 ID token with the requested claims. */
async function makeOidcFetch({ sub = 'oidc-sub-1', name = 'Alice', nonce = '' } = {}) {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const jwk = await crypto.subtle.exportKey('jwk', publicKey);
  const b64u = (bytes) => {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  };
  const enc = (obj) => b64u(new TextEncoder().encode(JSON.stringify(obj)));
  const header = enc({ alg: 'RS256', kid: 'mock-oidc', typ: 'JWT' });
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'google-client-id',
    sub,
    name,
    nonce,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600,
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('/token')) {
      const payload = enc({ ...claims, nonce: claims.nonce });
      const sig = await crypto.subtle.sign(
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        privateKey,
        new TextEncoder().encode(`${header}.${payload}`),
      );
      const idToken = `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
      return new Response(JSON.stringify({ id_token: idToken, access_token: 'mock-oidc-access' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (u.includes('/certs')) {
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'mock-oidc', alg: 'RS256', use: 'sig' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error(`unexpected OIDC URL: ${u}`);
  };
  return { claims, fetchImpl };
}

/** Execute a full OIDC authorization-code + PKCE login and return the access token + refresh cookie. */
async function loginFlow(env, { guestId = '11111111-1111-4111-8111-111111111111', sub = 'oidc-sub-1', name = 'Alice' } = {}) {
  const { claims, fetchImpl } = await makeOidcFetch({ sub, name });
  const envWithFetch = { ...env, OIDC_FETCH: fetchImpl };
  const origin = 'https://diaryofagianna.github.io';
  const guestParam = guestId ? `&guestId=${guestId}` : '';
  const startUrl = `https://api.example/api/auth/start?provider=google${guestParam}&redirect=${encodeURIComponent(origin)}`;
  const startRes = await handleAuthRequest(
    new Request(startUrl, {
      headers: { origin },
    }),
    new URL(startUrl),
    envWithFetch,
  );
  assert.equal(startRes.status, 302);
  const authUrl = new URL(startRes.headers.get('location'));
  const state = authUrl.searchParams.get('state');
  assert.ok(state);
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authUrl.searchParams.get('code_challenge'));
  claims.nonce = authUrl.searchParams.get('nonce');

  const callbackUrl = `https://api.example/api/auth/callback?code=mock-auth-code&state=${state}`;
  const callbackRes = await handleAuthRequest(new Request(callbackUrl), new URL(callbackUrl), envWithFetch);
  if (callbackRes.status !== 302) assert.fail(`callback failed: ${await callbackRes.text()}`);
  const completeUrl = new URL(callbackRes.headers.get('location'));
  const exchangeCode = completeUrl.searchParams.get('code');
  assert.ok(exchangeCode);
  assert.equal(completeUrl.pathname, '/api/auth/complete');

  const tokenUrl = `https://api.example/api/auth/token`;
  const tokenRes = await handleAuthRequest(
    new Request(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ grant_type: 'authorization_code', code: exchangeCode }),
    }),
    new URL(tokenUrl),
    envWithFetch,
  );
  if (tokenRes.status !== 200) assert.fail(`token exchange failed: ${await tokenRes.text()}`);
  const body = await tokenRes.json();
  const cookie = tokenRes.headers.get('set-cookie');
  // Cross-site Pages -> Worker fetch: the browser only stores SameSite=None cookies,
  // otherwise the session never survives the 15-minute access token (docs/40).
  assert.ok(cookie && cookie.includes('HttpOnly') && cookie.includes('SameSite=None') && cookie.includes('Secure'));
  return { ...body, cookie, envWithFetch, guestId };
}

/** Drive a 4-human RoomCore match through real rules until `matchended`. */
function playFourHumanMatch(code, accountIds) {
  const room = new RoomCore(code);
  const t0 = Date.now() - 100_000;
  const conns = ['c0', 'c1', 'c2', 'c3'];
  const guestIds = ['g0', 'g1', 'g2', 'g3'];
  const tokens = [];
  const hello = (idx, intent, extra = {}) =>
    room.handleRawMessage(
      conns[idx],
      JSON.stringify({
        v: 2,
        type: 'hello',
        roomCode: code,
        intent,
        guestId: guestIds[idx],
        clientVersion: '1.2.0',
        rulesVersion: RULES_VERSION,
        displayName: `Player ${idx}`,
        ...extra,
      }),
      `ip${idx}`,
      t0 + idx,
      accountIds[idx],
    );
  tokens.push(hello(0, 'create').direct[0].resumeToken);
  for (let i = 1; i < 4; i++) tokens.push(hello(i, 'join').direct[0].resumeToken);
  for (let i = 0; i < 4; i++) {
    const r = room.handleRawMessage(
      conns[i],
      JSON.stringify({ v: 2, type: 'ready', cmdId: `rd${i}`, characterId: ['ty', 'dan', 'mao', 'thinh'][i] }),
      `ip${i}`,
      t0 + 10 + i,
    );
    assert.equal(r.direct.filter((m) => m.type === 'error').length, 0, `ready ${i}: ${JSON.stringify(r.direct)}`);
  }
  room.handleRawMessage(
    conns[0],
    JSON.stringify({ v: 2, type: 'updatesettings', cmdId: 'set0', settings: { startingSeatMode: 0, diceMode: 'one' } }),
    'ip0',
    t0 + 20,
  );
  const started = room.handleRawMessage(
    conns[0],
    JSON.stringify({ v: 2, type: 'startmatch', cmdId: 'start0' }),
    'ip0',
    t0 + 30,
  );
  assert.equal(started.broadcast.some((m) => m.type === 'matchstarted'), true);

  let now = t0 + 30;
  for (let step = 0; step < 6000 && room.getLifecycle() !== 'finished'; step++) {
    const snap = room.buildSnapshotPayload();
    const state = snap.gameState;
    if (!state) break;
    const seat = state.currentSeat;
    now += 25;
    const epoch = snap.controllerEpoch[seat];
    if (state.phase === 'ROLL') {
      const out = room.handleRawMessage(
        conns[seat],
        JSON.stringify({ v: 2, type: 'roll', cmdId: `r${step}`, controllerEpoch: epoch }),
        `ip${seat}`,
        now,
      );
      assert.equal(out.direct.filter((m) => m.type === 'error').length, 0, `roll failed: ${JSON.stringify(out.direct)}`);
    } else if (state.phase === 'MOVE') {
      const allMoves = legalMoves(state);
      const move = allMoves.find((m) => {
        const die = m.dieIndices.length === 2 ? 'sum' : m.dieIndices[0] === 0 ? 1 : 2;
        const first = allMoves.find(
          (o) =>
            o.pieceId === m.pieceId &&
            (die === 'sum'
              ? o.dieIndices.length === 2
              : o.dieIndices.length === 1 && o.dieIndices[0] === (die === 1 ? 0 : 1)),
        );
        return first === m;
      });
      assert.ok(move, `no selectable move at step ${step}`);
      const die = move.dieIndices.length === 2 ? 'sum' : move.dieIndices[0] === 0 ? 1 : 2;
      const out = room.handleRawMessage(
        conns[seat],
        JSON.stringify({
          v: 2,
          type: 'move',
          cmdId: `m${step}`,
          rollId: String(state.roll.id),
          controllerEpoch: epoch,
          pieceId: move.pieceId,
          die,
        }),
        `ip${seat}`,
        now,
      );
      assert.equal(out.direct.filter((m) => m.type === 'error').length, 0, `move failed: ${JSON.stringify(out.direct)}`);
    } else {
      break;
    }
  }
  assert.equal(room.getLifecycle(), 'finished', '4-human match reached matchended');
  return { room, tokens, archive: room.buildMatchArchive() };
}

// ---------------------------------------------------------------------------
// Account / OIDC / guest linking
// ---------------------------------------------------------------------------

await check('test-unit-002 [req-prod-004][ac-04] guest merge follows ADR-0032 and OIDC login links guest id to account', async () => {
  const merged = mergeGuestProfile(
    {
      settings: { lang: 'en', sound: false },
      items: ['mascot-ty', 'board-gold'],
      history: [{ id: 'm1', turns: 12 }],
      achievements: { first_win: 1, ten_games: 3 },
    },
    {
      settings: { lang: 'vn', turnHandoff: true },
      items: ['mascot-ty', 'dice-jade'],
      history: [{ id: 'm0', turns: 20 }, { id: 'm1', turns: 12 }],
      achievements: { first_win: 2, hundred_kicks: 1 },
    },
  );
  assert.deepEqual(merged.settings, { lang: 'vn', sound: false, turnHandoff: true });
  assert.deepEqual(merged.items, ['board-gold', 'dice-jade', 'mascot-ty']);
  assert.equal(merged.history.length, 2);
  assert.deepEqual(merged.achievements, { first_win: 2, ten_games: 3, hundred_kicks: 1 });

  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const guestId = '11111111-1111-4111-8111-111111111111';
  const login = await loginFlow(env, { guestId, sub: 'sub-merge', name: 'Alice' });
  assert.equal(login.account.displayName, 'Alice');
  const links = db.sqlite.prepare('SELECT * FROM guest_account_links').all();
  assert.equal(links.length, 1);
  assert.equal(links[0].account_id, login.account.id);
  assert.notEqual(links[0].guest_id_hash, guestId, 'guest id is stored only as a hash');

  // Same provider sub logs in again: reuses the same account, no duplicate.
  const again = await loginFlow(env, { guestId, sub: 'sub-merge', name: 'Alice' });
  assert.equal(again.account.id, login.account.id);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM accounts').get().n, 1);
});

await check('test-sec-022 [req-sec-008] guest id linked to another account does not block sign-in or steal the link', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const guestId = '22222222-2222-4222-8222-222222222222';
  const first = await loginFlow(env, { guestId, sub: 'sub-owner', name: 'Owner' });
  assert.equal(first.guestLinked, true);
  const ownerLink = db.sqlite
    .prepare('SELECT account_id FROM guest_account_links')
    .all()
    .find((row) => row.account_id === first.account.id);
  assert.ok(ownerLink);

  // A second player signs in on the same browser (same guest id): login must succeed,
  // report guestLinked=false, and keep the original link untouched.
  const second = await loginFlow(env, { guestId, sub: 'sub-other', name: 'Other' });
  assert.notEqual(second.account.id, first.account.id);
  assert.equal(second.guestLinked, false);
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM accounts').get().n,
    2,
    'the second sign-in creates its own account',
  );
  const links = db.sqlite.prepare('SELECT account_id FROM guest_account_links').all();
  assert.equal(links.length, 1, 'no duplicate link row');
  assert.equal(links[0].account_id, first.account.id, 'original owner keeps the guest link');

  // The authenticated link-guest endpoint must also return 200 + guestLinked:false
  // instead of 409, so the client keeps its signed-in session.
  const tokenRes = await handleAuthRequest(
    new Request('https://api.example/api/auth/link-guest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${second.accessToken}` },
      body: JSON.stringify({ guestId }),
    }),
    new URL('https://api.example/api/auth/link-guest'),
    env,
  );
  assert.equal(tokenRes.status, 200);
  const linkBody = await tokenRes.json();
  assert.equal(linkBody.ok, false);
  assert.equal(linkBody.guestLinked, false);
  assert.equal(linkBody.error, 'guest_link_conflict');
  assert.equal(
    db.sqlite.prepare('SELECT account_id FROM guest_account_links').get().account_id,
    first.account.id,
  );
});

await check('test-sec-023 [req-sec-008] guestLinked is only reported on authorization-code grant', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const refresh = (cookie) =>
    handleAuthRequest(
      new Request('https://api.example/api/auth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ grant_type: 'refresh_token' }),
      }),
      new URL('https://api.example/api/auth/token'),
      env,
    );

  // Sign-in without a guest id: there is nothing to merge, so the exchange must not
  // report guestLinked:false (which would show a false "not merged" notice in the UI).
  const noGuest = await loginFlow(env, { guestId: null, sub: 'sub-no-guest', name: 'NoGuest' });
  assert.equal('guestLinked' in noGuest, false, 'no guest id must omit guestLinked');
  assert.equal(noGuest.guestLinked, undefined);

  // Linked guest: the code grant reports guestLinked:true; a refresh grant must omit
  // the field instead of asserting guestLinked:false.
  const guestId = '33333333-3333-4333-8333-333333333333';
  const linked = await loginFlow(env, { guestId, sub: 'sub-linked', name: 'Linked' });
  assert.equal(linked.guestLinked, true);
  const linkedRefresh = await refresh(linked.cookie.split(';')[0]);
  assert.equal(linkedRefresh.status, 200);
  const linkedBody = await linkedRefresh.json();
  assert.ok(linkedBody.accessToken);
  assert.equal('guestLinked' in linkedBody, false, 'refresh grant must omit guestLinked');

  // Conflict guest: the code grant reports guestLinked:false; a refresh grant for the
  // same session must still omit it, leaving the client's previous state intact.
  const other = await loginFlow(env, { guestId, sub: 'sub-other', name: 'Other' });
  assert.equal(other.guestLinked, false);
  const conflictRefresh = await refresh(other.cookie.split(';')[0]);
  assert.equal(conflictRefresh.status, 200);
  const conflictBody = await conflictRefresh.json();
  assert.ok(conflictBody.accessToken);
  assert.equal('guestLinked' in conflictBody, false, 'refresh grant must not repeat guestLinked:false');
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM guest_account_links').get().n,
    1,
    'refreshing must not touch guest links',
  );
});

await check('test-sec-018 [req-sec-008] refresh token rotates on every use and reuse revokes the whole family', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const login = await loginFlow(env);
  const cookieOf = (res) => res.headers.get('set-cookie').split(';')[0];
  const refresh = (cookie) =>
    handleAuthRequest(
      new Request('https://api.example/api/auth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ grant_type: 'refresh_token' }),
      }),
      new URL('https://api.example/api/auth/token'),
      env,
    );

  const first = await refresh(login.cookie);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.ok(firstBody.accessToken);
  const cookie1 = cookieOf(first);
  assert.notEqual(cookie1, login.cookie);

  const second = await refresh(cookie1);
  assert.equal(second.status, 200);
  const cookie2 = cookieOf(second);
  assert.notEqual(cookie2, cookie1);

  // Replaying the old token is reuse -> revoke entire family.
  const reuse = await refresh(cookie1);
  assert.equal(reuse.status, 401);
  assert.equal((await reuse.json()).error, 'refresh_token_reused');
  const after = await refresh(cookie2);
  assert.equal(after.status, 401, 'successor token is revoked with the family');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE revoked_at IS NULL').get().n, 0);
});

await check('test-sec-021 [req-sec-008] refresh cookie is SameSite=None cross-site and SameSite=Lax same-site', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const pagesOrigin = 'https://diaryofagianna.github.io';
  const workerUrl = 'https://zodiac-ludo-worker.diaryofagianna.workers.dev/api/auth/token';
  // Cross-site (Pages -> workers.dev): the browser drops SameSite=Lax cookies.
  const login = await loginFlow(env);
  assert.ok(login.cookie.includes('SameSite=None'), `expected SameSite=None, got ${login.cookie}`);
  const crossRes = await handleAuthRequest(
    new Request(workerUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: pagesOrigin, cookie: login.cookie.split(';')[0] },
      body: JSON.stringify({ grant_type: 'refresh_token' }),
    }),
    new URL(workerUrl),
    env,
  );
  assert.equal(crossRes.status, 200);
  assert.ok(crossRes.headers.get('set-cookie').includes('SameSite=None'));

  // Same-site (custom domain in front of the Worker): keep the stricter Lax.
  const sameSiteUrl = 'https://zodiacludo.example/api/auth/logout';
  const sameRes = await handleAuthRequest(
    new Request(sameSiteUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://zodiacludo.example', cookie: login.cookie.split(';')[0] },
      body: '{}',
    }),
    new URL(sameSiteUrl),
    env,
  );
  assert.equal(sameRes.status, 200);
  assert.ok(sameRes.headers.get('set-cookie').includes('SameSite=Lax'));
});

await check('test-sec-019 [req-sec-008] access JWT is ES256 with 15-min TTL; signing keys rotate after 90 days with two parallel keys', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const login = await loginFlow(env);
  assert.equal(login.accessToken.split('.').length, 3);
  const header = JSON.parse(Buffer.from(login.accessToken.split('.')[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(login.accessToken.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'k1');
  assert.equal(claims.exp - claims.iat, 15 * 60);
  assert.equal(claims.sub, login.account.id);

  const me = await handleAuthRequest(
    new Request('https://api.example/api/auth/me', { headers: { authorization: `Bearer ${login.accessToken}` } }),
    new URL('https://api.example/api/auth/me'),
    env,
  );
  assert.equal(me.status, 200);
  assert.equal((await me.json()).account.id, login.account.id);

  // Expired token is rejected.
  const expired = await handleAuthRequest(
    new Request('https://api.example/api/auth/me', { headers: { authorization: `Bearer ${login.accessToken}` } }),
    new URL('https://api.example/api/auth/me'),
    env,
    (claims.exp + 10) * 1000,
  );
  assert.equal(expired.status, 401);

  // Rotate at day 91: k2 becomes active, k1 stays retiring for token overlap.
  const keyRow = db.sqlite.prepare("SELECT created_at FROM signing_keys WHERE kid = 'k1'").get();
  const rotatedAt = keyRow.created_at + 91 * 24 * 60 * 60 * 1000;
  const rotated = await ensureActiveSigningKey(db, env, rotatedAt);
  assert.equal(rotated.kid, 'k2');
  const statuses = db.sqlite.prepare('SELECT kid, status FROM signing_keys').all();
  assert.equal(statuses.find((s) => s.kid === 'k1').status, 'retiring');
  assert.equal(statuses.find((s) => s.kid === 'k2').status, 'active');

  // After the overlap grace the retiring key can never verify again (cutoff in
  // verifyAccessToken), so it must become `retired` for the cron sweep and must
  // not be picked again for rotation.
  await ensureActiveSigningKey(db, env, rotatedAt + RETIRING_KEY_GRACE_MS - 1);
  assert.equal(
    db.sqlite.prepare("SELECT status FROM signing_keys WHERE kid = 'k1'").get().status,
    'retiring',
    'still inside the grace window',
  );
  const afterGrace = await ensureActiveSigningKey(db, env, rotatedAt + RETIRING_KEY_GRACE_MS + 1);
  assert.equal(afterGrace.kid, 'k2');
  assert.equal(
    db.sqlite.prepare("SELECT status FROM signing_keys WHERE kid = 'k1'").get().status,
    'retired',
    'retiring key is retired after the grace window',
  );
  const noFreshKey = await ensureActiveSigningKey(
    db,
    env,
    rotatedAt + 91 * 24 * 60 * 60 * 1000,
  );
  assert.equal(noFreshKey.kid, 'k2', 'never rotates back into a retired key');
});

await check('test-sec-008 [req-sec-008] account deletion invalidates sessions, scrubs personal data in 30 days and keeps anonymous leaderboard', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const guestId = '11111111-1111-4111-8111-111111111111';
  const login = await loginFlow(env, { guestId, sub: 'sub-delete', name: 'Private Name' });
  db.sqlite.prepare('INSERT INTO leaderboard (account_id, points, games, wins, updated_at) VALUES (?, 9, 10, 2, ?)').run(login.account.id, Date.now());

  const delUrl = 'https://api.example/api/auth/delete';
  const del = await handleAuthRequest(
    new Request(delUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${login.accessToken}`, cookie: login.cookie.split(';')[0] },
      body: '{}',
    }),
    new URL(delUrl),
    env,
  );
  assert.equal(del.status, 200);
  const account = db.sqlite.prepare('SELECT * FROM accounts WHERE id = ?').get(login.account.id);
  assert.ok(account.delete_requested_at && account.deleted_at);
  assert.notEqual(account.display_name, 'Private Name');
  assert.notEqual(account.provider_sub, 'sub-delete');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM guest_account_links WHERE account_id = ?').get(login.account.id).n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE account_id = ? AND revoked_at IS NULL').get(login.account.id).n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM leaderboard WHERE account_id = ?').get(login.account.id).n, 1, 'anonymous result preserved');

  const me = await handleAuthRequest(
    new Request('https://api.example/api/auth/me', { headers: { authorization: `Bearer ${login.accessToken}` } }),
    new URL('https://api.example/api/auth/me'),
    env,
  );
  assert.equal(me.status, 401);

  // Before 30 days the anonymous account row still exists; after 30 days it is purged.
  await purgeDeletedAccounts(db, account.delete_requested_at + REFRESH_TOKEN_TTL_MS - 1);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM accounts WHERE id = ?').get(login.account.id).n, 1);
  await purgeDeletedAccounts(db, account.delete_requested_at + REFRESH_TOKEN_TTL_MS);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM accounts WHERE id = ?').get(login.account.id).n, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM leaderboard WHERE account_id = ?').get(login.account.id).n, 1);
});

// ---------------------------------------------------------------------------
// Ranking pipeline + anti-farming
// ---------------------------------------------------------------------------

await check('test-unit-046 [req-be-011] ranking eligibility requires at least 2 logged-in human seats and rejects turn-cap draws', async () => {
  const db = createMemoryD1();
  const guestMatch = playFourHumanMatch('ELG7AB', [null, null, null, null]);
  assert.equal(guestMatch.archive.match.rankingEligible, 0);
  assert.ok(guestMatch.archive.players.every((p) => p.pointsEarned === 0));

  const authedMatch = playFourHumanMatch('ELG7AC', ['a1', 'a2', 'a3', 'a4']);
  assert.equal(authedMatch.archive.match.rankingEligible, 1);
  // Ghế trống do bot lấp không loại ván: chỉ cần >= 2 người thật đã đăng nhập.
  const seatRecord = (seatType, accountId) => ({ seatType, accountId, humanStatus: 'connected' });
  const baseState = { endDetail: null, endReason: 'finished', winner: 0 };
  const twoHumansTwoBots = {
    0: seatRecord('human', 'a1'),
    1: seatRecord('human', 'a2'),
    2: seatRecord('native-bot', null),
    3: seatRecord('native-bot', null),
  };
  assert.equal(isRankedEligible(baseState, twoHumansTwoBots), true, '2 humans + 2 bots is eligible');
  assert.equal(
    isRankedEligible(baseState, { ...twoHumansTwoBots, 1: seatRecord('native-bot', null) }),
    false,
    '1 human is not enough',
  );
  assert.equal(
    isRankedEligible({ ...baseState, endReason: 'turn_cap', winner: null }, twoHumansTwoBots),
    false,
    'turn-cap draw is rejected',
  );
  // Ván dùng seed ngẫu nhiên nên có thể đồng hạng: điểm phải theo đúng rank của từng ghế.
  const pointsByRank = { 1: 3, 2: 2, 3: 1, 4: 0 };
  assert.deepEqual(
    authedMatch.archive.players.map((p) => p.pointsEarned).sort((a, b) => b - a),
    authedMatch.archive.players
      .map((p) => pointsByRank[p.rank] ?? 0)
      .sort((a, b) => b - a),
  );
  await flushArchiveToD1(db, authedMatch.archive);
  // Idempotent: flushing the same match again must not double-count.
  await flushArchiveToD1(db, authedMatch.archive);
  const rows = db.sqlite.prepare('SELECT account_id, points, games, wins FROM leaderboard ORDER BY points DESC').all();
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.points), authedMatch.archive.players.map((p) => pointsByRank[p.rank] ?? 0).sort((a, b) => b - a));
  assert.ok(rows.every((r) => r.games === 1));
  assert.equal(
    rows.filter((r) => r.wins === 1).length,
    authedMatch.archive.players.filter((p) => p.rank === 1).length,
  );
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM pair_history').get().n, 6);
});

await check('test-unit-047 [req-be-012] pair_history enforces 3 rated games per pair per week and 3 distinct opponents', async () => {
  const db = createMemoryD1();
  const rejected = playFourHumanMatch('FRM7AB', ['A', 'B', 'C', 'D']).archive;
  const week = isoWeekKey(rejected.match.endedAt);
  const pair = (a, b, games) =>
    db.sqlite
      .prepare('INSERT OR REPLACE INTO pair_history (season_week, account_a, account_b, rated_games) VALUES (?, ?, ?, ?)')
      .run(week, a < b ? a : b, a < b ? b : a, games);

  // A, B, C, D have played each other once -> each has 3 distinct opponents.
  pair('A', 'B', 1);
  pair('A', 'C', 1);
  pair('A', 'D', 1);
  pair('B', 'C', 1);
  pair('B', 'D', 1);
  pair('C', 'D', 1);
  assert.equal(await passesAntiFarmingGate(db, week, ['A', 'B', 'C', 'D']), true);

  // Bring A-B to the weekly cap of 3 -> another A-B match is rejected.
  pair('A', 'B', 3);
  assert.equal(await passesAntiFarmingGate(db, week, ['A', 'B', 'C', 'D']), false);

  // Two fresh accounts playing only each other -> 1 distinct opponent < 3 -> rejected.
  assert.equal(await passesAntiFarmingGate(db, week, ['E', 'F']), false);

  // Applying a rejected archive sets ranking_eligible = 0 and points = 0.
  const beforePoints = db.sqlite.prepare('SELECT SUM(points) AS s FROM leaderboard').get().s ?? 0;
  await flushArchiveToD1(db, rejected);
  const afterRow = db.sqlite.prepare('SELECT ranking_eligible FROM matches WHERE id = ?').get(rejected.match.id);
  assert.equal(afterRow.ranking_eligible, 0);
  assert.equal(db.sqlite.prepare('SELECT SUM(points) AS s FROM leaderboard').get().s ?? 0, beforePoints);
});

await check('test-sec-020 [r-adr-0008] leaderboard read enforces 10-game display threshold and LIMIT 100', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  db.sqlite
    .prepare('INSERT INTO accounts (id, provider, provider_sub, display_name, mascot, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('acc1', 'google', 's1', 'Veteran', 'ty', 1);
  db.sqlite.prepare('INSERT INTO leaderboard (account_id, points, games, wins, updated_at) VALUES (?, 30, 10, 5, 1)').run('acc1');
  db.sqlite.prepare('INSERT INTO leaderboard (account_id, points, games, wins, updated_at) VALUES (?, 99, 2, 2, 1)').run('acc2');

  const url = 'https://api.example/api/leaderboard';
  const res = await worker.fetch(new Request(url), { ...env, LEADERBOARD_ENABLED: 'true' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.entries.length, 1);
  assert.equal(body.entries[0].account_id, 'acc1');
  assert.equal(body.entries[0].display_name, 'Veteran');
  assert.equal(body.entries[0].games, 10);
});

// ---------------------------------------------------------------------------
// Online replay (test-e2e-013)
// ---------------------------------------------------------------------------

await check('test-e2e-013 [req-eng-006][req-be-004][ac-27] online replay rebuilds reason, humanwinnerseat, rankingeligible, placement and progresspoints from matchended', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const { archive, tokens } = playFourHumanMatch('RPL7AB', ['a1', 'a2', 'a3', 'a4']);
  await flushArchiveToD1(db, archive);
  const endEvent = archive.events.find((e) => e.type === 'matchended');
  const endPayload = JSON.parse(endEvent.payload);

  const url = `https://api.example/api/matches/${archive.match.id}/replay`;
  const denied = await worker.fetch(new Request(url), { ...env, PUBLIC_REPLAY_ENABLED: 'true' });
  assert.equal(denied.status, 403);
  const allowed = await worker.fetch(new Request(url, { headers: { authorization: `Bearer ${tokens[0]}` } }), {
    ...env,
    PUBLIC_REPLAY_ENABLED: 'true',
  });
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.match.id, archive.match.id);
  assert.equal(body.events.length, archive.events.length);
  assert.equal(db.sqlite.prepare('SELECT participant_token_hash FROM match_players WHERE match_id = ? AND seat = 0').get(archive.match.id).participant_token_hash, hashResumeToken(tokens[0]));

  const rebuilt = buildOnlineReplay(body.match, body.events, 0);
  assert.ok(rebuilt, 'replay rebuilt with same rulesVersion');
  assert.equal(rebuilt.verified, true, 'reconstructed engine state matches matchended');
  assert.equal(rebuilt.matchended.reason, endPayload.reason);
  assert.equal(rebuilt.matchended.reason, archive.match.reason);
  assert.equal(rebuilt.matchended.humanWinnerSeat, archive.match.humanWinnerSeat);
  assert.equal(rebuilt.matchended.rankingEligible, true);
  assert.equal(body.match.ranking_eligible, 1);

  for (const s of endPayload.standings) {
    const seatRebuilt = buildOnlineReplay(body.match, body.events, s.seat);
    assert.equal(seatRebuilt.placement, s.rank, `placement of seat ${s.seat} matches matchended`);
    assert.equal(seatRebuilt.progressPoints, s.progressPoints, `progressPoints of seat ${s.seat} matches matchended`);
    const row = db.sqlite.prepare('SELECT rank, progress_points, points_earned FROM match_players WHERE match_id = ? AND seat = ?').get(archive.match.id, s.seat);
    assert.equal(row.rank, s.rank);
    assert.equal(row.progress_points, s.progressPoints);
  }
  // Wrong rulesVersion -> replay_unavailable at the client reconstruction layer.
  assert.equal(buildOnlineReplay({ ...body.match, rules_version: '0.0.1' }, body.events), null);
});

await check('test-sec-025 [req-sec-008] single-use exchange code, WS ticket and refresh rotation are consumed atomically under concurrency', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const origin = 'https://diaryofagianna.github.io';

  // --- exchange code: two concurrent POST /token with the same code ---
  {
    const { claims, fetchImpl } = await makeOidcFetch({ sub: 'sub-race', name: 'Race' });
    const envF = { ...env, OIDC_FETCH: fetchImpl };
    const startUrl = `https://api.example/api/auth/start?provider=google&guestId=44444444-4444-4444-8444-444444444444&redirect=${encodeURIComponent(origin)}`;
    const startRes = await handleAuthRequest(
      new Request(startUrl, { headers: { origin } }),
      new URL(startUrl),
      envF,
    );
    assert.equal(startRes.status, 302);
    const authUrl = new URL(startRes.headers.get('location'));
    claims.nonce = authUrl.searchParams.get('nonce');
    const callbackUrl = `https://api.example/api/auth/callback?code=mock-auth-code&state=${authUrl.searchParams.get('state')}`;
    const callbackRes = await handleAuthRequest(new Request(callbackUrl), new URL(callbackUrl), envF);
    assert.equal(callbackRes.status, 302);
    const exchangeCode = new URL(callbackRes.headers.get('location')).searchParams.get('code');
    assert.ok(exchangeCode);

    const exchange = () =>
      handleAuthRequest(
        new Request('https://api.example/api/auth/token', {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin },
          body: JSON.stringify({ grant_type: 'authorization_code', code: exchangeCode }),
        }),
        new URL('https://api.example/api/auth/token'),
        env,
      );
    const [a, b] = await Promise.all([exchange(), exchange()]);
    assert.deepEqual([a.status, b.status].sort(), [200, 401], 'exactly one concurrent exchange wins');
    const loser = a.status === 401 ? a : b;
    assert.equal((await loser.json()).error, 'invalid_code');
    assert.equal(
      db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n,
      1,
      'only the winning exchange mints a refresh session',
    );
  }

  // --- WS ticket: two concurrent consumes of the same ticket ---
  const login = await loginFlow(env, {
    guestId: '55555555-5555-4555-8555-555555555555',
    sub: 'sub-ticket',
    name: 'Ticket',
  });
  const ticketRes = await handleAuthRequest(
    new Request('https://api.example/api/auth/ws-ticket', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${login.accessToken}` },
    }),
    new URL('https://api.example/api/auth/ws-ticket'),
    env,
  );
  assert.equal(ticketRes.status, 200);
  const { ticket } = await ticketRes.json();
  const nowMs = Date.now();
  const consumed = await Promise.all([
    consumeWsTicket(db, ticket, nowMs),
    consumeWsTicket(db, ticket, nowMs),
  ]);
  assert.equal(consumed.filter((id) => id === login.account.id).length, 1, 'one consumer gets the account');
  assert.equal(consumed.filter((id) => id === null).length, 1, 'the other consumer is rejected');

  // --- refresh rotation: two concurrent refreshes with the same cookie ---
  const refresh = () =>
    handleAuthRequest(
      new Request('https://api.example/api/auth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: login.cookie.split(';')[0] },
        body: JSON.stringify({ grant_type: 'refresh_token' }),
      }),
      new URL('https://api.example/api/auth/token'),
      env,
    );
  const [r1, r2] = await Promise.all([refresh(), refresh()]);
  assert.ok(
    [r1, r2].filter((r) => r.status === 200).length <= 1,
    `at most one concurrent refresh wins, got ${r1.status} and ${r2.status}`,
  );
  assert.ok([r1, r2].some((r) => r.status === 401), 'the replaying refresh is rejected');
  assert.equal(
    db.sqlite
      .prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE account_id = ? AND revoked_at IS NULL')
      .get(login.account.id).n,
    0,
    'concurrent refresh reuse revokes the whole family, including the new successor',
  );
});

await check('test-unit-062 [req-sec-008] auth client notifies subscribers when linkGuest reports a conflict and keeps the access token', async () => {
  const originalFetch = globalThis.fetch;
  const tokenCalls = [];
  authClient.configure('https://api.example', 'guest-1');
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (href.endsWith('/api/auth/token')) {
      tokenCalls.push(href);
      return new Response(
        JSON.stringify({
          accessToken: 'access-token',
          account: { id: 'acc_1', displayName: 'Player', mascot: 'ty', createdAt: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (href.endsWith('/api/auth/link-guest')) {
      assert.equal(init?.method, 'POST');
      return new Response(JSON.stringify({ guestLinked: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('{}', { status: 404 });
  };
  try {
    await authClient.restore();
    const notified = [];
    const unsubscribe = authClient.subscribe((state) => notified.push(state));
    const linked = await authClient.linkGuest('guest-1');
    unsubscribe();
    assert.equal(linked, false);
    assert.equal(notified.length, 1, 'linkGuest conflict notifies subscribers');
    assert.equal(notified[0].guestLinked, false);
    assert.equal(authClient.getState().guestLinked, false);
    assert.equal(await authClient.getAccessToken(), 'access-token');
    assert.equal(tokenCalls.length, 1, 'notifying must not expire the cached access token');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await check('test-unit-063 [req-cli-013] tap a horse with one destination moves in one tap; two or more need a target pick (src/hooks/useGameSession.ts)', async () => {
  const { groupMovesByDestination } = await import('../src/hooks/useGameSession.ts');
  const { createGame: makeGame, rollDice: roll, legalMoves: movesOf } = await import('../src/game/rules.ts');
  const base = makeGame({
    diceMode: 'one',
    seats: [
      { control: 'human', name: 'H0' },
      { control: 'human', name: 'H1' },
      { control: 'bot', name: 'B2' },
      { control: 'bot', name: 'B3' },
    ],
    firstSeat: 0,
    matchId: 'auto-move-unit',
    seed: 'auto-move-unit',
  });

  // Single die: four stable horses each have exactly one destination pad.
  const rolled = roll(base, () => 5 / 6 + 0.001);
  assert.equal(rolled.phase, 'MOVE');
  const single = movesOf(rolled);
  assert.equal(single.length, 4);
  for (const horseId of [0, 1, 2, 3]) {
    const horseMoves = single.filter((m) => m.seat === 0 && m.horseId === horseId);
    const pads = groupMovesByDestination(horseMoves);
    assert.equal(pads.length, 1, `horse ${horseId} has one destination pad -> tap moves it immediately`);
  }

  // Two dice [4,4]: one horse on the track can land on two different cells (sum 8 vs single 4),
  // so it must be armed and only the destination cell tap decides.
  const two = roll(
    makeGame({
      diceMode: 'two',
      seats: [
        { control: 'human', name: 'H0' },
        { control: 'bot', name: 'B1' },
        { control: 'bot', name: 'B2' },
        { control: 'bot', name: 'B3' },
      ],
      firstSeat: 0,
      matchId: 'auto-move-two',
      seed: 'auto-move-two',
    }),
    () => 0.5
  );
  const tracked = structuredClone(two);
  tracked.horses[0][0] = { ...tracked.horses[0][0], zone: 'TRACK', progress: 4 };
  const withTrack = movesOf(tracked);
  const horseZero = withTrack.filter((m) => m.seat === 0 && m.horseId === 0);
  const pads = groupMovesByDestination(horseZero);
  assert.equal(pads.length, 2, 'horse 0 has two destination pads (12 with sum, 8 with one die)');
  const progressValues = pads.map((group) => group[0].toProgress).sort((a, b) => a - b);
  assert.deepEqual(progressValues, [8, 12]);

  // Two die options sharing one destination still collapse to a single pad (no die dialog).
  const sameDest = [
    { ...single[0], dieIndices: [0, 1], diceValues: [4, 4], toZone: 'TRACK', toProgress: 12 },
    { ...single[0], dieIndices: [0], diceValues: [8], toZone: 'TRACK', toProgress: 12 },
  ];
  assert.equal(groupMovesByDestination(sameDest).length, 1);
});

await check('test-sec-031 [req-sec-005][req-sec-007][req-sec-008]: auth/start is capped per hashed IP before writing auth_pending', async () => {
  const stores = new Map();
  const namespace = {
    idFromName: (name) => ({ toString: () => name }),
    get(id) {
      const key = id.toString();
      let store = stores.get(key);
      if (!store) {
        store = new Map();
        stores.set(key, store);
      }
      const state = {
        storage: {
          get: async (k) => store.get(k),
          put: async (k, v) => store.set(k, v),
        },
        blockConcurrencyWhile: async (fn) => fn(),
      };
      const shard = new RateLimitShardDurableObject(state);
      return { fetch: (req) => shard.fetch(req) };
    },
  };
  const db = createMemoryD1();
  const env = await makeAuthEnv(db, { RATE_SHARD: namespace });
  const startUrl = (_ip) =>
    `https://api.example/api/auth/start?provider=google&redirect=${encodeURIComponent('https://diaryofagianna.github.io')}`;
  const start = (ip) => {
    const url = startUrl(ip);
    return handleAuthRequest(
      new Request(url, {
        headers: { 'cf-connecting-ip': ip, origin: 'https://diaryofagianna.github.io' },
      }),
      new URL(url),
      env,
    );
  };

  for (let i = 0; i < 10; i++) {
    assert.equal((await start('203.0.113.10')).status, 302, `start ${i + 1} allowed`);
  }
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_pending').get().n, 10);
  const denied = await start('203.0.113.10');
  assert.equal(denied.status, 429);
  assert.equal((await denied.json()).error, 'rate_limited');
  assert.ok(Number(denied.headers.get('retry-after')) > 0, '429 carries Retry-After');
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_pending').get().n,
    10,
    'a refused start never writes an auth_pending row',
  );
  assert.equal((await start('203.0.113.11')).status, 302, 'another IP keeps its own budget');
  assert.equal([...stores.keys()].some((k) => k.includes('203.0.113.10')), false, 'raw IP never used as shard key');
});

await check('test-sec-032 [req-sec-002][req-sec-008]: cookie-bearing auth POSTs reject non-JSON simple requests while JSON still works', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const login = await loginFlow(env);
  const cookie = login.cookie.split(';')[0];
  const rawToken = cookie.split('=')[1];
  const post = (path, body, extra = {}) =>
    handleAuthRequest(
      new Request(`https://api.example${path}`, {
        method: 'POST',
        headers: { origin: 'https://diaryofagianna.github.io', ...extra },
        body,
      }),
      new URL(`https://api.example${path}`),
      env,
    );
  const countLiveSessions = () =>
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE token_hash = ? AND revoked_at IS NULL').get(tokenHash(rawToken)).n;

  // A cross-origin text/plain or form POST is CORS-safelisted (no preflight), so
  // CORS cannot stop the cookie from being sent — the Worker must refuse it (DIA-146).
  for (const path of ['/api/auth/token', '/api/auth/logout', '/api/auth/link-guest']) {
    const noType = await post(path, '{}', { cookie, authorization: `Bearer ${login.accessToken}` });
    assert.equal(noType.status, 415, `${path} rejects missing content-type`);
    assert.equal((await noType.json()).error, 'content_type_not_allowed');
    const textPlain = await post(path, '{}', {
      'content-type': 'text/plain;charset=UTF-8',
      cookie,
      authorization: `Bearer ${login.accessToken}`,
    });
    assert.equal(textPlain.status, 415, `${path} rejects text/plain`);
    const form = await post(path, 'grant_type=refresh_token', {
      'content-type': 'application/x-www-form-urlencoded',
      cookie,
      authorization: `Bearer ${login.accessToken}`,
    });
    assert.equal(form.status, 415, `${path} rejects form encoding`);
    assert.equal(countLiveSessions(), 1, `${path} did not consume or revoke the refresh session`);
  }

  // Explicit application/json (including charset parameter) still works.
  const refresh = await post('/api/auth/token', JSON.stringify({ grant_type: 'refresh_token' }), {
    'content-type': 'application/json; charset=utf-8',
    cookie,
  });
  assert.equal(refresh.status, 200);
  assert.ok((await refresh.json()).accessToken);
  const logout = await post('/api/auth/logout', '{}', { 'content-type': 'application/json', cookie });
  assert.equal(logout.status, 200);
  assert.equal(countLiveSessions(), 0, 'valid JSON logout revokes the session family');
});

await check('test-sec-034 [req-be-004][r-adr-0042]: replay match_events query is bounded and reports truncation', async () => {
  const sql = [];
  const bound = [];
  const events = Array.from({ length: REPLAY_EVENT_LIMIT + 1 }, (_, i) => ({
    seq: i + 1,
    type: 'rolled',
    at: i,
    v: 2,
    actor: 'bot:1',
    payload: '{}',
  }));
  const db = {
    prepare(query) {
      sql.push(query);
      const stmt = {
        bind(...values) {
          bound.push(...values);
          return stmt;
        },
        async all() {
          if (query.includes('match_players')) return { results: [{ 1: 1 }] };
          if (query.includes('FROM matches')) {
            return { results: [{ id: 'm-long', rules_version: RULES_VERSION, replay_expires_at: null }] };
          }
          return { results: events };
        },
      };
      return stmt;
    },
  };
  const token = generateResumeToken();
  const res = await worker.fetch(
    new Request('https://api.zodiac.example/api/matches/m-long/replay', {
      headers: { authorization: `Bearer ${token}` },
    }),
    { DB: db, PUBLIC_REPLAY_ENABLED: 'true' },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.events.length, REPLAY_EVENT_LIMIT, 'response never exceeds the event cap');
  assert.equal(body.truncated, true, 'client is told the log was truncated');
  const eventSql = sql.find((q) => q.includes('FROM match_events'));
  assert.ok(eventSql.includes('LIMIT ?'), 'match_events query has an explicit LIMIT');
  assert.ok(bound.includes(REPLAY_EVENT_LIMIT + 1), 'limit fetches one extra row to detect truncation');
  assert.equal(res.headers.get('cache-control'), 'no-store', 'participant replay stays private');
});

await check('test-sec-035 [r-adr-0008][req-ops-007]: leaderboard uses a short edge/browser TTL and Cache API', async () => {
  const store = new Map();
  const realCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      async match(req) {
        return store.get(req.url);
      },
      async put(req, res) {
        store.set(req.url, res);
      },
    },
  };
  try {
    let reads = 0;
    const db = {
      prepare() {
        return {
          bind() {
            return this;
          },
          async all() {
            reads += 1;
            return { results: [{ account_id: 'acc-1', points: 12, games: 10, wins: 4, updated_at: 1 }] };
          },
        };
      },
    };
    const env = { DB: db, LEADERBOARD_ENABLED: 'true', ALLOWED_ORIGINS: 'https://diaryofagianna.github.io' };
    const url = 'https://zodiac-ludo-worker.diaryofagianna.workers.dev/api/leaderboard';
    const first = await worker.fetch(new Request(url, { headers: { origin: 'https://diaryofagianna.github.io' } }), env);
    assert.equal(first.status, 200);
    assert.equal(reads, 1);
    const cacheControl = first.headers.get('cache-control') ?? '';
    assert.ok(cacheControl.includes('public') && cacheControl.includes('max-age=30'), `short browser TTL: ${cacheControl}`);
    assert.ok(cacheControl.includes(`s-maxage=${LEADERBOARD_CACHE_EDGE_S}`), `short edge TTL: ${cacheControl}`);
    assert.equal(first.headers.get('access-control-allow-origin'), 'https://diaryofagianna.github.io');
    const body = await first.json();
    assert.equal(body.entries.length, 1);

    const second = await worker.fetch(new Request(url, { headers: { origin: 'https://diaryofagianna.github.io' } }), env);
    assert.equal(second.status, 200);
    assert.equal(reads, 1, 'a cached response does not read D1 again within the TTL');
    assert.equal((await second.json()).entries.length, 1);
  } finally {
    globalThis.caches = realCaches;
  }
});

await check('test-sec-038 [req-sec-008] OIDC JWKS is cached by Cache-Control TTL and refreshes on key rotation', async () => {
  assert.equal(parseJwksCacheTtlMs('public, max-age=300'), 300_000);
  assert.equal(parseJwksCacheTtlMs('public, max-age=0'), 60_000, 'TTL clamped to lower bound');
  assert.equal(parseJwksCacheTtlMs('public, max-age=99999'), 3_600_000, 'TTL clamped to upper bound');
  assert.equal(parseJwksCacheTtlMs('no-store'), 60_000, 'no-store clamps to short lower bound');
  assert.equal(parseJwksCacheTtlMs(''), 300_000, 'default short TTL');

  const withCacheHeader = (fetchImpl, onCerts) => async (url) => {
    const res = await fetchImpl(url);
    if (String(url).includes('/certs')) {
      onCerts();
      return new Response(res.body, {
        status: res.status,
        headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' },
      });
    }
    return res;
  };
  const { fetchImpl } = await makeOidcFetch({ nonce: 'nonce-jwks' });
  let jwksCalls = 0;
  const cachedFetch = withCacheHeader(fetchImpl, () => { jwksCalls += 1; });
  const tokenRes = await cachedFetch('https://oauth2.googleapis.com/token');
  const { id_token: idToken } = await tokenRes.json();
  const nowMs = Date.now();
  assert.ok(await verifyOidcIdToken(idToken, 'google', 'google-client-id', 'nonce-jwks', nowMs, cachedFetch));
  assert.equal(jwksCalls, 1);
  assert.ok(await verifyOidcIdToken(idToken, 'google', 'google-client-id', 'nonce-jwks', nowMs + 60_000, cachedFetch));
  assert.equal(jwksCalls, 1, 'repeated callbacks reuse cached JWKS');
  assert.ok(await verifyOidcIdToken(idToken, 'google', 'google-client-id', 'nonce-jwks', nowMs + 301_000, cachedFetch));
  assert.equal(jwksCalls, 2, 'JWKS refetched after TTL expiry');

  const rotated = await makeOidcFetch({ nonce: 'nonce-jwks' });
  let rotatedCalls = 0;
  const rotateFetch = withCacheHeader(rotated.fetchImpl, () => { rotatedCalls += 1; });
  const rotatedToken = (await (await rotateFetch('https://oauth2.googleapis.com/token')).json()).id_token;
  assert.ok(
    await verifyOidcIdToken(rotatedToken, 'google', 'google-client-id', 'nonce-jwks', nowMs + 301_000, rotateFetch),
    'signature mismatch against cached key forces a JWKS refresh',
  );
  assert.equal(rotatedCalls, 1, 'exactly one refresh after cached key fails');
});

await check('test-sec-047 [req-sec-008] anonymous refresh without a cookie returns 204 instead of 401 (DIA-193)', async () => {
  const db = createMemoryD1();
  const env = await makeAuthEnv(db);
  const origin = 'https://diaryofagianna.github.io';
  const call = (headers = {}) =>
    handleAuthRequest(
      new Request('https://api.example/api/auth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, ...headers },
        body: JSON.stringify({ grant_type: 'refresh_token' }),
      }),
      new URL('https://api.example/api/auth/token'),
      env,
    );

  // Guest boot: no refresh cookie at all -> no session to restore, and no error.
  const anon = await call();
  assert.equal(anon.status, 204, 'anonymous refresh must not surface as an error');
  assert.equal(await anon.text(), '', '204 carries no body');
  assert.equal(anon.headers.get('access-control-allow-origin'), origin, 'CORS headers still allow the Pages origin');
  assert.equal(anon.headers.get('access-control-allow-credentials'), 'true');
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions').get().n, 0, 'no session rows created');

  // A cookie that is present but unknown is still a 401 — only "no cookie" is the guest path.
  const bogus = await call({ cookie: 'zl_refresh=not-a-real-token' });
  assert.equal(bogus.status, 401);
  assert.equal((await bogus.json()).error, 'invalid_refresh_token');

  // Same for an empty cookie value: treated as no session.
  const empty = await call({ cookie: 'zl_refresh=' });
  assert.equal(empty.status, 204);
});

await check('test-unit-064 [req-sec-008] auth client treats a 204 restore as guest state with no error (DIA-193)', async () => {
  const originalFetch = globalThis.fetch;
  authClient.configure('https://api.example', 'guest-1');
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/auth/token')) return new Response(null, { status: 204 });
    return new Response('{}', { status: 404 });
  };
  try {
    const state = await authClient.restore();
    assert.equal(state.accessToken, null);
    assert.equal(state.account, null);
    assert.equal(state.error ?? null, null, '204 must not set an error code');
    assert.equal(authClient.getState().accessToken, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nv12.test.mjs: ${passed} passed`);
