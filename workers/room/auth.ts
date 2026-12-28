import { sha256Hex } from '../../src/game/crypto.ts';
import type { D1DatabaseLike } from './db.ts';
import { checkGlobalRateLimit, type RateShardNamespaceLike } from './rateShard.ts';
import {
  generateOpaqueId,
  hasJsonContentType,
  hashIpForRateLimit,
  isDevLocalhostOrigin,
  isWorkerFlagEnabled,
  sanitizeDisplayName,
} from './security.ts';

/**
 * v1.2 account / OAuth-OIDC authentication (docs/40 §xác thực, docs/33, ADR-0032).
 *
 * - Authorization code + PKCE (S256) for Google / Apple; provider secrets stay in
 *   Cloudflare Workers secrets, never in the repo or the static frontend.
 * - Access token: ES256 JWT, 15 min TTL, held in client memory only.
 * - Refresh token: opaque 256-bit, 30 days, httpOnly/secure cookie (SameSite=Lax
 *   same-site, SameSite=None cross-site),
 *   rotated on every use with reuse detection that revokes the entire family.
 * - Signing keys rotate every 90 days with two parallel keys (active + retiring),
 *   private half in secrets store, public JWK in `signing_keys`.
 * - Guest -> account merge follows ADR-0032 (device settings win, items union,
 *   history concat, achievements max).
 */

export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SIGNING_KEY_ROTATE_MS = 90 * 24 * 60 * 60 * 1000;
export const RETIRING_KEY_GRACE_MS = 20 * 60 * 1000;
export const PENDING_TTL_MS = 10 * 60 * 1000;
export const EXCHANGE_CODE_TTL_MS = 60 * 1000;
export const WS_TICKET_TTL_MS = 60 * 1000;
export const REFRESH_COOKIE = 'zl_refresh';
export const DEFAULT_ISSUER = 'https://zodiac-ludo-worker.diaryofagianna.workers.dev';

/** State-changing `/api/auth/*` POSTs that require an explicit JSON Content-Type (DIA-146). */
const JSON_POST_ROUTES = new Set(['token', 'logout', 'link-guest', 'ws-ticket', 'delete']);

export type OidcProviderId = 'google' | 'apple';

export interface OidcProviderConfig {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  issuer: string;
}

export const OIDC_PROVIDERS: Record<OidcProviderId, OidcProviderConfig> = {
  google: {
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
    issuer: 'https://accounts.google.com',
  },
  apple: {
    authorizationEndpoint: 'https://appleid.apple.com/auth/authorize',
    tokenEndpoint: 'https://appleid.apple.com/auth/token',
    jwksUri: 'https://appleid.apple.com/auth/keys',
    issuer: 'https://appleid.apple.com',
  },
};

export interface AuthEnv {
  DB: D1DatabaseLike;
  ALLOWED_ORIGINS?: string;
  /**
   * Dev-only escape hatch: when `"true"`, loopback origins (http://localhost:*) are
   * accepted by CORS, `redirect_uri` and the postMessage target. Default-off, so a
   * production deploy never trusts an origin the user's own machine controls (req-sec-002).
   */
  ALLOW_LOCALHOST_ORIGINS?: string;
  /** Dev-only E2E rate-limit relaxation (DIA-181); inert without ALLOW_LOCALHOST_ORIGINS. */
  E2E_RATE_LIMIT_RELAXED?: string;
  /** JSON map `{ [kid]: private ES256 JWK }`; private keys live only in secrets store. */
  AUTH_SIGNING_KEYS?: string;
  AUTH_SIGNING_KEY_ID?: string;
  AUTH_ISSUER?: string;
  OIDC_GOOGLE_CLIENT_ID?: string;
  OIDC_GOOGLE_CLIENT_SECRET?: string;
  OIDC_APPLE_CLIENT_ID?: string;
  OIDC_APPLE_CLIENT_SECRET?: string;
  OIDC_APPLE_TEAM_ID?: string;
  OIDC_APPLE_KEY_ID?: string;
  OIDC_APPLE_PRIVATE_KEY?: string;
  /** Global actor-keyed rate-limit shard (ADR-0043); optional so older deploys fail open. */
  RATE_SHARD?: RateShardNamespaceLike;
  /** Test hook: injectable OIDC HTTP client (defaults to global fetch). */
  OIDC_FETCH?: typeof fetch;
}

interface AccountRow {
  id: string;
  provider: string;
  display_name: string;
  mascot: string;
  created_at: number;
  deleted_at: number | null;
  delete_requested_at: number | null;
}

interface AuthSessionRow {
  id: string;
  account_id: string;
  family_id: string;
  token_hash: string;
  created_at: number;
  expires_at: number;
  rotated_at: number | null;
  revoked_at: number | null;
  replaced_by: string | null;
}

interface SigningKeyRow {
  kid: string;
  status: string;
  public_jwk: string;
  created_at: number;
  rotate_at: number;
  retired_at: number | null;
}

interface Jwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
  n?: string;
  e?: string;
  kid?: string;
  alg?: string;
  use?: string;
}

export interface AccessTokenClaims {
  iss: string;
  sub: string;
  aud: string;
  iat: number;
  exp: number;
  name: string;
  mascot: string;
  kid?: string;
}

export function base64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64urlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function generateOpaqueToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64urlEncode(bytes);
}

/** PKCE code_verifier: 256-bit CSPRNG encoded as base64url (43 chars). */
export function generateCodeVerifier(): string {
  return generateOpaqueToken();
}

export async function codeChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64urlEncode(new Uint8Array(digest));
}

export function tokenHash(raw: string): string {
  return sha256Hex(raw);
}

/**
 * Rows changed by a write statement. D1 returns `{ meta: { changes } }`; the
 * node:sqlite test adapter returns `{ changes }` directly. Single-use consumers
 * rely on this to detect losing a concurrent claim.
 */
function statementChanges(result: unknown): number {
  if (!result || typeof result !== 'object') return 0;
  const meta = (result as { meta?: { changes?: unknown } }).meta;
  if (meta && typeof meta.changes === 'number') return meta.changes;
  const direct = (result as { changes?: unknown }).changes;
  return typeof direct === 'number' ? direct : 0;
}

export function isGuestIdUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function guestIdHash(guestId: string): string {
  return sha256Hex(`guest:${guestId}`);
}

function parsePrivateKeys(env: AuthEnv): Record<string, Jwk> {
  if (!env.AUTH_SIGNING_KEYS) return {};
  try {
    const parsed: unknown = JSON.parse(env.AUTH_SIGNING_KEYS);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, Jwk> = {};
    for (const [kid, jwk] of Object.entries(parsed as Record<string, unknown>)) {
      if (jwk && typeof jwk === 'object' && (jwk as Jwk).kty === 'EC' && typeof (jwk as Jwk).d === 'string') {
        out[kid] = jwk as Jwk;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function generateSigningKeyPair(kid: string): Promise<{ privateJwk: Jwk; publicJwk: Jwk }> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const privateJwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as Jwk;
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Jwk;
  return {
    privateJwk: { ...privateJwk, kid, alg: 'ES256', use: 'sig' },
    publicJwk: { ...publicJwk, kid, alg: 'ES256', use: 'sig' },
  };
}

async function importVerifyKey(jwk: Jwk): Promise<CryptoKey> {
  if (jwk.kty === 'EC' && jwk.crv === 'P-256' && jwk.x && jwk.y) {
    return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  }
  if (jwk.kty === 'RSA' && jwk.n && jwk.e) {
    return crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }
  throw new Error('unsupported_jwk');
}

async function importSignKey(jwk: Jwk): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
}

/** Derive the public half of a private ES256 JWK from the secrets store. */
export async function publicJwkFromPrivate(privateJwk: Jwk, kid: string): Promise<Jwk> {
  const key = await importSignKey(privateJwk);
  const pub = (await crypto.subtle.exportKey('jwk', key)) as Jwk;
  return { ...pub, kid, alg: 'ES256', use: 'sig' };
}

export async function signCompactJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateJwk: Jwk,
): Promise<string> {
  const encodedHeader = base64urlEncode(new TextEncoder().encode(JSON.stringify(header)));
  const encodedPayload = base64urlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const key = await importSignKey(privateJwk);
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64urlEncode(new Uint8Array(signature))}`;
}

export async function verifyCompactJwt(
  token: string,
  jwk: Jwk,
  expectedAlgs: readonly string[],
): Promise<Record<string, unknown> | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0]))) as Record<string, unknown>;
    if (typeof header.alg !== 'string' || !expectedAlgs.includes(header.alg)) return null;
    const key = await importVerifyKey(jwk);
    const signature = base64urlDecode(parts[2]);
    const algParam =
      header.alg === 'ES256'
        ? { name: 'ECDSA', hash: 'SHA-256' }
        : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    const ok = await crypto.subtle.verify(
      algParam,
      key,
      signature as BufferSource,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[1]))) as Record<string, unknown>;
    return payload;
  } catch {
    return null;
  }
}

export function issuerFor(env: AuthEnv, requestUrl: string): string {
  if (env.AUTH_ISSUER) return env.AUTH_ISSUER;
  try {
    return new URL(requestUrl).origin;
  } catch {
    return DEFAULT_ISSUER;
  }
}

export function audienceFor(env: AuthEnv): string {
  const first = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).find(Boolean);
  return first ?? 'https://diaryofagianna.github.io';
}

/** Pick the active signing key, rotating to a second parallel key when 90 days pass. */
export async function ensureActiveSigningKey(
  db: D1DatabaseLike,
  env: AuthEnv,
  nowMs: number,
): Promise<{ kid: string; privateJwk: Jwk; publicJwk: Jwk } | null> {
  const privateKeys = parsePrivateKeys(env);
  const preferredKid = env.AUTH_SIGNING_KEY_ID;
  const res = await db.prepare(`SELECT * FROM signing_keys ORDER BY created_at DESC`).all<SigningKeyRow>();
  const rows = res.results;

  // Housekeeping: past the token-overlap grace a retiring key can no longer verify
  // (verifyAccessToken enforces the same cutoff), so mark it retired for the cron
  // sweep. Without this transition the `retired` branch was dead.
  for (const row of rows) {
    if (
      row.status === 'retiring' &&
      row.retired_at !== null &&
      row.retired_at + RETIRING_KEY_GRACE_MS < nowMs
    ) {
      await db
        .prepare(`UPDATE signing_keys SET status = 'retired' WHERE kid = ? AND status = 'retiring'`)
        .bind(row.kid)
        .run();
      row.status = 'retired';
    }
  }

  const active = rows.find((r) => r.status === 'active');
  // Never rotate back into a key that is retiring/retired: reuse would need a
  // deliberate reactivation, and a stale retired_at would fail verification.
  const usableKids = Object.keys(privateKeys).filter(
    (k) => k !== active?.kid && !rows.some((r) => r.kid === k && r.status !== 'active')
  );
  const nextKid =
    preferredKid && usableKids.includes(preferredKid)
      ? preferredKid
      : usableKids[0] ?? null;

  if (active && active.rotate_at <= nowMs && nextKid) {
    const kid = nextKid;
    const privateJwk = privateKeys[kid];
    if (!privateJwk) return null; // Secrets store not provisioned: fail closed.
    const publicJwk = await publicJwkFromPrivate(privateJwk, kid);
    // Keep the previous key as `retiring` for at least one access-token TTL.
    await db
      .prepare(`UPDATE signing_keys SET status = 'retiring', retired_at = ? WHERE kid = ? AND status = 'active'`)
      .bind(nowMs, active.kid)
      .run();
    await db
      .prepare(
        `INSERT OR IGNORE INTO signing_keys (kid, status, public_jwk, created_at, rotate_at, retired_at)
         VALUES (?, 'active', ?, ?, ?, NULL)`,
      )
      .bind(kid, JSON.stringify(publicJwk), nowMs, nowMs + SIGNING_KEY_ROTATE_MS)
      .run();
    return { kid, privateJwk, publicJwk };
  }

  if (!active) {
    const kid = nextKid;
    if (!kid) return null;
    const privateJwk = privateKeys[kid];
    if (!privateJwk) return null;
    const publicJwk = await publicJwkFromPrivate(privateJwk, kid);
    await db
      .prepare(
        `INSERT OR IGNORE INTO signing_keys (kid, status, public_jwk, created_at, rotate_at, retired_at)
         VALUES (?, 'active', ?, ?, ?, NULL)`,
      )
      .bind(kid, JSON.stringify(publicJwk), nowMs, nowMs + SIGNING_KEY_ROTATE_MS)
      .run();
    return { kid, privateJwk, publicJwk };
  }

  const privateJwk = privateKeys[active.kid];
  if (!privateJwk) return null;
  return { kid: active.kid, privateJwk, publicJwk: JSON.parse(active.public_jwk) as Jwk };
}

export async function signAccessToken(
  db: D1DatabaseLike,
  env: AuthEnv,
  account: Pick<AccountRow, 'id' | 'display_name' | 'mascot'>,
  requestUrl: string,
  nowMs: number,
): Promise<string | null> {
  const key = await ensureActiveSigningKey(db, env, nowMs);
  if (!key) return null;
  return signCompactJwt(
    { alg: 'ES256', typ: 'JWT', kid: key.kid },
    {
      iss: issuerFor(env, requestUrl),
      sub: account.id,
      aud: audienceFor(env),
      iat: Math.floor(nowMs / 1000),
      exp: Math.floor((nowMs + ACCESS_TOKEN_TTL_MS) / 1000),
      name: account.display_name,
      mascot: account.mascot,
    },
    key.privateJwk,
  );
}

/** Verify a 15-minute access JWT against the public JWKs in `signing_keys`. */
export async function verifyAccessToken(
  db: D1DatabaseLike,
  env: AuthEnv,
  authorization: string | null,
  requestUrl: string,
  nowMs: number,
): Promise<AccessTokenClaims | null> {
  if (!authorization) return null;
  const match = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorization.trim());
  if (!match) return null;
  const parts = match[1].split('.');
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[0]))) as Record<string, unknown>;
  } catch {
    return null;
  }
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid) return null;
  const rows = await db.prepare(`SELECT * FROM signing_keys WHERE kid = ?`).bind(kid).all<SigningKeyRow>();
  const row = rows.results[0];
  if (!row) return null;
  if (row.status === 'retired' && (row.retired_at ?? 0) + RETIRING_KEY_GRACE_MS < nowMs) return null;
  const payload = await verifyCompactJwt(match[1], JSON.parse(row.public_jwk) as Jwk, ['ES256']);
  if (!payload) return null;
  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;
  if (payload.iss !== issuerFor(env, requestUrl) || payload.aud !== audienceFor(env)) return null;
  if (typeof payload.sub !== 'string' || !payload.sub) return null;
  return payload as unknown as AccessTokenClaims;
}

/** Create a new opaque refresh token in the given (or fresh) token family. */
export async function issueRefreshSession(
  db: D1DatabaseLike,
  accountId: string,
  nowMs: number,
  familyId = generateOpaqueId('fam'),
): Promise<string> {
  const raw = generateOpaqueToken();
  await db
    .prepare(
      `INSERT INTO auth_sessions (id, account_id, family_id, token_hash, created_at, expires_at, rotated_at, revoked_at, replaced_by, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
    )
    .bind(
      generateOpaqueId('ses'),
      accountId,
      familyId,
      tokenHash(raw),
      nowMs,
      nowMs + REFRESH_TOKEN_TTL_MS,
      nowMs,
    )
    .run();
  return raw;
}

export type RefreshResult =
  | { ok: true; accountId: string; token: string; familyId: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'reuse' };

/** Rotate a refresh token; reuse of an already-rotated token revokes the entire family (docs/40). */
export async function rotateRefreshSession(
  db: D1DatabaseLike,
  rawToken: string | null,
  nowMs: number,
): Promise<RefreshResult> {
  if (!rawToken) return { ok: false, reason: 'invalid' };
  const hash = tokenHash(rawToken);
  const res = await db
    .prepare(`SELECT * FROM auth_sessions WHERE token_hash = ?`)
    .bind(hash)
    .all<AuthSessionRow>();
  const row = res.results[0];
  if (!row) return { ok: false, reason: 'invalid' };
  // Atomically claim the token for rotation: only one concurrent request can flip
  // rotated_at from NULL, so a replay cannot mint two successors.
  const claimed = await db
    .prepare(
      `UPDATE auth_sessions SET rotated_at = ?, last_seen_at = ?
       WHERE id = ? AND rotated_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
    )
    .bind(nowMs, nowMs, row.id, nowMs)
    .run();
  if (statementChanges(claimed) !== 1) {
    const freshRes = await db
      .prepare(`SELECT * FROM auth_sessions WHERE id = ?`)
      .bind(row.id)
      .all<AuthSessionRow>();
    const fresh = freshRes.results[0] ?? row;
    if (fresh.rotated_at !== null || fresh.revoked_at !== null) {
      await db
        .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL`)
        .bind(nowMs, fresh.family_id)
        .run();
      return { ok: false, reason: 'reuse' };
    }
    if (fresh.expires_at <= nowMs) {
      await db
        .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE id = ?`)
        .bind(nowMs, fresh.id)
        .run();
      return { ok: false, reason: 'expired' };
    }
    return { ok: false, reason: 'invalid' };
  }
  const nextToken = await issueRefreshSession(db, row.account_id, nowMs, row.family_id);
  const nextHash = tokenHash(nextToken);
  const nextRow = await db
    .prepare(`SELECT id FROM auth_sessions WHERE token_hash = ?`)
    .bind(nextHash)
    .all<{ id: string }>();
  // Claim with revoked_at still NULL so a concurrent reuse revocation that lands
  // while the successor is being issued is observable here and also kills it.
  const linked = await db
    .prepare(
      `UPDATE auth_sessions SET revoked_at = ?, replaced_by = ?, last_seen_at = ?
       WHERE id = ? AND revoked_at IS NULL`,
    )
    .bind(nowMs, nextRow.results[0]?.id ?? null, nowMs, row.id)
    .run();
  if (statementChanges(linked) !== 1) {
    await db
      .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL`)
      .bind(nowMs, row.family_id)
      .run();
    return { ok: false, reason: 'reuse' };
  }
  return { ok: true, accountId: row.account_id, token: nextToken, familyId: row.family_id };
}

export interface GuestProfileSnapshot {
  settings: Record<string, unknown>;
  items: string[];
  history: Array<{ id: string; [key: string]: unknown }>;
  achievements: Record<string, number>;
}

/** ADR-0032 merge rules: device settings win, items union, history concat, achievements max. */
export function mergeGuestProfile(
  account: GuestProfileSnapshot,
  guest: GuestProfileSnapshot,
): GuestProfileSnapshot {
  const historyById = new Map<string, { id: string; [key: string]: unknown }>();
  for (const item of [...guest.history, ...account.history]) {
    historyById.set(item.id, item);
  }
  const achievements: Record<string, number> = { ...account.achievements };
  for (const [key, value] of Object.entries(guest.achievements)) {
    achievements[key] = Math.max(achievements[key] ?? 0, value);
  }
  return {
    settings: { ...account.settings, ...guest.settings },
    items: Array.from(new Set([...account.items, ...guest.items])).sort(),
    history: Array.from(historyById.values()),
    achievements,
  };
}

function accountPayload(row: AccountRow): Record<string, unknown> {
  return {
    id: row.id,
    displayName: row.display_name,
    mascot: row.mascot,
    createdAt: row.created_at,
    deleteRequestedAt: row.delete_requested_at,
  };
}

function corsHeaders(request: Request, env: AuthEnv, credentials = false): Record<string, string> {
  const origin = request.headers.get('origin');
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  let allowOrigin = '';
  if (origin) {
    const lower = origin.toLowerCase();
    if (allowed.includes(lower)) allowOrigin = origin;
    else if (isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false) && isDevLocalhostOrigin(lower)) {
      allowOrigin = origin;
    }
  }
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'Origin',
  };
  if (allowOrigin) {
    headers['access-control-allow-origin'] = allowOrigin;
    if (credentials) headers['access-control-allow-credentials'] = 'true';
    headers['access-control-allow-headers'] = 'content-type, authorization';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
  }
  return headers;
}

function authJson(request: Request, env: AuthEnv, body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(request, env, true), ...extraHeaders },
  });
}

/**
 * The Pages frontend (`https://diaryofagianna.github.io`) and the Worker
 * (`https://*.workers.dev`) are different sites, so a `SameSite=Lax` refresh cookie
 * would be dropped by the browser on the cross-site `fetch` to `/api/auth/token`
 * and the session would vanish after the 15-minute access token expires. Use
 * `SameSite=None; Secure` whenever the calling origin is cross-site, and keep
 * `SameSite=Lax` for same-site deployments (custom domain in front of the Worker).
 */
function isCrossSiteRequest(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    const reqHost = new URL(request.url).hostname.toLowerCase();
    const origHost = new URL(origin).hostname.toLowerCase();
    return reqHost !== origHost;
  } catch {
    return false;
  }
}

function refreshCookie(request: Request, token: string, maxAgeSeconds: number): string {
  const sameSite = isCrossSiteRequest(request) ? 'None' : 'Lax';
  return `${REFRESH_COOKIE}=${token}; HttpOnly; Secure; SameSite=${sameSite}; Path=/api/auth; Max-Age=${maxAgeSeconds}`;
}

export const RESUME_COOKIE = 'zl_resume';
export const RESUME_COOKIE_MAX_AGE_S = 30 * 24 * 60 * 60;

/**
 * HttpOnly cookie giữ resume token của phòng online (risk-016): JS không bao giờ
 * đọc được token, kể cả khi có XSS trong trang. Cross-site Pages → workers.dev
 * cần SameSite=None (giống refresh cookie).
 */
export function resumeCookie(
  request: Request,
  token: string,
  maxAgeSeconds = RESUME_COOKIE_MAX_AGE_S,
): string {
  const sameSite = isCrossSiteRequest(request) ? 'None' : 'Lax';
  return `${RESUME_COOKIE}=${token}; HttpOnly; Secure; SameSite=${sameSite}; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function readResumeCookie(request: Request): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === RESUME_COOKIE) return rest.join('=') || null;
  }
  return null;
}

function clearedRefreshCookie(request: Request): string {
  const sameSite = isCrossSiteRequest(request) ? 'None' : 'Lax';
  return `${REFRESH_COOKIE}=; HttpOnly; Secure; SameSite=${sameSite}; Path=/api/auth; Max-Age=0`;
}

function readRefreshCookie(request: Request): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === REFRESH_COOKIE) return rest.join('=') || null;
  }
  return null;
}

function providerConfigured(env: AuthEnv, provider: OidcProviderId): boolean {
  if (provider === 'google') return Boolean(env.OIDC_GOOGLE_CLIENT_ID && env.OIDC_GOOGLE_CLIENT_SECRET);
  return Boolean(
    env.OIDC_APPLE_CLIENT_ID &&
      (env.OIDC_APPLE_CLIENT_SECRET || (env.OIDC_APPLE_TEAM_ID && env.OIDC_APPLE_KEY_ID && env.OIDC_APPLE_PRIVATE_KEY)),
  );
}

async function appleClientSecret(env: AuthEnv, nowMs: number): Promise<string> {
  if (env.OIDC_APPLE_CLIENT_SECRET) return env.OIDC_APPLE_CLIENT_SECRET;
  if (!env.OIDC_APPLE_TEAM_ID || !env.OIDC_APPLE_KEY_ID || !env.OIDC_APPLE_PRIVATE_KEY) return '';
  const pem = env.OIDC_APPLE_PRIVATE_KEY.replace(/\\n/g, '\n');
  const key = await crypto.subtle.importKey('pkcs8', base64urlDecode(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = base64urlEncode(new TextEncoder().encode(JSON.stringify({ alg: 'ES256', kid: env.OIDC_APPLE_KEY_ID, typ: 'JWT' })));
  const payload = base64urlEncode(
    new TextEncoder().encode(
      JSON.stringify({
        iss: env.OIDC_APPLE_TEAM_ID,
        sub: env.OIDC_APPLE_CLIENT_ID,
        aud: OIDC_PROVIDERS.apple.issuer,
        iat: Math.floor(nowMs / 1000),
        exp: Math.floor(nowMs / 1000) + 180 * 24 * 60 * 60,
      }),
    ),
  );
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64urlEncode(new Uint8Array(sig))}`;
}

function safeRedirect(raw: string | null, requestUrl: string, env: AuthEnv): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const origin = new URL(requestUrl).origin;
    const allowed = (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (parsed.origin.toLowerCase() === origin.toLowerCase() || allowed.includes(parsed.origin.toLowerCase())) {
      return parsed.toString();
    }
    if (isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false) && isDevLocalhostOrigin(parsed.origin.toLowerCase())) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface PendingAuthRow {
  state: string;
  provider: OidcProviderId;
  code_verifier: string;
  nonce: string;
  guest_id_hash: string | null;
  redirect_uri: string;
  created_at: number;
  expires_at: number;
}

type GuestLinkStatus = 'linked' | 'conflict' | 'none';

interface ExchangeCodeRow {
  code_hash: string;
  account_id: string;
  guest_id_hash: string | null;
  guest_link_status: GuestLinkStatus | null;
  created_at: number;
  expires_at: number;
  used_at: number | null;
}

async function linkGuestToAccount(
  db: D1DatabaseLike,
  guestHash: string | null,
  accountId: string,
  nowMs: number,
): Promise<'linked' | 'conflict'> {
  if (!guestHash) return 'linked';
  const existing = await db
    .prepare(`SELECT account_id, unlinked_at FROM guest_account_links WHERE guest_id_hash = ?`)
    .bind(guestHash)
    .all<{ account_id: string; unlinked_at: number | null }>();
  const row = existing.results[0];
  if (row && row.account_id !== accountId && row.unlinked_at === null) {
    // The guest id is already actively linked to another account. The login itself
    // must still succeed (the user signed in with a valid provider identity); we
    // return `conflict` so the caller can tell the client the device link was not
    // taken over. Overwriting would silently steal the first account's guest data.
    return 'conflict';
  }
  await db
    .prepare(
      `INSERT INTO guest_account_links (guest_id_hash, account_id, linked_at, unlinked_at)
       VALUES (?, ?, ?, NULL)
       ON CONFLICT(guest_id_hash) DO UPDATE SET account_id = excluded.account_id, linked_at = excluded.linked_at, unlinked_at = NULL`,
    )
    .bind(guestHash, accountId, nowMs)
    .run();
  return 'linked';
}

/** Short bounded JWKS cache (DIA-189): honours provider Cache-Control/Expires without unbounded TTL. */
export const JWKS_CACHE_MIN_TTL_MS = 60_000;
export const JWKS_CACHE_MAX_TTL_MS = 3_600_000;
export const JWKS_CACHE_DEFAULT_TTL_MS = 300_000;

interface JwksCacheEntry {
  keys: Jwk[];
  expiresAtMs: number;
}
const jwksCache = new Map<string, JwksCacheEntry>();

/** Parse `max-age` (or `Expires`) into a clamped short TTL in ms. */
export function parseJwksCacheTtlMs(
  cacheControl: string | null,
  expires: string | null = null,
  nowMs = Date.now(),
): number {
  const maxAge = cacheControl?.match(/max-age\s*=\s*(\d+)/i)?.[1];
  let ttlMs = typeof maxAge === 'string' ? Number(maxAge) * 1000 : NaN;
  if (!Number.isFinite(ttlMs) && expires) {
    const expiresMs = Date.parse(expires);
    if (Number.isFinite(expiresMs)) ttlMs = expiresMs - nowMs;
  }
  if (!Number.isFinite(ttlMs)) {
    ttlMs = /no-store|no-cache/i.test(cacheControl ?? '')
      ? JWKS_CACHE_MIN_TTL_MS
      : JWKS_CACHE_DEFAULT_TTL_MS;
  }
  return Math.min(JWKS_CACHE_MAX_TTL_MS, Math.max(JWKS_CACHE_MIN_TTL_MS, ttlMs));
}

async function fetchProviderJwks(
  jwksUri: string,
  fetchImpl: typeof fetch,
  nowMs: number,
  force = false,
): Promise<Jwk[] | null> {
  const cached = jwksCache.get(jwksUri);
  if (!force && cached && cached.expiresAtMs > nowMs) return cached.keys;
  const jwksRes = await fetchImpl(jwksUri);
  if (!jwksRes.ok) return null;
  const jwks = (await jwksRes.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(jwks.keys) ? jwks.keys : [];
  const ttlMs = parseJwksCacheTtlMs(
    jwksRes.headers.get('cache-control'),
    jwksRes.headers.get('expires'),
    nowMs,
  );
  jwksCache.set(jwksUri, { keys, expiresAtMs: nowMs + ttlMs });
  return keys;
}

export async function verifyOidcIdToken(
  idToken: string,
  provider: OidcProviderId,
  clientId: string,
  nonce: string,
  nowMs: number,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown> | null> {
  const cfg = OIDC_PROVIDERS[provider];
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64urlDecode(idToken.split('.')[0] ?? ''))) as Record<string, unknown>;
  } catch {
    return null;
  }
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid) return null;
  const verifyWithKeys = async (keys: Jwk[]) => {
    const jwk = keys.find((k) => k.kid === kid);
    return jwk ? verifyCompactJwt(idToken, jwk, ['RS256', 'ES256']) : null;
  };
  const cachedKeys = await fetchProviderJwks(cfg.jwksUri, fetchImpl, nowMs);
  let claims = cachedKeys ? await verifyWithKeys(cachedKeys) : null;
  if (!claims) {
    // `kid` mới hoặc khoá public xoay mà vẫn dùng chung kid: xoá cache và thử lại đúng một lần.
    jwksCache.delete(cfg.jwksUri);
    const freshKeys = await fetchProviderJwks(cfg.jwksUri, fetchImpl, nowMs, true);
    claims = freshKeys ? await verifyWithKeys(freshKeys) : null;
  }
  if (!claims) return null;
  const nowSec = Math.floor(nowMs / 1000);
  if (claims.iss !== cfg.issuer) return null;
  if (typeof claims.exp !== 'number' || claims.exp <= nowSec) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) return null;
  if (claims.nonce !== nonce) return null;
  if (typeof claims.sub !== 'string' || !claims.sub) return null;
  return claims;
}

/** Process `/api/auth/*`. Returns `null` for unrelated paths so the main router continues. */
export async function handleAuthRequest(
  request: Request,
  url: URL,
  env: AuthEnv,
  nowMs = Date.now(),
): Promise<Response | null> {
  const path = url.pathname;
  if (!path.startsWith('/api/auth/')) return null;
  const route = path.slice('/api/auth/'.length);
  const db = env.DB;
  const method = request.method;

  // CSRF defence (DIA-146): `application/json` is not CORS-safelisted, so a
  // cross-origin simple request (text/plain, form encoding, no content-type)
  // cannot drive cookie-bearing /api/auth POSTs; allowed origins still preflight.
  if (method === 'POST' && JSON_POST_ROUTES.has(route) && !hasJsonContentType(request)) {
    return authJson(request, env, { error: 'content_type_not_allowed' }, 415);
  }

  if (route === 'config' && method === 'GET') {
    return authJson(request, env, {
      providers: (['google', 'apple'] as const).filter((p) => providerConfigured(env, p)),
      signingReady: Object.keys(parsePrivateKeys(env)).length > 0,
    });
  }

  if (route === 'start' && method === 'GET') {
    const provider = url.searchParams.get('provider');
    if (provider !== 'google' && provider !== 'apple') {
      return authJson(request, env, { error: 'invalid_provider' }, 400);
    }
    if (!providerConfigured(env, provider)) {
      return authJson(request, env, { error: 'auth_provider_unconfigured', provider }, 503);
    }
    const redirect = safeRedirect(url.searchParams.get('redirect'), request.url, env);
    if (!redirect) return authJson(request, env, { error: 'invalid_redirect' }, 400);
    // Cap unauthenticated auth_pending writes per hashed IP across all Worker
    // instances before touching D1 (DIA-142, ADR-0043).
    const actorKey = hashIpForRateLimit(request.headers.get('cf-connecting-ip'));
    const decision = await checkGlobalRateLimit(env, actorKey, 'auth_start');
    if (!decision.allowed) {
      const retryAfter = Math.max(1, decision.retryAfterSeconds);
      return authJson(
        request,
        env,
        { error: 'rate_limited', message: 'Too many sign-in attempts', retryAfter },
        429,
        { 'retry-after': String(retryAfter) },
      );
    }
    const guestId = url.searchParams.get('guestId');
    const gHash = isGuestIdUuid(guestId) ? guestIdHash(guestId) : null;

    const state = generateOpaqueToken();
    const verifier = generateCodeVerifier();
    const nonce = generateOpaqueToken();
    const challenge = await codeChallengeS256(verifier);
    await db
      .prepare(
        `INSERT INTO auth_pending (state, provider, code_verifier, nonce, guest_id_hash, redirect_uri, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(state, provider, verifier, nonce, gHash, redirect, nowMs, nowMs + PENDING_TTL_MS)
      .run();

    const clientId = provider === 'google' ? env.OIDC_GOOGLE_CLIENT_ID! : env.OIDC_APPLE_CLIENT_ID!;
    const cfg = OIDC_PROVIDERS[provider];
    const authorizeUrl = new URL(cfg.authorizationEndpoint);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', clientId);
    authorizeUrl.searchParams.set('redirect_uri', `${new URL(request.url).origin}/api/auth/callback`);
    authorizeUrl.searchParams.set('scope', 'openid email profile');
    authorizeUrl.searchParams.set('code_challenge', challenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('state', state);
    authorizeUrl.searchParams.set('nonce', nonce);
    return new Response(null, { status: 302, headers: { location: authorizeUrl.toString() } });
  }

  if (route === 'callback' && (method === 'GET' || method === 'POST')) {
    const params = method === 'GET' ? url.searchParams : new URLSearchParams(await request.text());
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) return authJson(request, env, { error: 'invalid_callback' }, 400);
    const pendingRes = await db
      .prepare(`SELECT * FROM auth_pending WHERE state = ?`)
      .bind(state)
      .all<PendingAuthRow>();
    const pending = pendingRes.results[0];
    if (!pending || pending.expires_at <= nowMs) return authJson(request, env, { error: 'invalid_state' }, 400);
    await db.prepare(`DELETE FROM auth_pending WHERE state = ?`).bind(state).run();

    const clientId = pending.provider === 'google' ? env.OIDC_GOOGLE_CLIENT_ID! : env.OIDC_APPLE_CLIENT_ID!;
    const clientSecret =
      pending.provider === 'google' ? env.OIDC_GOOGLE_CLIENT_SECRET! : await appleClientSecret(env, nowMs);
    const fetchImpl = env.OIDC_FETCH ?? fetch;
    const tokenRes = await fetchImpl(OIDC_PROVIDERS[pending.provider].tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${new URL(request.url).origin}/api/auth/callback`,
        code_verifier: pending.code_verifier,
      }),
    });
    if (!tokenRes.ok) return authJson(request, env, { error: 'oidc_token_exchange_failed' }, 502);
    const tokenBody = (await tokenRes.json()) as { id_token?: string };
    if (!tokenBody.id_token) return authJson(request, env, { error: 'oidc_id_token_missing' }, 502);
    const claims = await verifyOidcIdToken(
      tokenBody.id_token,
      pending.provider,
      clientId,
      pending.nonce,
      nowMs,
      fetchImpl,
    );
    if (!claims) return authJson(request, env, { error: 'oidc_id_token_invalid' }, 401);

    const providerSub = String(claims.sub);
    const existing = await db
      .prepare(`SELECT * FROM accounts WHERE provider = ? AND provider_sub = ?`)
      .bind(pending.provider, providerSub)
      .all<AccountRow>();
    let account = existing.results[0];
    if (account?.deleted_at) return authJson(request, env, { error: 'account_deleted' }, 403);
    if (!account) {
      const displayName = sanitizeDisplayName(
        typeof claims.name === 'string' ? claims.name : typeof claims.email === 'string' ? claims.email.split('@')[0] : 'Player',
        'Player',
      );
      account = {
        id: generateOpaqueId('acc'),
        provider: pending.provider,
        display_name: displayName,
        mascot: 'ty',
        created_at: nowMs,
        deleted_at: null,
        delete_requested_at: null,
      };
      await db
        .prepare(
          `INSERT INTO accounts (id, provider, provider_sub, display_name, mascot, created_at, deleted_at, delete_requested_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`,
        )
        .bind(account.id, pending.provider, providerSub, account.display_name, account.mascot, account.created_at)
        .run();
    }

    const linkResult = await linkGuestToAccount(db, pending.guest_id_hash, account.id, nowMs);
    // `conflict` means this browser's guest id is already linked to a different
    // account. Sign-in still succeeds; only the device link is not transferred.
    const guestLinkStatus: GuestLinkStatus =
      pending.guest_id_hash === null ? 'none' : linkResult === 'linked' ? 'linked' : 'conflict';
    const linkedGuestHash = guestLinkStatus === 'linked' ? pending.guest_id_hash : null;

    // One-time exchange code in the redirect query (60 s TTL, single use, not a token).
    const exchangeCode = generateOpaqueToken();
    await db
      .prepare(
        `INSERT INTO auth_exchange_codes (code_hash, account_id, guest_id_hash, guest_link_status, created_at, expires_at, used_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      )
      .bind(tokenHash(exchangeCode), account.id, linkedGuestHash, guestLinkStatus, nowMs, nowMs + EXCHANGE_CODE_TTL_MS)
      .run();
    // Complete the popup flow on a tiny Worker-owned page so the static frontend
    // never receives tokens (only a 60-second single-use exchange code) and the
    // popup can close itself cleanly.
    const redirectTarget = new URL(`${new URL(request.url).origin}/api/auth/complete`);
    redirectTarget.searchParams.set('code', exchangeCode);
    redirectTarget.searchParams.set('to', pending.redirect_uri);
    return new Response(null, { status: 302, headers: { location: redirectTarget.toString() } });
  }

  if (route === 'complete' && method === 'GET') {
    const code = url.searchParams.get('code') ?? '';
    const to = url.searchParams.get('to') ?? '';
    const allowed = (env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    let targetOrigin = '';
    try {
      const parsed = new URL(to);
      const lower = parsed.origin.toLowerCase();
      const allowLocalhost = isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false);
      if (allowed.includes(lower) || (allowLocalhost && isDevLocalhostOrigin(lower))) {
        targetOrigin = parsed.origin;
      }
    } catch {
      // no valid target
    }
    const safeCode = /^[A-Za-z0-9_-]{20,}$/.test(code) ? code : '';
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Sign in</title><script>
      (function(){var code=${JSON.stringify(safeCode)},target=${JSON.stringify(targetOrigin)};
      if(code&&target&&window.opener){window.opener.postMessage({type:'zodiacludo:auth',code:code},target);}
      window.close();})();
    </script><body>Sign-in complete. You can close this window.</body></html>`;
    return new Response(html, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  if (route === 'token' && method === 'POST') {
    let body: { grant_type?: string; code?: string };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return authJson(request, env, { error: 'invalid_request' }, 400);
    }
    let accountId: string | null = null;
    let refreshRaw: string | null = null;
    // null = unknown (refresh grant or legacy row): omit the field instead of
    // claiming the guest link failed, which would show a false notice in the UI.
    let guestLinked: boolean | null = null;

    if (body.grant_type === 'authorization_code') {
      if (!body.code) return authJson(request, env, { error: 'invalid_request' }, 400);
      const codeRes = await db
        .prepare(`SELECT * FROM auth_exchange_codes WHERE code_hash = ?`)
        .bind(tokenHash(body.code))
        .all<ExchangeCodeRow>();
      const row = codeRes.results[0];
      if (!row || row.used_at !== null || row.expires_at <= nowMs) {
        return authJson(request, env, { error: 'invalid_code' }, 401);
      }
      // Atomic single-use: a concurrent exchange of the same code loses on changes = 0.
      const consumed = await db
        .prepare(
          `UPDATE auth_exchange_codes SET used_at = ?
           WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?`,
        )
        .bind(nowMs, tokenHash(body.code), nowMs)
        .run();
      if (statementChanges(consumed) !== 1) {
        return authJson(request, env, { error: 'invalid_code' }, 401);
      }
      accountId = row.account_id;
      const status = row.guest_link_status ?? (row.guest_id_hash ? 'linked' : null);
      guestLinked = status === 'linked' ? true : status === 'conflict' ? false : null;
      refreshRaw = await issueRefreshSession(db, accountId, nowMs);
    } else if (body.grant_type === 'refresh_token') {
      const rawRefresh = readRefreshCookie(request);
      // Anonymous visitor: no refresh cookie at all means there is no session to
      // restore. Answer 204 instead of 401 so a normal guest boot does not log a
      // console error (DIA-193). A cookie that is present but unknown, expired or
      // reused still falls through to the 401 paths below.
      if (!rawRefresh) {
        return new Response(null, { status: 204, headers: corsHeaders(request, env, true) });
      }
      const rotated = await rotateRefreshSession(db, rawRefresh, nowMs);
      if (!rotated.ok) {
        return authJson(
          request,
          env,
          { error: rotated.reason === 'reuse' ? 'refresh_token_reused' : 'invalid_refresh_token' },
          401,
          { 'set-cookie': clearedRefreshCookie(request) },
        );
      }
      accountId = rotated.accountId;
      refreshRaw = rotated.token;
    } else {
      return authJson(request, env, { error: 'unsupported_grant_type' }, 400);
    }

    const accRes = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(accountId).all<AccountRow>();
    const account = accRes.results[0];
    if (!account || account.deleted_at) return authJson(request, env, { error: 'account_deleted' }, 403);
    const accessToken = await signAccessToken(db, env, account, request.url, nowMs);
    if (!accessToken) return authJson(request, env, { error: 'auth_not_configured' }, 503);
    return authJson(
      request,
      env,
      {
        accessToken,
        account: accountPayload(account),
        ...(guestLinked === null ? {} : { guestLinked }),
      },
      200,
      { 'set-cookie': refreshCookie(request, refreshRaw, Math.floor(REFRESH_TOKEN_TTL_MS / 1000)) },
    );
  }

  if (route === 'logout' && method === 'POST') {
    const raw = readRefreshCookie(request);
    if (raw) {
      const row = await db
        .prepare(`SELECT family_id FROM auth_sessions WHERE token_hash = ?`)
        .bind(tokenHash(raw))
        .all<{ family_id: string }>();
      if (row.results[0]) {
        await db
          .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL`)
          .bind(nowMs, row.results[0].family_id)
          .run();
      }
    }
    return authJson(request, env, { ok: true }, 200, { 'set-cookie': clearedRefreshCookie(request) });
  }

  // All remaining routes require a valid 15-minute access JWT.
  const claims = await verifyAccessToken(db, env, request.headers.get('authorization'), request.url, nowMs);
  if (!claims) return authJson(request, env, { error: 'unauthorized' }, 401);
  const accRes = await db.prepare(`SELECT * FROM accounts WHERE id = ?`).bind(claims.sub).all<AccountRow>();
  const account = accRes.results[0];
  if (!account || account.deleted_at) return authJson(request, env, { error: 'unauthorized' }, 401);

  if (route === 'me' && method === 'GET') {
    return authJson(request, env, { account: accountPayload(account) });
  }

  if (route === 'link-guest' && method === 'POST') {
    let body: { guestId?: string };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return authJson(request, env, { error: 'invalid_request' }, 400);
    }
    if (!isGuestIdUuid(body.guestId)) return authJson(request, env, { error: 'invalid_guest_id' }, 400);
    const result = await linkGuestToAccount(db, guestIdHash(body.guestId), account.id, nowMs);
    // The account session is still valid when the guest id belongs to another
    // account: return 200 with `guestLinked:false` instead of a hard 409 so the
    // client keeps the signed-in session and can tell the user their device data
    // was not merged.
    return authJson(
      request,
      env,
      {
        ok: result === 'linked',
        guestLinked: result === 'linked',
        ...(result === 'conflict' ? { error: 'guest_link_conflict' } : {}),
      },
      200,
    );
  }

  if (route === 'ws-ticket' && method === 'POST') {
    const ticket = generateOpaqueToken();
    await db
      .prepare(
        `INSERT INTO auth_ws_tickets (ticket_hash, account_id, created_at, expires_at, used_at)
         VALUES (?, ?, ?, ?, NULL)`,
      )
      .bind(tokenHash(ticket), account.id, nowMs, nowMs + WS_TICKET_TTL_MS)
      .run();
    return authJson(request, env, { ticket, expiresAt: nowMs + WS_TICKET_TTL_MS });
  }

  if (route === 'delete' && method === 'POST') {
    // docs/40 §xoá tài khoản: soft-delete now (invalidates sessions), scrub personal
    // fields, and hard-purge auth/link leftovers on the 30-day cron sweep. Leaderboard
    // and match results stay anonymously attached to the opaque account id.
    await db
      .prepare(`UPDATE accounts SET delete_requested_at = ?, deleted_at = ?, display_name = 'Deleted player', provider_sub = ? WHERE id = ?`)
      .bind(nowMs, nowMs, `deleted:${account.id}`, account.id)
      .run();
    await db
      .prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL`)
      .bind(nowMs, account.id)
      .run();
    await db.prepare(`DELETE FROM guest_account_links WHERE account_id = ?`).bind(account.id).run();
    return authJson(request, env, { ok: true, deleteRequestedAt: nowMs, purgeBy: nowMs + REFRESH_TOKEN_TTL_MS }, 200, {
      'set-cookie': clearedRefreshCookie(request),
    });
  }

  return authJson(request, env, { error: 'not_found' }, 404);
}

/** Consume a single-use WebSocket ticket from `hello.accountTicket`; returns the bound accountId. */
export async function consumeWsTicket(
  db: D1DatabaseLike,
  ticket: unknown,
  nowMs: number,
): Promise<string | null> {
  if (typeof ticket !== 'string' || ticket.length < 20) return null;
  const hash = tokenHash(ticket);
  const res = await db
    .prepare(`SELECT * FROM auth_ws_tickets WHERE ticket_hash = ?`)
    .bind(hash)
    .all<{ account_id: string; expires_at: number; used_at: number | null }>();
  const row = res.results[0];
  if (!row || row.used_at !== null || row.expires_at <= nowMs) return null;
  const consumed = await db
    .prepare(
      `UPDATE auth_ws_tickets SET used_at = ?
       WHERE ticket_hash = ? AND used_at IS NULL AND expires_at > ?`,
    )
    .bind(nowMs, hash, nowMs)
    .run();
  if (statementChanges(consumed) !== 1) return null;
  return row.account_id;
}

/** Final hard purge of deleted accounts after the 30-day window (docs/33, docs/40, test-sec-008). */
export async function purgeDeletedAccounts(db: D1DatabaseLike, nowMs: number): Promise<void> {
  const stale = await db
    .prepare(`SELECT id FROM accounts WHERE delete_requested_at IS NOT NULL AND delete_requested_at <= ?`)
    .bind(nowMs - REFRESH_TOKEN_TTL_MS)
    .all<{ id: string }>();
  for (const row of stale.results) {
    await db.prepare(`DELETE FROM auth_sessions WHERE account_id = ?`).bind(row.id).run();
    await db.prepare(`DELETE FROM guest_account_links WHERE account_id = ?`).bind(row.id).run();
    await db.prepare(`DELETE FROM auth_ws_tickets WHERE account_id = ?`).bind(row.id).run();
    await db.prepare(`DELETE FROM auth_exchange_codes WHERE account_id = ?`).bind(row.id).run();
    await db.prepare(`DELETE FROM accounts WHERE id = ?`).bind(row.id).run();
  }
}
