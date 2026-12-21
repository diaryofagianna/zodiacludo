import type { SeatIndex } from './boardGeometry.ts';
import {
  activeSeats,
  legalChains,
  trackGlobalIndex,
  type BotLevel,
  type GameState,
  type MoveOption,
  type Rng,
} from './rules.ts';

/**
 * Bot AI (docs/12): dùng chung `legalChains` của engine, chỉ khác heuristic chọn.
 * - `casual`: xếp hạng theo bậc ưu tiên, chọn ngẫu nhiên trong nhóm cao nhất.
 * - `smart`: chấm điểm theo bảng trọng số, chọn chuỗi điểm cao nhất.
 */

function rankMove(move: MoveOption): number {
  if (move.kicks.length > 0) return 5;
  if (move.finishes) return 4;
  if (move.kind === 'home-enter') return 3;
  if (move.kind === 'deploy') return 2;
  return 1;
}

function stepsOf(move: MoveOption): number {
  if (move.kind === 'deploy') return 1;
  return move.diceValues.reduce((sum, v) => sum + v, 0);
}

function isTrackCellOccupied(state: GameState, globalCell: number): boolean {
  for (const seat of activeSeats(state)) {
    for (const horse of state.horses[seat]) {
      if (horse.zone === 'TRACK' && trackGlobalIndex(seat, horse.progress) === globalCell) return true;
    }
  }
  return false;
}

function pathClear(state: GameState, seat: SeatIndex, fromO: number, toO: number): boolean {
  for (let step = fromO + 1; step < toO; step++) {
    if (isTrackCellOccupied(state, trackGlobalIndex(seat, step))) return false;
  }
  return true;
}

/** Có quân đối thủ nào có thể đáp xuống ô đích trong lượt kế tiếp không (xét 1..6 bước, đường không bị chặn). */
function opponentCanReach(state: GameState, seat: SeatIndex, globalCell: number): boolean {
  for (const other of activeSeats(state)) {
    if (other === seat) continue;
    for (const horse of state.horses[other]) {
      if (horse.zone !== 'TRACK') continue;
      const fromO = horse.progress;
      if (fromO === 51) continue;
      // khoảng cách tiến trên vòng của quân đối thủ tới ô đích
      const fromGlobal = trackGlobalIndex(other, fromO);
      const distance = (globalCell - fromGlobal + 52) % 52;
      if (distance < 1 || distance > 6) continue;
      if (fromO + distance > 51) continue;
      if (pathClear(state, other, fromO, fromO + distance)) return true;
    }
  }
  return false;
}

/** Nước đi có chặn quân khác cùng ghế đang ở phía sau không. */
function blocksOwnPiece(state: GameState, move: MoveOption): boolean {
  if (move.toZone !== 'TRACK') return false;
  const seat = move.seat;
  const toO = move.toProgress;
  for (const horse of state.horses[seat]) {
    if (horse.id === move.horseId) continue;
    if (horse.zone !== 'TRACK') continue;
    const distance = toO - horse.progress;
    if (distance >= 1 && distance <= 6 && pathClear(state, seat, horse.progress, toO)) {
      return true;
    }
  }
  return false;
}

function scoreMove(state: GameState, move: MoveOption): number {
  let score = 0;
  if (move.kicks.length > 0) score += 100;
  if (move.finishes) score += 40;
  if (move.kind === 'home-enter') score += 25;
  if (move.kind === 'deploy') score += 20;
  score += stepsOf(move) * 5;

  if (move.toZone === 'TRACK') {
    const globalCell = trackGlobalIndex(move.seat, move.toProgress);
    if (opponentCanReach(state, move.seat, globalCell)) score -= 30;
  }
  if (blocksOwnPiece(state, move)) score -= 15;
  return score;
}

function pickRandom<T>(items: T[], rng: Rng): T {
  const idx = Math.floor(rng() * items.length);
  return items[Math.max(0, Math.min(items.length - 1, idx))];
}

/** Chọn nước đi cho bot. Trả `null` nếu không có nước hợp lệ. */
export function chooseBotMove(state: GameState, level: BotLevel, rng: Rng = Math.random): MoveOption | null {
  const chains = legalChains(state);
  if (chains.length === 0) return null;

  if (level === 'casual') {
    let bestRank = -1;
    let best: MoveOption[][] = [];
    for (const chain of chains) {
      const rank = chain.reduce((max, move) => Math.max(max, rankMove(move)), 0);
      if (rank > bestRank) {
        bestRank = rank;
        best = [chain];
      } else if (rank === bestRank) {
        best.push(chain);
      }
    }
    const chosen = pickRandom(best, rng);
    return chosen[0] ?? null;
  }

  let bestScore = -Infinity;
  let best: MoveOption[][] = [];
  for (const chain of chains) {
    const score = chain.reduce((sum, move) => sum + scoreMove(state, move), 0);
    if (score > bestScore) {
      bestScore = score;
      best = [chain];
    } else if (score === bestScore) {
      best.push(chain);
    }
  }
  const chosen = pickRandom(best, rng);
  return chosen[0] ?? null;
}
