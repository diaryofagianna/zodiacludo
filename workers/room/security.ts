import { sha256Hex } from '../../src/game/crypto.ts';
import { MAX_CHAT_LENGTH, ROOM_CODE_ALPHABET } from '../../src/game/protocol.ts';

/**
 * Security, sanitization, rate limiting, and safe logging helpers for the Worker / DO.
 * Aligned with `docs/30`, `docs/31`, and `docs/40-security-fair-play-privacy.md`.
 */

const ROOM_CODE_STRICT_RE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{6}$`);
// Cố ý khớp ký tự điều khiển để loại bỏ chúng khỏi chat/tên (sanitize req-sec);
// đó là mục đích của regex nên tắt cảnh báo no-control-regex tại đây.
// oxlint-disable-next-line eslint/no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]/g;
const URL_LIKE_RE = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|gg|vn|ru|xyz|me)\b)/i;
const HTML_TAG_RE = /<[^>]*>/g;
const DIACRITICS_RE = /[\u0300-\u036f]/g;
const HEX_64_RE = /^[0-9a-f]{64}$/i;

/**
 * Homoglyph and leetspeak folding for VI/EN/RU moderation (DIA-188, docs/40).
 * Cyrillic/Greek look-alikes fold to Latin so "cука" matches "cyka", while native
 * Cyrillic profanity is also checked separately before folding (`хуй` must not
 * become the common Vietnamese name `huy`).
 */
const MODERATION_HOMOGLYPHS: Record<string, string> = {
  // Cyrillic (keys are Cyrillic code points, values are Latin look-alikes)
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', к: 'k',
  // Greek
  α: 'a', ε: 'e', ο: 'o', ρ: 'p', ι: 'i', ν: 'v', τ: 't', χ: 'x',
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(MODERATION_HOMOGLYPHS).join('')}]`, 'gu');
// `1` is deliberately excluded: it can stand for either `i` or `l` and is handled
// by the compact/short-term matchers below.
const MODERATION_LEET_MAP: Record<string, string> = {
  '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's',
};
const LEET_RE = new RegExp(`[${Object.keys(MODERATION_LEET_MAP).join('')}]`, 'g');

/** Multi-word phrases matched on word boundaries after folding (VI/EN). */
const BLOCKED_PHRASES_NORMALIZED = [
  'dit me', 'du ma', 'con dit', 'vai lon', 'vai loz', 'fuck you', 'son of a bitch',
];

/** Short abbreviations: arbitrary non-letter separators between characters (d.m, v 1, d*m). */
const SHORT_BLOCKED_TERMS = ['dm', 'vl', 'vcl', 'dml'];
const SHORT_TERM_PATTERNS = new Map(
  SHORT_BLOCKED_TERMS.map((term) => [
    term,
    new RegExp(
      `(?<![a-z])${term
        .split('')
        .map((ch) => (ch === 'l' ? '[l1]' : ch === 'i' ? '[i1]' : ch))
        .join('[^a-z]*')}(?![a-z])`,
    ),
  ]),
);

/** Single-word terms matched on separator-stripped compact forms (f u c k, d.i.t m.e). */
const BLOCKED_COMPACT_TERMS = [
  'fuck', 'shit', 'bitch', 'asshole', 'motherfucker', 'cunt', 'nigger', 'faggot', 'bastard',
  'ditme', 'duma', 'vailon', 'vailoz',
  'cyka', 'blyat', 'blyad', 'pizda', 'eban', 'yoban', 'zhopa',
];

/** Native Cyrillic terms checked before homoglyph folding, with separators removed. */
const BLOCKED_CYRILLIC_TERMS = [
  'сука', 'блять', 'блядь', 'хуй', 'пизда', 'ебан', 'ёбан', 'член', 'мудак', 'долбоеб',
];

export const RATE_LIMIT_RULES = {
  create_10m: { limit: 5, windowMs: 10 * 60 * 1000 },
  create_day: { limit: 20, windowMs: 24 * 60 * 60 * 1000 },
  join_10m: { limit: 20, windowMs: 10 * 60 * 1000 },
  chat_10s: { limit: 5, windowMs: 10 * 1000 },
  reaction_10s: { limit: 10, windowMs: 10 * 1000 },
  report_1m: { limit: 10, windowMs: 60 * 1000 },
  snapshot_1m: { limit: 30, windowMs: 60 * 1000 },
  reconnect_1m: { limit: 30, windowMs: 60 * 1000 },
  // `GET /api/rooms/:code` is unauthenticated and wakes a Durable Object, so it needs a
  // per-actor ceiling or room codes can be enumerated cheaply (docs/30, docs/40).
  lookup_1m: { limit: 60, windowMs: 60 * 1000 },
  // `GET /api/auth/start` writes a row into `auth_pending` for every unauthenticated
  // call; cap it per hashed IP via the global shard before any D1 write (DIA-142).
  auth_start_10m: { limit: 10, windowMs: 10 * 60 * 1000 },
  auth_start_day: { limit: 30, windowMs: 24 * 60 * 60 * 1000 },
} as const;

/** Exact `application/json` media type (parameters such as `charset` allowed). */
export function hasJsonContentType(request: Request): boolean {
  const raw = request.headers.get('content-type');
  if (!raw) return false;
  return raw.split(';', 1)[0].trim().toLowerCase() === 'application/json';
}

export type RateLimitRuleKey = keyof typeof RATE_LIMIT_RULES;

export const PENALTY_COOLDOWN_MS = 15 * 60 * 1000;
export const PENALTY_STRIKE_THRESHOLD = 5;

/** Normalize and validate a 6-character room code using the ambiguity-free 32-char alphabet (docs/30, docs/31). */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  return ROOM_CODE_STRICT_RE.test(upper) ? upper : null;
}

/**
 * Check Origin header against the configured allowlist (req-sec-002).
 *
 * The localhost/127.0.0.1 bypass is a development convenience only and is opt-in:
 * `allowLocalhost` defaults to false so a production deploy that forgets the variable
 * never trusts a loopback origin, which would hand CORS + redirect targets to any local
 * process on the user's machine. Call `isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false)`.
 */
export function isAllowedOrigin(
  originHeader: string | null,
  allowedOrigins: readonly string[],
  allowLocalhost = false,
): boolean {
  if (!originHeader || originHeader.trim() === '') return false;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

  const normalized = parsed.origin.toLowerCase();
  for (const candidate of allowedOrigins) {
    const trimmed = candidate.trim().toLowerCase();
    if (trimmed && trimmed === normalized) return true;
  }

  if (allowLocalhost && parsed.protocol === 'http:') {
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return true;
    }
  }
  return false;
}

/**
 * Loopback origins accepted only while `ALLOW_LOCALHOST_ORIGINS` is enabled — used by the
 * OAuth CORS, redirect_uri and postMessage target checks in auth.ts, which cannot reuse
 * `isAllowedOrigin` because they compare against a plain origin string.
 */
export function isDevLocalhostOrigin(origin: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin.toLowerCase());
}

export function parseAllowedOrigins(envValue: string | undefined): string[] {
  if (!envValue) return [];
  return envValue
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Worker routes whose handling wakes a Room object or reads D1, so a disallowed browser
 * Origin must be refused before routing there (req-sec-002, req-be-009). `/health` is absent
 * so monitors keep observing a disabled Worker, and `/api/auth/*` is absent because
 * `/api/auth/config` answers every Origin by design and the OIDC routes carry their own checks.
 */
const WORKER_ORIGIN_GATE_RE =
  /^(?:\/api\/rooms\/[^/]+|\/room\/[^/]+|\/api\/matches\/[a-zA-Z0-9_-]+\/replay|\/api\/leaderboard)$/;

export function isWorkerOriginGatedRoute(pathname: string): boolean {
  return WORKER_ORIGIN_GATE_RE.test(pathname);
}

/**
 * Runtime feature flags are Worker environment variables (docs/41), never KV (docs/32).
 * Default-on so a missing variable cannot silently disable the game on a partial deploy.
 */
export function isWorkerFlagEnabled(value: string | undefined, defaultValue = true): boolean {
  if (value === undefined || value.trim() === '') return defaultValue;
  const normalized = value.trim().toLowerCase();
  return normalized !== 'false' && normalized !== '0' && normalized !== 'off';
}

/**
 * Ceiling multiplier applied to the global rate-limit rules ONLY for the local
 * E2E worker (DIA-181). The online suite creates up to ~9 rooms per run from one
 * hashed IP (test-e2e-021 retries with fresh rooms), which exhausts the production
 * `create_10m` budget of 5 and rate-limits later tests. This raises the ceilings
 * for dev/E2E without touching production limits.
 */
export const E2E_RATE_LIMIT_MULTIPLIER = 10;

/**
 * Whether the dev-only rate-limit relaxation is active. Requires BOTH flags to be
 * explicitly enabled: `E2E_RATE_LIMIT_RELAXED` and `ALLOW_LOCALHOST_ORIGINS`. The
 * latter is itself dev-only and off in production (req-sec-002), so the relaxation
 * is provably inert on any production deploy even if the relaxed flag were set.
 */
export function isE2eRateRelaxed(env: {
  ALLOW_LOCALHOST_ORIGINS?: string;
  E2E_RATE_LIMIT_RELAXED?: string;
}): boolean {
  return (
    isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false) &&
    isWorkerFlagEnabled(env.E2E_RATE_LIMIT_RELAXED, false)
  );
}

/** Normalize Unicode, strip Vietnamese diacritics, fold homoglyphs and common leetspeak (docs/40, DIA-188). */
export function normalizeForModeration(input: string): string {
  return input
    .normalize('NFKD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(HOMOGLYPH_RE, (ch) => MODERATION_HOMOGLYPHS[ch] ?? ch)
    .replace(LEET_RE, (ch) => MODERATION_LEET_MAP[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsBlockedTerm(input: string): boolean {
  const normalized = normalizeForModeration(input);
  const padded = ` ${normalized.replace(/[^a-z]+/g, ' ').trim()} `;
  if (BLOCKED_PHRASES_NORMALIZED.some((phrase) => padded.includes(` ${phrase} `))) return true;
  for (const pattern of SHORT_TERM_PATTERNS.values()) {
    if (pattern.test(normalized)) return true;
  }
  // Drop separators so inserted spaces, dots and punctuation collapse onto the canonical
  // terms; `1` is expanded to both `i` and `l` (`d1t m3` → `ditme`, `v1` → `vl`).
  const kept = normalized.replace(/[^a-z1]+/g, '').replace(LEET_RE, (ch) => MODERATION_LEET_MAP[ch] ?? ch);
  const compacts = [kept.replace(/1/g, 'i'), kept.replace(/1/g, 'l')];
  if (BLOCKED_COMPACT_TERMS.some((term) => compacts.some((compact) => compact.includes(term)))) return true;
  const cyrillic = input
    .normalize('NFKD')
    .replace(DIACRITICS_RE, '')
    .toLowerCase()
    .replace(/[^а-яё]+/g, '');
  return BLOCKED_CYRILLIC_TERMS.some((term) => cyrillic.includes(term));
}

export interface SanitizeResult {
  ok: boolean;
  value: string;
  reason?: 'empty' | 'too_long' | 'contains_html' | 'contains_link' | 'blocked_term';
}

/** Sanitize chat text as plain text only (no HTML, no links, <= 120 chars, no control chars). */
export function sanitizeChatText(raw: unknown, maxLength = MAX_CHAT_LENGTH): SanitizeResult {
  if (typeof raw !== 'string') return { ok: false, value: '', reason: 'empty' };
  const stripped = raw.normalize('NFC').replace(CONTROL_CHARS_RE, '').trim();
  if (!stripped) return { ok: false, value: '', reason: 'empty' };
  if (HTML_TAG_RE.test(stripped)) {
    HTML_TAG_RE.lastIndex = 0;
    return { ok: false, value: '', reason: 'contains_html' };
  }
  const cleaned = stripped;
  if (cleaned.length > maxLength) return { ok: false, value: '', reason: 'too_long' };
  if (URL_LIKE_RE.test(cleaned)) return { ok: false, value: '', reason: 'contains_link' };
  if (containsBlockedTerm(cleaned)) return { ok: false, value: '', reason: 'blocked_term' };
  return { ok: true, value: cleaned };
}

/** Sanitize player display names with the same plain-text rules (max 24 chars). */
export function sanitizeDisplayName(raw: unknown, fallback = 'Player'): string {
  const result = sanitizeChatText(raw, 24);
  return result.ok ? result.value : fallback;
}

/** Generate a cryptographically random 256-bit opaque resume token (base64url, no padding). */
export function generateResumeToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/** Hash a resume token before storing it in DO storage (never store raw tokens, docs/32). */
export function hashResumeToken(token: string): string {
  return sha256Hex(token);
}

/** Hình dạng resume token do `generateResumeToken` sinh (base64url của 32 byte). */
export function isResumeToken(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(value);
}

/**
 * Derive the stable, non-reversible actor key used for rate limiting from the raw
 * `cf-connecting-ip` header (docs/40: IP is stored only as a hash, never raw).
 * The key must be stable across rooms/connections, otherwise per-actor limits
 * reset on every new room code or socket.
 */
export function hashIpForRateLimit(rawIp: string | null | undefined): string {
  const ip = (rawIp ?? '').trim();
  if (ip === '') return 'anon';
  return `ip_${sha256Hex(`ip:${ip}`).slice(0, 24)}`;
}

/** Constant-time SHA-256 hex digest comparison for resume tokens. */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (!HEX_64_RE.test(a) || !HEX_64_RE.test(b)) return false;
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  let diff = 0;
  for (let i = 0; i < la.length; i++) {
    diff |= la.charCodeAt(i) ^ lb.charCodeAt(i);
  }
  return diff === 0;
}

/** Generate a random opaque ID (matchId, cmdId fallback, rollId). */
export function generateOpaqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/** Generate a 256-bit hex CSPRNG match seed (server-side only, never exposed before matchended). */
export function generateMatchSeed(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const SENSITIVE_LOG_KEYS = new Set([
  'accesstoken',
  'refreshtoken',
  'resumetoken',
  'token',
  'seed',
  'email',
  'ip',
  'clientip',
  'authorization',
  'cookie',
  'text',
  'chattext',
  'messagetext',
]);

/** Ensure sensitive fields never enter structured logs (req-sec-007, req-sec-011, test-sec-009). */
export function redactForLog(entry: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (SENSITIVE_LOG_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = redactForLog(value as Record<string, unknown>);
      continue;
    }
    out[key] = value;
  }
  return out;
}

/** Reject URLs that attempt to pass resume tokens or secrets in query strings (q-009, req-sec-011). */
export function urlContainsForbiddenTokenParam(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    for (const key of parsed.searchParams.keys()) {
      const lower = key.toLowerCase();
      if (lower === 'token' || lower === 'resumetoken' || lower === 'resume_token' || lower === 'access_token') {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export interface RateBucketState {
  timestamps: number[];
  strikes: number;
  blockedUntil: number;
}

export interface RateCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimiterSnapshot {
  buckets: Record<string, RateBucketState>;
}

/** In-memory/DO-serializable sliding-window rate limiter matching docs/40 (never uses KV). */
export class RateLimiter {
  private readonly buckets = new Map<string, RateBucketState>();

  /** Plain-JSON snapshot for Durable Object storage (keeps counters across evictions). */
  serialize(): RateLimiterSnapshot {
    const buckets: Record<string, RateBucketState> = {};
    for (const [key, state] of this.buckets.entries()) {
      buckets[key] = {
        timestamps: [...state.timestamps],
        strikes: state.strikes,
        blockedUntil: state.blockedUntil,
      };
    }
    return { buckets };
  }

  /** Restore a snapshot produced by `serialize()`; unknown shapes are ignored. */
  restore(snapshot: unknown): void {
    this.buckets.clear();
    if (!snapshot || typeof snapshot !== 'object') return;
    const raw = (snapshot as RateLimiterSnapshot).buckets;
    if (!raw || typeof raw !== 'object') return;
    for (const [key, state] of Object.entries(raw)) {
      if (!state || !Array.isArray(state.timestamps)) continue;
      this.buckets.set(key, {
        timestamps: state.timestamps.filter((ts) => typeof ts === 'number'),
        strikes: typeof state.strikes === 'number' ? state.strikes : 0,
        blockedUntil: typeof state.blockedUntil === 'number' ? state.blockedUntil : 0,
      });
    }
  }

  check(bucketKey: string, rule: RateLimitRuleKey, nowMs: number, limitOverride?: number): RateCheckResult {
    const cfg = RATE_LIMIT_RULES[rule];
    // Dev-only E2E relaxation may raise the ceiling; the window is never changed.
    const limit = limitOverride ?? cfg.limit;
    const key = `${rule}:${bucketKey}`;
    let state = this.buckets.get(key);
    if (!state) {
      state = { timestamps: [], strikes: 0, blockedUntil: 0 };
      this.buckets.set(key, state);
    }

    if (state.blockedUntil > nowMs) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((state.blockedUntil - nowMs) / 1000)),
      };
    }

    const cutoff = nowMs - cfg.windowMs;
    state.timestamps = state.timestamps.filter((ts) => ts > cutoff);

    if (state.timestamps.length >= limit) {
      state.strikes += 1;
      if (state.strikes >= PENALTY_STRIKE_THRESHOLD) {
        state.blockedUntil = nowMs + PENALTY_COOLDOWN_MS;
        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(PENALTY_COOLDOWN_MS / 1000),
        };
      }
      const oldest = state.timestamps[0] ?? nowMs;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + cfg.windowMs - nowMs) / 1000)),
      };
    }

    state.timestamps.push(nowMs);
    if (state.strikes > 0 && state.timestamps.length === 1) {
      state.strikes = 0;
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Purge buckets older than 24 hours so IP/guest rate-limit state never lingers (req-sec-007). */
  prune(nowMs: number): void {
    const maxWindowMs = RATE_LIMIT_RULES.create_day.windowMs;
    for (const [key, state] of this.buckets.entries()) {
      const latest = state.timestamps[state.timestamps.length - 1] ?? 0;
      if (state.blockedUntil <= nowMs && nowMs - latest > maxWindowMs) {
        this.buckets.delete(key);
      }
    }
  }
}

/** Check whether a raw client JSON payload attempts to inject dice values (req-sec-012). */
export function hasClientSuppliedDice(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  return 'dice' in obj || 'diceValues' in obj || 'rollValue' in obj || 'seed' in obj;
}

/** Check CSP string contains no unsafe-eval and keeps script-src 'self' (req-sec-003). */
export function validateCspHeader(csp: string): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const lower = csp.toLowerCase();
  const scriptMatch = lower.match(/script-src\s+([^;]+)/);
  if (!scriptMatch) {
    issues.push('missing script-src directive');
  } else {
    const directive = scriptMatch[1];
    if (directive.includes("'unsafe-eval'")) issues.push("script-src allows 'unsafe-eval'");
    if (directive.includes("'unsafe-inline'")) issues.push("script-src allows 'unsafe-inline'");
    if (!directive.includes("'self'")) issues.push("script-src missing 'self'");
  }
  if (lower.includes("'unsafe-eval'")) {
    issues.push("CSP allows 'unsafe-eval'");
  }
  return { valid: issues.length === 0, issues };
}
