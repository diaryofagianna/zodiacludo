import type { MatchArchivePayload } from './core.ts';

/**
 * D1 read-model helpers (docs/32, docs/33, docs/40, ADR-0008).
 *
 * All writes happen after `matchended` (never on the command hot path), use
 * parameterized statements in batches <= 100 rows, and are idempotent by matchId.
 * The leaderboard scoring pipeline is applied here so both the RoomDurableObject
 * and offline tests exercise the exact same anti-farming rules.
 */

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  run(): Promise<unknown>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export const D1_BATCH_LIMIT = 100;
export const RATING_PAIR_LIMIT_PER_WEEK = 3;
export const RATING_MIN_DISTINCT_OPPONENTS = 3;
export const LEADERBOARD_MIN_GAMES = 10;

/** ISO 8601 week key, e.g. `2026-W51`, matching `pair_history.season_week` (docs/33). */
export function isoWeekKey(epochMs: number): string {
  const date = new Date(epochMs);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function sortedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

interface PairRow {
  account_a: string;
  account_b: string;
  rated_games: number;
}

/**
 * Anti-farming gate (docs/33 §chống cày điểm, docs/40 risk-011):
 * - at most 3 rated games per account pair per ISO week;
 * - at least 3 distinct opponents per participant in that week.
 * A match that fails the gate is still archived (with ranking_eligible = 0 and
 * points_earned = 0), but contributes nothing to `leaderboard` or `pair_history`.
 */
export async function passesAntiFarmingGate(
  db: D1DatabaseLike,
  seasonWeek: string,
  accountIds: readonly string[],
): Promise<boolean> {
  const unique = Array.from(new Set(accountIds.filter((id) => typeof id === 'string' && id.length > 0)));
  if (unique.length < 2) return false;
  const pairCounts = new Map<string, number>();
  const opponents = new Map<string, Set<string>>();
  for (const id of unique) opponents.set(id, new Set());

  for (const id of unique) {
    const res = await db
      .prepare(
        `SELECT account_a, account_b, rated_games FROM pair_history
         WHERE season_week = ? AND (account_a = ? OR account_b = ?)`,
      )
      .bind(seasonWeek, id, id)
      .all<PairRow>();
    for (const row of res.results) {
      const [a, b] = sortedPair(row.account_a, row.account_b);
      pairCounts.set(`${a}\u0000${b}`, row.rated_games);
      if (row.rated_games > 0) {
        opponents.get(id)?.add(a === id ? b : a);
      }
    }
  }

  // Every pair in this match must stay under the weekly cap, and every participant
  // must reach the minimum distinct-opponent count after this match is counted.
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const [a, b] = sortedPair(unique[i], unique[j]);
      if ((pairCounts.get(`${a}\u0000${b}`) ?? 0) >= RATING_PAIR_LIMIT_PER_WEEK) return false;
      opponents.get(a)?.add(b);
      opponents.get(b)?.add(a);
    }
  }
  for (const id of unique) {
    if ((opponents.get(id)?.size ?? 0) < RATING_MIN_DISTINCT_OPPONENTS) return false;
  }
  return true;
}

/**
 * Idempotent archive flush (docs/33): writes `matches`, `match_players`, and
 * `match_events`, then applies the ADR-0008 leaderboard scoring pipeline when
 * `ranking_eligible = 1` and the anti-farming gate passes.
 */
export async function flushArchiveToD1(db: D1DatabaseLike, archive: MatchArchivePayload): Promise<void> {
  const existing = await db
    .prepare(`SELECT 1 FROM matches WHERE id = ?`)
    .bind(archive.match.id)
    .all();
  if (existing.results.length > 0) return;

  let rankingEligible = archive.match.rankingEligible;
  let players = archive.players;

  if (rankingEligible === 1) {
    const accountIds = players
      .filter((p) => p.seatType === 'human' && p.accountId !== null)
      .map((p) => p.accountId as string);
    const seasonWeek = isoWeekKey(archive.match.endedAt);
    if (!(await passesAntiFarmingGate(db, seasonWeek, accountIds))) {
      rankingEligible = 0;
      players = players.map((p) => ({ ...p, pointsEarned: 0 }));
    }
  }

  const matchStmt = db
    .prepare(
      `INSERT OR IGNORE INTO matches
        (id, room_code, dice_mode, rules_version, started_at, ended_at, reason, human_winner_seat, ranking_eligible, replay_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      archive.match.id,
      archive.match.roomCode,
      archive.match.diceMode,
      archive.match.rulesVersion,
      archive.match.startedAt,
      archive.match.endedAt,
      archive.match.reason,
      archive.match.humanWinnerSeat,
      rankingEligible,
      archive.match.replayExpiresAt,
    );

  const playerStmts = players.map((p) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO match_players
          (match_id, seat, account_id, seat_type, controller, human_status, completed, progress_points, rank, tied_rank, points_earned, participant_token_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        p.matchId,
        p.seat,
        p.accountId,
        p.seatType,
        p.controller,
        p.humanStatus,
        p.completed,
        p.progressPoints,
        p.rank,
        p.tiedRank,
        p.pointsEarned,
        p.participantTokenHash,
      ),
  );

  await db.batch([matchStmt, ...playerStmts]);

  for (let i = 0; i < archive.events.length; i += D1_BATCH_LIMIT) {
    const chunk = archive.events.slice(i, i + D1_BATCH_LIMIT);
    await db.batch(
      chunk.map((ev) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO match_events (match_id, seq, type, at, v, actor, payload)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(ev.matchId, ev.seq, ev.type, ev.at, ev.v, ev.actor, ev.payload),
      ),
    );
  }

  if (rankingEligible !== 1) return;

  // ADR-0008: 1 -> 3, 2 -> 2, 3 -> 1, 4 / forfeited -> 0. Only accounts earn points.
  // Aggregate per account so a single account can never be credited twice in one match.
  const byAccount = new Map<string, { points: number; games: number; wins: number }>();
  for (const p of players) {
    if (p.accountId === null || p.seatType !== 'human') continue;
    const agg = byAccount.get(p.accountId) ?? { points: 0, games: 0, wins: 0 };
    agg.points += p.pointsEarned;
    agg.games += 1;
    if (p.rank === 1) agg.wins += 1;
    byAccount.set(p.accountId, agg);
  }
  const leaderboardStmts = Array.from(byAccount.entries()).map(([accountId, agg]) =>
    db
      .prepare(
        `INSERT INTO leaderboard (account_id, points, games, wins, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(account_id) DO UPDATE SET
           points  = points + excluded.points,
           games   = games + excluded.games,
           wins    = wins + excluded.wins,
           updated_at = excluded.updated_at`,
      )
      .bind(accountId, agg.points, agg.games, agg.wins, archive.match.endedAt),
  );

  const seasonWeek = isoWeekKey(archive.match.endedAt);
  const ratedAccountIds = Array.from(
    new Set(players.filter((p) => p.seatType === 'human' && p.accountId !== null).map((p) => p.accountId as string)),
  );
  const pairStmts: D1PreparedStatementLike[] = [];
  for (let i = 0; i < ratedAccountIds.length; i++) {
    for (let j = i + 1; j < ratedAccountIds.length; j++) {
      const [a, b] = sortedPair(ratedAccountIds[i], ratedAccountIds[j]);
      pairStmts.push(
        db
          .prepare(
            `INSERT INTO pair_history (season_week, account_a, account_b, rated_games)
             VALUES (?, ?, ?, 1)
             ON CONFLICT(season_week, account_a, account_b) DO UPDATE SET
               rated_games = rated_games + 1`,
          )
          .bind(seasonWeek, a, b),
      );
    }
  }
  if (leaderboardStmts.length > 0 || pairStmts.length > 0) {
    await db.batch([...leaderboardStmts, ...pairStmts]);
  }
}
