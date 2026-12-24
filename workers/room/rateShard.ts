import {
  E2E_RATE_LIMIT_MULTIPLIER,
  RATE_LIMIT_RULES,
  RateLimiter,
  type RateLimitRuleKey,
  isE2eRateRelaxed,
  redactForLog,
} from './security.ts';

/**
 * Global rate-limit shard Durable Object (ADR-0043, docs/32, docs/40).
 *
 * `RoomCore` keeps its per-room limiter (chat, snapshot, reconnect, and the cheap
 * per-room create/join guard), but those counters live inside the room DO — a new
 * room code is a new DO with empty buckets, so `create_10m` / `create_day` /
 * `join_10m` never add up globally. This shard is addressed by the **actor** key
 * (guest id or hashed IP), not by room code, so every room creation/join from the
 * same actor hits the same counters.
 *
 * Counters are persisted to DO storage so an eviction between attempts does not
 * reset the window. No raw IP is stored: keys are hashed by the caller.
 */

const STORAGE_KEY_RATE_SHARD = 'rate_shard_v1';

export type GlobalRateLimitKind = 'create' | 'join' | 'lookup' | 'auth_start';

export const GLOBAL_RATE_LIMIT_RULES: Record<GlobalRateLimitKind, readonly RateLimitRuleKey[]> = {
  create: ['create_10m', 'create_day'],
  join: ['join_10m'],
  lookup: ['lookup_1m'],
  // OAuth start inserts an `auth_pending` row on every call, so cap it globally per
  // hashed IP before D1 is touched (DIA-142; extends ADR-0043).
  auth_start: ['auth_start_10m', 'auth_start_day'],
};

export interface RateShardStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete?(key: string): Promise<void>;
}

export interface RateShardStateLike {
  storage: RateShardStorageLike;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}

export interface RateShardDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  rule?: RateLimitRuleKey;
}

export interface RateShardDurableObjectStubLike {
  fetch(request: Request): Promise<Response>;
}

export interface RateShardNamespaceLike {
  idFromName(name: string): { toString(): string };
  get(id: { toString(): string }): RateShardDurableObjectStubLike;
}

export class RateLimitShardDurableObject {
  private readonly state: RateShardStateLike;
  private limiter: RateLimiter | null = null;

  constructor(state: RateShardStateLike) {
    this.state = state;
  }

  private async ensureLimiter(): Promise<RateLimiter> {
    if (this.limiter) return this.limiter;
    const limiter = new RateLimiter();
    const saved = await this.state.storage.get(STORAGE_KEY_RATE_SHARD);
    limiter.restore(saved);
    this.limiter = limiter;
    return limiter;
  }

  private evaluate(
    limiter: RateLimiter,
    actorKey: string,
    kind: GlobalRateLimitKind,
    nowMs: number,
    relaxed: boolean,
  ): RateShardDecision {
    for (const rule of GLOBAL_RATE_LIMIT_RULES[kind]) {
      // Dev-only E2E relaxation raises the ceiling (never the window). Production
      // requests carry relaxed=false, so the override is undefined and limits are
      // exactly RATE_LIMIT_RULES (DIA-181).
      const limitOverride = relaxed ? RATE_LIMIT_RULES[rule].limit * E2E_RATE_LIMIT_MULTIPLIER : undefined;
      const res = limiter.check(actorKey, rule, nowMs, limitOverride);
      if (!res.allowed) {
        return { allowed: false, retryAfterSeconds: res.retryAfterSeconds, rule };
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async fetch(request: Request): Promise<Response> {
    let body: { actorKey?: unknown; kind?: unknown; relaxed?: unknown };
    try {
      body = (await request.json()) as { actorKey?: unknown; kind?: unknown; relaxed?: unknown };
    } catch {
      return json({ allowed: false, retryAfterSeconds: 1 }, 400);
    }
    const actorKey = typeof body.actorKey === 'string' ? body.actorKey.trim() : '';
    const kind =
      body.kind === 'create' || body.kind === 'join' || body.kind === 'lookup' || body.kind === 'auth_start'
        ? body.kind
        : null;
    // Only the in-worker caller sets this, derived from dev-only env flags; the shard
    // is never exposed as a public HTTP route, so an external client cannot forge it.
    const relaxed = body.relaxed === true;
    if (actorKey === '' || !kind) {
      return json({ allowed: false, retryAfterSeconds: 1 }, 400);
    }

    const decision = await this.state.blockConcurrencyWhile(async () => {
      const limiter = await this.ensureLimiter();
      const nowMs = Date.now();
      const result = this.evaluate(limiter, actorKey, kind, nowMs, relaxed);
      // Purge buckets older than the 24h create_day window before persisting so a
      // one-off actor's hashed key/timestamps never linger indefinitely (req-sec-007).
      limiter.prune(nowMs);
      const snapshot = limiter.serialize();
      if (Object.keys(snapshot.buckets).length === 0) {
        // Nothing left to remember: drop the stored snapshot instead of keeping an empty row.
        if (this.state.storage.delete) await this.state.storage.delete(STORAGE_KEY_RATE_SHARD);
        else await this.state.storage.put(STORAGE_KEY_RATE_SHARD, snapshot);
      } else {
        // Persist on every attempt: both allowed (new timestamp) and denied (strike
        // counter) attempts mutate the bucket.
        await this.state.storage.put(STORAGE_KEY_RATE_SHARD, snapshot);
      }
      return result;
    });

    return json(decision, 200);
  }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * Ask the global shard whether this actor may create/join. Fails open when the
 * binding is absent (older deploy) or the shard errors: the per-room limiter is
 * still enforced by `RoomCore`, and availability beats a hard outage on abuse
 * control (logged and redacted for follow-up).
 */
export async function checkGlobalRateLimit(
  env: {
    RATE_SHARD?: RateShardNamespaceLike;
    ALLOW_LOCALHOST_ORIGINS?: string;
    E2E_RATE_LIMIT_RELAXED?: string;
  },
  actorKey: string,
  kind: GlobalRateLimitKind,
): Promise<RateShardDecision> {
  const namespace = env.RATE_SHARD;
  if (!namespace) return { allowed: true, retryAfterSeconds: 0 };
  // Dev-only relaxation (DIA-181): inert unless both ALLOW_LOCALHOST_ORIGINS and
  // E2E_RATE_LIMIT_RELAXED are explicitly enabled, so production limits never change.
  const relaxed = isE2eRateRelaxed(env);
  try {
    const stub = namespace.get(namespace.idFromName(actorKey));
    const res = await stub.fetch(
      new Request('https://rate-shard.internal/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actorKey, kind, relaxed }),
      }),
    );
    if (!res.ok) return { allowed: true, retryAfterSeconds: 0 };
    const data = (await res.json()) as Partial<RateShardDecision>;
    if (data.allowed === false) {
      return {
        allowed: false,
        retryAfterSeconds: typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : 1,
        rule: data.rule,
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  } catch (err) {
    console.error(
      JSON.stringify(
        redactForLog({
          event: 'rate_shard_unavailable',
          kind,
          error: err instanceof Error ? err.message : 'unknown',
        }),
      ),
    );
    return { allowed: true, retryAfterSeconds: 0 };
  }
}
