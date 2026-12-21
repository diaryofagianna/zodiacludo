import { SEAT_THEMES, type SeatIndex } from './boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from './characters.ts';
import { createSeedCommitment } from './crypto.ts';

export { computeStateHash, createSeedCommitment, sha256Hex, verifySeedReveal } from './crypto.ts';

/**
 * Bộ luật thuần cho Zodiac Ludo (biến thể cục bộ — xem docs/10 và docs/11).
 *
 * - `createGame`/`apply`/`rollDice`/`applyMove`/`replayGame` là hàm thuần:
 *   không i/o, không đọc đồng hồ hệ thống, không `Math.random()`.
 * - Ngẫu nhiên mặc định dùng PCG32 (XSH-RR) với rejection sampling, state 64-bit
 *   lưu dạng hex string trong `state.rng` để phát lại và kiểm chứng.
 * - State và event là JSON thuần, không class/Map/Set.
 * - Hình học bàn cờ lấy từ `boardGeometry.ts` (52 ô, start 0/13/26/39, gate 51/12/25/38).
 * - Toạ độ vòng ngoài `o ∈ [0, 51]`, đường đích `s ∈ [1, target]`, `target ∈ {6,5,4,3}`.
 */

export type HorseZone = 'STABLE' | 'TRACK' | 'FINISH';
export type DiceMode = 'one' | 'two';
export type GamePhase = 'ROLL' | 'MOVE' | 'ENDED';
export type SeatControl = 'human' | 'bot' | 'off';
export type HumanStatus = 'connected' | 'disconnected' | 'forfeited';
export type SeatController = 'human' | 'bot';
export type BotReason = 'configured' | 'timeout' | 'disconnect' | 'forfeited';
export type BotLevel = 'casual' | 'smart';
export type EndDetail =
  | 'human_finished'
  | 'native_bot_finished'
  | 'turn_cap'
  | 'remaining_human_wins'
  | 'no_human_remaining';
/** Bí danh của `BotLevel` cho các màn hình chọn chế độ (ModeScreen dùng tên này). */
export type BotDifficulty = BotLevel;

export const RULES_VERSION = '1.0.0';
export const EVENT_SCHEMA_VERSION = 1;
export const TRACK_LAST = 51;
export const GATE_INDEX = 51;
export const HOME_TARGETS = [6, 5, 4, 3] as const;
/**
 * Trần lượt gốc mỗi ván (ADR-0041, thay ADR-0019 = 400). Ván chạm trần kết thúc với `turn_cap`
 * và ghế dẫn đầu bảng xếp hạng thắng (`turnCapWinner`). Luật di chuyển giữ nguyên: với 4 bot `casual`,
 * ván 1 xúc xắc cần trung vị ~1.9k lượt gốc để có người về đích đủ 4 quân, ván 2 xúc xắc ~1.5k.
 */
export const TURN_CAP = 2000;
export const MAX_ROLLS_PER_TURN = 3;

const DEFAULT_MATCH_ID = 'local-default';
const DEFAULT_SEED = 'default';
const MASK_64 = (1n << 64n) - 1n;
const MASK_32 = 0xffffffffn;
const PCG_MULT = 6364136223846793005n;
const PCG_INC = 1442695040888963407n;

export interface RngState {
  seed: string;
  /** Trạng thái PCG32 64-bit lưu dạng chuỗi hex 16 ký tự thường. */
  state: string;
  /** Số lần rút uint32 đã tiêu thụ từ PCG32. */
  draws: number;
}

export type GameEventType =
  | 'matchstarted'
  | 'rolled'
  | 'moved'
  | 'turnended'
  | 'seatstatechanged'
  | 'matchended';

export interface DomainEvent<T = Record<string, unknown>> {
  seq: number;
  type: GameEventType;
  v: number;
  /** Timestamp do bên gọi truyền (tùy chọn); engine không tự đọc đồng hồ hệ thống. */
  at?: number;
  payload: T;
}

export type GameCommand =
  | { type: 'start'; seed: string; firstSeat?: SeatIndex; diceMode?: DiceMode; at?: number }
  | { type: 'roll'; rng?: Rng; controllerEpoch?: number; at?: number }
  | { type: 'move'; move: MoveOption; rollId?: number; controllerEpoch?: number; at?: number }
  | { type: 'take_control'; seat: SeatIndex; controllerEpoch: number; at?: number }
  | { type: 'leave'; seat: SeatIndex; at?: number }
  | { type: 'timeout'; seat: SeatIndex; expectedSeq: number; at?: number };

export interface ApplyResult {
  state: GameState;
  events: DomainEvent[];
}

export interface InvariantContext {
  prevSeq?: number;
  events?: readonly DomainEvent[];
  prevControllerEpochs?: Partial<Record<SeatIndex, number>>;
}

export type EngineErrorCode =
  | 'not_awaiting_roll'
  | 'not_awaiting_move'
  | 'stale_roll'
  | 'stale_controller_epoch'
  | 'illegal_move'
  | 'match_finished'
  | 'already_started'
  | 'already_forfeited'
  | 'cannot_take_control'
  | 'invalid_command';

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
  /** Đơn điệu không giảm (inv-11); ở bản cục bộ luôn bắt đầu từ 0. */
  controllerEpoch: number;
  /** Ai đang cầm quyền điều khiển ghế hiện tại (v1.1). */
  controller?: SeatController;
  /** Trạng thái người thật (native-bot không có trường này — test-unit-054). */
  humanStatus?: HumanStatus;
  /** Lý do bot đang điều khiển ghế (configured | timeout | disconnect | forfeited). */
  botReason?: BotReason | null;
  /** Số lần hết giờ liên tiếp trong lượt hiện tại (đạt 3 chuyển sang bot). */
  consecutiveTimeouts?: number;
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
  endDetail?: EndDetail | null;
  ranking: SeatRank[] | null;
  started?: boolean;
  seedCommitment?: string | null;
  rng: RngState;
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
  /** Định danh ván do bên gọi cung cấp; engine không đọc đồng hồ hệ thống. */
  matchId?: string;
  /** Hạt giống PRNG do bên gọi cung cấp để đảm bảo tính xác định và phát lại. */
  seed?: string;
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
    const p = players[candidate];
    if (p.control !== 'off' && p.humanStatus !== 'forfeited') return candidate;
  }
  return from;
}

export function activeSeats(state: GameState): SeatIndex[] {
  return SEAT_LIST.filter((seat) => state.players[seat].control !== 'off');
}

function hashSeed64(input: string): bigint {
  // FNV-1a 64-bit thuần, xác định trên mọi runtime (không phụ thuộc Node/WebCrypto).
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    hash ^= BigInt(code & 0xff);
    hash = (hash * 0x100000001b3n) & MASK_64;
    if (code > 0xff) {
      hash ^= BigInt((code >> 8) & 0xff);
      hash = (hash * 0x100000001b3n) & MASK_64;
    }
  }
  return hash;
}

function stepPcg32(stateBig: bigint): { value: number; nextState: bigint } {
  const nextState = (stateBig * PCG_MULT + PCG_INC) & MASK_64;
  const xorshifted = Number((((stateBig >> 18n) ^ stateBig) >> 27n) & MASK_32);
  const rot = Number((stateBig >> 59n) & 31n);
  const value = ((xorshifted >>> rot) | (xorshifted << ((-rot) & 31))) >>> 0;
  return { value, nextState };
}

function formatHex64(value: bigint): string {
  return (value & MASK_64).toString(16).padStart(16, '0');
}

/** Khởi tạo trạng thái PCG32 xác định từ `seed` (và `matchId` để tránh trùng giữa hai ván). */
export function createRngState(seed: string, matchId?: string): RngState {
  const material = matchId ? `${matchId}:${seed}` : seed;
  const init = hashSeed64(material);
  const s1 = stepPcg32(PCG_INC & MASK_64).nextState;
  const s2 = stepPcg32((s1 + init) & MASK_64).nextState;
  return {
    seed,
    state: formatHex64(s2),
    draws: 0,
  };
}

/** Rút một `uint32` tiếp theo từ PCG32 (thuần, không sửa state cũ). */
export function nextUint32(rngState: RngState): { value: number; rng: RngState } {
  const stateBig = BigInt(`0x${rngState.state}`) & MASK_64;
  const step = stepPcg32(stateBig);
  return {
    value: step.value,
    rng: {
      seed: rngState.seed,
      state: formatHex64(step.nextState),
      draws: rngState.draws + 1,
    },
  };
}

/** Rút số nguyên trong `[0, max)` bằng rejection sampling (không lệch modulo). */
export function nextIntFromRngState(
  rngState: RngState,
  max: number
): { value: number; rng: RngState } {
  if (!Number.isInteger(max) || max <= 0 || max > 0x100000000) {
    throw new RangeError(`max must be an integer in [1, 2^32], got ${max}`);
  }
  const limit = 4294967296 - (4294967296 % max);
  let stateBig = BigInt(`0x${rngState.state}`) & MASK_64;
  let draws = rngState.draws;
  while (true) {
    const step = stepPcg32(stateBig);
    stateBig = step.nextState;
    draws += 1;
    if (step.value < limit) {
      return {
        value: step.value % max,
        rng: {
          seed: rngState.seed,
          state: formatHex64(stateBig),
          draws,
        },
      };
    }
  }
}

/** Suy ra một `RngState` con xác định từ trạng thái hiện tại + salt (dùng cho chọn tie-break của bot). */
export function deriveRngState(rngState: RngState, salt: string): RngState {
  const mixed = hashSeed64(`${rngState.state}:${rngState.draws}:${salt}`);
  const s1 = stepPcg32(PCG_INC & MASK_64).nextState;
  const s2 = stepPcg32((s1 + mixed) & MASK_64).nextState;
  return {
    seed: rngState.seed,
    state: formatHex64(s2),
    draws: 0,
  };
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
      controllerEpoch: 0,
      controller: control === 'human' ? 'human' : 'bot',
      ...(control === 'human' ? { humanStatus: 'connected' as HumanStatus } : {}),
      botReason: control === 'bot' ? 'configured' : null,
      consecutiveTimeouts: 0,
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

  const matchId = config.matchId ?? DEFAULT_MATCH_ID;
  const seed = config.seed ?? DEFAULT_SEED;

  return {
    matchId,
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
    rng: createRngState(seed, matchId),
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

const GROUP_SORT_ORDER: Record<SeatRank['group'], number> = {
  a: 0,
  b: 1,
  excluded: 2,
};

/**
 * Xếp hạng các ghế đang hoạt động theo thứ tự:
 * nhóm `a` → `b` → `excluded`, sau đó `completedPieces` giảm dần, `progressPoints` giảm dần, `seat` tăng dần.
 *
 * - `rank` và `tiedRank` cùng dùng thứ hạng cạnh tranh (ví dụ 1, 1, 3, 4); ghế bot (`excluded`) có `rank = tiedRank = null`.
 * - Truyền `forfeitedSeats` (cho backend online v1.1 hoặc kiểm thử) để xếp ghế người thật đã bỏ cuộc vào nhóm `b`,
 *   luôn đứng sau nhóm `a` và trước ghế bot (`excluded`).
 */
export function rankSeats(
  state: GameState,
  forfeitedSeats: ReadonlySet<SeatIndex> = new Set()
): SeatRank[] {
  const rows: SeatRank[] = activeSeats(state)
    .map((seat) => {
      const player = state.players[seat];
      const isForfeited =
        player.control === 'human' && (player.humanStatus === 'forfeited' || forfeitedSeats.has(seat));
      const group: SeatRank['group'] =
        player.control === 'bot' ? 'excluded' : isForfeited ? 'b' : 'a';
      return {
        seat,
        control: player.control,
        character: player.character,
        completedPieces: completedPieces(state, seat),
        progressPoints: progressPoints(state, seat),
        rank: null as number | null,
        tiedRank: null as number | null,
        group,
      };
    })
    .sort((a, b) => {
      const groupDiff = GROUP_SORT_ORDER[a.group] - GROUP_SORT_ORDER[b.group];
      if (groupDiff !== 0) return groupDiff;
      if (b.completedPieces !== a.completedPieces) return b.completedPieces - a.completedPieces;
      if (b.progressPoints !== a.progressPoints) return b.progressPoints - a.progressPoints;
      return a.seat - b.seat;
    });

  const ranked = rows.filter((row) => row.group !== 'excluded');
  ranked.forEach((row, idx) => {
    const prev = ranked[idx - 1];
    if (
      prev &&
      prev.group === row.group &&
      prev.completedPieces === row.completedPieces &&
      prev.progressPoints === row.progressPoints
    ) {
      row.rank = prev.rank;
      row.tiedRank = prev.rank;
    } else {
      row.rank = idx + 1;
      row.tiedRank = idx + 1;
    }
  });

  return rows;
}

export interface StandingRow extends SeatRank {
  isTied: boolean;
  isExcluded: boolean;
  isForfeited: boolean;
}

/**
 * Chuẩn hoá bảng xếp hạng hiển thị từ `state.ranking` của engine (fallback sang `rankSeats(state)` nếu null).
 * Giữ nguyên thứ tự, thứ hạng cạnh tranh (1, 1, 3) và nhóm `excluded` (`rank = null`) của bot.
 */
export function getStandings(state: GameState): StandingRow[] {
  const ranking = state.ranking ?? rankSeats(state);
  const rankCounts = new Map<string, number>();
  for (const row of ranking) {
    if (row.group === 'excluded' || row.rank === null) continue;
    const key = `${row.group}:${row.rank}`;
    rankCounts.set(key, (rankCounts.get(key) ?? 0) + 1);
  }
  return ranking.map((row) => {
    const isExcluded = row.group === 'excluded' || row.rank === null;
    const isForfeited = row.group === 'b';
    const isTied =
      !isExcluded && row.rank !== null && (rankCounts.get(`${row.group}:${row.rank}`) ?? 0) > 1;
    return {
      ...row,
      isTied,
      isExcluded,
      isForfeited,
    };
  });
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

function clonePlayers(state: GameState): Record<SeatIndex, PlayerState> {
  const out = {} as Record<SeatIndex, PlayerState>;
  for (const seat of SEAT_LIST) {
    out[seat] = { ...state.players[seat] };
  }
  return out;
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    players: clonePlayers(state),
    horses: cloneHorses(state),
    roll: state.roll ? cloneRoll(state.roll) : null,
    lastDice: [...state.lastDice],
    ranking: state.ranking ? state.ranking.map((row) => ({ ...row })) : null,
    rng: { ...state.rng },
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

function splitStepKey(move: MoveOption): string {
  return `${move.horseId}|${move.kind}|${move.toZone}|${move.toProgress}|${move.diceValues.join(',')}`;
}

function splitChainKey(chain: readonly MoveOption[]): string {
  return chain.map(splitStepKey).join('>>');
}

interface TwoDiceOptions {
  /** Nước tổng (dùng cả hai viên) và nước xuất quân (một nước, tiêu cả hai viên). */
  singleStep: MoveOption[];
  /** Toàn bộ các chuỗi tách cực đại khác nhau; mỗi chuỗi là [nước đầu, ...các bước còn lại]. */
  splitChains: MoveOption[][];
}

/**
 * Lựa chọn khi còn đủ hai viên xúc xắc (mode null): nước tổng, nước xuất quân và các
 * chuỗi tách cực đại. `legalMoves` lọc trùng theo nước đầu; `legalChains` giữ toàn bộ chuỗi khác nhau.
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

  // Tách viên: chỉ giữ chuỗi cực đại, khử trùng theo toàn bộ trình tự bước đi.
  const chains = enumerateSplit(state, [0, 1]);
  const maxLen = chains.reduce((best, chain) => Math.max(best, chain.length), 0);
  const splitChains: MoveOption[][] = [];
  if (maxLen > 0) {
    const seen = new Set<string>();
    for (const chain of chains) {
      if (chain.length !== maxLen) continue;
      const key = splitChainKey(chain);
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

  // Hai xúc xắc: nước tổng, nước xuất quân và các nước đầu khác nhau của chuỗi tách cực đại.
  if (remaining.length === 2 && roll.mode === null) {
    const { singleStep, splitChains } = twoDiceOptions(state, seat);
    const seenFirst = new Set<string>();
    const firstMoves: MoveOption[] = [];
    for (const chain of splitChains) {
      const first = chain[0];
      const key = splitStepKey(first);
      if (seenFirst.has(key)) continue;
      seenFirst.add(key);
      firstMoves.push(first);
    }
    return [...singleStep, ...firstMoves];
  }

  return [];
}

function bonusEligible(state: GameState): boolean {
  const roll = state.roll;
  if (!roll) return false;
  if (state.rollsThisTurn >= MAX_ROLLS_PER_TURN) return false;
  // Lượt gốc cuối cùng (TURN_CAP) kết thúc là ván kết thúc: không phát thêm lượt thưởng (10, turn_cap).
  if (state.turnCount + 1 >= TURN_CAP) return false;
  if (state.diceMode === 'one') {
    return roll.dice[0] === 6 && state.sixStreak < MAX_ROLLS_PER_TURN;
  }
  const [d1, d2] = roll.dice;
  return d1 === d2 || (d1 === 1 && d2 === 6) || (d1 === 6 && d2 === 1);
}

/**
 * Người thắng khi ván chạm trần: ghế dẫn đầu theo đúng thứ tự của bảng xếp hạng
 * (số quân về đích, rồi điểm tiến độ).
 * - Ghế bot cũng được so sánh dù không có hạng trong bảng: nếu không, một người chơi duy nhất đấu ba bot
 *   sẽ luôn thắng khi chạm trần dù bot dẫn xa.
 * - Ghế người thật đã `forfeited` (nhóm b) không đủ điều kiện.
 * - Đồng hạng ở đầu bảng → `null` (hoà).
 */
export function turnCapWinner(state: GameState): SeatIndex | null {
  const contenders = rankSeats(state).filter((row) => row.group !== 'b');
  contenders.sort(
    (a, b) => b.completedPieces - a.completedPieces || b.progressPoints - a.progressPoints
  );
  const [first, second] = contenders;
  if (!first) return null;
  if (
    second &&
    second.completedPieces === first.completedPieces &&
    second.progressPoints === first.progressPoints
  ) {
    return null;
  }
  return first.seat;
}

function makeEvent<T extends Record<string, unknown>>(
  seq: number,
  type: GameEventType,
  payload: T,
  at?: number
): DomainEvent<T> {
  return at !== undefined ? { seq, type, v: EVENT_SCHEMA_VERSION, at, payload } : { seq, type, v: EVENT_SCHEMA_VERSION, payload };
}

function finalizeMatchWithEvents(
  state: GameState,
  reason: 'finished' | 'turn_cap',
  winner: SeatIndex | null,
  events: DomainEvent[],
  at?: number,
  endDetail?: EndDetail
): GameState {
  const nextSeq = state.seq + 1;
  const ranking = rankSeats(state);
  const resolvedDetail: EndDetail =
    endDetail ??
    (reason === 'turn_cap'
      ? 'turn_cap'
      : winner !== null && state.players[winner]?.control === 'bot'
        ? 'native_bot_finished'
        : 'human_finished');
  events.push(
    makeEvent(
      nextSeq,
      'matchended',
      {
        winner,
        endReason: reason,
        endDetail: resolvedDetail,
        ranking,
      },
      at
    )
  );
  return {
    ...state,
    phase: 'ENDED',
    winner,
    endReason: reason,
    endDetail: resolvedDetail,
    ranking,
    roll: null,
    seq: nextSeq,
  };
}

function advanceTurnWithEvents(
  state: GameState,
  reason: string,
  events: DomainEvent[],
  at?: number
): GameState {
  const prevSeat = state.currentSeat;
  const turnCount = state.turnCount + 1;
  const reachingTurnCap = turnCount >= TURN_CAP;
  const nextSeat = reachingTurnCap ? prevSeat : nextActiveSeat(state.players, prevSeat);
  const nextSeq = state.seq + 1;
  events.push(
    makeEvent(
      nextSeq,
      'turnended',
      {
        seat: prevSeat,
        nextSeat: reachingTurnCap ? null : nextSeat,
        reason,
        turnCount,
      },
      at
    )
  );
  const base: GameState = {
    ...state,
    currentSeat: nextSeat,
    turnCount,
    rollsThisTurn: 0,
    bonusRollsUsed: 0,
    sixStreak: 0,
    roll: null,
    seq: nextSeq,
  };
  if (reachingTurnCap) {
    return finalizeMatchWithEvents(base, 'turn_cap', turnCapWinner(base), events, at, 'turn_cap');
  }
  return { ...base, phase: 'ROLL' };
}

/** Kết thúc phiên tung hiện tại: thưởng lượt nếu đủ điều kiện, ngược lại chuyển ghế. */
function finishSessionWithEvents(
  state: GameState,
  reason: string,
  events: DomainEvent[],
  at?: number
): GameState {
  if (!state.roll) return state;
  if (bonusEligible(state)) {
    return {
      ...state,
      phase: 'ROLL',
      roll: null,
      bonusRollsUsed: state.bonusRollsUsed + 1,
    };
  }
  return advanceTurnWithEvents(state, reason, events, at);
}

export type Rng = () => number;

function drawDieFromExternalRng(rng: Rng): number {
  const value = Math.floor(rng() * 6);
  return 1 + Math.max(0, Math.min(5, value));
}

function drawDiceForRoll(state: GameState, rng?: Rng): { dice: number[]; nextRng: RngState } {
  const count = state.diceMode === 'one' ? 1 : 2;
  if (rng) {
    const dice: number[] = [];
    for (let i = 0; i < count; i++) dice.push(drawDieFromExternalRng(rng));
    return { dice, nextRng: { ...state.rng } };
  }
  const dice: number[] = [];
  let cursor: RngState = state.rng;
  for (let i = 0; i < count; i++) {
    const drawn = nextIntFromRngState(cursor, 6);
    dice.push(1 + drawn.value);
    cursor = drawn.rng;
  }
  return { dice, nextRng: cursor };
}

/**
 * Reducer thuần duy nhất của engine cục bộ: `apply(state, cmd) → { state, events }`.
 * - Mọi lệnh hợp lệ sinh ≥ 1 event; `seq` tăng đúng 1 cho mỗi event.
 * - Mọi lệnh bị từ chối ném `EngineError` (0 event, không sửa state).
 * - Không đọc `Date.now()` hoặc `Math.random()`; khi `roll` không truyền `rng`,
 *   xúc xắc được rút từ `state.rng` (PCG32 + rejection sampling).
 */
export function apply(state: GameState, cmd: GameCommand): ApplyResult {
  const events: DomainEvent[] = [];
  const at = cmd.at;

  if (cmd.type === 'start') {
    if (state.phase === 'ENDED') throw new EngineError('match_finished');
    if (state.started || state.seq > 0) throw new EngineError('already_started');
    const diceMode = cmd.diceMode ?? state.diceMode;
    const firstSeat =
      cmd.firstSeat !== undefined && state.players[cmd.firstSeat]?.control !== 'off'
        ? cmd.firstSeat
        : state.currentSeat;
    const seedCommitment = createSeedCommitment(cmd.seed);
    const nextSeq = state.seq + 1;
    events.push(
      makeEvent(
        nextSeq,
        'matchstarted',
        {
          firstSeat,
          diceMode,
          rulesVersion: state.rulesVersion,
          seedCommitment,
          seats: activeSeats(state),
        },
        at
      )
    );
    return {
      state: {
        ...state,
        diceMode,
        currentSeat: firstSeat,
        started: true,
        seedCommitment,
        rng: createRngState(cmd.seed, state.matchId),
        seq: nextSeq,
      },
      events,
    };
  }

  if (cmd.type === 'take_control') {
    if (state.phase === 'ENDED') throw new EngineError('match_finished');
    const player = state.players[cmd.seat];
    if (!player || player.control !== 'human' || player.humanStatus === 'forfeited') {
      throw new EngineError('cannot_take_control');
    }
    if (cmd.controllerEpoch !== player.controllerEpoch) {
      throw new EngineError('stale_controller_epoch');
    }
    if ((player.controller ?? 'human') !== 'bot') {
      throw new EngineError('cannot_take_control');
    }
    const next = cloneState(state);
    const nextPlayer = next.players[cmd.seat];
    nextPlayer.controller = 'human';
    nextPlayer.humanStatus = 'connected';
    nextPlayer.botReason = null;
    nextPlayer.consecutiveTimeouts = 0;
    nextPlayer.controllerEpoch += 1;
    const nextSeq = state.seq + 1;
    next.seq = nextSeq;
    events.push(
      makeEvent(
        nextSeq,
        'seatstatechanged',
        {
          seat: cmd.seat,
          controller: 'human',
          humanStatus: 'connected',
          botReason: null,
          controllerEpoch: nextPlayer.controllerEpoch,
        },
        at
      )
    );
    return { state: next, events };
  }

  if (cmd.type === 'leave') {
    if (state.phase === 'ENDED') throw new EngineError('match_finished');
    const player = state.players[cmd.seat];
    if (!player || player.control !== 'human') {
      throw new EngineError('invalid_command');
    }
    if (player.humanStatus === 'forfeited') {
      throw new EngineError('already_forfeited');
    }
    let next = cloneState(state);
    const nextPlayer = next.players[cmd.seat];
    nextPlayer.humanStatus = 'forfeited';
    nextPlayer.controller = 'bot';
    nextPlayer.botReason = 'forfeited';
    nextPlayer.controllerEpoch += 1;
    const seatSeq = next.seq + 1;
    next.seq = seatSeq;
    events.push(
      makeEvent(
        seatSeq,
        'seatstatechanged',
        {
          seat: cmd.seat,
          controller: 'bot',
          humanStatus: 'forfeited',
          botReason: 'forfeited',
          controllerEpoch: nextPlayer.controllerEpoch,
        },
        at
      )
    );

    const humans = SEAT_LIST.filter((seat) => next.players[seat].control === 'human');
    const remainingHumans = humans.filter((seat) => next.players[seat].humanStatus !== 'forfeited');
    if (remainingHumans.length === 0) {
      next = finalizeMatchWithEvents(next, 'finished', null, events, at, 'no_human_remaining');
      return { state: next, events };
    }
    if (remainingHumans.length === 1 && humans.length > remainingHumans.length) {
      next = finalizeMatchWithEvents(
        next,
        'finished',
        remainingHumans[0],
        events,
        at,
        'remaining_human_wins'
      );
      return { state: next, events };
    }
    if (next.currentSeat === cmd.seat) {
      next = advanceTurnWithEvents(next, 'forfeited', events, at);
    }
    return { state: next, events };
  }

  if (cmd.type === 'timeout') {
    // Idempotent when match already ended or seq changed (docs/11).
    if (state.phase === 'ENDED' || cmd.expectedSeq !== state.seq) {
      return { state, events: [] };
    }
    if (cmd.seat !== state.currentSeat) {
      throw new EngineError('invalid_command');
    }
    let next = cloneState(state);
    const nextPlayer = next.players[cmd.seat];
    const streak = (nextPlayer.consecutiveTimeouts ?? 0) + 1;
    nextPlayer.consecutiveTimeouts = streak;
    if (
      nextPlayer.control === 'human' &&
      streak >= 3 &&
      (nextPlayer.controller ?? 'human') !== 'bot'
    ) {
      nextPlayer.controller = 'bot';
      nextPlayer.botReason = 'timeout';
      nextPlayer.controllerEpoch += 1;
      const seatSeq = next.seq + 1;
      next.seq = seatSeq;
      events.push(
        makeEvent(
          seatSeq,
          'seatstatechanged',
          {
            seat: cmd.seat,
            controller: 'bot',
            humanStatus: nextPlayer.humanStatus ?? 'connected',
            botReason: 'timeout',
            controllerEpoch: nextPlayer.controllerEpoch,
          },
          at
        )
      );
    }
    next = advanceTurnWithEvents(next, 'timeout', events, at);
    return { state: next, events };
  }

  if (cmd.type === 'roll') {
    if (state.phase === 'ENDED') throw new EngineError('match_finished');
    if (state.phase !== 'ROLL') throw new EngineError('not_awaiting_roll');
    if (
      cmd.controllerEpoch !== undefined &&
      cmd.controllerEpoch !== state.players[state.currentSeat].controllerEpoch
    ) {
      throw new EngineError('stale_controller_epoch');
    }

    const { dice, nextRng } = drawDiceForRoll(state, cmd.rng);
    const nextStreak = state.diceMode === 'one' ? (dice[0] === 6 ? state.sixStreak + 1 : 0) : 0;
    const rollId = (state.roll?.id ?? 0) + 1;
    const rollIndex = state.rollsThisTurn + 1;
    const actingSeat = state.currentSeat;
    const playersAfterAct =
      state.players[actingSeat].controller === 'human' &&
      (state.players[actingSeat].consecutiveTimeouts ?? 0) > 0
        ? {
            ...state.players,
            [actingSeat]: { ...state.players[actingSeat], consecutiveTimeouts: 0 },
          }
        : state.players;

    // Ba lần 6 liên tiếp trong cùng một lượt: lượt kết thúc ngay, lần 6 thứ ba không tạo nước đi.
    if (state.diceMode === 'one' && nextStreak >= MAX_ROLLS_PER_TURN) {
      const rollSeq = state.seq + 1;
      events.push(
        makeEvent(
          rollSeq,
          'rolled',
          {
            seat: actingSeat,
            rollId,
            dice: [...dice],
            rollIndex,
            bonusGranted: false,
            skipped: true,
          },
          at
        )
      );
      const ended: GameState = {
        ...state,
        players: playersAfterAct,
        lastDice: dice,
        roll: null,
        rng: nextRng,
        seq: rollSeq,
      };
      return {
        state: advanceTurnWithEvents(ended, 'three_sixes', events, at),
        events,
      };
    }

    const roll: RollSession = {
      id: rollId,
      dice,
      used: dice.map(() => false),
      mode: null,
      reachedGate: [],
    };

    const rollSeq = state.seq + 1;
    const base: GameState = {
      ...state,
      players: playersAfterAct,
      lastDice: dice,
      roll,
      rollsThisTurn: rollIndex,
      sixStreak: nextStreak,
      phase: 'MOVE',
      rng: nextRng,
      seq: rollSeq,
    };

    const hasMoves = legalMoves(base).length > 0;
    const skipped = !hasMoves;
    const bonusGranted = hasMoves
      ? bonusEligible(base)
      : state.diceMode === 'two' && bonusEligible(base);

    events.push(
      makeEvent(
        rollSeq,
        'rolled',
        {
          seat: actingSeat,
          rollId,
          dice: [...dice],
          rollIndex,
          bonusGranted,
          skipped,
        },
        at
      )
    );

    if (skipped) {
      // e1: một xúc xắc tung 6 mà không còn nước hợp lệ thì mất lượt, không nhận thưởng.
      const next =
        state.diceMode === 'one'
          ? advanceTurnWithEvents(base, 'no_moves', events, at)
          : finishSessionWithEvents(base, 'no_moves', events, at);
      return { state: next, events };
    }
    return { state: base, events };
  }

  // cmd.type === 'move'
  if (state.phase === 'ENDED') throw new EngineError('match_finished');
  if (state.phase !== 'MOVE' || !state.roll) throw new EngineError('not_awaiting_move');
  if (
    cmd.controllerEpoch !== undefined &&
    cmd.controllerEpoch !== state.players[state.currentSeat].controllerEpoch
  ) {
    throw new EngineError('stale_controller_epoch');
  }
  if (cmd.rollId !== undefined && cmd.rollId !== state.roll.id) {
    throw new EngineError('stale_roll');
  }

  const legal = legalMoves(state);
  const key = moveKey(cmd.move);
  const matched = legal.find((candidate) => moveKey(candidate) === key);
  if (!matched) throw new EngineError('illegal_move', `Illegal move: ${key}`);

  const moveSeq = state.seq + 1;
  const rollId = state.roll.id;
  let next = simulateMove(state, matched);
  if (next.players[state.currentSeat].controller === 'human') {
    next.players[state.currentSeat].consecutiveTimeouts = 0;
  }
  next.seq = moveSeq;

  const remaining = next.roll ? next.roll.dice.map((_, i) => i).filter((i) => !next.roll!.used[i]) : [];
  events.push(
    makeEvent(
      moveSeq,
      'moved',
      {
        seat: matched.seat,
        rollId,
        pieceId: matched.pieceId,
        horseId: matched.horseId,
        kind: matched.kind,
        toZone: matched.toZone,
        toProgress: matched.toProgress,
        captured: matched.kicks.length > 0,
        capturedPieceIds: [...matched.kicks],
        diceUsed: [...matched.diceValues],
        remainingDice: remaining.map((idx) => next.roll!.dice[idx]),
        finishes: matched.finishes,
      },
      at
    )
  );

  const seat = state.currentSeat;
  if (completedPieces(next, seat) === 4) {
    next = finalizeMatchWithEvents(next, 'finished', seat, events, at);
    return { state: next, events };
  }

  if (!next.roll || remaining.length === 0 || legalMoves(next).length === 0) {
    next = finishSessionWithEvents(next, 'session_complete', events, at);
  }
  return { state: next, events };
}

/**
 * Tung xúc xắc (hàm thuần bọc quanh `apply`).
 * Không truyền `rng` sẽ rút bằng PCG32 + rejection sampling từ `state.rng` (không `Math.random`).
 */
export function rollDice(state: GameState, rng?: Rng): GameState {
  return apply(state, rng ? { type: 'roll', rng } : { type: 'roll' }).state;
}

/** Thực hiện một nước đi hợp lệ đã chọn từ `legalMoves(state)` (hàm thuần bọc quanh `apply`). */
export function applyMove(state: GameState, move: MoveOption): GameState {
  return apply(state, { type: 'move', move }).state;
}

/** Phát lại toàn bộ ván từ `config` (cùng `matchId` và `seed`) và danh sách command. */
export function replayGame(config: GameConfig, commands: readonly GameCommand[]): ApplyResult {
  let state = createGame(config);
  const events: DomainEvent[] = [];
  for (const cmd of commands) {
    const result = apply(state, cmd);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

/**
 * Kiểm tra bất biến cho engine cục bộ (dev/test):
 * - Luôn kiểm trên `state`: `inv-01..inv-07`, `inv-08` (chỉ kiểm `control !== 'off'`, bản cục bộ chưa có `forfeited`),
 *   `inv-09` (`rollsThisTurn ∈ [1,3]` khi đang trong phiên tung/bonus, `0` khi chưa tung lượt mới; `bonusRollsUsed ∈ [0,2]`),
 *   `inv-11` (`controllerEpoch >= 0`), `inv-12` (nhất quán `phase === 'ENDED'` với kết quả), `inv-13`, `inv-14` (`lastDice` và `roll.dice`).
 * - Kiểm khi truyền `context`: `inv-10` (liên tiếp `seq` theo `events`), `inv-11` (`controllerEpoch` không giảm),
 *   `inv-12` (`matchended` xuất hiện tối đa một lần và là event cuối).
 */
export function assertInvariants(state: GameState, context?: InvariantContext): void {
  const fail = (id: string, detail: string): never => {
    throw new Error(`[invariants] ${id}: ${detail}`);
  };

  let total = 0;
  for (const seat of SEAT_LIST) {
    if (state.horses[seat].length !== 4) {
      fail('inv-01', `expected 4 pieces for seat ${seat}, got ${state.horses[seat].length}`);
    }
    total += state.horses[seat].length;
  }
  if (total !== 16) fail('inv-01', `expected 16 pieces, got ${total}`);

  const trackCells = new Set<number>();
  const homeCells = new Set<string>();
  for (const seat of SEAT_LIST) {
    for (const horse of state.horses[seat]) {
      if (horse.zone === 'STABLE') {
        if (horse.progress !== 0) fail('inv-04', `stable piece has non-zero progress: ${horse.progress}`);
        if (horse.target !== null || horse.entryOrder !== null) {
          fail('inv-05', `stable piece has stale target/entryOrder for seat ${seat} horse ${horse.id}`);
        }
      } else if (horse.zone === 'TRACK') {
        if (horse.progress < 0 || horse.progress > GATE_INDEX) fail('inv-04', `o out of range: ${horse.progress}`);
        if (horse.target !== null || horse.entryOrder !== null) {
          fail('inv-05', `track piece has stale target/entryOrder for seat ${seat} horse ${horse.id}`);
        }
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

    // inv-11: controllerEpoch không giảm (bản cục bộ luôn bằng 0; kiểm đơn điệu khi có context.prevControllerEpochs)
    const epoch = state.players[seat].controllerEpoch;
    if (!Number.isInteger(epoch) || epoch < 0) {
      fail('inv-11', `invalid controllerEpoch for seat ${seat}: ${epoch}`);
    }
    const prevEpoch = context?.prevControllerEpochs?.[seat];
    if (prevEpoch !== undefined && epoch < prevEpoch) {
      fail('inv-11', `controllerEpoch decreased for seat ${seat}: ${prevEpoch} -> ${epoch}`);
    }
  }

  // inv-08: ghế đang đi không bị tắt ('off') và chưa bị đánh dấu bỏ cuộc ('forfeited').
  if (state.players[state.currentSeat].control === 'off') fail('inv-08', 'current seat is off');
  if (state.phase !== 'ENDED' && state.players[state.currentSeat].humanStatus === 'forfeited') {
    fail('inv-08', 'current seat is forfeited');
  }

  // inv-09: khi đang trong phiên tung/nhận lượt thưởng thì rollsThisTurn ∈ [1, 3]; đầu lượt mới hoặc ENDED cho phép 0.
  const inActiveRoll = state.phase === 'MOVE' || (state.phase === 'ROLL' && state.bonusRollsUsed > 0);
  const minRolls = inActiveRoll ? 1 : 0;
  if (state.rollsThisTurn < minRolls || state.rollsThisTurn > MAX_ROLLS_PER_TURN) {
    fail('inv-09', `rollsThisTurn out of range [${minRolls}, ${MAX_ROLLS_PER_TURN}]: ${state.rollsThisTurn}`);
  }
  if (state.bonusRollsUsed < 0 || state.bonusRollsUsed > 2) fail('inv-09', 'bonusRollsUsed');

  // inv-10: seq tăng đúng bằng số event (khi truyền context.events)
  if (context?.events) {
    const startSeq = context.prevSeq ?? (context.events.length > 0 ? context.events[0].seq - 1 : state.seq);
    if (state.seq !== startSeq + context.events.length) {
      fail('inv-10', `expected seq ${startSeq + context.events.length}, got ${state.seq}`);
    }
    for (let i = 0; i < context.events.length; i++) {
      const expectedSeq = startSeq + i + 1;
      if (context.events[i].seq !== expectedSeq) {
        fail('inv-10', `event[${i}] seq expected ${expectedSeq}, got ${context.events[i].seq}`);
      }
    }

    // inv-12: matchended xuất hiện tối đa một lần và là event cuối của ván
    const endIndices: number[] = [];
    for (let i = 0; i < context.events.length; i++) {
      if (context.events[i].type === 'matchended') endIndices.push(i);
    }
    if (endIndices.length > 1) {
      fail('inv-12', `matchended appeared ${endIndices.length} times`);
    }
    if (endIndices.length === 1 && endIndices[0] !== context.events.length - 1) {
      fail('inv-12', 'matchended is not the last event');
    }
  }

  // inv-12 (trạng thái): nhất quán phase ENDED với endReason / winner / ranking
  if (state.phase === 'ENDED') {
    if (state.endReason === null || state.ranking === null) {
      fail('inv-12', 'ENDED state missing endReason or ranking');
    }
  } else if (state.endReason !== null || state.winner !== null || state.ranking !== null) {
    fail('inv-12', 'non-ENDED state carries match end result');
  }

  if (state.turnCount > TURN_CAP) fail('inv-13', 'turnCount over cap');
  for (const die of state.lastDice) {
    if (die < 1 || die > 6) fail('inv-14', `lastDice out of range: ${die}`);
  }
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
