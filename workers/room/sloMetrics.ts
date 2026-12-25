/**
 * SLI aggregation for req-ops-004 (DIA-129, docs/41).
 *
 * RoomDurableObject accumulates one in-memory 5-minute bucket per room and flushes it to
 * D1 `slo_samples` on bucket rollover. No D1 write happens on the command hot path; a
 * failed flush is logged and never blocks gameplay, so telemetry is best-effort.
 *
 * Definitions (matching docs/41 and config/slo-alerts.json):
 * - command_success_rate: 100 * WS frames answered without `type: 'error'` / total frames.
 * - event_latency_ms: p95 over cumulative latency histogram of WS frame handling (ms).
 * - reconnect_success_rate / reconnect_failure_rate: hello frames that resumed a seat.
 */
import type { ServerToClientMessage } from '../../src/game/protocol.ts';
import type { D1DatabaseLike } from './db.ts';

export const SLO_BUCKET_MS = 5 * 60 * 1000;
export const LATENCY_BOUNDARIES_MS = [50, 100, 200, 300, 500, 800, 1200, 2000, 5000] as const;

export interface SloOutcomeLike {
  direct: ServerToClientMessage[];
  reconnectAttempt?: boolean;
}

export interface SloBucket {
  bucketStart: number;
  commandsTotal: number;
  commandsSuccess: number;
  /** Cumulative counts of frames whose latency <= LATENCY_BOUNDARIES_MS[i]. */
  latencyHist: number[];
  reconnectAttempts: number;
  reconnectSuccess: number;
  reconnectFailures: number;
}

interface SloSampleRow {
  commands_total: number;
  commands_success: number;
  latency_hist_json: string;
  reconnect_attempts: number;
  reconnect_success: number;
  reconnect_failures: number;
}

export function bucketStartFor(nowMs: number): number {
  return Math.floor(nowMs / SLO_BUCKET_MS) * SLO_BUCKET_MS;
}

export function createSloBucket(nowMs: number): SloBucket {
  return {
    bucketStart: bucketStartFor(nowMs),
    commandsTotal: 0,
    commandsSuccess: 0,
    latencyHist: LATENCY_BOUNDARIES_MS.map(() => 0),
    reconnectAttempts: 0,
    reconnectSuccess: 0,
    reconnectFailures: 0,
  };
}

export function hasErrorOutcome(direct: readonly ServerToClientMessage[]): boolean {
  return direct.some((message) => message.type === 'error');
}

export function recordSloOutcome(
  bucket: SloBucket,
  outcome: SloOutcomeLike,
  latencyMs: number,
  nowMs: number,
): SloBucket {
  const current = bucket.bucketStart === bucketStartFor(nowMs) ? bucket : createSloBucket(nowMs);
  current.commandsTotal += 1;
  const failed = hasErrorOutcome(outcome.direct);
  if (!failed) current.commandsSuccess += 1;
  const bounded = Number.isFinite(latencyMs) ? Math.max(0, latencyMs) : 0;
  LATENCY_BOUNDARIES_MS.forEach((boundary, index) => {
    if (bounded <= boundary) current.latencyHist[index] += 1;
  });
  if (outcome.reconnectAttempt) {
    current.reconnectAttempts += 1;
    if (!failed && outcome.direct.some((message) => message.type === 'welcome')) {
      current.reconnectSuccess += 1;
    } else {
      current.reconnectFailures += 1;
    }
  }
  return current;
}

/** Approximate percentile from cumulative histogram bins; returns the low edge of the bin. */
export function percentileFromHistogram(hist: readonly number[], percentile: number): number | null {
  let running = 0;
  const cumulative = hist.map((value) => {
    running = Math.max(running, Number.isFinite(Number(value)) ? Number(value) : 0);
    return running;
  });
  const total = running;
  if (total <= 0) return null;
  const rank = Math.ceil((percentile / 100) * total);
  for (let index = 0; index < LATENCY_BOUNDARIES_MS.length; index += 1) {
    if ((cumulative[index] ?? 0) >= rank) return LATENCY_BOUNDARIES_MS[index];
  }
  return LATENCY_BOUNDARIES_MS[LATENCY_BOUNDARIES_MS.length - 1];
}

export function parseLatencyHist(json: string | null | undefined): number[] {
  if (!json) return LATENCY_BOUNDARIES_MS.map(() => 0);
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed) || parsed.length !== LATENCY_BOUNDARIES_MS.length) {
      return LATENCY_BOUNDARIES_MS.map(() => 0);
    }
    return parsed.map((value) => (Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0));
  } catch {
    return LATENCY_BOUNDARIES_MS.map(() => 0);
  }
}

/** Merge into any existing row for the same bucket/room so a DO restart cannot lose prior samples. */
export async function flushSloBucket(db: D1DatabaseLike, bucket: SloBucket, roomCode: string): Promise<void> {
  if (bucket.commandsTotal === 0) return;
  const existing = await db
    .prepare(
      `SELECT commands_total, commands_success, latency_hist_json, reconnect_attempts,
              reconnect_success, reconnect_failures
       FROM slo_samples WHERE bucket_start = ? AND room_code = ?`,
    )
    .bind(bucket.bucketStart, roomCode)
    .all<SloSampleRow>();
  const prev = existing.results[0];
  const prevHist = parseLatencyHist(prev?.latency_hist_json);
  const mergedHist = bucket.latencyHist.map((count, index) => count + (prevHist[index] ?? 0));
  await db
    .prepare(
      `INSERT OR REPLACE INTO slo_samples
        (bucket_start, room_code, commands_total, commands_success, latency_hist_json,
         reconnect_attempts, reconnect_success, reconnect_failures)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      bucket.bucketStart,
      roomCode,
      bucket.commandsTotal + (prev?.commands_total ?? 0),
      bucket.commandsSuccess + (prev?.commands_success ?? 0),
      JSON.stringify(mergedHist),
      bucket.reconnectAttempts + (prev?.reconnect_attempts ?? 0),
      bucket.reconnectSuccess + (prev?.reconnect_success ?? 0),
      bucket.reconnectFailures + (prev?.reconnect_failures ?? 0),
    )
    .run();
}
