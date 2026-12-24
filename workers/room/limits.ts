/**
 * HTTP-layer limits for the Worker entry module.
 *
 * These constants MUST live outside `workers/room/index.ts`: workerd treats every
 * value export of the entry module as a handler (`function or ExportedHandler`),
 * so exporting a plain number there crashes the runtime at startup with
 * "Incorrect type for map entry". CI #150/#151 failed exactly this way.
 */

/** Bound a single replay response so a long match cannot pull an unbounded event log (DIA-161). */
export const REPLAY_EVENT_LIMIT = 5000;

/** Short TTL for the unauthenticated leaderboard read model (DIA-162). */
export const LEADERBOARD_CACHE_BROWSER_S = 30;
export const LEADERBOARD_CACHE_EDGE_S = 60;