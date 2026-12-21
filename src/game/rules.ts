import { SEAT_THEMES, type SeatIndex } from './boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from './characters.ts';

/**
 * Bộ luật thuần cho Zodiac Ludo (xem docs/10 và docs/11).
 *
 * - `apply`/`rollDice`/`applyMove` là hàm thuần: không i/o, không đọc đồng hồ hệ thống.
 * - State là JSON thuần, không class/Map/Set.
 * - Hình học bàn cờ lấy từ `boardGeometry.ts` (52 ô, start 0/13/26/39, gate 51/12/25/38).
 * - Toạ độ vòng ngoài `o ∈ [0, 51]`, đường đích `s ∈ [1, target]`, `target ∈ {6,5,4,3}`.
 */

export type HorseZone = 'STABLE' | 'TRACK' | 'FINISH';
export type DiceMode = 'one' | 'two';
export type GamePhase = 'ROLL' | 'MOVE' | 'ENDED';
export type SeatControl = 'human' | 'bot' | 'off';
export type BotLevel = 'casual' | 'smart';
/** Bí danh của `BotLevel` cho các màn hình chọn chế độ (ModeScreen dùng tên này). */
export type BotDifficulty = BotLevel;

export const RULES_VERSION = '1.0.0';
export const TRACK_LAST = 51;
export const GATE_INDEX = 51;
export const HOME_TARGETS = [6, 5, 4, 3] as const;
export const TURN_CAP = 400;
export const MAX_ROLLS_PER_TURN = 3;

export type EngineErrorCode =
  | 'not_awaiting_roll'
  | 'not_awaiting_move'
  | 'stale_roll'
  | 'illegal_move'
  | 'match_finished';

export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'EngineError';
    this.code = code;
  }
}

export interface HorseState {
  id: number;
  seat: SeatIndex;
  zone: HorseZone;
  /** STABLE: không dùng; TRACK: o ∈ [0,51]; FINISH: s ∈ [1, target]. */
  progress: number;
  /** Nấc đích được giao khi vào đường đích lần đầu; null nếu chưa vào. */
  target: number | null;
  entryOrder: number | null;
}

export interface PlayerState {
  seat: SeatIndex;
  control: SeatControl;
  botLevel: BotLevel;
  character: CharacterId;
  name: string;
}

export interface RollSession {
  id: number;
  dice: number[];
  used: boolean[];
  mode: 'sum' | 'split' | 'deploy' | null;
  /** pieceId đã tới ô cửa trong phiên này — cấm vào đường đích bằng viên còn lại. */
  reachedGate: number[];
}

export interface GameState {
  matchId: string;
  rulesVersion: string;
  phase: GamePhase;
  currentSeat: SeatIndex;
  diceMode: DiceMode;
  players: Record<SeatIndex, PlayerState>;
  horses: Record<SeatIndex, HorseState[]>;
  lastDice: number[];
  roll: RollSession | null;
  rollsThisTurn: number;
  bonusRollsUsed: number;
  sixStreak: number;
  turnCount: number;
  winner: SeatIndex | null;
  endReason: 'finished' | 'turn_cap' | null;
  ranking: SeatRank[] | null;
  seq: number;
}

export type MoveKind = 'deploy' | 'track' | 'home-enter' | 'home-move';

export interface MoveOption {
  seat: SeatIndex;
  horseId: number;
  pieceId: number;
  kind: MoveKind;
  dieIndices: number[];
  diceValues: number[];
  toZone: HorseZone;
  toProgress: number;
  /** pieceId của các quân đối thủ bị bắt (rỗng nếu không bắt). */
  kicks: number[];
  finishes: boolean;
}

export interface SeatRank {
  seat: SeatIndex;
  control: SeatControl;
  character: CharacterId;
  completedPieces: number;
  progressPoints: number;
  rank: number | null;
  tiedRank: number | null;
  group: 'a' | 'b' | 'excluded';
}

export interface SeatConfig {
  control: SeatControl;
  botLevel?: BotLevel;
  character?: CharacterId;
  name?: string;
}

/** Cấu hình một ghế ở màn thiết lập ván chuyền tay (LocalSetupScreen). */
export interface PlayerConfig {
  seat: SeatIndex;
  name: string;
  control: SeatControl;
  character?: CharacterId;
  botDifficulty?: BotDifficulty;
}

export interface GameConfig {
  diceMode: DiceMode;
  seats: [SeatConfig, SeatConfig, SeatConfig, SeatConfig];
  firstSeat?: SeatIndex;
  matchId?: string;
}

const SEAT_LIST: SeatIndex[] = [0, 1, 2, 3];

function seatStartIndex(seat: SeatIndex): number {
  return SEAT_THEMES[seat].startTrackIndex;
}

export function trackGlobalIndex(seat: SeatIndex, o: number): number {
  return (seatStartIndex(seat) + o) % 52;
}

function nextActiveSeat(players: Record<SeatIndex, PlayerState>, from: SeatIndex): SeatIndex {
  for (let step = 1; step <= 4; step++) {
    const candidate = ((from + step) % 4) as SeatIndex;
    if (players[candidate].control !== 'off') return candidate;
  }
  return from;
}

export function activeSeats(state: GameState): SeatIndex[] {
  return SEAT_LIST.filter((seat) => state.players[seat].control !== 'off');
}

export function createGame(config: GameConfig): GameState {
  const players = {} as Record<SeatIndex, PlayerState>;
  const horses = {} as Record<SeatIndex, HorseState[]>;
  let firstActive: SeatIndex | null = null;

  for (const seat of SEAT_LIST) {
    const cfg = config.seats[seat];
    const control = cfg?.control ?? 'off';
    if (control !== 'off' && firstActive === null) firstActive = seat;
    players[seat] = {
      seat,
      control,
      botLevel: cfg?.botLevel ?? 'casual',
      character: cfg?.character ?? DEFAULT_SEAT_CHARACTERS[seat],
      name: cfg?.name ?? `Seat ${seat + 1}`,
    };
    horses[seat] = [0, 1, 2, 3].map((id) => ({
      id,
      seat,
      zone: 'STABLE' as HorseZone,
      progress: 0,
      target: null,
      entryOrder: null,
    }));
  }

  const firstSeat =
    config.firstSeat !== undefined && players[config.firstSeat].control !== 'off'
      ? config.firstSeat
      : (firstActive ?? 0);

  return {
    matchId: config.matchId ?? `local-${Date.now().toString(36)}`,
    rulesVersion: RULES_VERSION,
    phase: 'ROLL',
    currentSeat: firstSeat,
    diceMode: config.diceMode,
    players,
    horses,
    lastDice: [1],
    roll: null,
    rollsThisTurn: 0,
    bonusRollsUsed: 0,
    sixStreak: 0,
    turnCount: 0,
    winner: null,
    endReason: null,
    ranking: null,
    seq: 0,
  };
}

/**
 * Nấc đích kế tiếp được giao cho ghế (6, 5, 4, 3) hoặc null nếu đã giao đủ 4.
 * `horses` mặc định là quân trong `state`; khi tính cho một chuỗi tách nhiều bước
 * phải truyền bản sao đã mô phỏng, vì quân vừa vào đường đích ở bước trước đã chiếm nấc.
 */
export function getNextTarget(
  state: GameState,
  seat: SeatIndex,
  horses: readonly HorseState[] = state.horses[seat]
): number | null {
  const assigned = horses.filter((h) => h.target !== null).length;
  return HOME_TARGETS[assigned] ?? null;
}

export function isHorseCompleted(horse: HorseState): boolean {
  return horse.zone === 'FINISH' && horse.target !== null && horse.progress === horse.target;
}

export function completedPieces(state: GameState, seat: SeatIndex): number {
  return state.horses[seat].filter(isHorseCompleted).length;
}

/** Điểm tiến độ của ghế theo docs/10: chuồng 0, vòng ngoài o+1, đường đích 52+s, hoàn tất không cộng. */
export function progressPoints(state: GameState, seat: SeatIndex): number {
  let total = 0;
  for (const horse of state.horses[seat]) {
    if (isHorseCompleted(horse)) continue;
    if (horse.zone === 'TRACK') total += horse.progress + 1;
    else if (horse.zone === 'FINISH') total += 52 + horse.progress;
  }
  return total;
}

export function rankSeats(state: GameState): SeatRank[] {
  const rows = activeSeats(state).map((seat) => {
    const player = state.players[seat];
    return {
      seat,
      control: player.control,
      character: player.character,
      completedPieces: completedPieces(state, seat),
      progressPoints: progressPoints(state, seat),
      rank: null as number | null,
      tiedRank: null as number | null,
      group: (player.control === 'bot' ? 'excluded' : 'a') as SeatRank['group'],
    };
  });

  const ranked = rows
    .filter((row) => row.group === 'a')
    .sort((a, b) => {
      if (b.completedPieces !== a.completedPieces) return b.completedPieces - a.completedPieces;
      if (b.progressPoints !== a.progressPoints) return b.progressPoints - a.progressPoints;
      return a.seat - b.seat;
    });

  ranked.forEach((row, idx) => {
    const prev = ranked[idx - 1];
    if (prev && prev.completedPieces === row.completedPieces && prev.progressPoints === row.progressPoints) {
      row.rank = prev.rank;
      row.tiedRank = prev.rank;
    } else {
      row.rank = idx + 1;
      row.tiedRank = idx + 1;
    }
  });

  return rows;
}

interface Occupancy {
  track: Map<number, HorseState>;
  home: Map<string, HorseState>;
}

function buildOccupancy(state: GameState): Occupancy {
  const track = new Map<number, HorseState>();
  const home = new Map<string, HorseState>();
  for (const seat of SEAT_LIST) {
    for (const horse of state.horses[seat]) {
      if (horse.zone === 'TRACK') {
        track.set(trackGlobalIndex(seat, horse.progress), horse);
      } else if (horse.zone === 'FINISH') {
        home.set(`${seat}:${horse.progress}`, horse);
      }
    }
  }
  return { track, home };
}

function cloneHorses(state: GameState): Record<SeatIndex, HorseState[]> {
  const out = {} as Record<SeatIndex, HorseState[]>;
  for (const seat of SEAT_LIST) {
    out[seat] = state.horses[seat].map((horse) => ({ ...horse }));
  }
  return out;
}

function cloneRoll(roll: RollSession): RollSession {
  return {
    ...roll,
    dice: [...roll.dice],
    used: [...roll.used],
    reachedGate: [...roll.reachedGate],
  };
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    horses: cloneHorses(state),
    roll: state.roll ? cloneRoll(state.roll) : null,
    lastDice: [...state.lastDice],
    ranking: state.ranking ? state.ranking.map((row) => ({ ...row })) : null,
  };
}

/**
 * Sinh nước đi cho một viên xúc xắc trên state hiện tại.
 * Không sinh nước xuất quân (deploy do `deployMoves` xử lý ở cấp phiên tung).
 */
function movesForDie(
  state: GameState,
  seat: SeatIndex,
  die: number,
  dieIndices: number[],
  diceValues: number[],
  includeDeploy: boolean
): MoveOption[] {
  const out: MoveOption[] = [];
  const occ = buildOccupancy(state);
  const roll = state.roll;
  const homeOfSeat = (slot: number) => occ.home.get(`${seat}:${slot}`);
  const startCell = seatStartIndex(seat);
  const startOccupant = occ.track.get(startCell);

  for (const horse of state.horses[seat]) {
    const pieceId = seat * 4 + horse.id;

    if (horse.zone === 'STABLE') {
      if (!includeDeploy) continue;
      if (die !== 1 && die !== 6) continue;
      if (startOccupant && startOccupant.seat === seat) continue;
      out.push({
        seat,
        horseId: horse.id,
        pieceId,
        kind: 'deploy',
        dieIndices: [...dieIndices],
        diceValues: [...diceValues],
        toZone: 'TRACK',
        toProgress: 0,
        kicks:
          startOccupant && startOccupant.seat !== seat
            ? [startOccupant.seat * 4 + startOccupant.id]
            : [],
        finishes: false,
      });
      continue;
    }

    if (horse.zone === 'TRACK') {
      const o = horse.progress;

      if (o === GATE_INDEX) {
        // Vào đường đích: phải đứng ở ô cửa từ trước phiên tung và đúng nấc đích kế tiếp.
        if (roll && roll.reachedGate.includes(pieceId)) continue;
        const target = getNextTarget(state, seat, state.horses[seat]);
        if (target === null || die > target) continue;
        let blocked = false;
        for (let slot = 1; slot <= die; slot++) {
          if (homeOfSeat(slot)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
        out.push({
          seat,
          horseId: horse.id,
          pieceId,
          kind: 'home-enter',
          dieIndices: [...dieIndices],
          diceValues: [...diceValues],
          toZone: 'FINISH',
          toProgress: die,
          kicks: [],
          finishes: die === target,
        });
        continue;
      }

      const next = o + die;
      if (next > GATE_INDEX) continue;

      let blocked = false;
      for (let step = o + 1; step < next; step++) {
        if (occ.track.has(trackGlobalIndex(seat, step))) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      const destGlobal = trackGlobalIndex(seat, next);
      const occupant = occ.track.get(destGlobal);
      if (occupant && occupant.seat === seat) continue;

      out.push({
        seat,
        horseId: horse.id,
        pieceId,
        kind: 'track',
        dieIndices: [...dieIndices],
        diceValues: [...diceValues],
        toZone: 'TRACK',
        toProgress: next,
        kicks: occupant && occupant.seat !== seat ? [occupant.seat * 4 + occupant.id] : [],
        finishes: false,
      });
      continue;
    }

    // FINISH
    if (isHorseCompleted(horse) || horse.target === null) continue;
    const next = horse.progress + die;
    if (next > horse.target) continue;
    let blocked = false;
    for (let slot = horse.progress + 1; slot <= next; slot++) {
      if (homeOfSeat(slot)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    out.push({
      seat,
      horseId: horse.id,
      pieceId,
      kind: 'home-move',
      dieIndices: [...dieIndices],
      diceValues: [...diceValues],
      toZone: 'FINISH',
      toProgress: next,
      kicks: [],
      finishes: next === horse.target,
    });
  }

  return out;
}

function deployMoves(state: GameState, seat: SeatIndex, dieIndices: number[], diceValues: number[]): MoveOption[] {
  const out: MoveOption[] = [];
  const occ = buildOccupancy(state);
  const startCell = seatStartIndex(seat);
  const occupant = occ.track.get(startCell);
  if (occupant && occupant.seat === seat) return out;

  for (const horse of state.horses[seat]) {
    if (horse.zone !== 'STABLE') continue;
    out.push({
      seat,
      horseId: horse.id,
      pieceId: seat * 4 + horse.id,
      kind: 'deploy',
      dieIndices: [...dieIndices],
      diceValues: [...diceValues],
      toZone: 'TRACK',
      toProgress: 0,
      kicks: occupant && occupant.seat !== seat ? [occupant.seat * 4 + occupant.id] : [],
      finishes: false,
    });
  }
  return out;
}

/** Áp dụng nước đi lên bản sao state (không kiểm tra, không xử lý kết phiên). */
function simulateMove(state: GameState, move: MoveOption): GameState {
  const next = cloneState(state);
  const roll = next.roll;
  if (!roll) return next;

  for (const kickedId of move.kicks) {
    const kickedSeat = Math.floor(kickedId / 4) as SeatIndex;
    const kickedHorse = next.horses[kickedSeat][kickedId % 4];
    kickedHorse.zone = 'STABLE';
    kickedHorse.progress = 0;
    kickedHorse.target = null;
    kickedHorse.entryOrder = null;
  }

  const piece = next.horses[move.seat][move.horseId];
  switch (move.kind) {
    case 'deploy':
      piece.zone = 'TRACK';
      piece.progress = 0;
      break;
    case 'track':
      piece.zone = 'TRACK';
      piece.progress = move.toProgress;
      if (move.toProgress === GATE_INDEX && !roll.reachedGate.includes(move.pieceId)) {
        roll.reachedGate.push(move.pieceId);
      }
      break;
    case 'home-enter': {
      const order = next.horses[move.seat].filter((h) => h.target !== null).length + 1;
      const target = HOME_TARGETS[order - 1];
      piece.zone = 'FINISH';
      piece.target = target;
      piece.entryOrder = order;
      piece.progress = move.toProgress;
      break;
    }
    case 'home-move':
      piece.zone = 'FINISH';
      piece.progress = move.toProgress;
      break;
  }

  for (const idx of move.dieIndices) {
    roll.used[idx] = true;
  }
  if (roll.dice.length === 1) {
    roll.mode = 'split';
  } else if (move.dieIndices.length === 2) {
    roll.mode = move.kind === 'deploy' ? 'deploy' : 'sum';
  } else {
    roll.mode = 'split';
  }

  return next;
}

function moveKey(move: MoveOption): string {
  return `${move.seat}|${move.horseId}|${move.kind}|${move.toZone}|${move.toProgress}|${move.dieIndices.join(',')}`;
}

function splitFirstKey(move: MoveOption): string {
  return `${move.horseId}|${move.kind}|${move.toZone}|${move.toProgress}|${move.diceValues.join(',')}`;
}

interface TwoDiceOptions {
  /** Nước tổng (dùng cả hai viên) và nước xuất quân (một nước, tiêu cả hai viên). */
  singleStep: MoveOption[];
  /** Nước đầu của các chuỗi tách cực đại; mỗi nước là [nước đầu, ...các bước còn lại]. */
  splitChains: MoveOption[][];
}

/**
 * Lựa chọn khi còn đủ hai viên xúc xắc (mode null): nước tổng, nước xuất quân và các
 * chuỗi tách cực đại. `legalMoves` chỉ cần nước đầu; `legalChains` cần cả chuỗi.
 */
function twoDiceOptions(state: GameState, seat: SeatIndex): TwoDiceOptions {
  const [d1, d2] = state.roll!.dice;
  const singleStep: MoveOption[] = [];

  const canDeploy = d1 === 1 || d1 === 6 || d2 === 1 || d2 === 6 || d1 === d2;
  if (canDeploy) {
    singleStep.push(...deployMoves(state, seat, [0, 1], [d1, d2]));
  }

  // Dùng tổng: một nước với d1 + d2, tiêu thụ cả hai viên.
  singleStep.push(...movesForDie(state, seat, d1 + d2, [0, 1], [d1, d2], false));

  // Tách viên: chỉ giữ chuỗi cực đại, mỗi nước đầu khác nhau một lần.
  const chains = enumerateSplit(state, [0, 1]);
  const maxLen = chains.reduce((best, chain) => Math.max(best, chain.length), 0);
  const splitChains: MoveOption[][] = [];
  if (maxLen > 0) {
    const seen = new Set<string>();
    for (const chain of chains) {
      if (chain.length !== maxLen) continue;
      const key = splitFirstKey(chain[0]);
      if (seen.has(key)) continue;
      seen.add(key);
      splitChains.push(chain);
    }
  }

  return { singleStep, splitChains };
}

/** Liệt kê toàn bộ chuỗi tách hợp lệ (tối đa 2 viên) cho ràng buộc cực đại. */
function enumerateSplit(state: GameState, remaining: number[]): MoveOption[][] {
  if (remaining.length === 0) return [[]];
  const roll = state.roll;
  if (!roll) return [[]];

  const out: MoveOption[][] = [];
  let anyMove = false;
  for (const idx of remaining) {
    const die = roll.dice[idx];
    const moves = movesForDie(state, state.currentSeat, die, [idx], [die], false);
    if (moves.length === 0) continue;
    anyMove = true;
    for (const move of moves) {
      const next = simulateMove(state, move);
      const rest = remaining.filter((i) => i !== idx);
      for (const tail of enumerateSplit(next, rest)) {
        out.push([move, ...tail]);
      }
    }
  }
  // Không viên nào còn đi được: chuỗi kết thúc tại đây (chuỗi ngắn hơn maxLen sẽ bị lọc sau).
  if (!anyMove) return [[]];
  return out;
}

/** Danh sách nước đi hợp lệ của state hiện tại (đã lọc theo ràng buộc cực đại). */
/** Nước đi khi chỉ còn một viên dùng được: xúc xắc đơn (xuất quân được) hoặc viên thứ hai của chuỗi tách. */
function movesForCurrentState(state: GameState, remaining: number[]): MoveOption[] {
  const roll = state.roll;
  if (!roll) return [];
  const seat = state.currentSeat;
  if (roll.dice.length === 1) {
    const die = roll.dice[0];
    return movesForDie(state, seat, die, [0], [die], true);
  }
  if (remaining.length === 1 && roll.mode === 'split') {
    const idx = remaining[0];
    const die = roll.dice[idx];
    return movesForDie(state, seat, die, [idx], [die], false);
  }
  return [];
}

export function legalMoves(state: GameState): MoveOption[] {
  if (state.phase !== 'MOVE' || !state.roll) return [];
  const roll = state.roll;
  const seat = state.currentSeat;
  const remaining = roll.dice.map((_, i) => i).filter((i) => !roll.used[i]);
  if (remaining.length === 0) return [];

  if (roll.dice.length === 1 || roll.mode === 'split') {
    return movesForCurrentState(state, remaining);
  }

  // Hai xúc xắc: nước tổng, nước xuất quân và nước đầu của các chuỗi tách cực đại.
  if (remaining.length === 2 && roll.mode === null) {
    const { singleStep, splitChains } = twoDiceOptions(state, seat);
    return [...singleStep, ...splitChains.map((chain) => chain[0])];
  }

  return [];
}

function bonusEligible(state: GameState): boolean {
  const roll = state.roll;
  if (!roll) return false;
  if (state.rollsThisTurn >= MAX_ROLLS_PER_TURN) return false;
  // Lượt gốc thứ 400 kết thúc là ván kết thúc: không phát thêm lượt thưởng (10, turn_cap).
  if (state.turnCount + 1 >= TURN_CAP) return false;
  if (state.diceMode === 'one') {
    return roll.dice[0] === 6 && state.sixStreak < MAX_ROLLS_PER_TURN;
  }
  const [d1, d2] = roll.dice;
  return d1 === d2 || (d1 === 1 && d2 === 6) || (d1 === 6 && d2 === 1);
}

function finalizeMatch(state: GameState, reason: 'finished' | 'turn_cap', winner: SeatIndex | null): GameState {
  return {
    ...state,
    phase: 'ENDED',
    winner,
    endReason: reason,
    ranking: rankSeats(state),
    roll: null,
    seq: state.seq + 1,
  };
}

function advanceTurn(state: GameState): GameState {
  const nextSeat = nextActiveSeat(state.players, state.currentSeat);
  const turnCount = state.turnCount + 1;
  const base: GameState = {
    ...state,
    currentSeat: nextSeat,
    turnCount,
    rollsThisTurn: 0,
    bonusRollsUsed: 0,
    sixStreak: 0,
    roll: null,
    seq: state.seq + 1,
  };
  if (turnCount >= TURN_CAP) {
    return finalizeMatch(base, 'turn_cap', null);
  }
  return { ...base, phase: 'ROLL' };
}

/** Kết thúc phiên tung hiện tại: thưởng lượt nếu đủ điều kiện, ngược lại chuyển ghế. */
function finishSession(state: GameState): GameState {
  if (!state.roll) return state;
  if (bonusEligible(state)) {
    return {
      ...state,
      phase: 'ROLL',
      roll: null,
      bonusRollsUsed: state.bonusRollsUsed + 1,
      seq: state.seq + 1,
    };
  }
  return advanceTurn(state);
}

export type Rng = () => number;

function drawDie(rng: Rng): number {
  const value = Math.floor(rng() * 6);
  return 1 + Math.max(0, Math.min(5, value));
}

/** Tung xúc xắc (server/client local gọi khi phase = ROLL). Giá trị luôn 1..6. */
export function rollDice(state: GameState, rng: Rng = Math.random): GameState {
  if (state.phase === 'ENDED') throw new EngineError('match_finished');
  if (state.phase !== 'ROLL') throw new EngineError('not_awaiting_roll');

  const dice = state.diceMode === 'one' ? [drawDie(rng)] : [drawDie(rng), drawDie(rng)];
  const nextStreak = state.diceMode === 'one' ? (dice[0] === 6 ? state.sixStreak + 1 : 0) : 0;

  // Ba lần 6 liên tiếp trong cùng một lượt: lượt kết thúc ngay, lần 6 thứ ba không tạo nước đi.
  if (state.diceMode === 'one' && nextStreak >= MAX_ROLLS_PER_TURN) {
    const ended: GameState = {
      ...state,
      lastDice: dice,
      roll: null,
      seq: state.seq + 1,
    };
    return advanceTurn(ended);
  }

  const roll: RollSession = {
    id: (state.roll?.id ?? 0) + 1,
    dice,
    used: dice.map(() => false),
    mode: null,
    reachedGate: [],
  };

  const base: GameState = {
    ...state,
    lastDice: dice,
    roll,
    rollsThisTurn: state.rollsThisTurn + 1,
    sixStreak: nextStreak,
    phase: 'MOVE',
    seq: state.seq + 1,
  };

  if (legalMoves(base).length === 0) {
    // e1: một xúc xắc tung 6 mà không còn nước hợp lệ thì mất lượt, không nhận thưởng.
    if (state.diceMode === 'one') return advanceTurn(base);
    return finishSession(base);
  }
  return base;
}

/** Thực hiện một nước đi hợp lệ đã chọn từ `legalMoves(state)`. */
export function applyMove(state: GameState, move: MoveOption): GameState {
  if (state.phase === 'ENDED') throw new EngineError('match_finished');
  if (state.phase !== 'MOVE' || !state.roll) throw new EngineError('not_awaiting_move');

  const legal = legalMoves(state);
  const key = moveKey(move);
  const matched = legal.find((candidate) => moveKey(candidate) === key);
  if (!matched) throw new EngineError('illegal_move', `Illegal move: ${key}`);

  let next = simulateMove(state, matched);
  next.seq = state.seq + 1;

  const seat = state.currentSeat;
  if (completedPieces(next, seat) === 4) {
    next = finalizeMatch(next, 'finished', seat);
    return next;
  }

  const roll = next.roll;
  const remaining = roll ? roll.dice.map((_, i) => i).filter((i) => !roll.used[i]) : [];
  if (!roll || remaining.length === 0) {
    return finishSession(next);
  }
  if (legalMoves(next).length === 0) {
    return finishSession(next);
  }
  return next;
}

/** Kiểm tra bất biến inv-01..inv-14 (dùng ở dev/test). Ném lỗi nếu vi phạm. */
export function assertInvariants(state: GameState): void {
  const fail = (id: string, detail: string): never => {
    throw new Error(`[invariants] ${id}: ${detail}`);
  };

  let total = 0;
  for (const seat of SEAT_LIST) {
    total += state.horses[seat].length;
  }
  if (total !== 16) fail('inv-01', `expected 16 pieces, got ${total}`);

  const trackCells = new Set<number>();
  const homeCells = new Set<string>();
  for (const seat of SEAT_LIST) {
    for (const horse of state.horses[seat]) {
      if (horse.zone === 'TRACK') {
        if (horse.progress < 0 || horse.progress > GATE_INDEX) fail('inv-04', `o out of range: ${horse.progress}`);
        const g = trackGlobalIndex(seat, horse.progress);
        if (trackCells.has(g)) fail('inv-02', `two pieces on track cell ${g}`);
        trackCells.add(g);
      } else if (horse.zone === 'FINISH') {
        if (horse.target === null) fail('inv-05', 'finish piece without target');
        if (horse.progress < 1 || horse.progress > 6) fail('inv-04', `s out of range: ${horse.progress}`);
        if (horse.progress > (horse.target ?? 0)) fail('inv-05', 'progress beyond target');
        const key = `${seat}:${horse.progress}`;
        if (homeCells.has(key)) fail('inv-03', `two pieces in home slot ${key}`);
        homeCells.add(key);
        if (isHorseCompleted(horse) !== (horse.progress === horse.target)) fail('inv-05', 'completed mismatch');
      }
    }
    const targets = state.horses[seat]
      .map((h) => h.target)
      .filter((t): t is number => t !== null)
      .sort((a, b) => b - a);
    const expected = HOME_TARGETS.slice(0, targets.length);
    if (targets.some((t, i) => t !== expected[i])) fail('inv-06', `targets order invalid for seat ${seat}`);

    // inv-07: không vượt nhau trong đường đích
    const inHome = state.horses[seat]
      .filter((h) => h.zone === 'FINISH' && h.entryOrder !== null)
      .sort((a, b) => (a.entryOrder ?? 0) - (b.entryOrder ?? 0));
    for (let i = 1; i < inHome.length; i++) {
      if (inHome[i].progress >= inHome[i - 1].progress) {
        fail('inv-07', `overtaking in home lane for seat ${seat}`);
      }
    }
  }

  if (state.players[state.currentSeat].control === 'off') fail('inv-08', 'current seat is off');
  if (state.rollsThisTurn < 0 || state.rollsThisTurn > MAX_ROLLS_PER_TURN) fail('inv-09', 'rollsThisTurn');
  if (state.bonusRollsUsed < 0 || state.bonusRollsUsed > 2) fail('inv-09', 'bonusRollsUsed');
  if (state.turnCount > TURN_CAP) fail('inv-13', 'turnCount over cap');
  if (state.roll) {
    for (const die of state.roll.dice) {
      if (die < 1 || die > 6) fail('inv-14', `die out of range: ${die}`);
    }
  }
}

/**
 * Toàn bộ chuỗi hành động hợp lệ cho phiên tung hiện tại (dùng cho bot và gợi ý UI).
 * - Một xúc xắc: mỗi chuỗi đúng một nước.
 * - Hai xúc xắc: gồm chuỗi tách cực đại (1–2 nước), nước tổng và nước xuất quân (chuỗi 1 nước).
 */
export function legalChains(state: GameState): MoveOption[][] {
  if (state.phase !== 'MOVE' || !state.roll) return [];
  const roll = state.roll;
  const remaining = roll.dice.map((_, i) => i).filter((i) => !roll.used[i]);
  if (remaining.length === 0) return [];

  if (roll.dice.length === 1 || roll.mode === 'split') {
    return movesForCurrentState(state, remaining).map((move) => [move]);
  }

  if (remaining.length === 2 && roll.mode === null) {
    const { singleStep, splitChains } = twoDiceOptions(state, state.currentSeat);
    return [...singleStep.map((move) => [move]), ...splitChains];
  }

  return [];
}
