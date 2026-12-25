import { PROTOCOL_SUBPROTOCOL, PROTOCOL_VERSION, type ServerToClientMessage } from '../../src/game/protocol.ts';
import {
  RESUME_COOKIE_MAX_AGE_S,
  consumeWsTicket,
  handleAuthRequest,
  purgeDeletedAccounts,
  readResumeCookie,
  resumeCookie,
  verifyAccessToken,
  type AuthEnv,
} from './auth.ts';
import { RoomCore, type ChatDeltaState, type PersistedRoomState } from './core.ts';
import { LEADERBOARD_MIN_GAMES, flushArchiveToD1, isoWeekKey, type D1DatabaseLike } from './db.ts';
// HTTP limits live in ./limits.ts: workerd rejects non-handler value exports
// from the entry module ("Incorrect type for map entry"), so they must not be
// exported here (CI #150/#151 regression).
import { LEADERBOARD_CACHE_BROWSER_S, LEADERBOARD_CACHE_EDGE_S, REPLAY_EVENT_LIMIT } from './limits.ts';
import { checkGlobalRateLimit, type GlobalRateLimitKind } from './rateShard.ts';
import {
  bucketStartFor,
  createSloBucket,
  flushSloBucket,
  recordSloOutcome,
  type SloOutcomeLike,
} from './sloMetrics.ts';
import {
  generateResumeToken,
  hashIpForRateLimit,
  hashResumeToken,
  isAllowedOrigin,
  isResumeToken,
  isWorkerFlagEnabled,
  isWorkerOriginGatedRoute,
  normalizeRoomCode,
  parseAllowedOrigins,
  redactForLog,
  urlContainsForbiddenTokenParam,
} from './security.ts';

/**
 * Cloudflare Worker + RoomDurableObject adapter (docs/30, docs/32, docs/33, docs/40).
 *
 * - Routes every room request directly via `env.ROOM.idFromName(roomCode)` (never KV or D1).
 * - Rejects resume tokens in URL query strings (`q-009`, `req-sec-011`).
 * - Validates every room route (WebSocket upgrade + public lookup) against `ALLOWED_ORIGINS`;
 *   loopback origins only while `ALLOW_LOCALHOST_ORIGINS` is set (dev/E2E). The room, replay
 *   and leaderboard routes are refused in the Worker itself so a foreign Origin never wakes a
 *   Room object or reaches D1.
 * - Rate limits `GET /api/rooms/:code` per hashed IP so room codes cannot be enumerated cheaply.
 * - Persists finished matches and event logs to D1 in parameterized batches <= 100 rows.
 */

export type { D1PreparedStatementLike, D1DatabaseLike } from './db.ts';

interface DurableObjectIdLike {
  toString(): string;
}

interface DurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

interface WebSocketLike {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  accept?(): void;
  serializeAttachment?(attachment: unknown): void;
  deserializeAttachment?(): unknown;
}

interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete?(key: string): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number): Promise<void>;
}

interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  acceptWebSocket?(ws: WebSocketLike, tags?: string[]): void;
  getWebSockets?(): WebSocketLike[];
}

export interface Env extends AuthEnv {
  ROOM: DurableObjectNamespaceLike;
  PUBLIC_REPLAY_ENABLED?: string;
  /** Kill switch for online rooms (docs/41); default-on when absent. */
  ONLINE_ENABLED?: string;
  /** Chat kill switch (docs/41); default-on when absent. */
  CHAT_ENABLED?: string;
  /** Leaderboard read endpoint (docs/41); default-off until v1.2. */
  LEADERBOARD_ENABLED?: string;
}

const STORAGE_KEY_ROOM = 'room_state_v2';
/** Chat-only delta key (DIA-163): bounded, never holds full game state. */
const STORAGE_KEY_CHAT = 'room_chat_v1';

/**
 * Loopback origins are trusted only while `ALLOW_LOCALHOST_ORIGINS` is explicitly enabled
 * (local `wrangler dev` + the online E2E worker). Default-off: on production the only
 * accepted origins are the ones listed in `ALLOWED_ORIGINS` (req-sec-002).
 */
function isDevLocalhostEnabled(env: Env): boolean {
  return isWorkerFlagEnabled(env.ALLOW_LOCALHOST_ORIGINS, false);
}

/**
 * Verify that the caller of GET /api/matches/:id/replay is a participant in that
 * match (risk-012, ADR-0042, q-009): the resume token arrives as `Bearer <token>`
 * or in the HttpOnly resume cookie (risk-016), is hashed, and is compared with the
 * hash archived in `match_players.participant_token_hash`. The raw token never
 * enters a URL or log. Used by older match archives where the column is NULL, so
 * nobody can view them.
 */
async function isReplayParticipant(
  db: D1DatabaseLike,
  matchId: string,
  authorization: string | null,
  cookieResumeToken: string | null = null,
): Promise<boolean> {
  const bearer = authorization
    ? /^Bearer\s+([A-Za-z0-9_-]{20,})$/i.exec(authorization.trim())?.[1] ?? null
    : null;
  const presented = bearer ?? cookieResumeToken;
  if (!presented) return false;
  const tokenHash = hashResumeToken(presented);
  const res = await db
    .prepare(`SELECT 1 FROM match_players WHERE match_id = ? AND participant_token_hash = ? LIMIT 1`)
    .bind(matchId, tokenHash)
    .all();
  return res.results.length > 0;
}

function jsonResponse(
  body: unknown,
  status = 200,
  corsOrigin?: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  };
  if (corsOrigin) {
    headers['access-control-allow-origin'] = corsOrigin;
    headers['vary'] = 'Origin';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export class RoomDurableObject {
  private readonly state: DurableObjectStateLike;
  private readonly env: Env;
  private core: RoomCore | null = null;
  private readonly sockets = new Map<string, WebSocketLike>();
  private sloBucket: ReturnType<typeof createSloBucket> | null = null;

  constructor(state: DurableObjectStateLike, env: Env) {
    this.state = state;
    this.env = env;
  }

  /** Flush a finished 5-minute bucket to D1; telemetry failures never break gameplay. */
  private async flushSloBucketIfRolled(roomCode: string, nowMs: number): Promise<void> {
    const bucket = this.sloBucket;
    if (!bucket || bucket.bucketStart >= bucketStartFor(nowMs)) return;
    this.sloBucket = null;
    try {
      await flushSloBucket(this.env.DB, bucket, roomCode);
    } catch (err) {
      console.error(
        JSON.stringify(
          redactForLog({
            event: 'd1_slo_flush_failed',
            error: err instanceof Error ? err.message : 'unknown',
          }),
        ),
      );
    }
  }

  private async recordSlo(roomCode: string, outcome: SloOutcomeLike, latencyMs: number, nowMs: number): Promise<void> {
    await this.flushSloBucketIfRolled(roomCode, nowMs);
    this.sloBucket = recordSloOutcome(this.sloBucket ?? createSloBucket(nowMs), outcome, latencyMs, nowMs);
  }

  private async ensureCore(roomCode: string): Promise<RoomCore> {
    if (this.core) return this.core;
    const saved = await this.state.storage.get<PersistedRoomState>(STORAGE_KEY_ROOM);
    const core = new RoomCore(roomCode, saved ?? null, {
      chatEnabled: isWorkerFlagEnabled(this.env.CHAT_ENABLED),
    });
    // Overlay chat-only writes that happened after the last full state commit (DIA-163).
    const chatDelta = await this.state.storage.get<ChatDeltaState>(STORAGE_KEY_CHAT);
    core.applyChatDelta(chatDelta);
    this.core = core;
    return core;
  }

  private async commitAndDispatch(
    core: RoomCore,
    senderSocket: WebSocketLike | null,
    outcome: ReturnType<RoomCore['handleRawMessage']>,
  ): Promise<void> {
    // Persist BEFORE broadcasting (docs/32: never broadcast uncommitted state).
    if (core.getLifecycle() === 'expired') {
      await this.state.storage.deleteAll();
    } else {
      if (outcome.chatDelta) {
        // Chat is append-only into a bounded 50-message ring: writing the full room
        // state on every line made chat the dominant storage cost (DIA-163).
        await this.state.storage.put(STORAGE_KEY_CHAT, core.serializeChatDelta());
      } else {
        if (outcome.mutated) {
          await this.state.storage.put(STORAGE_KEY_ROOM, core.serialize());
          // Only a full commit may clear the chat delta; a read-only snapshot or
          // ping must leave pending chat writes intact (DIA-163).
          if (this.state.storage.delete) await this.state.storage.delete(STORAGE_KEY_CHAT);
        }
      }
      // A Durable Object has one storage alarm slot, so every batch that leaves the room alive
      // must re-arm it. Non-mutating handlers (a `ping` refreshing `lastContactAt`, a snapshot
      // read) used to skip this: the object then slept on an alarm that no longer matched the
      // live deadlines, and the turn timer, heartbeat timeout, seat hold and bot steps stalled.
      // Mutating batches may arm at `now` on purpose (a bot seat plays immediately); read-only
      // and chat-only batches only arm a strictly-future deadline so neither can wake in a loop.
      const nowMs = Date.now();
      const mayArmNow = outcome.mutated && !outcome.chatDelta;
      if (outcome.nextAlarmAt !== null && (mayArmNow || outcome.nextAlarmAt > nowMs)) {
        await this.state.storage.setAlarm(outcome.nextAlarmAt);
      }
    }

    if (outcome.replaceConnectionId) {
      const oldSocket = this.sockets.get(outcome.replaceConnectionId);
      if (oldSocket) {
        const replacedMsg: ServerToClientMessage = {
          v: PROTOCOL_VERSION,
          type: 'error',
          code: 'session_replaced',
          message: 'Session replaced by a newer connection',
        };
        try {
          oldSocket.send(JSON.stringify(replacedMsg));
          oldSocket.close(1000, 'session_replaced');
        } catch {
          // Ignore closed socket errors.
        }
        this.sockets.delete(outcome.replaceConnectionId);
      }
    }

    for (const msg of outcome.broadcast) {
      const encoded = JSON.stringify(msg);
      for (const ws of this.getActiveSockets()) {
        try {
          ws.send(encoded);
        } catch {
          // Client will resync via snapshot on reconnect.
        }
      }
    }

    if (senderSocket) {
      for (const msg of outcome.direct) {
        try {
          senderSocket.send(JSON.stringify(msg));
        } catch {
          // Ignore closed socket errors.
        }
      }
    }

    if (outcome.archiveReady) {
      try {
        await flushArchiveToD1(this.env.DB, outcome.archiveReady);
      } catch (err) {
        console.error(
          JSON.stringify(
            redactForLog({
              event: 'd1_archive_failed',
              matchId: outcome.archiveReady.match.id,
              error: err instanceof Error ? err.message : 'unknown',
            }),
          ),
        );
      }
    }

    if (outcome.reportReady) {
      try {
        await this.env.DB.prepare(
          `INSERT INTO reports (id, reporter_id, target_id, match_id, message_seq, message_text, category, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
        )
          .bind(
            outcome.reportReady.id,
            outcome.reportReady.reporterId,
            outcome.reportReady.targetId,
            outcome.reportReady.matchId,
            outcome.reportReady.messageSeq,
            outcome.reportReady.messageText,
            outcome.reportReady.category,
            outcome.reportReady.createdAt,
          )
          .run();
      } catch (err) {
        console.error(
          JSON.stringify(
            redactForLog({
              event: 'd1_report_failed',
              reportId: outcome.reportReady.id,
              error: err instanceof Error ? err.message : 'unknown',
            }),
          ),
        );
      }
    }
  }

  private getActiveSockets(): WebSocketLike[] {
    if (this.state.getWebSockets) {
      return this.state.getWebSockets();
    }
    return Array.from(this.sockets.values());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.split('/').filter(Boolean);
    const roomCode = normalizeRoomCode(segments[segments.length - 1] ?? '');
    if (!roomCode) {
      return jsonResponse({ error: 'invalid_room_code' }, 400);
    }

    const origin = request.headers.get('origin');
    const allowedOrigins = parseAllowedOrigins(this.env.ALLOWED_ORIGINS);
    // req-sec-002 covers every room route, so the gate runs before any branch that reads
    // room state: `GET /api/rooms/:code` used to answer foreign origins (docs/30, docs/40).
    // The Worker now refuses the same request earlier (isWorkerOriginGatedRoute); this check
    // stays as defence in depth for a direct call and for a route the Worker gate misses.
    if (!isAllowedOrigin(origin, allowedOrigins, isDevLocalhostEnabled(this.env))) {
      return jsonResponse({ error: 'origin_not_allowed' }, 403);
    }
    const corsOrigin = origin;

    if (url.pathname.startsWith('/api/rooms/')) {
      const core = await this.ensureCore(roomCode);
      return jsonResponse(core.getPublicLookup(), 200, corsOrigin);
    }

    // Reject WebSocket upgrade carrying resume tokens in URL (q-009, req-sec-011).
    if (urlContainsForbiddenTokenParam(request.url)) {
      return jsonResponse({ error: 'token_in_url_forbidden' }, 400, corsOrigin);
    }
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse({ error: 'expected_websocket' }, 426, corsOrigin);
    }

    const requestedProto = request.headers.get('sec-websocket-protocol') ?? '';
    const supportsV2 = requestedProto
      .split(',')
      .map((p) => p.trim())
      .includes(PROTOCOL_SUBPROTOCOL);
    if (!supportsV2) {
      return jsonResponse({ error: 'unsupported_subprotocol', supported: [PROTOCOL_SUBPROTOCOL] }, 400);
    }

    // v1.2: an optional 15-minute access JWT on the upgrade binds the seat to a
    // verified account (ranked eligibility). An invalid token is rejected rather
    // than silently downgraded to guest.
    let accountId: string | null = null;
    const authHeader = request.headers.get('authorization');
    if (authHeader) {
      const claims = await verifyAccessToken(this.env.DB, this.env, authHeader, request.url, Date.now());
      if (!claims) return jsonResponse({ error: 'invalid_account_token' }, 401, corsOrigin);
      accountId = claims.sub;
    }

    await this.ensureCore(roomCode);
    const pairCtor = (globalThis as unknown as { WebSocketPair?: new () => { 0: WebSocketLike; 1: WebSocketLike } }).WebSocketPair;
    if (!pairCtor) {
      return jsonResponse({ error: 'websocket_unavailable' }, 500);
    }

    // Resume token (risk-016): the browser sends the HttpOnly cookie set by
    // POST /api/resume-session; mint one here as a fallback for direct clients.
    const cookieResumeToken = readResumeCookie(request);
    const resumeToken = isResumeToken(cookieResumeToken) ? cookieResumeToken : generateResumeToken();

    const pair = new pairCtor();
    const client = pair[0];
    const server = pair[1];
    const connectionId = crypto.randomUUID();
    // Stable per-IP hash (docs/40: IP only ever stored as a hash). It must not depend
    // on `connectionId`, otherwise every socket gets a fresh bucket and per-actor
    // limits never trigger.
    const ipHash = hashIpForRateLimit(request.headers.get('cf-connecting-ip'));

    this.sockets.set(connectionId, server);
    if (this.state.acceptWebSocket) {
      this.state.acceptWebSocket(server, [connectionId]);
      server.serializeAttachment?.({ connectionId, roomCode, clientIpKey: ipHash, accountId, resumeToken });
    } else {
      server.accept?.();
    }

    return new Response(null, {
      status: 101,
      headers: {
        'sec-websocket-protocol': PROTOCOL_SUBPROTOCOL,
        // Refresh the cookie on every connect; ignored by browsers that refuse
        // cookies on a 101, since POST /api/resume-session already set it.
        'set-cookie': resumeCookie(request, resumeToken),
      },
      // @ts-expect-error Cloudflare Workers runtime extension.
      webSocket: client,
    });
  }

  async webSocketMessage(ws: WebSocketLike, rawMessage: string | ArrayBuffer): Promise<void> {
    const attachment = (ws.deserializeAttachment?.() ?? {}) as {
      connectionId?: string;
      roomCode?: string;
      clientIpKey?: string;
      accountId?: string | null;
      resumeToken?: string | null;
    };
    const roomCode = attachment.roomCode ?? 'AAAAAA';
    const connectionId = attachment.connectionId ?? 'unknown';
    const clientIpKey = attachment.clientIpKey ?? 'anon';
    const resumeToken = isResumeToken(attachment.resumeToken) ? attachment.resumeToken : null;
    let accountId: string | null = attachment.accountId ?? null;
    this.sockets.set(connectionId, ws);
    const startedAt = Date.now();

    const text =
      typeof rawMessage === 'string'
        ? rawMessage
        : new TextDecoder().decode(new Uint8Array(rawMessage));

    const globalLimitError = await this.enforceGlobalRateLimit(text, clientIpKey);
    if (globalLimitError) {
      try {
        ws.send(JSON.stringify(globalLimitError));
      } catch {
        // Socket already gone; nothing to do.
      }
      await this.recordSlo(roomCode, { direct: [globalLimitError] }, Date.now() - startedAt, Date.now());
      return;
    }

    // v1.2 browser path: WebSocket cannot carry an Authorization header, so the
    // client fetches a single-use ticket via POST /api/auth/ws-ticket and sends it
    // inside the `hello` frame (never in a URL or log).
    if (!accountId) {
      try {
        const parsed = JSON.parse(text) as { type?: unknown; accountTicket?: unknown };
        if (parsed && parsed.type === 'hello' && parsed.accountTicket !== undefined) {
          const bound = await consumeWsTicket(this.env.DB, parsed.accountTicket, Date.now());
          if (!bound) {
            const invalidTicket: ServerToClientMessage = {
              v: PROTOCOL_VERSION,
              type: 'error',
              code: 'invalid_token',
              message: 'Account ticket is invalid or expired',
            };
            try {
              ws.send(JSON.stringify(invalidTicket));
            } catch {
              // Socket already gone.
            }
            await this.recordSlo(roomCode, { direct: [invalidTicket] }, Date.now() - startedAt, Date.now());
            return;
          }
          accountId = bound;
        }
      } catch {
        // Malformed JSON is handled by RoomCore with the normal protocol error.
      }
    }

    let sloOutcome: ReturnType<RoomCore['handleRawMessage']> | null = null;
    await this.state.blockConcurrencyWhile(async () => {
      const core = await this.ensureCore(roomCode);
      // A DO that hibernated (or was evicted) wakes with an empty in-memory connection
      // registry while the client's socket is still open; rebuild the link from the
      // persisted seat <-> connectionId pair so commands keep working.
      core.rehydrateConnection(connectionId, clientIpKey);
      sloOutcome = core.handleRawMessage(connectionId, text, clientIpKey, Date.now(), accountId, resumeToken);
      await this.commitAndDispatch(core, ws, sloOutcome);
    });
    if (sloOutcome) {
      await this.recordSlo(roomCode, sloOutcome, Date.now() - startedAt, Date.now());
    }
  }

  /**
   * Apply the cross-room create/join limits before the room DO touches state
   * (ADR-0043). Room-scoped counters cannot see a new room code, so a caller who
   * picks a fresh code every time would never hit `create_10m` / `create_day`.
   * Resume handshakes are exempt: they are guarded by `reconnect_1m` in the room.
   */
  private async enforceGlobalRateLimit(
    rawText: string,
    clientIpKey: string,
  ): Promise<ServerToClientMessage | null> {
    if (!this.env.RATE_SHARD) return null;
    let parsed: { type?: unknown; intent?: unknown; guestId?: unknown; resumeToken?: unknown };
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      return null; // Malformed payloads are rejected by RoomCore with the normal error.
    }
    if (!parsed || parsed.type !== 'hello' || parsed.resumeToken) return null;
    const kind: GlobalRateLimitKind | null =
      parsed.intent === 'create' ? 'create' : parsed.intent === 'join' ? 'join' : null;
    if (!kind) return null;

    // `guestId` is self-declared by the client, so it cannot be the only identity:
    // rotating it would mint a fresh bucket every time. Always count the hashed IP
    // bucket and, when a guest id is supplied, its bucket too — either one denying
    // stops the request.
    const guestId = typeof parsed.guestId === 'string' && parsed.guestId.trim() !== '' ? parsed.guestId.trim() : null;
    const actorKeys = guestId && guestId !== clientIpKey ? [clientIpKey, guestId] : [clientIpKey];
    for (const actorKey of actorKeys) {
      const decision = await checkGlobalRateLimit(this.env, actorKey, kind);
      if (decision.allowed) continue;
      const message =
        decision.rule === 'create_day'
          ? 'Daily room creation limit reached'
          : decision.rule === 'join_10m'
            ? 'Join rate limit reached'
            : 'Room creation limit reached';
      return {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'rate_limited',
        message,
        retryAfter: decision.retryAfterSeconds,
      };
    }
    return null;
  }

  async webSocketClose(ws: WebSocketLike): Promise<void> {
    const attachment = (ws.deserializeAttachment?.() ?? {}) as { connectionId?: string; roomCode?: string };
    if (attachment.connectionId) {
      this.sockets.delete(attachment.connectionId);
    }
    await this.flushSloBucketIfRolled(attachment.roomCode ?? 'AAAAAA', Date.now());
  }

  async alarm(): Promise<void> {
    await this.state.blockConcurrencyWhile(async () => {
      // Reuse the live core when this instance already holds it: rebuilding from
      // storage would drop the in-memory connection registry (`connections`) and
      // every still-open socket would start failing with `invalid_token`.
      if (!this.core) {
        const saved = await this.state.storage.get<PersistedRoomState>(STORAGE_KEY_ROOM);
        if (!saved) return;
        this.core = await this.ensureCore(saved.roomCode);
      }
      const outcome = this.core.processTimers(Date.now());
      await this.commitAndDispatch(this.core, null, outcome);
      await this.flushSloBucketIfRolled(this.core.getRoomCode(), Date.now());
    });
  }
}

// Re-exported so wrangler can bind the class as a Durable Object (ADR-0043).
export { RateLimitShardDurableObject } from './rateShard.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const allowedOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
    const corsOrigin =
      origin && isAllowedOrigin(origin, allowedOrigins, isDevLocalhostEnabled(env)) ? origin : null;

    if (request.method === 'OPTIONS') {
      if (!corsOrigin) return new Response(null, { status: 403 });
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': corsOrigin,
          // Auth POST routes (/api/auth/token, link-guest, ws-ticket, logout, delete)
          // are cross-origin from the Pages build, use JSON bodies and send
          // credentials: 'include', so the browser preflights and requires both POST
          // and allow-credentials on this response; without either sign-in fails silently.
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type, authorization',
          'access-control-allow-credentials': 'true',
          vary: 'Origin',
        },
      });
    }

    // Health check endpoint.
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, protocol: PROTOCOL_SUBPROTOCOL }, 200, corsOrigin);
    }

    // Origin gate hoist (req-sec-002, req-be-009): the Room object already refuses a
    // disallowed Origin before reading state, but reaching it instantiates the object, and
    // the replay/leaderboard routes only ever reached D1. A request that carries an Origin
    // the Worker rejects is answered here instead; a request with no Origin (non-browser
    // tooling) still falls through to the existing checks so nothing new is refused.
    if (origin && !corsOrigin && isWorkerOriginGatedRoute(url.pathname)) {
      return jsonResponse({ error: 'origin_not_allowed' }, 403);
    }

    // Mint/refresh the HttpOnly resume cookie (risk-016). The static Pages app
    // cannot set a cookie for the Worker origin, so it calls this once before
    // opening the room WebSocket; the token never reaches JavaScript.
    if (url.pathname === '/api/resume-session' && request.method === 'POST') {
      if (!corsOrigin) return jsonResponse({ error: 'origin_not_allowed' }, 403);
      const existing = readResumeCookie(request);
      const token = isResumeToken(existing) ? existing : generateResumeToken();
      return new Response(null, {
        status: 204,
        headers: {
          'set-cookie': resumeCookie(request, token, RESUME_COOKIE_MAX_AGE_S),
          'access-control-allow-origin': corsOrigin,
          'access-control-allow-credentials': 'true',
          'cache-control': 'no-store',
          vary: 'Origin',
        },
      });
    }

    // v1.2 account / OIDC routes (docs/40).
    const authResponse = await handleAuthRequest(request, url, env);
    if (authResponse) return authResponse;

    // Replay endpoint (docs/30, docs/33, ADR-0042): parameterized D1 query, strips resume
    // tokens. The flag is a rollout gate, never a public switch: even when enabled, the
    // endpoint stays fail-closed unless the caller proves membership via Authorization.
    const replayMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/replay$/);
    if (replayMatch && request.method === 'GET') {
      const replayCors = corsOrigin ? { 'access-control-allow-credentials': 'true' } : undefined;
      if (env.PUBLIC_REPLAY_ENABLED !== 'true') {
        return jsonResponse({ error: 'replay_forbidden' }, 403, corsOrigin, replayCors);
      }
      const matchId = replayMatch[1];
      if (!(await isReplayParticipant(env.DB, matchId, request.headers.get('authorization'), readResumeCookie(request)))) {
        return jsonResponse({ error: 'replay_forbidden' }, 403, corsOrigin, replayCors);
      }
      const matchRes = await env.DB.prepare(
        `SELECT id, room_code, dice_mode, rules_version, started_at, ended_at, reason, human_winner_seat, ranking_eligible, replay_expires_at
         FROM matches WHERE id = ?`,
      )
        .bind(matchId)
        .all<{
          id: string;
          rules_version: string;
          replay_expires_at: number | null;
        }>();
      const row = matchRes.results[0];
      if (!row || (row.replay_expires_at !== null && row.replay_expires_at < Date.now())) {
        return jsonResponse({ error: 'replay_unavailable' }, 404, corsOrigin, replayCors);
      }
      // Fetch one extra row to know whether the cap was hit without a second query.
      const eventsRes = await env.DB.prepare(
        `SELECT seq, type, at, v, actor, payload FROM match_events WHERE match_id = ? ORDER BY seq ASC LIMIT ?`,
      )
        .bind(matchId, REPLAY_EVENT_LIMIT + 1)
        .all();
      const truncated = eventsRes.results.length > REPLAY_EVENT_LIMIT;
      const events = truncated ? eventsRes.results.slice(0, REPLAY_EVENT_LIMIT) : eventsRes.results;
      return jsonResponse({ match: row, events, truncated }, 200, corsOrigin, replayCors);
    }

    // Leaderboard is a v1.2 read model behind a Worker var (docs/41); default off.
    if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
      if (!isWorkerFlagEnabled(env.LEADERBOARD_ENABLED, false)) {
        return jsonResponse({ error: 'leaderboard_disabled' }, 403, corsOrigin);
      }
      // Short edge/browser TTL instead of no-store: score updates are visible within
      // one minute, while opening the board does not hit D1 on every request (DIA-162).
      const cacheApi = (
        globalThis as unknown as {
          caches?: { default?: { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> } };
        }
      ).caches?.default;
      const cacheKey = new Request(url.toString(), {
        method: 'GET',
        headers: origin ? { origin } : undefined,
      });
      if (cacheApi) {
        const hit = await cacheApi.match(cacheKey);
        if (hit) return hit;
      }
      const rows = await env.DB.prepare(
        `SELECT l.account_id, l.points, l.games, l.wins, l.updated_at, a.display_name, a.mascot
         FROM leaderboard l LEFT JOIN accounts a ON a.id = l.account_id
         WHERE l.games >= ?
         ORDER BY l.points DESC, l.wins DESC, l.games DESC LIMIT 100`,
      )
        .bind(LEADERBOARD_MIN_GAMES)
        .all();
      const res = jsonResponse({ entries: rows.results }, 200, corsOrigin, {
        'cache-control': `public, max-age=${LEADERBOARD_CACHE_BROWSER_S}, s-maxage=${LEADERBOARD_CACHE_EDGE_S}, stale-while-revalidate=30`,
      });
      if (cacheApi) {
        try {
          await cacheApi.put(cacheKey, res.clone());
        } catch {
          // A cache write failure must never break the leaderboard read.
        }
      }
      return res;
    }

    // Room lookup & WebSocket upgrade: strict `idFromName(roomCode)` routing (no KV/D1 lookup).
    const roomMatch = url.pathname.match(/^\/(?:api\/rooms|room)\/([^/]+)$/);
    // Kill switch (docs/41): `online` is a Worker var toggled by a deploy, never KV (docs/32).
    // /health stays available so monitors can observe a disabled-but-healthy Worker.
    if (roomMatch && !isWorkerFlagEnabled(env.ONLINE_ENABLED)) {
      return jsonResponse({ error: 'online_disabled' }, 503, corsOrigin);
    }
    if (roomMatch) {
      if (urlContainsForbiddenTokenParam(request.url)) {
        return jsonResponse({ error: 'token_in_url_forbidden' }, 400, corsOrigin);
      }
      const roomCode = normalizeRoomCode(roomMatch[1]);
      if (!roomCode) {
        return jsonResponse({ error: 'invalid_room_code' }, 400, corsOrigin);
      }
      // Room enumeration defence (req-sec-002, req-be-009): `GET /api/rooms/:code` is
      // unauthenticated and every hit wakes a Durable Object, so cap it per hashed client IP
      // in the global shard (ADR-0043) before routing. Keyed by IP rather than guestId
      // because a lookup carries no guest identity, and checked in the Worker rather than
      // the room object so a sweep does not pay for the objects it probes.
      if (request.method === 'GET' && url.pathname.startsWith('/api/rooms/')) {
        const actorKey = hashIpForRateLimit(request.headers.get('cf-connecting-ip'));
        const decision = await checkGlobalRateLimit(env, actorKey, 'lookup');
        if (!decision.allowed) {
          const retryAfter = Math.max(1, decision.retryAfterSeconds);
          return jsonResponse(
            { error: 'rate_limited', message: 'Too many room lookups', retryAfter },
            429,
            corsOrigin,
            { 'retry-after': String(retryAfter) },
          );
        }
      }
      const id = env.ROOM.idFromName(roomCode);
      const stub = env.ROOM.get(id);
      return stub.fetch(request);
    }

    return jsonResponse({ error: 'not_found' }, 404, corsOrigin);
  },

  /** Scheduled retention sweep matching docs/33 (30d replays, 90d reports, 8w pair_history, 2y matches, 30d account purge). */
  async scheduled(_controller: { scheduledTime: number }, env: Env): Promise<void> {
    const now = Date.now();
    const ninetyDaysAgo = now - 90 * 24 * 60 * 60 * 1000;
    const twoYearsAgo = now - 730 * 24 * 60 * 60 * 1000;
    const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
    const eightWeeksAgoWeek = isoWeekKey(now - 8 * 7 * 24 * 60 * 60 * 1000);

    await env.DB.batch([
      env.DB.prepare(
        `DELETE FROM match_events WHERE match_id IN (SELECT id FROM matches WHERE replay_expires_at IS NOT NULL AND replay_expires_at < ?)`,
      ).bind(now),
      env.DB.prepare(
        `DELETE FROM reports WHERE status != 'open' AND resolved_at IS NOT NULL AND resolved_at < ?`,
      ).bind(ninetyDaysAgo),
      env.DB.prepare(`DELETE FROM pair_history WHERE season_week < ?`).bind(eightWeeksAgoWeek),
      env.DB.prepare(
        `DELETE FROM match_players WHERE match_id IN (SELECT id FROM matches WHERE ended_at IS NOT NULL AND ended_at < ?)`,
      ).bind(twoYearsAgo),
      env.DB.prepare(`DELETE FROM matches WHERE ended_at IS NOT NULL AND ended_at < ?`).bind(twoYearsAgo),
      env.DB.prepare(`DELETE FROM auth_sessions WHERE expires_at < ?`).bind(now),
      env.DB.prepare(
        `DELETE FROM guest_account_links WHERE unlinked_at IS NOT NULL AND unlinked_at < ?`,
      ).bind(ninetyDaysAgo),
      env.DB.prepare(
        `DELETE FROM signing_keys WHERE status = 'retired' AND retired_at IS NOT NULL AND retired_at < ?`,
      ).bind(ninetyDaysAgo),
      env.DB.prepare(`DELETE FROM auth_pending WHERE expires_at < ?`).bind(now),
      env.DB.prepare(`DELETE FROM auth_exchange_codes WHERE expires_at < ? OR used_at IS NOT NULL AND used_at < ?`).bind(now, ninetyDaysAgo),
      env.DB.prepare(`DELETE FROM auth_ws_tickets WHERE expires_at < ? OR used_at IS NOT NULL AND used_at < ?`).bind(now, ninetyDaysAgo),
    ]);
    // Keep 8 days of 5-minute SLI buckets (7-day reconnect window + 1 day buffer).
    // Separate from the main batch so a Worker deployed before migration 0005 cannot
    // stall the other retention deletes.
    try {
      await env.DB.prepare(`DELETE FROM slo_samples WHERE bucket_start < ?`).bind(eightDaysAgo).run();
    } catch (err) {
      console.error(
        JSON.stringify(
          redactForLog({
            event: 'd1_slo_retention_failed',
            error: err instanceof Error ? err.message : 'unknown',
          }),
        ),
      );
    }
    await purgeDeletedAccounts(env.DB, now);
  },
};
