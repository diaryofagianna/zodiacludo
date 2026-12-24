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
import { RoomCoreGameplay } from './coreGameplay.ts';
import {
  ALLOWED_REACTIONS,
  FINISHED_RETENTION_MS,
  LOBBY_TTL_MS,
  MAX_CHAT_HISTORY,
  REPLAY_RETENTION_MS,
  SEATS,
  dieSelectionToMove,
  emptySeat,
  isEngineErrorCode,
  isRankedEligible,
  makeError,
  type ConnectionContext,
  type RoomActionOutcome,
} from './coreTypes.ts';

export class RoomCore extends RoomCoreGameplay {
  handleRawMessage(
    connectionId: string,
    rawText: string,
    clientIpKey: string,
    nowMs: number,
    accountId: string | null = null,
    resumeToken: string | null = null,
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

    return this.handleMessage(connectionId, message, clientIpKey, nowMs, accountId, resumeToken);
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
    resumeToken: string | null = null,
  ): RoomActionOutcome {
    if (msg.type === 'hello') {
      return this.handleHello(connectionId, msg, clientIpKey, nowMs, accountId, resumeToken);
    }

    const ctx = this.connections.get(connectionId);
    if (!ctx) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('invalid_token', 'Handshake required before commands')],
      };
    }

    const seat = this.seats[ctx.seat];
    const previousLastContactAt = seat.lastContactAt;
    seat.lastContactAt = nowMs;

    switch (msg.type) {
      case 'ping':
        // A heartbeat from a live seat is real progress: persist it so an eviction
        // between pings cannot resurrect a stale `lastContactAt` and let the alarm
        // mark an actively pinging player as disconnected (P0-2).
        return {
          ...this.emptyOutcome(previousLastContactAt !== nowMs),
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
          ...this.emptyOutcome(previousLastContactAt !== nowMs),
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
      case 'setcharacter':
        return this.handleSetCharacter(ctx, msg, nowMs);
      case 'claimseat':
        return this.handleClaimSeat(ctx, msg, nowMs);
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

  protected handleHello(
    connectionId: string,
    msg: Extract<ClientToServerMessage, { type: 'hello' }>,
    clientIpKey: string,
    nowMs: number,
    accountId: string | null = null,
    resumeTokenOverride: string | null = null,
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

    // Resume flow. The HttpOnly cookie is ambient (sent on every connection), so it
    // only resumes when it matches a seat of THIS room; otherwise the hello continues
    // as a normal create/join. An explicit `hello.resumeToken` stays strict: invalid
    // means invalid_token. The token never appears in the URL.
    const cookieSeat = resumeTokenOverride ? this.findSeatByToken(resumeTokenOverride) : null;
    const payloadSeat = msg.resumeToken ? this.findSeatByToken(msg.resumeToken) : null;
    if (msg.resumeToken && !payloadSeat) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('invalid_token', 'Resume token is invalid or revoked')],
      };
    }
    const resumeSeat = payloadSeat ?? cookieSeat;
    if (resumeSeat) {
      const reconRate = this.checkActorRate(msg.guestId, clientIpKey, 'reconnect_1m', nowMs);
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
      const seat = resumeSeat;
      if (seat.humanStatus === 'forfeited') {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('invalid_token', 'Resume token is invalid or revoked')],
        };
      }

      const previousConnectionId = seat.connectionId;
      const previousLastContactAt = seat.lastContactAt;
      const previousAccountId = seat.accountId;
      const replaceConnectionId = previousConnectionId && previousConnectionId !== connectionId ? previousConnectionId : null;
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
      // Re-hello on a seat that is still marked connected also changes durable state
      // (new `connectionId`, refreshed contact time, bound account). Returning
      // `wasDisconnected` alone skipped the storage write, so after an eviction the
      // new socket failed `rehydrateConnection` with `invalid_token` (P0-2).
      const mutated =
        wasDisconnected ||
        previousConnectionId !== connectionId ||
        previousLastContactAt !== nowMs ||
        previousAccountId !== seat.accountId;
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
        mutated,
        nextAlarmAt: this.getNextAlarmAt(nowMs),
      };
    }

    // Create flow: DO writes nothing on rejection (room_exists, rate_limited).
    if (msg.intent === 'create') {
      const r10 = this.checkActorRate(msg.guestId, clientIpKey, 'create_10m', nowMs);
      if (!r10.allowed) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('rate_limited', 'Room creation limit reached', { retryAfter: r10.retryAfterSeconds })],
        };
      }
      const rDay = this.checkActorRate(msg.guestId, clientIpKey, 'create_day', nowMs);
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

      const issuedResumeToken = resumeTokenOverride ?? generateResumeToken();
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
      seat0.resumeHash = hashResumeToken(issuedResumeToken);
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
            ...(resumeTokenOverride ? {} : { resumeToken: issuedResumeToken }),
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
    const joinRate = this.checkActorRate(msg.guestId, clientIpKey, 'join_10m', nowMs);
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

    const issuedResumeToken = resumeTokenOverride ?? generateResumeToken();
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
    seat.resumeHash = hashResumeToken(issuedResumeToken);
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
          ...(resumeTokenOverride ? {} : { resumeToken: issuedResumeToken }),
          room: this.buildRoomSnapshot(),
          availableCharacters: this.getAvailableCharacters(),
        },
      ],
      broadcast,
      mutated: true,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  protected handleReady(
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

  /** Đổi linh vật của ghế mình, hoặc ghế bất kỳ nếu là host, trong lobby (ADR-0039). */
  protected handleSetCharacter(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'setcharacter' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_closed', 'Cannot change character after match starts')],
      };
    }
    if (msg.seat !== ctx.seat && ctx.seat !== this.hostSeat) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('not_your_turn', 'Only the host can change another seat')],
      };
    }
    if (msg.characterId !== 'classic') {
      const taken = SEATS.some(
        (s) => s !== msg.seat && this.seats[s].character === msg.characterId,
      );
      if (taken) {
        return {
          ...this.emptyOutcome(false),
          direct: [makeError('character_taken', 'Selected character is already taken')],
        };
      }
    }

    const seat = this.seats[msg.seat];
    seat.character = msg.characterId;
    const seq = this.nextSeq();
    this.recordEvent(seq, 'playerjoined', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      seat: msg.seat,
      characterId: seat.character,
    });
    const broadcast: ServerToClientMessage[] = [
      {
        v: PROTOCOL_VERSION,
        type: 'playerjoined',
        seq,
        seat: msg.seat,
        displayName: seat.name,
        characterId: seat.character,
      },
    ];
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  /**
   * Chuyển người chơi sang một ghế trống trong lobby, giữ tên/linh vật/quyền resume.
   * Ghế cũ trở lại thành ghế bot; nếu là host thì quyền host đi theo.
   */
  protected handleClaimSeat(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'claimseat' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };
    if (this.lifecycle !== 'waiting' && this.lifecycle !== 'ready') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_closed', 'Cannot change seat after match starts')],
      };
    }
    if (msg.seat === ctx.seat) return this.emptyOutcome(false);
    const target = this.seats[msg.seat];
    if (target.seatType === 'human') {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('room_full', 'Seat is taken')],
      };
    }

    const source = this.seats[ctx.seat];
    const moved = { ...source };
    Object.assign(source, emptySeat(ctx.seat));
    Object.assign(target, moved, {
      seat: msg.seat,
      seatType: 'human',
      controller: 'human',
      humanStatus: 'connected',
      botReason: undefined,
      connectionId: ctx.connectionId,
      lastContactAt: nowMs,
      seatHoldDeadlineAt: null,
      controllerEpoch: target.controllerEpoch + 1,
    });
    if (this.hostSeat === ctx.seat) this.hostSeat = msg.seat;
    const connection = this.connections.get(ctx.connectionId);
    if (connection) connection.seat = msg.seat;
    this.updateLobbyLifecycle();

    const leftSeq = this.nextSeq();
    this.recordEvent(leftSeq, 'playerleft', nowMs, source.guestId ?? `seat:${ctx.seat}`, {
      seat: ctx.seat,
    });
    const joinedSeq = this.nextSeq();
    this.recordEvent(joinedSeq, 'playerjoined', nowMs, target.guestId ?? `seat:${msg.seat}`, {
      seat: msg.seat,
      characterId: target.character,
    });
    const broadcast: ServerToClientMessage[] = [
      {
        v: PROTOCOL_VERSION,
        type: 'playerleft',
        seq: leftSeq,
        seat: ctx.seat,
        displayName: source.name,
      },
      {
        v: PROTOCOL_VERSION,
        type: 'playerjoined',
        seq: joinedSeq,
        seat: msg.seat,
        displayName: target.name,
        characterId: target.character,
      },
    ];
    this.pushGameSnapshot(broadcast);
    this.storeDedupe(msg.cmdId, broadcast, nowMs);
    return { direct: [], broadcast, mutated: true, nextAlarmAt: this.getNextAlarmAt(nowMs) };
  }

  protected handleUpdateSettings(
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

  protected handleStartMatch(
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

  protected toSeatConfig(seatIndex: SeatIndex) {
    const s = this.seats[seatIndex];
    return {
      control: s.seatType === 'human' ? ('human' as const) : ('bot' as const),
      botLevel: s.botDifficulty,
      character: s.character === 'classic' ? DEFAULT_SEAT_CHARACTERS[seatIndex] : s.character,
      name: s.name,
    };
  }

}
