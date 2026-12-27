import type { SeatIndex } from '../../src/game/boardGeometry.ts';
import { chooseBotChain } from '../../src/game/bot.ts';

import {
  HEARTBEAT_TIMEOUT_MS,
  MAX_CHAT_LENGTH,
  PROTOCOL_VERSION,
  SEAT_HOLD_MS,
  type ClientToServerMessage,
  type SeatEndSummary,
  type ServerToClientMessage,
} from '../../src/game/protocol.ts';
import {
  apply,
  getStandings,
  legalMoves,
  type DomainEvent,
  type GameCommand,
  type MoveOption,
} from '../../src/game/rules.ts';
import {
  generateOpaqueId,
  redactForLog,
  sanitizeChatText,
  sanitizeDisplayName,
  type RateCheckResult,
  type RateLimitRuleKey,
} from './security.ts';
import { RoomCoreState } from './coreState.ts';
import {
  ALLOWED_REACTIONS,
  BOT_MAX_STEPS_PER_ALARM,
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
  type MatchArchivePayload,
  type RoomActionOutcome,
} from './coreTypes.ts';

/** Stable identity of a move across engine states (mirrors `moveKey` in rules.ts). */
function moveOptionKey(move: MoveOption): string {
  return `${move.seat}|${move.horseId}|${move.kind}|${move.toZone}|${move.toProgress}|${move.dieIndices.join(',')}`;
}

export class RoomCoreGameplay extends RoomCoreState {
  /**
   * Rate limit by both the hashed client IP and, when present, the guest id
   * (docs/40). The guest id comes from the client, so it must never *replace*
   * the IP bucket: either bucket hitting its limit blocks the action.
   */
  protected checkActorRate(
    guestId: string | null | undefined,
    clientIpKey: string,
    rule: RateLimitRuleKey,
    nowMs: number,
  ): RateCheckResult {
    const ipCheck = this.rateLimiter.check(clientIpKey, rule, nowMs);
    if (!ipCheck.allowed) return ipCheck;
    if (guestId) return this.rateLimiter.check(guestId, rule, nowMs);
    return ipCheck;
  }

  protected handleRoll(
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

  protected handleMove(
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

  protected isFinished(): boolean {
    return this.lifecycle === 'finished';
  }

  protected handleTakeControl(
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

  protected handleLeave(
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

  protected handleChat(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'chat' }>,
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

    const rate = this.checkActorRate(ctx.guestId, ctx.clientIpKey, 'chat_10s', nowMs);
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
    return {
      direct: [],
      broadcast: [event],
      mutated: true,
      chatDelta: true,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
    };
  }

  protected handleReaction(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'reaction' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };

    const rate = this.checkActorRate(ctx.guestId, ctx.clientIpKey, 'reaction_10s', nowMs);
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

  protected handleReport(
    ctx: ConnectionContext,
    msg: Extract<ClientToServerMessage, { type: 'report' }>,
    nowMs: number,
  ): RoomActionOutcome {
    const cached = this.getDedupe(msg.cmdId, nowMs);
    if (cached) return { ...this.emptyOutcome(false), direct: cached };

    // Chỉ báo cáo được tin chat của người khác trong ván này (docs/40).
    const chatMsg = this.chat.find((m) => m.seq === msg.seq);
    if (!chatMsg || chatMsg.seat === ctx.seat) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('illegal_move', 'Report target not found')],
      };
    }

    const rate = this.checkActorRate(ctx.guestId, ctx.clientIpKey, 'report_1m', nowMs);
    if (!rate.allowed) {
      return {
        ...this.emptyOutcome(false),
        direct: [makeError('rate_limited', 'Too many reports', { retryAfter: rate.retryAfterSeconds })],
      };
    }

    const seq = this.nextSeq();
    this.recordEvent(seq, 'report', nowMs, ctx.guestId ?? `seat:${ctx.seat}`, {
      reportedSeq: msg.seq,
      reason: sanitizeDisplayName(msg.reason ?? 'chat', 'chat'),
    });
    this.storeDedupe(msg.cmdId, [], nowMs);
    return {
      direct: [],
      broadcast: [],
      mutated: true,
      nextAlarmAt: this.getNextAlarmAt(nowMs),
      // Hàng đợi kiểm duyệt ở D1 (90 ngày sau khi đóng): người báo, người bị báo,
      // ván, seq + bản sao nội dung tin, thời điểm. Không lộ danh tính người báo.
      reportReady: {
        id: generateOpaqueId('rep'),
        reporterId: this.seats[ctx.seat].accountId,
        targetId: this.seats[chatMsg.seat].accountId,
        matchId: this.matchId,
        messageSeq: chatMsg.seq,
        messageText: chatMsg.text,
        category: 'chat',
        createdAt: nowMs,
      },
    };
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
      } catch (err) {
        // Idempotent alarm guard: expectedSeq changed concurrently, or the engine
        // failed. Back off the alarm so a stuck turn cannot hot-loop (DIA-144).
        const backoff = this.recordBotStepFailure(activeSeatIndex, nowMs);
        mutated = true;
        console.error(
          JSON.stringify(
            redactForLog({
              event: 'bot_timeout_failed',
              roomCode: this.roomCode,
              seat: activeSeatIndex,
              failures: backoff.failures,
              nextRetryAt: backoff.nextRetryAt,
              error: err instanceof Error ? err.message : 'unknown',
            }),
          ),
        );
      }
    }

    // If the active seat is bot-driven (native-bot seat fill, or a human seat taken
    // over after disconnect/timeout), play its turn in this alarm: roll once, then
    // choose the move chain once and apply every still-valid step (DIA-185). This
    // matches the local bot decision and avoids one DO wake + storage commit per
    // split step. Failures keep the DIA-144 backoff.
    if (this.lifecycle === 'playing' && this.gameState) {
      const active = this.seats[this.gameState.currentSeat];
      if (active.controller === 'bot' && active.humanStatus !== 'forfeited') {
        const prevTurn = this.gameState.turnCount;
        const prevSeat = this.gameState.currentSeat;
        // Native bots keep the host-configured difficulty; a human seat taken over
        // by a bot always plays `casual` (docs/31).
        const botLevel = active.seatType === 'native-bot' ? active.botDifficulty : active.botReason ? 'casual' : active.botDifficulty;
        let steps = 0;
        let failed = false;

        const sameBotTurn = (): boolean => {
          if (this.lifecycle !== 'playing' || !this.gameState) return false;
          if (this.gameState.currentSeat !== active.seat) return false;
          const seat = this.seats[active.seat];
          return seat.controller === 'bot' && seat.humanStatus !== 'forfeited';
        };

        const runStep = (cmd: GameCommand): boolean => {
          try {
            const applied = apply(this.gameState!, cmd);
            this.gameState = applied.state;
            mutated = true;
            steps += 1;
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
            return true;
          } catch (err) {
            // Never crash the Durable Object on a bot step. Back off exponentially
            // and hand the seat to the turn timer after repeated failures instead
            // of re-arming the alarm at `now` on every tick (DIA-144).
            const backoff = this.recordBotStepFailure(active.seat, nowMs);
            mutated = true;
            failed = true;
            console.error(
              JSON.stringify(
                redactForLog({
                  event: 'bot_step_failed',
                  roomCode: this.roomCode,
                  seat: active.seat,
                  failures: backoff.failures,
                  nextRetryAt: backoff.nextRetryAt,
                  error: err instanceof Error ? err.message : 'unknown',
                }),
              ),
            );
            return false;
          }
        };

        if (this.gameState.phase === 'ROLL' && sameBotTurn()) {
          runStep({ type: 'roll', at: nowMs });
        }

        if (!failed && this.gameState.phase === 'MOVE' && sameBotTurn()) {
          const chain = chooseBotChain(this.gameState, botLevel) ?? [];
          for (const step of chain) {
            if (steps >= BOT_MAX_STEPS_PER_ALARM) break;
            if (!sameBotTurn()) break;
            if (this.gameState.phase !== 'MOVE' || !this.gameState.roll) break;
            const matched = legalMoves(this.gameState).find(
              (move) => moveOptionKey(move) === moveOptionKey(step),
            );
            // The chain was scored on this state; if a step is no longer legal the
            // turn/phase changed, so stop cleanly instead of recording a failure.
            if (!matched) break;
            const rollId = this.gameState.roll.id;
            if (!runStep({ type: 'move', move: matched, rollId, at: nowMs })) break;
          }
        }

        if (!failed && steps > 0) this.clearBotStepFailure(active.seat);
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

  protected translateEngineEvents(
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
          skipped?: boolean;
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
          skipped: Boolean(payload.skipped),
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
          kind?: 'deploy' | 'track' | 'home-enter' | 'home-move';
          toZone?: 'STABLE' | 'TRACK' | 'FINISH';
          finishes?: boolean;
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
          ...(payload.kind ? { kind: payload.kind } : {}),
          ...(payload.toZone ? { toZone: payload.toZone } : {}),
          finishes: Boolean(payload.finishes),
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

  protected mapEngineError(err: unknown): ServerToClientMessage {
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
