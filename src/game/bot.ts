import { SEAT_THEMES, type SeatIndex } from './boardGeometry.ts';
import {
  activeSeats,
  apply,
  deriveRngState,
  legalChains,
  nextIntFromRngState,
  trackGlobalIndex,
  type BotLevel,
  type GameState,
  type MoveOption,
  type Rng,
} from './rules.ts';

// req-eng-009: bot action pacing (UI-only; engine stays pure).
export const BOT_ACTION_DELAY_MIN_MS = 600;
export const BOT_ACTION_DELAY_MAX_MS = 900;

/** Resolve bot action delay (ms). Returns 0 when disabled (e.g. simulations). */
export function resolveBotActionDelayMs(random: () => number, enabled = true): number {
  if (!enabled) return 0;
  const r = Math.min(1, Math.max(0, random()));
  return BOT_ACTION_DELAY_MIN_MS + r * (BOT_ACTION_DELAY_MAX_MS - BOT_ACTION_DELAY_MIN_MS);
}

/**
 * Bot AI (docs/12): dùng chung `legalChains` của engine, chỉ khác heuristic chọn.
 * - `casual`: xếp hạng theo bậc ưu tiên (ăn → về đích → vào đường đích → xuất quân → nhiều bước hơn), chọn ngẫu nhiên khi thật sự bằng nhau.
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

function isTrackPathUnblockedWithMask(
  occupiedMask: Uint8Array,
  seat: SeatIndex,
  fromProgress: number,
  steps: number
): boolean {
  if (fromProgress + steps > 51) return false;
  const start = SEAT_THEMES[seat].startTrackIndex;
  for (let step = 1; step < steps; step++) {
    if (occupiedMask[(start + fromProgress + step) % 52]) return false;
  }
  return true;
}

/**
 * Xác suất trong `[0, 1]` để ít nhất một đối thủ ăn được quân tại ô `globalCell` ở lượt kế tiếp.
 * - Chế độ 1 xúc xắc: xét 6 kết quả (di chuyển 1..6 hoặc xuất quân bằng 1/6 nếu đúng ô xuất phát đối thủ).
 * - Chế độ 2 xúc xắc: xét đủ 36 kết quả (từng viên, tổng hai viên, và điều kiện xuất quân 1/6/đôi).
 */
export function computeCaptureProbability(
  afterState: GameState,
  seat: SeatIndex,
  globalCell: number
): number {
  const occupiedMask = new Uint8Array(52);
  const seats = activeSeats(afterState);
  for (const s of seats) {
    const start = SEAT_THEMES[s].startTrackIndex;
    for (const h of afterState.horses[s]) {
      if (h.zone === 'TRACK') occupiedMask[(start + h.progress) % 52] = 1;
    }
  }

  let probSafe = 1;
  const isOneDie = afterState.diceMode === 'one';
  const maxReach = isOneDie ? 6 : 12;
  const totalOutcomes = isOneDie ? 6 : 36;

  for (const other of seats) {
    if (other === seat) continue;
    const oppHorses = afterState.horses[other];
    const oppStart = SEAT_THEMES[other].startTrackIndex;
    const canDeployAtDest =
      globalCell === oppStart && oppHorses.some((h) => h.zone === 'STABLE');

    let reachableStepMask = 0;
    for (const h of oppHorses) {
      if (h.zone !== 'TRACK' || h.progress >= 51) continue;
      const hGlobal = (oppStart + h.progress) % 52;
      const gap = (globalCell - hGlobal + 52) % 52;
      if (gap >= 1 && gap <= maxReach) {
        if (isTrackPathUnblockedWithMask(occupiedMask, other, h.progress, gap)) {
          reachableStepMask |= 1 << gap;
        }
      }
    }

    if (!canDeployAtDest && reachableStepMask === 0) continue;

    let captureOutcomes = 0;
    if (isOneDie) {
      for (let d1 = 1; d1 <= 6; d1++) {
        if (
          (canDeployAtDest && (d1 === 1 || d1 === 6)) ||
          (reachableStepMask & (1 << d1)) !== 0
        ) {
          captureOutcomes += 1;
        }
      }
    } else {
      for (let d1 = 1; d1 <= 6; d1++) {
        const d1Bit = 1 << d1;
        const d1Deploy = d1 === 1 || d1 === 6;
        for (let d2 = 1; d2 <= 6; d2++) {
          if (
            (canDeployAtDest && (d1Deploy || d2 === 1 || d2 === 6 || d1 === d2)) ||
            (reachableStepMask & d1Bit) !== 0 ||
            (reachableStepMask & (1 << d2)) !== 0 ||
            (reachableStepMask & (1 << (d1 + d2))) !== 0
          ) {
            captureOutcomes += 1;
          }
        }
      }
    }

    if (captureOutcomes > 0) {
      probSafe *= 1 - captureOutcomes / totalOutcomes;
    }
  }

  return 1 - probSafe;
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

function scoreMove(afterState: GameState, move: MoveOption): number {
  let score = 0;
  if (move.kicks.length > 0) score += 100;
  if (move.finishes) score += 40;
  if (move.kind === 'home-enter') score += 25;
  if (move.kind === 'deploy') score += 20;
  score += stepsOf(move) * 5;

  if (move.toZone === 'TRACK') {
    const globalCell = trackGlobalIndex(move.seat, move.toProgress);
    const captureProb = computeCaptureProbability(afterState, move.seat, globalCell);
    score -= 30 * captureProb;
  }
  if (blocksOwnPiece(afterState, move)) score -= 15;
  return score;
}

/** Chấm điểm tuần tự một chuỗi nước đi trên các trạng thái trung gian được mô phỏng bằng `apply`. */
export function scoreChain(state: GameState, chain: readonly MoveOption[]): number {
  let cursor = state;
  let total = 0;
  for (const move of chain) {
    const after = apply(cursor, { type: 'move', move }).state;
    total += scoreMove(after, move);
    cursor = after;
  }
  return total;
}

function pickIndex(state: GameState, level: BotLevel, length: number, rng?: Rng): number {
  if (length <= 1) return 0;
  if (rng) {
    const idx = Math.floor(rng() * length);
    return Math.max(0, Math.min(length - 1, idx));
  }
  const derived = deriveRngState(state.rng, `bot:${level}:${state.seq}:${state.turnCount}`);
  return nextIntFromRngState(derived, length).value;
}

/**
 * Chọn toàn bộ chuỗi nước đi cho bot (hàm thuần, không dùng `Math.random`).
 * Truyền `rng` để chủ động bơm nguồn ngẫu nhiên; nếu bỏ qua, tie-break được rút xác định
 * từ `state.rng` (PCG32 + rejection sampling). Trả `null` nếu không có nước hợp lệ.
 */
export function chooseBotChain(
  state: GameState,
  level: BotLevel,
  rng?: Rng
): MoveOption[] | null {
  const chains = legalChains(state);
  if (chains.length === 0) return null;

  if (level === 'casual') {
    let bestRank = -1;
    let bestSteps = -1;
    let best: MoveOption[][] = [];
    for (const chain of chains) {
      const rank = chain.reduce((max, move) => Math.max(max, rankMove(move)), 0);
      const steps = chain.reduce((sum, move) => sum + stepsOf(move), 0);
      if (rank > bestRank || (rank === bestRank && steps > bestSteps)) {
        bestRank = rank;
        bestSteps = steps;
        best = [chain];
      } else if (rank === bestRank && steps === bestSteps) {
        best.push(chain);
      }
    }
    return best[pickIndex(state, level, best.length, rng)] ?? null;
  }

  let bestScore = -Infinity;
  let best: MoveOption[][] = [];
  for (const chain of chains) {
    const score = scoreChain(state, chain);
    if (score > bestScore) {
      bestScore = score;
      best = [chain];
    } else if (score === bestScore) {
      best.push(chain);
    }
  }
  return best[pickIndex(state, level, best.length, rng)] ?? null;
}

/**
 * Chọn nước đi đầu tiên của chuỗi bot tối ưu (giữ tương thích với các caller từng bước).
 * Để thực thi trọn vẹn chuỗi đã chấm điểm (2 xúc xắc tách), dùng `chooseBotChain`.
 */
export function chooseBotMove(state: GameState, level: BotLevel, rng?: Rng): MoveOption | null {
  const chosen = chooseBotChain(state, level, rng);
  return chosen?.[0] ?? null;
}
