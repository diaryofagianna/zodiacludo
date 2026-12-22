import type { SeatIndex } from '../../src/game/boardGeometry.ts';
import { chooseBotMove } from '../../src/game/bot.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../../src/game/characters.ts';
import {
  CMD_DEDUPE_TTL_MS,
  CMD_DEDUPE_WINDOW_SIZE,
  HEARTBEAT_TIMEOUT_MS,
  MAX_CHAT_LENGTH,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  SEAT_HOLD_MS,
  SUPPORTED_PROTOCOL_VERSIONS,
  type ClientToServerMessage,
  type ProtocolErrorCode,
  type ProtocolSnapshotPayload,
  type RoomSeatInfo,
  type RoomSettingsPatch,
  type RoomSnapshot,
  type SeatEndSummary,
  type ServerToClientMessage,
  type StartingSeatMode,
  type TurnTimerSeconds,
  parseClientEnvelope,
} from '../../src/game/protocol.ts';
import {
  EngineError,
  RULES_VERSION,
  apply,
  assertInvariants,
  createGame,
  getStandings,
  legalMoves,
  type BotDifficulty,
  type BotReason,
  type DiceMode,
  type DomainEvent,
  type GameCommand,
  type GameState,
  type HumanStatus,
  type MoveOption,
  type SeatController,
} from '../../src/game/rules.ts';
import {
  RateLimiter,
  generateMatchSeed,
  generateOpaqueId,
  generateResumeToken,
  hasClientSuppliedDice,
  hashResumeToken,
  normalizeRoomCode,
  redactForLog,
  sanitizeChatText,
  sanitizeDisplayName,
  timingSafeEqualHex,
} from './security.ts';

/**
 * Pure, single-writer Room Durable Object core (docs/30, docs/31, docs/32, docs/33, docs/40).
 *
 * - Uses the real `src/game/rules.ts` engine and `src/game/bot.ts` AI.
 * - Zero storage writes occur on rejected `create`/`join`/`hello` attempts (req-sec-010).
 * - Resume tokens are hashed with SHA-256 before persistence (never stored raw).
 * - Every mutating command checks `cmdId` idempotency (256 entries / 10-min TTL).
 * - All events (including chat/reaction/seatstatechanged/matchended) carry continuous `seq`.
 */

const SEATS: readonly SeatIndex[] = [0, 1, 2, 3];
const LOBBY_TTL_MS = 10 * 60 * 1000;
const FINISHED_RETENTION_MS = 10 * 60 * 1000;
const REPLAY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const ALLOWED_REACTIONS = new Set(['👍', '🎉', '😄', '😮', '😅', '🔥', '🐎', '❤️']);
const MAX_CHAT_HISTORY = 50;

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

interface DedupeEntry {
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
  /** Match archive ready to flush asynchronously to D1 once `matchended` occurs. */
  archiveReady?: MatchArchivePayload | null;
  /** Next alarm timestamp in unix ms (or null to clear). */
  nextAlarmAt: number | null;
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
}

function emptySeat(seat: SeatIndex): StoredSeatRecord {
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

function makeError(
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

function isEngineErrorCode(err: unknown): err is EngineError {
  return err instanceof EngineError;
}

function isRankedEligible(state: GameState, seats: Record<SeatIndex, StoredSeatRecord>): boolean {
  // Seven product conditions (docs/01 §6.3, docs/32 §điều kiện tính điểm):
  // server-managed (this DO), no native-bot seat, >= 2 human seats, every human
  // logged in before start, not abandoned, not a turn-cap draw, not won by a
  // forfeited seat. A bot that took over a human seat still counts as eligible.
  const humanSeats = SEATS.filter((s) => seats[s].seatType === 'human');
  if (humanSeats.length < 2) return false;
  if (humanSeats.length !== SEATS.length) return false;
  const allLoggedIn = humanSeats.every((s) => Boolean(seats[s].accountId));
  if (!allLoggedIn) return false;
  if (state.endDetail === 'no_human_remaining') return false;
  if (state.endReason === 'turn_cap' && state.winner === null) return false;
  if (state.winner !== null && seats[state.winner].humanStatus === 'forfeited') return false;
  return true;
}

function dieSelectionToMove(state: GameState, pieceId: number, die: 1 | 2 | 'sum'): MoveOption | null {
  const moves = legalMoves(state);
  const matching = moves.filter((m) => {
    if (m.pieceId !== pieceId) return false;
    if (die === 'sum') return m.dieIndices.length === 2;
    if (die === 1) return m.dieIndices.length === 1 && m.dieIndices[0] === 0;
    return m.dieIndices.length === 1 && m.dieIndices[0] === 1;
  });
  return matching[0] ?? null;
}

export class RoomCore {
  private roomCode: string;
  private matchId: string | null = null;
  private lifecycle: RoomLifecycle = 'empty';
  private hostSeat: SeatIndex | null = null;
  private seq = 0;
  private diceMode: DiceMode = 'one';
  private turnTimerSeconds: TurnTimerSeconds = 30;
  private startingSeatMode: StartingSeatMode = 'random';
  private createdAt: number | null = null;
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private retentionUntil: number | null = null;
  private currentTurnDeadline: number | null = null;
  private matchSeed: string | null = null;
  private seedCommitment: string | null = null;
  private joinSeq = 0;
  private seats: Record<SeatIndex, StoredSeatRecord>;
  private gameState: GameState | null = null;
  private events: StoredRoomEvent[] = [];
  private chat: Array<{ id: string; seat: SeatIndex; sender: string; text: string; timestamp: number; seq: number }> = [];
  private dedupe = new Map<string, DedupeEntry>();
  private corrupt = false;
  private readonly chatEnabled: boolean;
  private readonly rateLimiter = new RateLimiter();
  private readonly connections = new Map<string, ConnectionContext>();

  /**
   * Runtime flags live in the Worker env (docs/41), never KV. They are passed in
   * at construction so a rehydrated Durable Object honours the currently deployed
   * flag value instead of a value captured when the room was first created.
   */
  constructor(
    roomCode: string,
    restored?: PersistedRoomState | null,
    options: { chatEnabled?: boolean } = {},
  ) {
    this.chatEnabled = options.chatEnabled ?? true;
    this.roomCode = normalizeRoomCode(roomCode) ?? roomCode.toUpperCase();
    this.seats = {
      0: emptySeat(0),
      1: emptySeat(1),
      2: emptySeat(2),
      3: emptySeat(3),
    };
    if (restored) {
      this.hydrate(restored);
    }
  }

  private hydrate(data: PersistedRoomState): void {
    this.roomCode = data.roomCode;
    this.matchId = data.matchId;
    this.lifecycle = data.lifecycle;
    this.hostSeat = data.hostSeat;
    this.seq = data.seq;
    this.diceMode = data.diceMode;
    this.turnTimerSeconds = data.turnTimerSeconds;
    this.startingSeatMode = data.startingSeatMode;
    this.createdAt = data.createdAt;
    this.startedAt = data.startedAt;
    this.endedAt = data.endedAt;
    this.retentionUntil = data.retentionUntil;
    this.currentTurnDeadline = data.currentTurnDeadline;
    this.matchSeed = data.matchSeed;
    this.seedCommitment = data.seedCommitment;
    this.joinSeq = data.joinSeq;
    this.seats = data.seats;
    this.gameState = data.gameState;
    this.events = data.events;
    this.chat = data.chat;
    this.dedupe = new Map(data.dedupe);
    this.corrupt = data.corrupt;
    if (this.gameState) {
      try {
        assertInvariants(this.gameState);
      } catch {
        this.corrupt = true;
      }
    }
  }

  serialize(): PersistedRoomState {
    return {
      roomCode: this.roomCode,
      matchId: this.matchId,
      lifecycle: this.lifecycle,
      hostSeat: this.hostSeat,
      seq: this.seq,
      diceMode: this.diceMode,
      turnTimerSeconds: this.turnTimerSeconds,
      startingSeatMode: this.startingSeatMode,
      createdAt: this.createdAt,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      retentionUntil: this.retentionUntil,
      currentTurnDeadline: this.currentTurnDeadline,
      matchSeed: this.matchSeed,
      seedCommitment: this.seedCommitment,
      joinSeq: this.joinSeq,
      seats: this.seats,
      gameState: this.gameState,
      events: this.events,
      chat: this.chat,
      dedupe: Array.from(this.dedupe.entries()),
      corrupt: this.corrupt,
    };
  }

  getLifecycle(): RoomLifecycle {
    return this.lifecycle;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  hasPersistedData(): boolean {
    return this.lifecycle !== 'empty' && this.lifecycle !== 'expired';
  }

  /** Public summary for `GET /api/rooms/:roomCode` (no secrets, no resume tokens). */
  getPublicLookup(): { exists: boolean; status?: RoomLifecycle; seatCount?: number; humanCount?: number } {
    if (this.lifecycle === 'empty' || this.lifecycle === 'expired') {
      return { exists: false };
    }
    const humanCount = SEATS.filter((s) => this.seats[s].seatType === 'human').length;
    return {
      exists: true,
      status: this.lifecycle,
      seatCount: 4,
      humanCount,
    };
  }

  getNextAlarmAt(nowMs: number = Date.now()): number | null {
    if (this.lifecycle === 'empty' || this.lifecycle === 'expired') return null;
    const candidates: number[] = [];
    if ((this.lifecycle === 'waiting' || this.lifecycle === 'ready') && this.createdAt !== null) {
      candidates.push(this.createdAt + LOBBY_TTL_MS);
    }
    if (this.lifecycle === 'finished' && this.retentionUntil !== null) {
      candidates.push(this.retentionUntil);
    }
    if (this.lifecycle === 'playing' && this.gameState) {
      if (this.currentTurnDeadline !== null) {
        candidates.push(this.currentTurnDeadline);
      }
      // A bot-driven seat (native-bot seat fill or a human seat taken over after
      // disconnect/timeout) has no client that will send the next command, so the
      // alarm must fire immediately to keep its turn moving (docs/31).
      if (this.isBotDriven(this.seats[this.gameState.currentSeat])) {
        candidates.push(nowMs);
      }
      for (const s of SEATS) {
        const seat = this.seats[s];
        if (seat.seatType !== 'human') continue;
        if (seat.humanStatus === 'connected' && seat.lastContactAt !== null) {
          candidates.push(seat.lastContactAt + HEARTBEAT_TIMEOUT_MS);
        } else if (seat.humanStatus === 'disconnected' && seat.seatHoldDeadlineAt !== null) {
          candidates.push(seat.seatHoldDeadlineAt);
        }
      }
    }
    return candidates.length > 0 ? Math.min(...candidates) : null;
  }

  /**
   * True when `seat` is controlled by a bot that still has an action to take in the
   * current phase: a native-bot seat fill, or a human seat taken over by a bot after
   * a disconnect hold or three consecutive timeouts (docs/31). A forfeited seat is
   * skipped by the engine itself, so it never needs an immediate alarm.
   */
  private isBotDriven(seat: StoredSeatRecord): boolean {
    if (seat.controller !== 'bot' || seat.humanStatus === 'forfeited') return false;
    const state = this.gameState;
    if (!state || state.phase === 'ENDED') return false;
    if (state.phase === 'ROLL') return true;
    return legalMoves(state).length > 0;
  }

  private emptyOutcome(mutated = false): RoomActionOutcome {
    return {
      direct: [],
      broadcast: [],
      mutated,
      nextAlarmAt: this.getNextAlarmAt(),
    };
  }

  private nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  private recordEvent(
    seq: number,
    type: string,
    at: number,
    actor: string,
    data: Record<string, unknown>,
    reason?: string,
  ): void {
    this.events.push({
      seq,
      type,
      at,
      v: PROTOCOL_VERSION,
      actor,
      ...(reason ? { reason } : {}),
      data,
    });
  }

  private pruneDedupe(nowMs: number): void {
    for (const [cmdId, entry] of this.dedupe.entries()) {
      if (nowMs - entry.createdAt > CMD_DEDUPE_TTL_MS) {
        this.dedupe.delete(cmdId);
      }
    }
    while (this.dedupe.size > CMD_DEDUPE_WINDOW_SIZE) {
      const oldestKey = this.dedupe.keys().next().value;
      if (!oldestKey) break;
      this.dedupe.delete(oldestKey);
    }
  }

  private storeDedupe(cmdId: string, response: ServerToClientMessage[], nowMs: number): void {
    this.dedupe.set(cmdId, { response, createdAt: nowMs });
    this.pruneDedupe(nowMs);
  }

  private getDedupe(cmdId: string, nowMs: number): ServerToClientMessage[] | null {
    this.pruneDedupe(nowMs);
    const entry = this.dedupe.get(cmdId);
    return entry ? entry.response : null;
  }

  private buildRoomSnapshot(): RoomSnapshot {
    const hostSeatRecord = this.hostSeat !== null ? this.seats[this.hostSeat] : null;
    const hostClientId = hostSeatRecord?.guestId ?? hostSeatRecord?.connectionId ?? '';
    const seats = {} as Record<SeatIndex, RoomSeatInfo>;
    for (const s of SEATS) {
      const seat = this.seats[s];
      seats[s] = {
        seat: s,
        control: seat.seatType === 'human' ? 'human' : 'bot',
        name: seat.name,
        character: seat.character === 'classic' ? DEFAULT_SEAT_CHARACTERS[s] : seat.character,
        occupantClientId: seat.guestId,
        connected: seat.seatType === 'human' ? seat.humanStatus === 'connected' : true,
        ready: seat.ready,
        seatType: seat.seatType,
        controller: seat.controller,
        ...(seat.seatType === 'human' ? { humanStatus: seat.humanStatus } : {}),
        ...(seat.botReason ? { botReason: seat.botReason } : {}),
        controllerEpoch: seat.controllerEpoch,
        botDifficulty: seat.botDifficulty,
        consecutiveTimeouts: seat.consecutiveTimeouts,
        seatHoldDeadlineAt: seat.seatHoldDeadlineAt,
      };
    }
    return {
      roomCode: this.roomCode,
      hostClientId,
      status: this.lifecycle === 'playing' || this.lifecycle === 'finished' ? 'PLAYING' : 'LOBBY',
      diceMode: this.diceMode,
      turnTimerSeconds: this.turnTimerSeconds,
      startingSeatMode: this.startingSeatMode,
      turnDeadline: this.currentTurnDeadline,
      seats,
      gameState: this.gameState,
      chat: this.chat,
    };
  }

  buildSnapshotPayload(): ProtocolSnapshotPayload {
    const controllerEpoch = {
      0: this.seats[0].controllerEpoch,
      1: this.seats[1].controllerEpoch,
      2: this.seats[2].controllerEpoch,
      3: this.seats[3].controllerEpoch,
    } as Record<SeatIndex, number>;
    const seatHoldDeadlineAt = {
      0: this.seats[0].seatHoldDeadlineAt,
      1: this.seats[1].seatHoldDeadlineAt,
      2: this.seats[2].seatHoldDeadlineAt,
      3: this.seats[3].seatHoldDeadlineAt,
    } as Record<SeatIndex, number | null>;
    return {
      seq: this.seq,
      room: this.buildRoomSnapshot(),
      gameState: this.gameState,
      controllerEpoch,
      seatHoldDeadlineAt,
      activeRollId: this.gameState?.roll ? String(this.gameState.roll.id) : null,
      currentTurnDeadline: this.currentTurnDeadline,
      rulesVersion: RULES_VERSION,
    };
  }

  /**
   * Append the authoritative snapshot at the end of a batch of state-changing events
   * (ADR-0044). Clients use events for notifications and seq tracking, but never
   * rebuild board or lobby state from them; the snapshot is the single source of truth
   * for both `gameState` and `room` (settings, seats, ready flags).
   */
  private pushGameSnapshot(broadcast: ServerToClientMessage[]): void {
    if (this.lifecycle === 'playing' || this.lifecycle === 'finished') {
      if (!this.gameState) return;
    } else if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') {
      return;
    }
    broadcast.push({
      v: PROTOCOL_VERSION,
      type: 'snapshot',
      seq: this.seq,
      snapshot: this.buildSnapshotPayload(),
    });
  }

  private getAvailableCharacters(): (CharacterId | 'classic')[] {
    const taken = new Set<string>();
    for (const s of SEATS) {
      if (this.seats[s].seatType === 'human' && this.seats[s].character !== 'classic') {
        taken.add(this.seats[s].character);
      }
    }
    const all: (CharacterId | 'classic')[] = ['classic', ...Object.values(DEFAULT_SEAT_CHARACTERS)];
    return all.filter((c) => c === 'classic' || !taken.has(c));
  }

  private makeSeatStateEvent(seat: StoredSeatRecord, seq: number, nowMs: number): ServerToClientMessage {
    return {
      v: PROTOCOL_VERSION,
      type: 'seatstatechanged',
      seq,
      seat: seat.seat,
      seatType: seat.seatType,
      controller: seat.controller,
      ...(seat.seatType === 'human' && seat.humanStatus ? { humanStatus: seat.humanStatus } : {}),
      ...(seat.botReason ? { botReason: seat.botReason } : {}),
      controllerEpoch: seat.controllerEpoch,
      seatHoldDeadlineAt: seat.seatHoldDeadlineAt,
    };
  }

  private findSeatByToken(resumeToken: string): StoredSeatRecord | null {
    const candidateHash = hashResumeToken(resumeToken);
    for (const s of SEATS) {
      const seat = this.seats[s];
      if (seat.seatType === 'human' && seat.resumeHash && timingSafeEqualHex(seat.resumeHash, candidateHash)) {
        return seat;
      }
    }
    return null;
  }

  private updateLobbyLifecycle(): void {
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') return;
    const humans = SEATS.filter((s) => this.seats[s].seatType === 'human');
    if (humans.length === 0) {
      this.lifecycle = 'expired';
      return;
    }
    const allReady = humans.every((s) => this.seats[s].ready);
    this.lifecycle = allReady ? 'ready' : 'waiting';
  }

  private transferHostIfNeeded(nowMs: number, broadcast: ServerToClientMessage[]): void {
    if (this.hostSeat !== null) {
      const current = this.seats[this.hostSeat];
      if (current.seatType === 'human' && current.humanStatus !== 'forfeited') return;
    }
    const candidates = SEATS.map((s) => this.seats[s])
      .filter((s) => s.seatType === 'human' && s.humanStatus !== 'forfeited')
      .sort((a, b) => a.joinedOrder - b.joinedOrder);
    if (candidates.length === 0) {
      this.hostSeat = null;
      return;
    }
    this.hostSeat = candidates[0].seat;
    const seq = this.nextSeq();
    this.recordEvent(seq, 'hostchanged', nowMs, 'system', { seat: this.hostSeat });
    broadcast.push({
      v: PROTOCOL_VERSION,
      type: 'hostchanged',
      seq,
      seat: this.hostSeat,
    });
  }

  handleRawMessage(
    connectionId: string,
    rawText: string,
    clientIpKey: string,
    nowMs: number,
    accountId: string | null = null,
  ): RoomActionOutcome {
    const byteLength = new TextEncoder().encode(rawText).byteLength;
    if (byteLength > MAX_MESSAGE_BYTES) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('message_too_large', 'Message exceeds 4 KB limit')],
      };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('unsupported_type', 'Invalid JSON frame')],
      };
    }

    if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
      const envelopeVersion = (parsedJson as Record<string, unknown>).v;
      if (envelopeVersion !== PROTOCOL_VERSION) {
        return {
          ...this.emptyOutcome(false),
          direct: [
            makeError('unsupported_type', 'Unsupported protocol version', {
              supported: SUPPORTED_PROTOCOL_VERSIONS,
            }),
          ],
        };
      }
      if (hasClientSuppliedDice(parsedJson)) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('illegal_move', 'Dice values are server-authoritative')],
        };
      }
    }

    const message = parseClientEnvelope(parsedJson);
    if (!message) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('unsupported_type', 'Unsupported or malformed message')],
      };
    }

    if (this.corrupt) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('internal_error', 'Room state unavailable')],
      };
    }

    return this.handleMessage(connectionId, message, clientIpKey, nowMs, accountId);
  }

  /**
   * Re-register a socket that outlived a Durable Object hibernation/eviction.
   *
   * `connections` is in-memory only, while the websocket attachment (server-issued
   * `connectionId`) and `seats[].connectionId` are persisted. When the DO wakes up
   * with open sockets, the link is rebuilt from those two facts instead of forcing
   * every client to re-handshake with its resume token.
   */
  rehydrateConnection(connectionId: string, clientIpKey: string): boolean {
    if (this.connections.has(connectionId)) return true;
    for (const s of SEATS) {
      const seat = this.seats[s];
      if (seat.seatType !== 'human' || seat.humanStatus === 'forfeited') continue;
      if (seat.connectionId !== connectionId) continue;
      this.connections.set(connectionId, {
        connectionId,
        seat: seat.seat,
        guestId: seat.guestId,
        clientIpKey,
      });
      return true;
    }
    return false;
  }

  handleMessage(
    connectionId: string,
    msg: ClientToServerMessage,
    clientIpKey: string,
    nowMs: number,
    accountId: string | null = null,
  ): RoomActionOutcome {
    if (msg.type === 'hello') {
      return this.handleHello(connectionId, msg, clientIpKey, nowMs, accountId);
    }

    const ctx = this.connections.get(connectionId);
    if (!ctx) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('invalid_token', 'Handshake required before commands')],
      };
    }

    const seat = this.seats[ctx.seat];
    seat.lastContactAt = nowMs;

    switch (msg.type) {
      case 'ping':
        return {
          ...this.emptyOutcome(false),
          direct: [{ v: PROTOCOL_VERSION, type: 'pong', t: msg.t, serverTime: nowMs }],
        };
      case 'requestsnapshot': {
        const rate = this.rateLimiter.check(ctx.guestId ?? clientIpKey, 'snapshot_1m', nowMs);
        if (!rate.allowed) {
          return {
            ...this.emptyOutcome(false),
            direct: [makeError('rate_limited', 'Too many snapshot requests', { retryAfter: rate.retryAfterSeconds })],
          };
        }
        return {
          ...this.emptyOutcome(false),
          direct: [
            {
              v: PROTOCOL_VERSION,
              type: 'snapshot',
              seq: this.seq,
              snapshot: this.buildSnapshotPayload(),
            },
          ],
        };
      }
      case 'ready':
        return this.handleReady(ctx, msg, nowMs);
      case 'updatesettings':
        return this.handleUpdateSettings(ctx, msg, nowMs);
      case 'startmatch':
        return this.handleStartMatch(ctx, msg, nowMs);
      case 'roll':
        return this.handleRoll(ctx, msg, nowMs);
      case 'move':
        return this.handleMove(ctx, msg, nowMs);
      case 'take_control':
        return this.handleTakeControl(ctx, msg, nowMs);
      case 'leave':
        return this.handleLeave(ctx, msg, nowMs);
      case 'chat':
        return this.handleChat(ctx, msg, clientIpKey, nowMs);
      case 'reaction':
        return this.handleReaction(ctx, msg, clientIpKey, nowMs);
      case 'report':
        return this.handleReport(ctx, msg, nowMs);
      default:
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('unsupported_type', 'Unsupported command type')],
        };
    }
  }

  private handleHello(
    connectionId: string,
    msg: Extract<ClientToServerMessage, { type: 'hello' }>,
    clientIpKey: string,
    nowMs: number,
    accountId: string | null = null,
  ): RoomActionOutcome {
    const normalizedCode = normalizeRoomCode(msg.roomCode);
    if (!normalizedCode || normalizedCode !== this.roomCode) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_not_found', 'Room code does not match')],
      };
    }
    if (msg.rulesVersion !== RULES_VERSION) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('rules_version_mismatch', 'Game version changed; please reload')],
      };
    }

    const actorRateKey = msg.guestId ?? clientIpKey;

    // Resume flow (token ONLY in hello payload, never URL).
    if (msg.resumeToken) {
      const reconRate = this.rateLimiter.check(actorRateKey, 'reconnect_1m', nowMs);
      if (!reconRate.allowed) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('rate_limited', 'Too many reconnect attempts', { retryAfter: reconRate.retryAfterSeconds })],
        };
      }
      if (this.lifecycle === 'empty' || this.lifecycle === 'expired') {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('room_closed', 'Room is closed')],
        };
      }
      const seat = this.findSeatByToken(msg.resumeToken);
      if (!seat || seat.humanStatus === 'forfeited') {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('invalid_token', 'Resume token is invalid or revoked')],
        };
      }

      const replaceConnectionId = seat.connectionId && seat.connectionId !== connectionId ? seat.connectionId : null;
      if (replaceConnectionId) {
        this.connections.delete(replaceConnectionId);
      }

      seat.connectionId = connectionId;
      seat.lastContactAt = nowMs;
      if (accountId) seat.accountId = accountId;
      const wasDisconnected = seat.humanStatus === 'disconnected';
      if (wasDisconnected) {
        seat.humanStatus = 'connected';
        seat.seatHoldDeadlineAt = null;
        this.syncSeatToGameState(seat.seat);
      }
      this.connections.set(connectionId, {
        connectionId,
        seat: seat.seat,
        guestId: seat.guestId,
        clientIpKey,
      });

      const broadcast: ServerToClientMessage[] = [];
      if (wasDisconnected) {
        // NOTE: Per docs/30 & docs/31, resume NEVER auto-reclaims controller from bot.
        const seq = this.nextSeq();
        this.recordEvent(seq, 'seatstatechanged', nowMs, seat.guestId ?? `seat:${seat.seat}`, {
          seat: seat.seat,
          humanStatus: seat.humanStatus,
          controller: seat.controller,
          controllerEpoch: seat.controllerEpoch,
        });
        broadcast.push(this.makeSeatStateEvent(seat, seq, nowMs));
        this.pushGameSnapshot(broadcast);
      }

      return {
        direct: [
          {
            v: PROTOCOL_VERSION,
            type: 'welcome',
            matchId: this.matchId ?? `m_lobby_${this.roomCode}`,
            seat: seat.seat,
            seq: this.seq,
            room: this.buildRoomSnapshot(),
            snapshot: this.buildSnapshotPayload(),
            availableCharacters: this.getAvailableCharacters(),
          },
        ],
        broadcast,
        replaceConnectionId,
        mutated: wasDisconnected,
        nextAlarmAt: this.getNextAlarmAt(nowMs),
      };
    }

    // Create flow: DO writes nothing on rejection (room_exists, rate_limited).
    if (msg.intent === 'create') {
      const r10 = this.rateLimiter.check(actorRateKey, 'create_10m', nowMs);
      if (!r10.allowed) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('rate_limited', 'Room creation limit reached', { retryAfter: r10.retryAfterSeconds })],
        };
      }
      const rDay = this.rateLimiter.check(actorRateKey, 'create_day', nowMs);
      if (!rDay.allowed) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('rate_limited', 'Daily room creation limit reached', { retryAfter: rDay.retryAfterSeconds })],
        };
      }
      if (this.lifecycle !== 'empty' && this.lifecycle !== 'expired') {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('room_exists', 'Room code already exists')],
        };
      }

      this.lifecycle = 'waiting';
      this.createdAt = nowMs;
      this.matchId = generateOpaqueId('m');
      this.hostSeat = 0;
      this.seq = 0;
      this.joinSeq = 1;
      this.events = [];
      this.chat = [];
      this.dedupe.clear();
      this.gameState = null;

      const resumeToken = generateResumeToken();
      const seat0 = this.seats[0];
      seat0.seatType = 'human';
      seat0.controller = 'human';
      seat0.humanStatus = 'connected';
      seat0.botReason = undefined;
      seat0.name = sanitizeDisplayName(msg.displayName, 'Host');
      seat0.character = DEFAULT_SEAT_CHARACTERS[0];
      seat0.ready = false;
      seat0.guestId = msg.guestId ?? generateOpaqueId('g');
      seat0.accountId = accountId;
      seat0.resumeHash = hashResumeToken(resumeToken);
      seat0.controllerEpoch = 0;
      seat0.lastContactAt = nowMs;
      seat0.seatHoldDeadlineAt = null;
      seat0.joinedOrder = this.joinSeq;
      seat0.connectionId = connectionId;

      this.connections.set(connectionId, {
        connectionId,
        seat: 0,
        guestId: seat0.guestId,
        clientIpKey,
      });

      const joinEventSeq = this.nextSeq();
      this.recordEvent(joinEventSeq, 'playerjoined', nowMs, seat0.guestId, {
        seat: 0,
        displayName: seat0.name,
        characterId: seat0.character,
      });

      return {
        direct: [
          {
            v: PROTOCOL_VERSION,
            type: 'welcome',
            matchId: this.matchId,
            seat: 0,
            seq: this.seq,
            resumeToken,
            room: this.buildRoomSnapshot(),
            availableCharacters: this.getAvailableCharacters(),
          },
        ],
        broadcast: [],
        mutated: true,
        nextAlarmAt: this.getNextAlarmAt(nowMs),
      };
    }

    // Join flow: DO writes nothing on rejection (room_not_found, room_full, room_closed, rate_limited).
    const joinRate = this.rateLimiter.check(actorRateKey, 'join_10m', nowMs);
    if (!joinRate.allowed) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('rate_limited', 'Join rate limit reached', { retryAfter: joinRate.retryAfterSeconds })],
      };
    }
    if (this.lifecycle === 'empty' || this.lifecycle === 'expired') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_not_found', 'Room not found')],
      };
    }
    if (this.lifecycle === 'playing' || this.lifecycle === 'finished') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_closed', 'Match already started or finished')],
      };
    }

    const openSeatIndex = SEATS.find((s) => this.seats[s].seatType === 'native-bot');
    if (openSeatIndex === undefined) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_full', 'Room is full')],
      };
    }

    const resumeToken = generateResumeToken();
    const seat = this.seats[openSeatIndex];
    this.joinSeq += 1;
    seat.seatType = 'human';
    seat.controller = 'human';
    seat.humanStatus = 'connected';
    seat.botReason = undefined;
    seat.name = sanitizeDisplayName(msg.displayName, `Player ${openSeatIndex + 1}`);
    seat.character = DEFAULT_SEAT_CHARACTERS[openSeatIndex];
    seat.ready = false;
    seat.guestId = msg.guestId ?? generateOpaqueId('g');
    seat.accountId = accountId;
    seat.resumeHash = hashResumeToken(resumeToken);
    seat.controllerEpoch = 0;
    seat.lastContactAt = nowMs;
    seat.seatHoldDeadlineAt = null;
    seat.joinedOrder = this.joinSeq;
    seat.connectionId = connectionId;

    this.connections.set(connectionId, {
      connectionId,
      seat: openSeatIndex,
      guestId: seat.guestId,
      clientIpKey,
    });
    this.updateLobbyLifecycle();

    const seq = this.nextSeq();
    this.recordEvent(seq, 'playerjoined', nowMs, seat.guestId, {
      seat: openSeatIndex,
      displayName: seat.name,
      characterId: seat.character,
    });

    const joinedEvent: ServerToClientMessage = {
      v: PROTOCOL_VERSION,
      type: 'playerjoined',
      seq,
      seat: openSeatIndex,
      displayName: seat.name,
      characterId: seat.character,
    };
    const broadcast: ServerToClientMessage[] = [joinedEvent];
    this.pushGameSnapshot(broadcast);

    return {
      direct: [
        {
          v: PROTOCOL_VERSION,
          type: 'welcome',
          matchId: this.matchId ?? `m_lobby_${this.roomCode}`,
          seat: openSeatIndex,
          seq: this.seq,
          resumeToken,
          room: this.buildRoomSnapshot(),
          availableCharacters: this.getAvailableCharacters(),
        },
      ],
      broadcast,
      mutated: true,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  private handleReady(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'ready' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_closed', 'Cannot change ready state after match starts')],
      };
    }

    // ADR-0039: unique character per room except `classic`.
    if (msg.characterId !== 'classic') {
      const takenByOther = SEATS.some(
        (s) => s !== ctx.seat && this.seats[s].seatType === 'human' && this.seats[s].character === msg.characterId,
      );
      if (takenByOther) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('character_taken', 'Selected character is already taken')],
        };
      }
    }

    const seat = this.seats[ctx.seat];
    seat.character = msg.characterId;
    seat.ready = true;
    this.updateLobbyLifecycle();

    const seq = this.nextSeq();
    this.recordEvent(seq, 'playerjoined', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      seat: ctx.seat,
      characterId: seat.character,
      ready: true,
    });
    const broadcast: ServerToClientMessage[] = [
      {
        v: PROTOCOL_VERSION,
        type: 'playerjoined',
        seq,
        seat: ctx.seat,
        displayName: seat.name,
        characterId: seat.character,
      },
    ];
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private handleUpdateSettings(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'updatesettings' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (ctx.seat !== this.hostSeat) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('not_your_turn', 'Only host can update room settings')],
      };
    }
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_closed', 'Cannot change settings after match starts')],
      };
    }

    const patch: RoomSettingsPatch = msg.settings;
    if (patch.diceMode === 'one' || patch.diceMode === 'two') {
      this.diceMode = patch.diceMode;
    }
    if (patch.turnTimerSeconds === 20 || patch.turnTimerSeconds === 30 || patch.turnTimerSeconds === 60) {
      this.turnTimerSeconds = patch.turnTimerSeconds;
    }
    if (
      patch.startingSeatMode === 'random' ||
      patch.startingSeatMode === 0 ||
      patch.startingSeatMode === 1 ||
      patch.startingSeatMode === 2 ||
      patch.startingSeatMode === 3
    ) {
      this.startingSeatMode = patch.startingSeatMode;
    }
    if (patch.seatBotDifficulty) {
      for (const s of SEATS) {
        const diff = patch.seatBotDifficulty[s];
        if ((diff === 'casual' || diff === 'smart') && this.seats[s].seatType === 'native-bot') {
          this.seats[s].botDifficulty = diff;
        }
      }
    }

    const seq = this.nextSeq();
    this.recordEvent(seq, 'settingsupdated', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      settings: patch,
      changedBySeat: ctx.seat,
    });
    const broadcast: ServerToClientMessage[] = [
      {
        v: PROTOCOL_VERSION,
        type: 'settingsupdated',
        seq,
        settings: patch,
        changedBySeat: ctx.seat,
      },
    ];
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private handleStartMatch(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'startmatch' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (ctx.seat !== this.hostSeat) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('not_your_turn', 'Only host can start the match')],
      };
    }
    if (this.lifecycle !== 'ready') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'All human players must be ready first')],
      };
    }

    const seed = generateMatchSeed();
    const matchId = this.matchId ?? generateOpaqueId('m');
    this.matchId = matchId;
    this.matchSeed = seed;
    this.startedAt = nowMs;

    const firstSeat: SeatIndex =
      this.startingSeatMode === 'random'
        ? (crypto.getRandomValues(new Uint8Array(1))[0] % 4 as SeatIndex)
        : this.startingSeatMode;

    const initialGame = createGame({
      matchId,
      seed,
      diceMode: this.diceMode,
      firstSeat,
      seats: [
        this.toSeatConfig(0),
        this.toSeatConfig(1),
        this.toSeatConfig(2),
        this.toSeatConfig(3),
      ],
    });

    const applied = apply(initialGame, {
      type: 'start',
      seed,
      firstSeat,
      diceMode: this.diceMode,
      at: nowMs,
    });
    this.gameState = applied.state;
    this.seedCommitment = applied.state.seedCommitment ?? null;
    this.lifecycle = 'playing';
    this.currentTurnDeadline = nowMs + this.turnTimerSeconds * 1000;

    const startSeq = this.nextSeq();
    this.recordEvent(startSeq, 'matchstarted', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      firstSeat,
      diceMode: this.diceMode,
      seedCommitment: this.seedCommitment,
      rulesVersion: RULES_VERSION,
    });
    const turnSeq = this.nextSeq();
    this.recordEvent(turnSeq, 'turnstarted', nowMs, 'system', {
      seat: applied.state.currentSeat,
      deadline: this.currentTurnDeadline,
      turnCount: applied.state.turnCount,
    });

    const broadcast: ServerToClientMessage[] = [
      {
        v: PROTOCOL_VERSION,
        type: 'matchstarted',
        seq: startSeq,
        firstSeat,
        seats: Object.values(this.buildRoomSnapshot().seats),
        diceMode: this.diceMode,
        ...(this.seedCommitment ? { seedCommitment: this.seedCommitment } : {}),
      },
      {
        v: PROTOCOL_VERSION,
        type: 'turnstarted',
        seq: turnSeq,
        seat: applied.state.currentSeat,
        deadline: this.currentTurnDeadline,
        turnCount: applied.state.turnCount,
      },
    ];
    this.pushGameSnapshot(broadcast);

    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private toSeatConfig(seatIndex: SeatIndex) {
    const s = this.seats[seatIndex];
    return {
      control: s.seatType === 'human' ? ('human' as const) : ('bot' as const),
      botLevel: s.botDifficulty,
      character: s.character === 'classic' ? DEFAULT_SEAT_CHARACTERS[seatIndex] : s.character,
      name: s.name,
    };
  }

  private handleRoll(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'roll' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (!this.gameState || this.lifecycle !== 'playing') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('match_finished', 'Match is not active')],
      };
    }

    const seat = this.seats[ctx.seat];
    if (msg.controllerEpoch !== seat.controllerEpoch) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('stale_controller_epoch', 'Stale controller epoch')],
      };
    }
    if (this.gameState.currentSeat !== ctx.seat || seat.controller !== 'human') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('not_your_turn', 'Not your turn')],
      };
    }

    const prevTurn = this.gameState.turnCount;
    const prevSeat = this.gameState.currentSeat;
    let applied;
    try {
      applied = apply(this.gameState, {
        type: 'roll',
        controllerEpoch: msg.controllerEpoch,
        at: nowMs,
      });
    } catch (err) {
      return {
        ...this.emptyOutcome(false),
        direct: [this.mapEngineError(err)],
      };
    }

    seat.consecutiveTimeouts = 0;
    this.gameState = applied.state;
    const broadcast = this.translateEngineEvents(
      applied.events,
      prevSeat,
      prevTurn,
      ctx.guestId ?? `seat:${ctx.seat}`,
      nowMs,
    );
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return {
      direct: [],
      broadcast,
      mutated: true,
      archiveReady: this.isFinished() ? this.buildMatchArchive() : null,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  private handleMove(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'move' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (!this.gameState || this.lifecycle !== 'playing') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('match_finished', 'Match is not active')],
      };
    }

    const seat = this.seats[ctx.seat];
    if (msg.controllerEpoch !== seat.controllerEpoch) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('stale_controller_epoch', 'Stale controller epoch')],
      };
    }
    if (this.gameState.currentSeat !== ctx.seat || seat.controller !== 'human') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('not_your_turn', 'Not your turn')],
      };
    }
    if (!this.gameState.roll || String(this.gameState.roll.id) !== msg.rollId) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('stale_roll', 'Roll session is stale')],
      };
    }

    const chosenMove = dieSelectionToMove(this.gameState, msg.pieceId, msg.die);
    if (!chosenMove) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'Move is not legal for current roll')],
      };
    }

    const prevTurn = this.gameState.turnCount;
    const prevSeat = this.gameState.currentSeat;
    let applied;
    try {
      applied = apply(this.gameState, {
        type: 'move',
        move: chosenMove,
        rollId: this.gameState.roll.id,
        controllerEpoch: msg.controllerEpoch,
        at: nowMs,
      });
    } catch (err) {
      return {
        ...this.emptyOutcome(false),
        direct: [this.mapEngineError(err)],
      };
    }

    seat.consecutiveTimeouts = 0;
    this.gameState = applied.state;
    const broadcast = this.translateEngineEvents(
      applied.events,
      prevSeat,
      prevTurn,
      ctx.guestId ?? `seat:${ctx.seat}`,
      nowMs,
    );
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return {
      direct: [],
      broadcast,
      mutated: true,
      archiveReady: this.isFinished() ? this.buildMatchArchive() : null,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  private isFinished(): boolean {
    return this.lifecycle === 'finished';
  }

  private syncSeatToGameState(seatIndex: SeatIndex): void {
    if (!this.gameState) return;
    const seat = this.seats[seatIndex];
    const player = this.gameState.players[seatIndex];
    if (!player || player.control !== 'human') return;
    player.controller = seat.controller;
    player.humanStatus = seat.humanStatus;
    player.botReason = seat.botReason ?? null;
    player.controllerEpoch = seat.controllerEpoch;
    player.consecutiveTimeouts = seat.consecutiveTimeouts;
  }

  private handleTakeControl(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'take_control' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    const seat = this.seats[ctx.seat];
    if (seat.seatType !== 'human' || seat.humanStatus === 'forfeited') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'Forfeited seat cannot reclaim control')],
      };
    }
    if (msg.controllerEpoch !== seat.controllerEpoch) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('stale_controller_epoch', 'Stale controller epoch')],
      };
    }
    if (this.gameState && this.lifecycle === 'playing') {
      try {
        const applied = apply(this.gameState, {
          type: 'take_control',
          seat: ctx.seat,
          controllerEpoch: msg.controllerEpoch,
          at: nowMs,
        });
        this.gameState = applied.state;
      } catch (err) {
        return {
          ...this.emptyOutcome(false),
          direct: [this.mapEngineError(err)],
        };
      }
    }

    seat.controller = 'human';
    seat.humanStatus = 'connected';
    seat.botReason = undefined;
    seat.seatHoldDeadlineAt = null;
    seat.consecutiveTimeouts = 0;
    seat.controllerEpoch += 1;

    const seq = this.nextSeq();
    this.recordEvent(seq, 'seatstatechanged', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      seat: ctx.seat,
      controller: seat.controller,
      humanStatus: seat.humanStatus,
      controllerEpoch: seat.controllerEpoch,
    });
    const broadcast: ServerToClientMessage[] = [this.makeSeatStateEvent(seat, seq, nowMs)];
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private handleLeave(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'leave' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    const seat = this.seats[ctx.seat];
    const broadcast: ServerToClientMessage[] = [];
    this.connections.delete(ctx.connectionId);
    seat.connectionId = null;

    if (this.lifecycle === 'waiting' || this.lifecycle === 'ready') {
      const displayName = seat.name;
      this.seats[ctx.seat] = emptySeat(ctx.seat);
      const leftSeq = this.nextSeq();
      this.recordEvent(leftSeq, 'playerleft', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
        seat: ctx.seat,
        displayName,
      });
      broadcast.push({
        v: PROTOCOL_VERSION,
        type: 'playerleft',
        seq: leftSeq,
        seat: ctx.seat,
        displayName,
      });
      this.transferHostIfNeeded(nowMs, broadcast);
      this.updateLobbyLifecycle();
      this.pushGameSnapshot(broadcast);
      this.storeDedupe(msg.cmdId, broadcast, nowMs);
      return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
    }

    if (this.lifecycle === 'playing' && this.gameState) {
      const prevTurn = this.gameState.turnCount;
      const prevSeat = this.gameState.currentSeat;
      try {
        const applied = apply(this.gameState, {
          type: 'leave',
          seat: ctx.seat,
          at: nowMs,
        });
        this.gameState = applied.state;
        seat.humanStatus = 'forfeited';
        seat.controller = 'bot';
        seat.botReason = 'forfeited';
        seat.resumeHash = null; // Revoke resume token immediately.
        seat.seatHoldDeadlineAt = null;
        seat.controllerEpoch += 1;

        const stateSeq = this.nextSeq();
        this.recordEvent(stateSeq, 'seatstatechanged', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
          seat: ctx.seat,
          controller: 'bot',
          humanStatus: 'forfeited',
          botReason: 'forfeited',
          controllerEpoch: seat.controllerEpoch,
        });
        broadcast.push(this.makeSeatStateEvent(seat, stateSeq, nowMs));
        broadcast.push(
          ...this.translateEngineEvents(
            applied.events,
            prevSeat,
            prevTurn,
            ctx.guestId ?? `seat:${ctx.seat}`,
            nowMs,
          ),
        );
        this.transferHostIfNeeded(nowMs, broadcast);
        this.pushGameSnapshot(broadcast);
      } catch (err) {
        return { ...this.emptyOutcome(false), direct: [this.mapEngineError(err)] };
      }
    }

    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return {
      direct: [],
      broadcast,
      mutated: true,
      archiveReady: this.isFinished() ? this.buildMatchArchive() : null,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  private handleChat(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'chat' }>,
    clientIpKey: string,
    nowMs: number,
  ): RoomActionOutcome {
    // `chat` kill switch (docs/41). Uses an existing v2 code so the frozen
    // protocol contract does not change when an operator disables chat.
    if (!this.chatEnabled) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('unsupported_type', 'Chat is temporarily disabled')],
      };
    }
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };

    const rate = this.rateLimiter.check(ctx.guestId ?? clientIpKey, 'chat_10s', nowMs);
    if (!rate.allowed) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('rate_limited', 'Chat rate limit exceeded', { retryAfter: rate.retryAfterSeconds })],
      };
    }

    const sanitized = sanitizeChatText(msg.text, MAX_CHAT_LENGTH);
    if (!sanitized.ok) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'Chat message rejected by safety filter')],
      };
    }

    const seq = this.nextSeq();
    const event: ServerToClientMessage = {
      v: PROTOCOL_VERSION,
      type: 'chat',
      seq,
      seat: ctx.seat,
      text: sanitized.value,
      at: nowMs,
    };
    this.chat.push({
      id: msg.cmdId,
      seat: ctx.seat,
      sender: this.seats[ctx.seat].name,
      text: sanitized.value,
      timestamp: nowMs,
      seq,
    });
    if (this.chat.length > MAX_CHAT_HISTORY) {
      this.chat.splice(0, this.chat.length - MAX_CHAT_HISTORY);
    }
    this.recordEvent(seq, 'chat', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      seat: ctx.seat,
      at: nowMs,
    });
    this.storeDedupe(msg.cmdId, [event], nowMs);
    return { direct: [], broadcast: [event], mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private handleReaction(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'reaction' }>,
    clientIpKey: string,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };

    const rate = this.rateLimiter.check(ctx.guestId ?? clientIpKey, 'reaction_10s', nowMs);
    if (!rate.allowed) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('rate_limited', 'Reaction rate limit exceeded', { retryAfter: rate.retryAfterSeconds })],
      };
    }
    if (!ALLOWED_REACTIONS.has(msg.emoji)) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'Unsupported reaction emoji')],
      };
    }

    const seq = this.nextSeq();
    const event: ServerToClientMessage = {
      v: PROTOCOL_VERSION,
      type: 'reaction',
      seq,
      seat: ctx.seat,
      emoji: msg.emoji,
    };
    this.recordEvent(seq, 'reaction', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      seat: ctx.seat,
      emoji: msg.emoji,
    });
    this.storeDedupe(msg.cmdId, [event], nowMs);
    return { direct: [], broadcast: [event], mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  private handleReport(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'report' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    const seq = this.nextSeq();
    this.recordEvent(seq, 'report', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      reportedSeq: msg.seq,
      reason: sanitizeDisplayName(msg.reason, 'report'),
    });
    this.storeDedupe(msg.cmdId, [], nowMs);
    return { direct: [], broadcast: [], mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  /** Alarm tick handler: 45s disconnect detect, 60s seat hold → bot, turn timeout → casual bot, lobby/retention expiry. */
  processTimers(nowMs: number): RoomActionOutcome {
    this.rateLimiter.prune(nowMs);
    const broadcast: ServerToClientMessage[] = [];
    let mutated = false;

    if ((this.lifecycle === 'waiting' || this.lifecycle === 'ready') && this.createdAt !== null) {
      if (nowMs >= this.createdAt + LOBBY_TTL_MS) {
        this.lifecycle = 'expired';
        return {
          direct: [],
          broadcast: [makeError('room_closed', 'Lobby expired after 10 minutes')],
          mutated: true,
          nextAlarmAt: null,
        };
      }
    }

    if (this.lifecycle === 'finished' && this.retentionUntil !== null && nowMs >= this.retentionUntil) {
      this.lifecycle = 'expired';
      return {
        direct: [],
        broadcast: [],
        mutated: true,
        nextAlarmAt: null,
      };
    }

    if (this.lifecycle !== 'playing' || !this.gameState) {
      return this.emptyOutcome(mutated);
    }

    // Check heartbeat (45s) and seat hold expiration (60s).
    for (const s of SEATS) {
      const seat = this.seats[s];
      if (seat.seatType !== 'human' || seat.humanStatus === 'forfeited') continue;
      if (
        seat.humanStatus === 'connected' &&
        seat.lastContactAt !== null &&
        nowMs >= seat.lastContactAt + HEARTBEAT_TIMEOUT_MS
      ) {
        seat.humanStatus = 'disconnected';
        seat.disconnectEpoch += 1;
        seat.seatHoldDeadlineAt = nowMs + SEAT_HOLD_MS;
        this.syncSeatToGameState(s);
        mutated = true;
        const seq = this.nextSeq();
        this.recordEvent(seq, 'seatstatechanged', nowMs, 'system', {
          seat: s,
          humanStatus: 'disconnected',
          controller: seat.controller,
          seatHoldDeadlineAt: seat.seatHoldDeadlineAt,
          disconnectEpoch: seat.disconnectEpoch,
        }, 'disconnect');
        broadcast.push(this.makeSeatStateEvent(seat, seq, nowMs));
      } else if (
        seat.humanStatus === 'disconnected' &&
        seat.controller === 'human' &&
        seat.seatHoldDeadlineAt !== null &&
        nowMs >= seat.seatHoldDeadlineAt
      ) {
        seat.controller = 'bot';
        seat.botReason = 'disconnect';
        seat.seatHoldDeadlineAt = null;
        seat.controllerEpoch += 1;
        this.syncSeatToGameState(s);
        mutated = true;
        const seq = this.nextSeq();
        this.recordEvent(seq, 'seatstatechanged', nowMs, `bot:${s}`, {
          seat: s,
          humanStatus: seat.humanStatus,
          controller: 'bot',
          botReason: 'disconnect',
          controllerEpoch: seat.controllerEpoch,
        }, 'disconnect');
        broadcast.push(this.makeSeatStateEvent(seat, seq, nowMs));
      }
    }

    // Turn deadline timeout → engine timeout (auto-plays with casual bot; 3 strikes → bot takeover).
    if (this.currentTurnDeadline !== null && nowMs >= this.currentTurnDeadline) {
      const activeSeatIndex = this.gameState.currentSeat;
      const activeSeat = this.seats[activeSeatIndex];
      const prevTurn = this.gameState.turnCount;
      const prevSeat = this.gameState.currentSeat;
      try {
        const applied = apply(this.gameState, {
          type: 'timeout',
          seat: activeSeatIndex,
          expectedSeq: this.gameState.seq,
          at: nowMs,
        });
        this.gameState = applied.state;
        mutated = true;
        const updatedPlayer = applied.state.players[activeSeatIndex];
        activeSeat.consecutiveTimeouts = updatedPlayer?.consecutiveTimeouts ?? activeSeat.consecutiveTimeouts + 1;
        if (updatedPlayer && updatedPlayer.controller === 'bot' && activeSeat.controller === 'human') {
          activeSeat.controller = 'bot';
          activeSeat.botReason = updatedPlayer.botReason ?? 'timeout';
          activeSeat.controllerEpoch = updatedPlayer.controllerEpoch;
          const seq = this.nextSeq();
          this.recordEvent(seq, 'seatstatechanged', nowMs, `bot:${activeSeatIndex}`, {
            seat: activeSeatIndex,
            controller: 'bot',
            botReason: activeSeat.botReason,
            controllerEpoch: activeSeat.controllerEpoch,
          }, 'timeout');
          broadcast.push(this.makeSeatStateEvent(activeSeat, seq, nowMs));
        } else if (activeSeat.seatType === 'human' && activeSeat.consecutiveTimeouts >= 3 && activeSeat.controller === 'human') {
          activeSeat.controller = 'bot';
          activeSeat.botReason = 'timeout';
          activeSeat.controllerEpoch += 1;
          this.syncSeatToGameState(activeSeatIndex);
          const seq = this.nextSeq();
          this.recordEvent(seq, 'seatstatechanged', nowMs, `bot:${activeSeatIndex}`, {
            seat: activeSeatIndex,
            controller: 'bot',
            botReason: 'timeout',
            controllerEpoch: activeSeat.controllerEpoch,
          }, 'timeout');
          broadcast.push(this.makeSeatStateEvent(activeSeat, seq, nowMs));
        }
        broadcast.push(
          ...this.translateEngineEvents(applied.events, prevSeat, prevTurn, `bot:${activeSeatIndex}`, nowMs, 'timeout'),
        );
      } catch {
        // Idempotent alarm guard: expectedSeq changed concurrently.
      }
    }

    // If the active seat is bot-driven (native-bot seat fill, or a human seat taken
    // over after disconnect/timeout), execute one safe step with that bot.
    if (this.lifecycle === 'playing' && this.gameState) {
      const active = this.seats[this.gameState.currentSeat];
      if (active.controller === 'bot' && active.humanStatus !== 'forfeited') {
        const prevTurn = this.gameState.turnCount;
        const prevSeat = this.gameState.currentSeat;
        // Native bots keep the host-configured difficulty; a human seat taken over
        // by a bot always plays `casual` (docs/31).
        const botLevel = active.seatType === 'native-bot' ? active.botDifficulty : active.botReason ? 'casual' : active.botDifficulty;
        const cmd: GameCommand | null =
          this.gameState.phase === 'ROLL'
            ? { type: 'roll', at: nowMs }
            : this.gameState.phase === 'MOVE'
              ? (() => {
                  const chosen = chooseBotMove(this.gameState, botLevel);
                  return chosen && this.gameState.roll
                    ? { type: 'move', move: chosen, rollId: this.gameState.roll.id, at: nowMs }
                    : null;
                })()
              : null;
        if (cmd) {
          try {
            const applied = apply(this.gameState, cmd);
            this.gameState = applied.state;
            mutated = true;
            broadcast.push(
              ...this.translateEngineEvents(
                applied.events,
                prevSeat,
                prevTurn,
                `bot:${active.seat}`,
                nowMs,
                active.botReason,
              ),
            );
          } catch (err) {
            // Never crash the Durable Object on a bot step; log and let the turn
            // timer drive the seat instead of hot-looping the alarm.
            console.error(
              JSON.stringify(
                redactForLog({
                  event: 'bot_step_failed',
                  roomCode: this.roomCode,
                  seat: active.seat,
                  error: err instanceof Error ? err.message : 'unknown',
                }),
              ),
            );
          }
        }
      }
    }

    if (broadcast.length > 0) this.pushGameSnapshot(broadcast);

    return {
      direct: [],
      broadcast,
      mutated,
      archiveReady: this.isFinished() ? this.buildMatchArchive() : null,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  private translateEngineEvents(
    engineEvents: readonly DomainEvent[],
    prevSeat: SeatIndex,
    prevTurn: number,
    actor: string,
    nowMs: number,
    reason?: string,
  ): ServerToClientMessage[] {
    const out: ServerToClientMessage[] = [];
    const state = this.gameState!;

    for (const ev of engineEvents) {
      if (ev.type === 'rolled') {
        const seq = this.nextSeq();
        const payload = ev.payload as {
          seat?: SeatIndex;
          dice?: number[];
          rollIndex?: number;
          bonusGranted?: boolean;
          rollId?: number;
        };
        const msg: ServerToClientMessage = {
          v: PROTOCOL_VERSION,
          type: 'rolled',
          seq,
          seat: payload.seat ?? prevSeat,
          rollId: String(payload.rollId ?? state.roll?.id ?? seq),
          dice: Array.isArray(payload.dice) ? payload.dice : [...state.lastDice],
          rollIndex: payload.rollIndex ?? state.rollsThisTurn,
          bonusGranted: Boolean(payload.bonusGranted),
        };
        this.recordEvent(seq, 'rolled', nowMs, actor, payload, reason);
        out.push(msg);
      } else if (ev.type === 'moved') {
        const seq = this.nextSeq();
        const payload = ev.payload as {
          seat?: SeatIndex;
          pieceId?: number;
          from?: number;
          to?: number;
          captured?: boolean;
          kicks?: number[];
          diceUsed?: number[];
          remainingDice?: number[];
          rollId?: number;
        };
        const msg: ServerToClientMessage = {
          v: PROTOCOL_VERSION,
          type: 'moved',
          seq,
          seat: payload.seat ?? prevSeat,
          rollId: String(payload.rollId ?? state.roll?.id ?? seq),
          pieceId: payload.pieceId ?? 0,
          from: payload.from ?? 0,
          to: payload.to ?? 0,
          captured: Boolean(payload.captured || (payload.kicks && payload.kicks.length > 0)),
          diceUsed: Array.isArray(payload.diceUsed) ? payload.diceUsed : [],
          remainingDice: Array.isArray(payload.remainingDice) ? payload.remainingDice : [],
        };
        this.recordEvent(seq, 'moved', nowMs, actor, payload, reason);
        out.push(msg);
      } else if (ev.type === 'matchended') {
        this.lifecycle = 'finished';
        this.endedAt = nowMs;
        this.retentionUntil = nowMs + FINISHED_RETENTION_MS;
        this.currentTurnDeadline = null;
        const seq = this.nextSeq();
        const standings: SeatEndSummary[] = getStandings(state).map((row) => ({
          seat: row.seat,
          completedPieces: row.completedPieces,
          progressPoints: row.progressPoints,
          rank: row.rank,
          tiedRank: row.tiedRank !== null,
          forfeited: this.seats[row.seat].humanStatus === 'forfeited',
          excluded: row.group === 'excluded',
        }));
        // Keep the live `matchended` reason, archived event and `matches.reason`
        // identical (docs/33: human_finished | turn_cap | remaining_human_wins | no_human_remaining).
        const endReason =
          state.endDetail === 'no_human_remaining' || state.endDetail === 'remaining_human_wins'
            ? state.endDetail
            : state.endReason === 'turn_cap'
              ? 'turn_cap'
              : 'human_finished';
        const msg: ServerToClientMessage = {
          v: PROTOCOL_VERSION,
          type: 'matchended',
          seq,
          reason: endReason,
          firstFinishedSeat: state.winner,
          humanWinnerSeat: state.winner !== null && this.seats[state.winner].seatType === 'human' ? state.winner : null,
          winnerSeat: state.winner,
          standings,
        };
        this.recordEvent(seq, 'matchended', nowMs, actor, {
          reason: endReason,
          winnerSeat: state.winner,
          standings,
          seed: this.matchSeed, // Revealed only after match finishes (docs/11, docs/40).
        }, reason);
        out.push(msg);
      }
    }

    if (this.lifecycle === 'playing' && (state.currentSeat !== prevSeat || state.turnCount !== prevTurn)) {
      const endSeq = this.nextSeq();
      this.recordEvent(endSeq, 'turnended', nowMs, actor, {
        seat: prevSeat,
        nextSeat: state.currentSeat,
        reason: reason ?? 'completed',
      });
      out.push({
        v: PROTOCOL_VERSION,
        type: 'turnended',
        seq: endSeq,
        seat: prevSeat,
        nextSeat: state.currentSeat,
        reason: reason ?? 'completed',
      });

      this.currentTurnDeadline = nowMs + this.turnTimerSeconds * 1000;
      const startSeq = this.nextSeq();
      this.recordEvent(startSeq, 'turnstarted', nowMs, 'system', {
        seat: state.currentSeat,
        deadline: this.currentTurnDeadline,
        turnCount: state.turnCount,
      });
      out.push({
        v: PROTOCOL_VERSION,
        type: 'turnstarted',
        seq: startSeq,
        seat: state.currentSeat,
        deadline: this.currentTurnDeadline,
        turnCount: state.turnCount,
      });
    }

    return out;
  }

  private mapEngineError(err: unknown): ServerToClientMessage {
    if (isEngineErrorCode(err)) {
      switch (err.code) {
        case 'stale_controller_epoch':
          return makeError('stale_controller_epoch', 'Stale controller epoch');
        case 'stale_roll':
          return makeError('stale_roll', 'Roll session is stale');
        case 'match_finished':
          return makeError('match_finished', 'Match has already ended');
        case 'not_awaiting_roll':
        case 'not_awaiting_move':
          return makeError('not_your_turn', 'Action not valid in current phase');
        default:
          return makeError('illegal_move', 'Illegal command for current game state');
      }
    }
    return makeError('internal_error', 'Unexpected room error');
  }

  /** Build idempotent D1 archive payload matching docs/33 (`matches`, `match_players`, `match_events`). */
  buildMatchArchive(): MatchArchivePayload | null {
    if (!this.matchId || !this.gameState || !this.startedAt || !this.endedAt) return null;
    const state = this.gameState;
    const standings = getStandings(state);
    const pointByRank: Record<number, number> = { 1: 3, 2: 2, 3: 1, 4: 0 };
    const reason =
      state.endDetail === 'no_human_remaining' || state.endDetail === 'remaining_human_wins'
        ? state.endDetail
        : state.endReason === 'turn_cap'
          ? 'turn_cap'
          : 'human_finished';
    const eligible = isRankedEligible(state, this.seats);

    return {
      match: {
        id: this.matchId,
        roomCode: this.roomCode,
        diceMode: this.diceMode === 'one' ? 1 : 2,
        rulesVersion: state.rulesVersion,
        startedAt: this.startedAt,
        endedAt: this.endedAt,
        reason,
        humanWinnerSeat: state.winner !== null && this.seats[state.winner].seatType === 'human' ? state.winner : null,
        rankingEligible: eligible ? 1 : 0,
        replayExpiresAt: this.endedAt + REPLAY_RETENTION_MS,
      },
      players: standings.map((row) => {
        const seat = this.seats[row.seat];
        const pointsEarned = eligible && row.group === 'a' && row.rank !== null ? (pointByRank[row.rank] ?? 0) : 0;
        return {
          matchId: this.matchId!,
          seat: row.seat,
          accountId: seat.accountId,
          seatType: seat.seatType,
          controller: seat.controller,
          humanStatus: seat.seatType === 'human' ? (seat.humanStatus ?? null) : null,
          completed: row.completedPieces,
          progressPoints: row.progressPoints,
          rank: row.rank,
          tiedRank: row.tiedRank,
          pointsEarned,
          participantTokenHash: seat.seatType === 'human' ? seat.resumeHash : null,
        };
      }),
      events: this.events.map((ev) => ({
        matchId: this.matchId!,
        seq: ev.seq,
        type: ev.type,
        at: ev.at,
        v: ev.v,
        actor: ev.actor,
        payload: JSON.stringify(ev.data),
      })),
    };
  }
}
