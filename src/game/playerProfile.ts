import type { SeatIndex } from './boardGeometry.ts';
import { isCharacterId, type CharacterId } from './characters.ts';
import type { BotDifficulty, DiceMode, GameState } from './rules.ts';

export type ReplayEventKind = 'start' | 'roll' | 'move' | 'kick' | 'finish' | 'skip' | 'win';
export type ReplayBoardCell = ['S' | 'T' | 'F', number];

export interface ReplayEvent {
  turn?: number;
  seat: SeatIndex;
  kind: ReplayEventKind;
  dice?: number[];
  board: ReplayBoardCell[];
}

export const MAX_REPLAY_EVENTS = 260;

/** Mã hoá bàn cờ 4×4 = 16 quân thành mảng gọn để lưu vào replay trong localStorage. */
export function encodeBoardSnapshot(state: GameState): ReplayBoardCell[] {
  const cells: ReplayBoardCell[] = [];
  for (let seat = 0; seat < 4; seat++) {
    const horses = state.horses[seat as SeatIndex];
    for (let h = 0; h < 4; h++) {
      const horse = horses[h];
      const z = horse.zone === 'STABLE' ? 'S' : horse.zone === 'TRACK' ? 'T' : 'F';
      cells.push([z, horse.progress]);
    }
  }
  return cells;
}

/** Một ván đã chơi xong, đủ gọn để hiển thị trong tab "Ván gần đây" và xem lại replay. */
export interface MatchRecord {
  id: string;
  /** Mốc thời gian kết thúc ván (epoch ms). */
  finishedAt: number;
  mode: 'bot' | 'local';
  players: 2 | 3 | 4;
  diceMode: DiceMode;
  winnerSeat: SeatIndex | null;
  winnerCharacter: CharacterId | null;
  winnerName?: string;
  participantNames?: string[];
  /** true khi ghế thắng là người chơi (bot không bao giờ được tính là "thắng" của bạn). */
  humanWon: boolean;
  /** Tổng số lượt tung của ván (game.turnCount). */
  turns: number;
  /** Số quân đối thủ bị người chơi bắt trong ván. */
  kicks: number;
  reason: 'finished' | 'turn_cap' | null;
  replay?: ReplayEvent[];
}

export interface PlayerProfile {
  displayName: string;
  botDifficulty: BotDifficulty;
  gamesPlayed: number;
  wins: number;
  kicks: number;
  /** Mới nhất ở đầu, giữ tối đa MAX_HISTORY ván. */
  history: MatchRecord[];
}

export const EMPTY_PROFILE: PlayerProfile = {
  displayName: '',
  botDifficulty: 'casual',
  gamesPlayed: 0,
  wins: 0,
  kicks: 0,
  history: [],
};

export const PROFILE_STORAGE_KEY = 'zodiacludo.profile.v1';
export const MAX_HISTORY = 30;
export const MAX_REPLAY_RECORDS = 8;

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function isSeat(value: unknown): value is SeatIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function sanitizeReplay(raw: unknown): ReplayEvent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validKinds = new Set<ReplayEventKind>([
    'start',
    'roll',
    'move',
    'kick',
    'finish',
    'skip',
    'win',
  ]);
  const out: ReplayEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Record<string, unknown>;
    if (!isSeat(ev.seat) || typeof ev.kind !== 'string' || !validKinds.has(ev.kind as ReplayEventKind)) {
      continue;
    }
    if (!Array.isArray(ev.board) || ev.board.length !== 16) continue;
    const board: ReplayBoardCell[] = [];
    let validBoard = true;
    for (const cell of ev.board) {
      if (
        !Array.isArray(cell) ||
        cell.length !== 2 ||
        (cell[0] !== 'S' && cell[0] !== 'T' && cell[0] !== 'F') ||
        typeof cell[1] !== 'number'
      ) {
        validBoard = false;
        break;
      }
      board.push([cell[0], cell[1]]);
    }
    if (!validBoard) continue;
    const dice = Array.isArray(ev.dice)
      ? ev.dice.filter((d): d is number => typeof d === 'number' && Number.isFinite(d))
      : undefined;
    out.push({
      ...(typeof ev.turn === 'number' && Number.isFinite(ev.turn) && ev.turn >= 0
        ? { turn: Math.floor(ev.turn) }
        : {}),
      seat: ev.seat,
      kind: ev.kind as ReplayEventKind,
      ...(dice && dice.length > 0 ? { dice } : {}),
      board,
    });
    if (out.length >= MAX_REPLAY_EVENTS) break;
  }
  return out.length > 0 ? out : undefined;
}

function sanitizeRecord(raw: unknown): MatchRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== 'string' || typeof item.finishedAt !== 'number') return null;
  const mode = item.mode === 'local' ? 'local' : 'bot';
  const players = item.players === 3 || item.players === 4 ? item.players : 2;
  const diceMode: DiceMode = item.diceMode === 'two' ? 'two' : 'one';
  const winnerSeat = isSeat(item.winnerSeat) ? item.winnerSeat : null;
  const reason =
    item.reason === 'finished' || item.reason === 'turn_cap' ? item.reason : null;
  const participantNames = Array.isArray(item.participantNames)
    ? item.participantNames.filter((n): n is string => typeof n === 'string')
    : undefined;
  const replay = sanitizeReplay(item.replay);
  return {
    id: item.id,
    finishedAt: item.finishedAt,
    mode,
    players,
    diceMode,
    winnerSeat,
    winnerCharacter: isCharacterId(item.winnerCharacter) ? item.winnerCharacter : null,
    winnerName: typeof item.winnerName === 'string' ? item.winnerName : undefined,
    participantNames: participantNames && participantNames.length > 0 ? participantNames : undefined,
    humanWon: mode === 'bot' && item.humanWon === true,
    turns: toCount(item.turns),
    kicks: toCount(item.kicks),
    reason,
    ...(replay ? { replay } : {}),
  };
}

/** Đọc hồ sơ từ localStorage; dữ liệu hỏng hoặc thiếu đều trở về hồ sơ rỗng an toàn. */
export function loadPlayerProfile(): PlayerProfile {
  try {
    if (typeof window === 'undefined') return EMPTY_PROFILE;
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return EMPTY_PROFILE;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return EMPTY_PROFILE;
    const data = parsed as Record<string, unknown>;
    const history = Array.isArray(data.history)
      ? data.history
          .map(sanitizeRecord)
          .filter((record): record is MatchRecord => record !== null)
          .slice(0, MAX_HISTORY)
      : [];
    const gamesPlayed = toCount(data.gamesPlayed);
    const wins = Math.min(toCount(data.wins), gamesPlayed);
    return {
      displayName: typeof data.displayName === 'string' ? data.displayName.slice(0, 24) : '',
      botDifficulty: data.botDifficulty === 'smart' ? 'smart' : 'casual',
      gamesPlayed,
      wins,
      kicks: toCount(data.kicks),
      history,
    };
  } catch {
    return EMPTY_PROFILE;
  }
}

function stripReplays(history: MatchRecord[]): MatchRecord[] {
  return history.map((item) => {
    if (!item.replay) return item;
    const rest = { ...item };
    delete rest.replay;
    return rest;
  });
}

function pruneOldReplays(history: MatchRecord[]): MatchRecord[] {
  return history.map((item, idx) => {
    if (idx >= MAX_REPLAY_RECORDS && item.replay) {
      const rest = { ...item };
      delete rest.replay;
      return rest;
    }
    return item;
  });
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Dung lượng localStorage chật: bỏ dữ liệu replay để vẫn giữ chỉ số & lịch sử ván.
      const compact: PlayerProfile = {
        ...profile,
        history: stripReplays(profile.history),
      };
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(compact));
    }
  } catch {
    /* localStorage đầy hoặc bị chặn — bỏ qua, hồ sơ chỉ là chỉ số phụ */
  }
}

/** Hàm thuần: cộng dồn một ván vừa kết thúc vào hồ sơ, trả về hồ sơ mới.
 * Ván chơi chuyền tay (local) chỉ được lưu vào lịch sử/replay để không làm lệch thống kê cá nhân. */
export function recordMatch(profile: PlayerProfile, record: MatchRecord): PlayerProfile {
  const trimmedReplay =
    Array.isArray(record.replay) && record.replay.length > 0
      ? record.replay.slice(-MAX_REPLAY_EVENTS)
      : undefined;
  const countsTowardStats = record.mode === 'bot';
  const nextRecord: MatchRecord = {
    ...record,
    humanWon: countsTowardStats && record.humanWon,
    ...(trimmedReplay ? { replay: trimmedReplay } : {}),
  };
  return {
    ...profile,
    gamesPlayed: profile.gamesPlayed + (countsTowardStats ? 1 : 0),
    wins: profile.wins + (countsTowardStats && record.humanWon ? 1 : 0),
    kicks: profile.kicks + (countsTowardStats ? Math.max(0, Math.floor(record.kicks)) : 0),
    history: pruneOldReplays([nextRecord, ...profile.history].slice(0, MAX_HISTORY)),
  };
}

export function winRate(profile: PlayerProfile): number {
  if (profile.gamesPlayed <= 0) return 0;
  return Math.round((profile.wins / profile.gamesPlayed) * 100);
}
