import type { SeatIndex } from '../../src/game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS, type CharacterId } from '../../src/game/characters.ts';
import {
  CMD_DEDUPE_TTL_MS,
  CMD_DEDUPE_WINDOW_SIZE,
  HEARTBEAT_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type ProtocolSnapshotPayload,
  type RoomSeatInfo,
  type RoomSnapshot,
  type ServerToClientMessage,
  type StartingSeatMode,
  type TurnTimerSeconds,
} from '../../src/game/protocol.ts';
import { RULES_VERSION, assertInvariants, legalMoves, type DiceMode, type GameState } from '../../src/game/rules.ts';
import { RateLimiter, hashResumeToken, normalizeRoomCode, timingSafeEqualHex, type RateCheckResult, type RateLimitRuleKey } from './security.ts';
import {
  BOT_STEP_BACKOFF_BASE_MS,
  BOT_STEP_BACKOFF_MAX_MS,
  BOT_STEP_MAX_CONSECUTIVE_FAILURES,
  LOBBY_TTL_MS,
  MAX_CHAT_HISTORY,
  SEATS,
  emptySeat,
  type ConnectionContext,
  type DedupeEntry,
  type BotStepBackoff,
  type ChatDeltaState,
  type PersistedRoomState,
  type RoomActionOutcome,
  type RoomLifecycle,
  type StoredRoomEvent,
  type StoredSeatRecord,
} from './coreTypes.ts';

export class RoomCoreState {
  protected roomCode: string;
  protected matchId: string | null = null;
  protected lifecycle: RoomLifecycle = 'empty';
  protected hostSeat: SeatIndex | null = null;
  protected seq = 0;
  protected diceMode: DiceMode = 'two';
  protected turnTimerSeconds: TurnTimerSeconds = 30;
  protected startingSeatMode: StartingSeatMode = 'random';
  protected createdAt: number | null = null;
  protected startedAt: number | null = null;
  protected endedAt: number | null = null;
  protected retentionUntil: number | null = null;
  protected currentTurnDeadline: number | null = null;
  protected matchSeed: string | null = null;
  protected seedCommitment: string | null = null;
  protected joinSeq = 0;
  protected seats: Record<SeatIndex, StoredSeatRecord>;
  protected gameState: GameState | null = null;
  protected events: StoredRoomEvent[] = [];
  protected chat: Array<{ id: string; seat: SeatIndex; sender: string; text: string; timestamp: number; seq: number }> = [];
  protected dedupe = new Map<string, DedupeEntry>();
  protected corrupt = false;
  protected botBackoff: BotStepBackoff | null = null;
  protected readonly chatEnabled: boolean;
  protected readonly rateLimiter = new RateLimiter();
  protected readonly connections = new Map<string, ConnectionContext>();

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

  protected hydrate(data: PersistedRoomState): void {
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
    this.botBackoff = data.botBackoff ?? null;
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
      botBackoff: this.botBackoff,
    };
  }

  /**
   * Small persisted delta for chat-only messages (DIA-163): bounded chat history,
   * seq counter, dedupe window and the chat events needed by the match archive.
   * Avoids rewriting the full room state (bounded by `MAX_CHAT_HISTORY`) on every line.
   */
  serializeChatDelta(): ChatDeltaState {
    return {
      chat: [...this.chat],
      seq: this.seq,
      dedupe: Array.from(this.dedupe.entries()),
      chatEvents: this.events.filter((ev) => ev.type === 'chat').slice(-MAX_CHAT_HISTORY),
    };
  }

  /** Rehydrate a chat delta on top of the full room state, keeping seq monotonic. */
  applyChatDelta(delta: ChatDeltaState | undefined): void {
    if (!delta || typeof delta !== 'object') return;
    if (Array.isArray(delta.chat)) {
      this.chat = delta.chat.slice(-MAX_CHAT_HISTORY);
    }
    if (typeof delta.seq === 'number' && delta.seq > this.seq) {
      this.seq = delta.seq;
    }
    if (Array.isArray(delta.dedupe)) {
      for (const [cmdId, entry] of delta.dedupe) {
        if (!this.dedupe.has(cmdId)) this.dedupe.set(cmdId, entry);
      }
      this.pruneDedupe(Date.now());
    }
    if (Array.isArray(delta.chatEvents)) {
      const seen = new Set(this.events.map((ev) => ev.seq));
      for (const ev of delta.chatEvents) {
        if (seen.has(ev.seq)) continue;
        this.events.push(ev);
        seen.add(ev.seq);
      }
      this.events.sort((a, b) => a.seq - b.seq);
    }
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
      // alarm must fire immediately to keep its turn moving (docs/31). If its last
      // step failed, honour exponential backoff instead of hot-looping (DIA-144).
      const activeSeat = this.seats[this.gameState.currentSeat];
      if (this.isBotDriven(activeSeat)) {
        const backoff = this.activeBotBackoff();
        if (!backoff || backoff.failures < BOT_STEP_MAX_CONSECUTIVE_FAILURES) {
          candidates.push(backoff ? Math.max(nowMs, backoff.nextRetryAt) : nowMs);
        }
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
  protected isBotDriven(seat: StoredSeatRecord): boolean {
    if (seat.controller !== 'bot' || seat.humanStatus === 'forfeited') return false;
    const state = this.gameState;
    if (!state || state.phase === 'ENDED') return false;
    if (state.phase === 'ROLL') return true;
    return legalMoves(state).length > 0;
  }

  /** Backoff that applies to the current bot seat, or null when it is healthy. */
  protected activeBotBackoff(): BotStepBackoff | null {
    const backoff = this.botBackoff;
    if (!backoff || !this.gameState || backoff.seat !== this.gameState.currentSeat) return null;
    if (this.seats[backoff.seat].controllerEpoch !== backoff.controllerEpoch) return null;
    return backoff;
  }

  /**
   * Record a failed bot/timeout step. Delays the next alarm exponentially and,
   * once `BOT_STEP_MAX_CONSECUTIVE_FAILURES` is reached, drops the immediate bot
   * candidate altogether so the turn timer (not an alarm storm) drives the seat.
   * Also moves an already-expired turn deadline forward — otherwise the past
   * deadline itself would keep re-arming the alarm at the same instant.
   */
  protected recordBotStepFailure(seatIndex: SeatIndex, nowMs: number): BotStepBackoff {
    const seat = this.seats[seatIndex];
    const prev = this.botBackoff;
    const sameSubject = prev && prev.seat === seatIndex && prev.controllerEpoch === seat.controllerEpoch;
    const failures = sameSubject
      ? Math.min(prev.failures + 1, BOT_STEP_MAX_CONSECUTIVE_FAILURES)
      : 1;
    const delay = Math.min(BOT_STEP_BACKOFF_MAX_MS, BOT_STEP_BACKOFF_BASE_MS * 2 ** (failures - 1));
    this.botBackoff = {
      seat: seatIndex,
      controllerEpoch: seat.controllerEpoch,
      failures,
      nextRetryAt: nowMs + delay,
    };
    if (this.currentTurnDeadline !== null && this.currentTurnDeadline <= nowMs) {
      this.currentTurnDeadline = nowMs + delay;
    }
    return this.botBackoff;
  }

  protected clearBotStepFailure(seatIndex: SeatIndex): void {
    if (this.botBackoff && this.botBackoff.seat === seatIndex) this.botBackoff = null;
  }

  protected emptyOutcome(mutated = false): RoomActionOutcome {
    return {
      direct: [],
      broadcast: [],
      mutated,
      nextAlarmAt: this.getNextAlarmAt(),
    };
  }

  protected nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  protected recordEvent(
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

  protected pruneDedupe(nowMs: number): void {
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

  protected storeDedupe(cmdId: string, response: ServerToClientMessage[], nowMs: number): void {
    this.dedupe.set(cmdId, { response, createdAt: nowMs });
    this.pruneDedupe(nowMs);
  }

  protected getDedupe(cmdId: string, nowMs: number): ServerToClientMessage[] | null {
    this.pruneDedupe(nowMs);
    const entry = this.dedupe.get(cmdId);
    return entry ? entry.response : null;
  }

  protected buildRoomSnapshot(): RoomSnapshot {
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
  protected pushGameSnapshot(broadcast: ServerToClientMessage[]): void {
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

  protected getAvailableCharacters(): (CharacterId | 'classic')[] {
    const taken = new Set<string>();
    for (const s of SEATS) {
      if (this.seats[s].seatType === 'human' && this.seats[s].character !== 'classic') {
        taken.add(this.seats[s].character);
      }
    }
    const all: (CharacterId | 'classic')[] = ['classic', ...Object.values(DEFAULT_SEAT_CHARACTERS)];
    return all.filter((c) => c === 'classic' || !taken.has(c));
  }

  protected makeSeatStateEvent(seat: StoredSeatRecord, seq: number, nowMs: number): ServerToClientMessage {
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

  protected findSeatByToken(resumeToken: string): StoredSeatRecord | null {
    const candidateHash = hashResumeToken(resumeToken);
    for (const s of SEATS) {
      const seat = this.seats[s];
      if (seat.seatType === 'human' && seat.resumeHash && timingSafeEqualHex(seat.resumeHash, candidateHash)) {
        return seat;
      }
    }
    return null;
  }

  protected updateLobbyLifecycle(): void {
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') return;
    const humans = SEATS.filter((s) => this.seats[s].seatType === 'human');
    if (humans.length === 0) {
      this.lifecycle = 'expired';
      return;
    }
    const allReady = humans.every((s) => this.seats[s].ready);
    this.lifecycle = allReady ? 'ready' : 'waiting';
  }

  protected transferHostIfNeeded(nowMs: number, broadcast: ServerToClientMessage[]): void {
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

  protected syncSeatToGameState(seatIndex: SeatIndex): void {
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
}
