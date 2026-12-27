/**
 * Shared constants, persisted/outcome types and pure helpers for the room core
 * (docs/30, docs/31, docs/32, docs/33, docs/40).
 */
import type { SeatIndex } from '../../src/game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../../src/game/characters.ts';
import {
  PROTOCOL_VERSION,
  type ProtocolErrorCode,
  type ServerToClientMessage,
  type StartingSeatMode,
  type TurnTimerSeconds,
} from '../../src/game/protocol.ts';
import {
  EngineError,
  legalMoves,
  type BotDifficulty,
  type BotReason,
  type DiceMode,
  type GameState,
  type HumanStatus,
  type MoveOption,
  type SeatController,
} from '../../src/game/rules.ts';

export const SEATS: readonly SeatIndex[] = [0, 1, 2, 3];
export const LOBBY_TTL_MS = 10 * 60 * 1000;
export const FINISHED_RETENTION_MS = 10 * 60 * 1000;
export const REPLAY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const ALLOWED_REACTIONS = new Set(['👍', '🎉', '😄', '😮', '😅', '🔥', '🐎', '❤️']);
export const MAX_CHAT_HISTORY = 50;

/** Backoff for a failing bot step so a broken engine/alarm never hot-loops (DIA-144). */
export const BOT_STEP_BACKOFF_BASE_MS = 250;
export const BOT_STEP_BACKOFF_MAX_MS = 30_000;
export const BOT_STEP_MAX_CONSECUTIVE_FAILURES = 6;
/** Upper bound on engine steps (roll + chain moves) a bot may execute in one alarm (DIA-185). */
export const BOT_MAX_STEPS_PER_ALARM = 8;

export interface BotStepBackoff {
  seat: SeatIndex;
  controllerEpoch: number;
  failures: number;
  nextRetryAt: number;
}

export type RoomLifecycle = 'empty' | 'waiting' | 'ready' | 'playing' | 'finished' | 'expired';

export interface StoredSeatRecord {
  seat: SeatIndex;
  seatType: 'human' | 'native-bot';
  controller: SeatController;
  humanStatus?: HumanStatus;
  botReason?: BotReason;
  botDifficulty: BotDifficulty;
  name: string;
  character: CharacterId | 'classic';
  ready: boolean;
  guestId: string | null;
  accountId: string | null;
  resumeHash: string | null;
  controllerEpoch: number;
  disconnectEpoch: number;
  consecutiveTimeouts: number;
  lastContactAt: number | null;
  seatHoldDeadlineAt: number | null;
  joinedOrder: number;
  connectionId: string | null;
}

export interface StoredRoomEvent {
  seq: number;
  type: string;
  at: number;
  v: number;
  actor: string;
  reason?: string;
  data: Record<string, unknown>;
}

export interface DedupeEntry {
  response: ServerToClientMessage[];
  createdAt: number;
}

export interface RoomActionOutcome {
  /** Messages sent only to the calling connection. */
  direct: ServerToClientMessage[];
  /** Messages broadcast to every active connection in the room. */
  broadcast: ServerToClientMessage[];
  /** Optional connection ID to forcibly close with `session_replaced`. */
  replaceConnectionId?: string | null;
  /** Whether durable room state changed and should be committed before broadcasting. */
  mutated: boolean;
  /** Chat-only mutation: persist a bounded chat delta instead of rewriting all room state (DIA-163). */
  chatDelta?: boolean;
  /** Match archive ready to flush asynchronously to D1 once `matchended` occurs. */
  archiveReady?: MatchArchivePayload | null;
  /** Moderation row ready to insert into D1 `reports` after a chat report. */
  reportReady?: ReportRowPayload | null;
  /** True when this `hello` attempted to resume a seat (SLI reconnect denominator, DIA-129). */
  reconnectAttempt?: boolean;
  /** Next alarm timestamp in unix ms (or null to clear). */
  nextAlarmAt: number | null;
}

export interface ReportRowPayload {
  id: string;
  reporterId: string | null;
  targetId: string | null;
  matchId: string | null;
  messageSeq: number;
  messageText: string;
  category: string;
  createdAt: number;
}

export interface MatchArchivePayload {
  match: {
    id: string;
    roomCode: string;
    diceMode: 1 | 2;
    rulesVersion: string;
    startedAt: number;
    endedAt: number;
    reason: string;
    humanWinnerSeat: number | null;
    rankingEligible: 0 | 1;
    replayExpiresAt: number;
  };
  players: Array<{
    matchId: string;
    seat: SeatIndex;
    accountId: string | null;
    seatType: 'human' | 'native-bot';
    controller: SeatController;
    humanStatus: HumanStatus | null;
    completed: number;
    progressPoints: number;
    rank: number | null;
    tiedRank: number | null;
    pointsEarned: number;
    /** Hash of the seat's resume token, for participant-only replay auth (ADR-0042). */
    participantTokenHash: string | null;
  }>;
  events: Array<{
    matchId: string;
    seq: number;
    type: string;
    at: number;
    v: number;
    actor: string;
    payload: string;
  }>;
}

export interface ConnectionContext {
  connectionId: string;
  seat: SeatIndex;
  guestId: string | null;
  clientIpKey: string;
}

export interface PersistedRoomState {
  roomCode: string;
  matchId: string | null;
  lifecycle: RoomLifecycle;
  hostSeat: SeatIndex | null;
  seq: number;
  diceMode: DiceMode;
  turnTimerSeconds: TurnTimerSeconds;
  startingSeatMode: StartingSeatMode;
  createdAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  retentionUntil: number | null;
  currentTurnDeadline: number | null;
  matchSeed: string | null;
  seedCommitment: string | null;
  joinSeq: number;
  seats: Record<SeatIndex, StoredSeatRecord>;
  gameState: GameState | null;
  events: StoredRoomEvent[];
  chat: Array<{ id: string; seat: SeatIndex; sender: string; text: string; timestamp: number; seq: number }>;
  dedupe: Array<[string, DedupeEntry]>;
  corrupt: boolean;
  /** Optional for older persisted rooms; restored as `null` when absent. */
  botBackoff?: BotStepBackoff | null;
}

/** Bounded chat-only persistence delta written under `room_chat_v1` (DIA-163). */
export interface ChatDeltaState {
  chat: PersistedRoomState['chat'];
  seq: number;
  dedupe: Array<[string, DedupeEntry]>;
  chatEvents: StoredRoomEvent[];
}

export function emptySeat(seat: SeatIndex): StoredSeatRecord {
  return {
    seat,
    seatType: 'native-bot',
    controller: 'bot',
    botReason: 'configured',
    botDifficulty: 'casual',
    name: `Bot ${seat + 1}`,
    character: DEFAULT_SEAT_CHARACTERS[seat],
    ready: true,
    guestId: null,
    accountId: null,
    resumeHash: null,
    controllerEpoch: 0,
    disconnectEpoch: 0,
    consecutiveTimeouts: 0,
    lastContactAt: null,
    seatHoldDeadlineAt: null,
    joinedOrder: -1,
    connectionId: null,
  };
}

export function makeError(
  code: ProtocolErrorCode,
  message: string,
  extra?: { seq?: number; retryAfter?: number; supported?: readonly number[] },
): ServerToClientMessage {
  return {
    v: PROTOCOL_VERSION,
    type: 'error',
    code,
    message,
    ...(extra?.seq !== undefined ? { seq: extra.seq } : {}),
    ...(extra?.retryAfter !== undefined ? { retryAfter: extra.retryAfter } : {}),
    ...(extra?.supported !== undefined ? { supported: extra.supported } : {}),
  };
}

export function isEngineErrorCode(err: unknown): err is EngineError {
  return err instanceof EngineError;
}

export function isRankedEligible(state: GameState, seats: Record<SeatIndex, StoredSeatRecord>): boolean {
  // Product conditions (docs/01 §6.3, docs/32 §điều kiện tính điểm):
  // server-managed (this DO), >= 2 human seats, every human logged in before
  // start, not abandoned, not a turn-cap draw, not won by a forfeited seat.
  // Bot-filled empty seats are allowed and never count as humans; a bot that
  // took over a human seat still counts as eligible.
  const humanSeats = SEATS.filter((s) => seats[s].seatType === 'human');
  if (humanSeats.length < 2) return false;
  const allLoggedIn = humanSeats.every((s) => Boolean(seats[s].accountId));
  if (!allLoggedIn) return false;
  if (state.endDetail === 'no_human_remaining') return false;
  if (state.endReason === 'turn_cap' && state.winner === null) return false;
  if (state.winner !== null && seats[state.winner].humanStatus === 'forfeited') return false;
  return true;
}

export function dieSelectionToMove(state: GameState, pieceId: number, die: 1 | 2 | 'sum'): MoveOption | null {
  const moves = legalMoves(state);
  const matching = moves.filter((m) => {
    if (m.pieceId !== pieceId) return false;
    if (die === 'sum') return m.dieIndices.length === 2;
    if (die === 1) return m.dieIndices.length === 1 && m.dieIndices[0] === 0;
    return m.dieIndices.length === 1 && m.dieIndices[0] === 1;
  });
  return matching[0] ?? null;
}

