import type { SeatIndex } from './boardGeometry.ts';
import {
  encodeBoardSnapshot,
  MAX_REPLAY_EVENTS,
  type MatchRecord,
  type ReplayEvent,
  type ReplayEventKind,
} from './playerProfile.ts';
import {
  apply,
  createGame,
  getStandings,
  legalMoves,
  RULES_VERSION,
  type DiceMode,
  type GameConfig,
  type GameState,
  type SeatConfig,
  type SeatRank,
} from './rules.ts';

/**
 * v1.2 online replay reconstruction (docs/30 §replay, docs/33 §archive và replay,
 * ADR-0042, test-e2e-013).
 *
 * The server returns the archived `match_events` rows; the client rebuilds the
 * deterministic board with the same `rulesVersion` and seed revealed in
 * `matchended`, then checks the reconstructed `reason`, `humanWinnerSeat`,
 * `rankingEligible`, `placement` (rank) and `progressPoints` against `matchended`.
 */

export interface OnlineMatchRow {
  id: string;
  room_code: string;
  dice_mode: number;
  rules_version: string;
  started_at: number;
  ended_at: number | null;
  reason: string | null;
  human_winner_seat: number | null;
  ranking_eligible?: number | null;
  replay_expires_at: number | null;
}

export interface OnlineEventRow {
  seq: number;
  type: string;
  at: number;
  v?: number;
  actor?: string;
  payload: string;
}

export interface OnlineMatchEndSummary {
  seat: SeatIndex;
  completedPieces: number;
  progressPoints: number;
  rank: number | null;
  tiedRank: boolean;
  forfeited: boolean;
  excluded: boolean;
}

export interface OnlineReplayResult {
  record: MatchRecord;
  events: ReplayEvent[];
  matchended: {
    reason: string;
    humanWinnerSeat: number | null;
    rankingEligible: boolean;
    standings: OnlineMatchEndSummary[];
  };
  /** Per-seat placement (rank) and progress points rebuilt from the event log. */
  placement: number | null;
  progressPoints: number | null;
  verified: boolean;
}

function isSeat(value: unknown): value is SeatIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function parsePayload(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) return {};
  return raw as Record<string, unknown>;
}

function readStandings(raw: unknown): OnlineMatchEndSummary[] {
  if (!Array.isArray(raw)) return [];
  const out: OnlineMatchEndSummary[] = [];
  for (const item of raw) {
    const s = parsePayload(item);
    if (!isSeat(s.seat)) continue;
    out.push({
      seat: s.seat,
      completedPieces: typeof s.completedPieces === 'number' ? s.completedPieces : 0,
      progressPoints: typeof s.progressPoints === 'number' ? s.progressPoints : 0,
      rank: typeof s.rank === 'number' ? s.rank : null,
      tiedRank: s.tiedRank === true,
      forfeited: s.forfeited === true,
      excluded: s.excluded === true,
    });
  }
  return out;
}

function mapReason(reason: string | null | undefined): MatchRecord['reason'] {
  if (reason === 'turn_cap') return 'turn_cap';
  if (reason === 'human_finished' || reason === 'finished') return 'finished';
  return null;
}

export function buildOnlineReplay(
  matchRow: OnlineMatchRow,
  rows: readonly OnlineEventRow[],
  seat: SeatIndex | null = null,
): OnlineReplayResult | null {
  if (matchRow.rules_version !== RULES_VERSION) return null;
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);

  let startPayload: Record<string, unknown> = {};
  let endPayload: Record<string, unknown> = {};
  const joinedSeats = new Set<number>();
  for (const row of ordered) {
    let payload: Record<string, unknown> = {};
    try {
      payload = parsePayload(JSON.parse(row.payload));
    } catch {
      return null;
    }
    if (row.type === 'matchstarted') startPayload = payload;
    else if (row.type === 'matchended') endPayload = payload;
    // Native-bot placeholder joins carry only seat + characterId; real human joins
    // carry displayName and/or ready (docs/31, DIA-157).
    else if (
      row.type === 'playerjoined' &&
      isSeat(payload.seat) &&
      (typeof payload.displayName === 'string' || payload.ready === true)
    ) {
      joinedSeats.add(payload.seat);
    }
  }
  if (!endPayload || typeof endPayload.seed !== 'string') return null;
  const standings = readStandings(endPayload.standings);
  // Server standings exclude native-bot seats from ranking; use that to identify them.
  for (const s of standings) {
    if (s.excluded && isSeat(s.seat)) joinedSeats.delete(s.seat);
  }

  const diceMode: DiceMode = startPayload.diceMode === 'two' || matchRow.dice_mode === 2 ? 'two' : 'one';
  const firstSeat = isSeat(startPayload.firstSeat) ? startPayload.firstSeat : 0;
  const seats: [SeatConfig, SeatConfig, SeatConfig, SeatConfig] = [0, 1, 2, 3].map((s) => ({
    control: joinedSeats.size === 0 || joinedSeats.has(s) ? 'human' : 'bot',
    botLevel: 'casual',
  })) as [SeatConfig, SeatConfig, SeatConfig, SeatConfig];
  const config: GameConfig = {
    diceMode,
    seats,
    firstSeat,
    matchId: matchRow.id,
    seed: endPayload.seed,
  };

  let state: GameState;
  try {
    state = apply(createGame(config), {
      type: 'start',
      seed: endPayload.seed,
      firstSeat,
      diceMode,
      at: matchRow.started_at,
    }).state;
  } catch {
    return null;
  }

  const events: ReplayEvent[] = [
    {
      turn: state.turnCount,
      seat: state.currentSeat,
      kind: 'start',
      board: encodeBoardSnapshot(state),
    },
  ];
  let verified = true;
  let lastRolledDice: number[] = [];

  for (const row of ordered) {
    let payload: Record<string, unknown> = {};
    try {
      payload = parsePayload(JSON.parse(row.payload));
    } catch {
      verified = false;
      continue;
    }
    const actingSeat = isSeat(payload.seat) ? payload.seat : state.currentSeat;

    if (row.type === 'rolled') {
      const result = apply(state, { type: 'roll', at: row.at });
      state = result.state;
      const recordedDice = Array.isArray(payload.dice)
        ? payload.dice.filter((d): d is number => typeof d === 'number')
        : [];
      lastRolledDice = [...state.lastDice];
      if (recordedDice.length > 0 && recordedDice.join(',') !== lastRolledDice.join(',')) {
        verified = false;
      }
      const skipped = payload.skipped === true || (state.phase === 'ROLL' && state.currentSeat !== actingSeat);
      const kind: ReplayEventKind = state.phase === 'ENDED' ? 'win' : skipped ? 'skip' : 'roll';
      events.push({
        turn: state.turnCount,
        seat: actingSeat,
        kind,
        ...(state.lastDice.length > 0 ? { dice: [...state.lastDice] } : {}),
        board: encodeBoardSnapshot(state),
      });
    } else if (row.type === 'moved') {
      const pieceId = typeof payload.pieceId === 'number' ? payload.pieceId : -1;
      const diceValues = Array.isArray(payload.diceUsed)
        ? payload.diceUsed.filter((d): d is number => typeof d === 'number')
        : [];
      const move = legalMoves(state).find(
        (m) =>
          m.pieceId === pieceId &&
          (diceValues.length === 0 || m.diceValues.join(',') === diceValues.join(',')),
      );
      if (!move) {
        verified = false;
        continue;
      }
      const next = apply(state, { type: 'move', move, at: row.at }).state;
      state = next;
      const kind: ReplayEventKind =
        state.phase === 'ENDED'
          ? 'win'
          : move.kicks.length > 0
            ? 'kick'
            : move.finishes
              ? 'finish'
              : 'move';
      events.push({
        turn: next.turnCount,
        seat: move.seat,
        kind,
        board: encodeBoardSnapshot(next),
      });
    } else if (
      row.type === 'seatstatechanged' &&
      payload.humanStatus === 'forfeited' &&
      isSeat(payload.seat)
    ) {
      try {
        state = apply(state, { type: 'leave', seat: payload.seat, at: row.at }).state;
      } catch {
        verified = false;
      }
    } else if (row.type === 'matchended' && state.phase !== 'ENDED') {
      // Ensure the final step exists even if the engine ended on a turn cap.
      events.push({
        turn: state.turnCount,
        seat: isSeat(endPayload.winnerSeat) ? endPayload.winnerSeat : actingSeat,
        kind: 'win',
        board: encodeBoardSnapshot(state),
      });
    }
  }

  const rebuiltStandings: SeatRank[] = getStandings(state);
  if (state.phase !== 'ENDED') verified = false;
  if (standings.length > 0) {
    for (const s of standings) {
      const rebuilt = rebuiltStandings.find((r) => r.seat === s.seat);
      if (!rebuilt) {
        verified = false;
        continue;
      }
      if (rebuilt.rank !== s.rank || rebuilt.progressPoints !== s.progressPoints || rebuilt.completedPieces !== s.completedPieces) {
        verified = false;
      }
    }
  }

  const reason = typeof endPayload.reason === 'string' ? endPayload.reason : (matchRow.reason ?? 'human_finished');
  const humanWinnerSeat = isSeat(matchRow.human_winner_seat) ? matchRow.human_winner_seat : null;
  const endHumanWinnerSeat = isSeat(endPayload.winnerSeat) ? endPayload.winnerSeat : null;
  if (humanWinnerSeat !== endHumanWinnerSeat) verified = false;
  if (state.winner !== (isSeat(endPayload.winnerSeat) ? endPayload.winnerSeat : null)) verified = false;
  const rankingEligible = matchRow.ranking_eligible === 1;

  const chosenSeat: SeatIndex = seat ?? (humanWinnerSeat !== null ? humanWinnerSeat : 0);
  const chosenStanding = standings.find((s) => s.seat === chosenSeat);
  const record: MatchRecord = {
    id: matchRow.id,
    finishedAt: matchRow.ended_at ?? Date.now(),
    mode: 'bot',
    players: 4,
    diceMode,
    winnerSeat: humanWinnerSeat,
    winnerCharacter: null,
    humanWon: false,
    turns: state.turnCount,
    kicks: 0,
    reason: mapReason(reason),
    replay: events.slice(0, MAX_REPLAY_EVENTS),
    ...({ online: true, rankingEligible, placement: chosenStanding?.rank ?? null } as Record<string, unknown>),
  } as MatchRecord;

  return {
    record,
    events: record.replay ?? events,
    matchended: { reason, humanWinnerSeat, rankingEligible, standings },
    placement: chosenStanding?.rank ?? null,
    progressPoints: chosenStanding?.progressPoints ?? null,
    verified,
  };
}

export type OnlineReplayFetch =
  | { ok: true; match: OnlineMatchRow; events: OnlineEventRow[] }
  | { ok: false; reason: 'forbidden' | 'unavailable' };

async function fetchOnlineReplayOnce(
  apiBaseUrl: string,
  matchId: string,
): Promise<OnlineReplayFetch> {
  try {
    // risk-016: resume token nằm trong cookie HttpOnly, không gửi qua header/JS.
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/matches/${encodeURIComponent(matchId)}/replay`, {
      credentials: 'include',
    });
    if (res.status === 403) return { ok: false, reason: 'forbidden' };
    if (!res.ok) return { ok: false, reason: 'unavailable' };
    const body = (await res.json()) as { match?: OnlineMatchRow; events?: OnlineEventRow[] };
    if (!body.match || !Array.isArray(body.events)) return { ok: false, reason: 'unavailable' };
    return { ok: true, match: body.match, events: body.events };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Fetch the participant-gated replay from D1; the resume token goes only in the HttpOnly cookie.
 * The Worker archives `matchended` to D1 asynchronously, so an immediate GET can briefly
 * return 403/404 before `match_players` is written — retry before reporting unavailability.
 */
export async function fetchOnlineReplay(
  apiBaseUrl: string,
  matchId: string,
  options: { attempts?: number; delayMs?: number } = {},
): Promise<OnlineReplayFetch> {
  const attempts = Math.max(1, options.attempts ?? 1);
  const delayMs = options.delayMs ?? 300;
  let last: OnlineReplayFetch = { ok: false, reason: 'unavailable' };
  for (let i = 0; i < attempts; i += 1) {
    last = await fetchOnlineReplayOnce(apiBaseUrl, matchId);
    if (last.ok) return last;
    if (i + 1 < attempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs * (i + 1)));
    }
  }
  return last;
}

export type LeaderboardFetch =
  | { ok: true; entries: LeaderboardEntryLite[] }
  | { ok: false; reason: 'disabled' | 'error' };

/** Distinguish an empty leaderboard from a failed/disabled fetch (DIA-151). */
export async function fetchLeaderboard(apiBaseUrl: string): Promise<LeaderboardFetch> {
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/+$/, '')}/api/leaderboard`);
    if (res.status === 403) return { ok: false, reason: 'disabled' };
    if (!res.ok) return { ok: false, reason: 'error' };
    const body = (await res.json()) as { entries?: LeaderboardEntryLite[] };
    return Array.isArray(body.entries)
      ? { ok: true, entries: body.entries }
      : { ok: false, reason: 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export interface LeaderboardEntryLite {
  account_id: string;
  points: number;
  games: number;
  wins: number;
  updated_at: number;
  display_name?: string | null;
  mascot?: string | null;
}
