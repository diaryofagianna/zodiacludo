import type { SeatIndex } from './boardGeometry.ts';
import { isCharacterId, type CharacterId } from './characters.ts';
import {
  apply,
  createGame,
  type BotDifficulty,
  type DiceMode,
  type GameCommand,
  type GameConfig,
  type GameState,
  type MoveOption,
  type SeatConfig,
} from './rules.ts';

export type ReplayEventKind = 'start' | 'roll' | 'move' | 'kick' | 'finish' | 'skip' | 'win';
export type ReplayBoardCell = ['S' | 'T' | 'F', number];

export interface ReplayEvent {
  turn?: number;
  seat: SeatIndex;
  kind: ReplayEventKind;
  dice?: number[];
  board: ReplayBoardCell[];
}

export interface ReplayCommandLog {
  config: GameConfig;
  commands: GameCommand[];
}

export interface RebuiltReplay {
  events: ReplayEvent[];
  finalState: GameState;
  verifiedEnded: boolean;
}

export const MAX_REPLAY_EVENTS = 260;

/** Mã hoá bàn cờ 4×4 = 16 quân thành mảng gọn để hiển thị trong ReplayModal. */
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

/** Dựng lại toàn bộ replay và trạng thái cuối (`matchended`) bằng engine thuần `createGame` + `apply`. */
export function rebuildReplayFromCommandLog(log: ReplayCommandLog): RebuiltReplay | null {
  try {
    let state = createGame(log.config);
    const events: ReplayEvent[] = [
      {
        turn: state.turnCount,
        seat: state.currentSeat,
        kind: 'start',
        board: encodeBoardSnapshot(state),
      },
    ];
    for (const cmd of log.commands) {
      const actingSeat = state.currentSeat;
      const result = apply(state, cmd);
      const next = result.state;
      if (cmd.type === 'roll') {
        const skipped = next.phase === 'ROLL' && next.currentSeat !== actingSeat;
        events.push({
          turn: next.turnCount,
          seat: actingSeat,
          kind: next.phase === 'ENDED' ? 'win' : skipped ? 'skip' : 'roll',
          ...(next.lastDice ? { dice: next.lastDice } : {}),
          board: encodeBoardSnapshot(next),
        });
      } else if (cmd.type === 'move') {
        const kind: ReplayEventKind =
          next.phase === 'ENDED'
            ? 'win'
            : cmd.move.kicks.length > 0
              ? 'kick'
              : cmd.move.finishes
                ? 'finish'
                : 'move';
        events.push({
          turn: next.turnCount,
          seat: cmd.move.seat,
          kind,
          board: encodeBoardSnapshot(next),
        });
      } else if (next.phase === 'ENDED') {
        events.push({
          turn: next.turnCount,
          seat: next.winner ?? actingSeat,
          kind: 'win',
          board: encodeBoardSnapshot(next),
        });
      }
      state = next;
    }
    return {
      events,
      finalState: state,
      verifiedEnded: state.phase === 'ENDED',
    };
  } catch {
    return null;
  }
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
  /** Nhật ký lệnh gốc cho `replayGame(config, commands)` — phát lại xác định tới `matchended`. */
  commandLog?: ReplayCommandLog;
  /** Snapshot cũ (giữ tương thích ngược với dữ liệu đã lưu trong localStorage). */
  replay?: ReplayEvent[];
}

export function hasReplayData(record: MatchRecord | null | undefined): boolean {
  if (!record) return false;
  if (record.commandLog && record.commandLog.commands.length > 0) return true;
  return Boolean(record.replay && record.replay.length > 0);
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
export const MAX_COMMAND_LOG_RECORDS = 3;

function toCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function isSeat(value: unknown): value is SeatIndex {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function sanitizeSeatConfig(raw: unknown): SeatConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const control = s.control === 'human' || s.control === 'bot' || s.control === 'off' ? s.control : null;
  if (!control) return null;
  const botLevel = s.botLevel === 'smart' || s.botLevel === 'casual' ? s.botLevel : undefined;
  const character = isCharacterId(s.character) ? s.character : undefined;
  const name = typeof s.name === 'string' ? s.name : undefined;
  return {
    control,
    ...(botLevel ? { botLevel } : {}),
    ...(character ? { character } : {}),
    ...(name !== undefined ? { name } : {}),
  };
}

function sanitizeMoveOption(raw: unknown): MoveOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!isSeat(m.seat) || typeof m.horseId !== 'number' || typeof m.pieceId !== 'number') return null;
  if (!Array.isArray(m.dieIndices) || !Array.isArray(m.diceValues) || !Array.isArray(m.kicks)) {
    return null;
  }
  return raw as MoveOption;
}

function sanitizeCommandLog(raw: unknown): ReplayCommandLog | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (!obj.config || typeof obj.config !== 'object' || !Array.isArray(obj.commands)) return undefined;
  const cfg = obj.config as Record<string, unknown>;
  if (cfg.diceMode !== 'one' && cfg.diceMode !== 'two') return undefined;
  if (!Array.isArray(cfg.seats) || cfg.seats.length !== 4) return undefined;
  const seats = cfg.seats.map(sanitizeSeatConfig);
  if (seats.some((s) => s === null)) return undefined;
  const firstSeat = isSeat(cfg.firstSeat) ? cfg.firstSeat : undefined;
  const matchId = typeof cfg.matchId === 'string' ? cfg.matchId : undefined;
  const seed = typeof cfg.seed === 'string' ? cfg.seed : undefined;

  const commands: GameCommand[] = [];
  for (const item of obj.commands) {
    if (!item || typeof item !== 'object') return undefined;
    const cmd = item as Record<string, unknown>;
    if (cmd.type === 'roll') {
      commands.push({ type: 'roll' });
    } else if (cmd.type === 'move') {
      const move = sanitizeMoveOption(cmd.move);
      if (!move) return undefined;
      commands.push({ type: 'move', move });
    } else {
      return undefined;
    }
  }
  if (commands.length === 0) return undefined;

  return {
    config: {
      diceMode: cfg.diceMode,
      seats: seats as [SeatConfig, SeatConfig, SeatConfig, SeatConfig],
      ...(firstSeat !== undefined ? { firstSeat } : {}),
      ...(matchId !== undefined ? { matchId } : {}),
      ...(seed !== undefined ? { seed } : {}),
    },
    commands,
  };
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
  const commandLog = sanitizeCommandLog(item.commandLog);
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
    ...(commandLog ? { commandLog } : {}),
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
    if (!item.replay && !item.commandLog) return item;
    const rest = { ...item };
    delete rest.replay;
    delete rest.commandLog;
    return rest;
  });
}

function pruneOldReplays(history: MatchRecord[]): MatchRecord[] {
  return history.map((item, idx) => {
    const dropSnapshot = idx >= MAX_REPLAY_RECORDS && Boolean(item.replay);
    const dropLog = idx >= MAX_COMMAND_LOG_RECORDS && Boolean(item.commandLog);
    if (!dropSnapshot && !dropLog) return item;
    const rest = { ...item };
    if (dropSnapshot) delete rest.replay;
    if (dropLog) delete rest.commandLog;
    return rest;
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
  const hasLog = Boolean(record.commandLog && record.commandLog.commands.length > 0);
  const trimmedReplay =
    !hasLog && Array.isArray(record.replay) && record.replay.length > 0
      ? record.replay.slice(-MAX_REPLAY_EVENTS)
      : undefined;
  const countsTowardStats = record.mode === 'bot';
  const nextRecord: MatchRecord = {
    ...record,
    humanWon: countsTowardStats && record.humanWon,
    ...(hasLog && record.commandLog ? { commandLog: record.commandLog } : {}),
    ...(trimmedReplay ? { replay: trimmedReplay } : {}),
  };
  if (hasLog) {
    delete nextRecord.replay;
  }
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
