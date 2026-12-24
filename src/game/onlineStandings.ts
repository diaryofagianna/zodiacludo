import type { SeatEndSummary } from './protocol.ts';
import type { GameState, StandingRow } from './rules.ts';

/**
 * Frames the authoritative `matchended.standings` into the rows the end screen renders.
 * The room object decides rank, points and forfeit state (docs/30), so the client must not
 * recompute them; the frame carries no seat metadata, hence the join with the snapshot.
 */
export function serverStandingsToRows(
  standings: readonly SeatEndSummary[],
  game: GameState
): StandingRow[] {
  return standings.map((row) => {
    const player = game.players[row.seat];
    return {
      seat: row.seat,
      control: player?.control ?? 'off',
      character: player?.character ?? 'classic',
      completedPieces: row.completedPieces,
      progressPoints: row.progressPoints,
      rank: row.rank,
      tiedRank: row.tiedRank && row.rank !== null ? row.rank : null,
      group: row.excluded ? 'excluded' : row.forfeited ? 'b' : 'a',
      isTied: row.tiedRank,
      isExcluded: row.excluded,
      isForfeited: row.forfeited,
    };
  });
}
