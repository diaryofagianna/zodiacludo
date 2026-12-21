import type { SeatIndex } from './boardGeometry.ts';
import type { CharacterId } from './characters.ts';
import type { DiceMode } from './rules.ts';

/** Một ván đã chơi xong, đủ gọn để hiển thị trong tab "Ván gần đây". */
export interface MatchRecord {
  id: string;
  /** Mốc thời gian kết thúc ván (epoch ms). */
  finishedAt: number;
  mode: 'bot' | 'local';
  players: 2 | 3 | 4;
  diceMode: DiceMode;
  winnerSeat: SeatIndex | null;
  winnerCharacter: CharacterId | null;
  /** true khi ghế thắng là người chơi (bot không bao giờ được tính là "thắng" của bạn). */
  humanWon: boolean;
  /** Tổng số lượt tung của ván (game.turnCount). */
  turns: number;
  /** Số quân đối thủ bị người chơi bắt trong ván. */
  kicks: number;
  reason: 'finished' | 'turn_cap' | null;
}

export interface PlayerProfile {
  gamesPlayed: number;
  wins: number;
  kicks: number;
  /** Mới nhất ở đầu, giữ tối đa MAX_HISTORY ván. */
  history: MatchRecord[];
}

export const EMPTY_PROFILE: PlayerProfile = {
  gamesPlayed: 0,
  wins: 0,
  kicks: 0,
  history: [],
};

export const PROFILE_STORAGE_KEY = 'zodiacludo.profile.v1';
export const MAX_HISTORY = 20;

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function isSeat(value: unknown): value is SeatIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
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
  return {
    id: item.id,
    finishedAt: item.finishedAt,
    mode,
    players,
    diceMode,
    winnerSeat,
    winnerCharacter: typeof item.winnerCharacter === 'string'
      ? (item.winnerCharacter as CharacterId)
      : null,
    humanWon: item.humanWon === true,
    turns: toCount(item.turns),
    kicks: toCount(item.kicks),
    reason,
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
    // Dữ liệu hỏng hoặc bị sửa tay: wins không thể vượt quá gamesPlayed, ngược lại tỷ lệ thắng > 100%.
    const gamesPlayed = toCount(data.gamesPlayed);
    const wins = Math.min(toCount(data.wins), gamesPlayed);
    return {
      gamesPlayed,
      wins,
      kicks: toCount(data.kicks),
      history,
    };
  } catch {
    return EMPTY_PROFILE;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    /* localStorage đầy hoặc bị chặn — bỏ qua, hồ sơ chỉ là chỉ số phụ */
  }
}

/** Hàm thuần: cộng dồn một ván vừa kết thúc vào hồ sơ, trả về hồ sơ mới. */
export function recordMatch(profile: PlayerProfile, record: MatchRecord): PlayerProfile {
  return {
    gamesPlayed: profile.gamesPlayed + 1,
    wins: profile.wins + (record.humanWon ? 1 : 0),
    kicks: profile.kicks + record.kicks,
    history: [record, ...profile.history].slice(0, MAX_HISTORY),
  };
}

export function winRate(profile: PlayerProfile): number {
  if (profile.gamesPlayed <= 0) return 0;
  return Math.round((profile.wins / profile.gamesPlayed) * 100);
}
