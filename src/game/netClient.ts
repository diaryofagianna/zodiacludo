import type { SeatIndex } from './boardGeometry.ts';
import {
  CMD_DEDUPE_TTL_MS,
  PING_INTERVAL_MS,
  PROTOCOL_SUBPROTOCOL,
  PROTOCOL_VERSION,
  createRequestSnapshotMessage,
  isNextExpectedSeq,
  parseServerEnvelope,
  type ClientToServerMessage,
  type ProtocolErrorCode,
  type ProtocolSnapshotPayload,
  type RoomIntent,
  type RoomSnapshot,
  type ServerToClientMessage,
} from './protocol.ts';
import { RULES_VERSION } from './rules.ts';

/**
 * Client WebSocket transport implementing `docs/30-multiplayer-protocol.md` v2.
 *
 * - Keeps `ONLINE_ENABLED = false` in `roomCode.ts` until backend deployment is complete.
 * - Subprotocol: `zodiac-ludo.v2`. Resume token travels ONLY inside `hello` (never URL/query).
 * - Strict continuous `seq` tracking: any gap/duplicate/out-of-order triggers `requestsnapshot`.
 * - Idempotency: a pending command keeps its `cmdId` so the caller can resend it up to
 *   `MAX_CMD_RETRIES` times; after that the client drops it and asks for a snapshot.
 *   Commands issued while the socket is closed/reconnecting (or before `welcome`) are
 *   queued instead of dropped and flushed after `welcome` with the same `cmdId`; the
 *   server dedupe window answers a replay instead of applying it twice.
 *   A pending entry is retired when the server event that acknowledges its command type
 *   arrives (see `COMMAND_ACK_EVENT`) or after `CMD_DEDUPE_TTL_MS`. There is no automatic
 *   resend timer: the caller decides when to resend, `requestsnapshot` is the safety net.
 * - Clock sync: ping every 20s, EWMA offset (`α = 0.2`) from `pong.serverTime`.
 * - Reconnect backoff: 1s, 2s, 4s, 8s, 15s (±20% jitter), capped at 60s continuous failure.
 */

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export const RECONNECT_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;
export const RECONNECT_MAX_DURATION_MS = 60_000;
export const CLOCK_EWMA_ALPHA = 0.2;
export const MAX_CMD_RETRIES = 3;

const TERMINAL_ERROR_CODES: ReadonlySet<ProtocolErrorCode> = new Set([
  'room_closed',
  'invalid_token',
  'rules_version_mismatch',
  'session_replaced',
]);

const RESYNC_ERROR_CODES: ReadonlySet<ProtocolErrorCode> = new Set([
  'stale_controller_epoch',
  'stale_roll',
]);

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev?: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
}

export type WebSocketFactory = (url: string, protocols: string) => WebSocketLike;

export interface NetClientOptions {
  wsBaseUrl: string;
  roomCode: string;
  intent: RoomIntent;
  clientVersion: string;
  rulesVersion?: string;
  guestId?: string | null;
  displayName?: string;
  resumeToken?: string | null;
  /** v1.2: single-use account ticket from POST /api/auth/ws-ticket (never a raw access token). */
  accountTicket?: string | null;
  webSocketFactory?: WebSocketFactory;
  now?: () => number;
  random?: () => number;
  onStatusChange?: (status: ConnectionStatus) => void;
  onWelcome?: (msg: Extract<ServerToClientMessage, { type: 'welcome' }>) => void;
  onSnapshot?: (snapshot: ProtocolSnapshotPayload) => void;
  onEvent?: (msg: ServerToClientMessage) => void;
  onError?: (msg: Extract<ServerToClientMessage, { type: 'error' }>) => void;
  onResumeToken?: (token: string) => void;
}

interface PendingCommand {
  cmdId: string;
  message: ClientToServerMessage;
  retries: number;
  /** Client clock (`now()`) when the command was first sent or queued; used for TTL pruning. */
  sentAt: number;
  /** True once the frame left the client on a socket; false while only queued. */
  sent: boolean;
}

/**
 * Server event types that can acknowledge each mutating client command. A pending
 * entry is only retired by its own event type (and, when the event carries a seat,
 * only when that seat is ours), so another player's chat/reaction/ready can no
 * longer clear an unrelated in-flight command. `leave` while a match is running
 * emits `seatstatechanged` (and `matchended`) instead of `playerleft`.
 */
const COMMAND_ACK_EVENTS: Partial<
  Record<ClientToServerMessage['type'], readonly ServerToClientMessage['type'][]>
> = {
  roll: ['rolled'],
  move: ['moved'],
  take_control: ['seatstatechanged'],
  ready: ['playerjoined'],
  startmatch: ['matchstarted'],
  updatesettings: ['settingsupdated'],
  setcharacter: ['playerjoined'],
  leave: ['playerleft', 'seatstatechanged'],
  chat: ['chat'],
  reaction: ['reaction'],
};

/** Seat that produced a server event, when the event payload carries one. */
function eventSeat(msg: ServerToClientMessage): SeatIndex | null {
  if (msg.type === 'settingsupdated') return msg.changedBySeat;
  if ('seat' in msg && typeof msg.seat === 'number') return msg.seat;
  return null;
}

export function createCommandId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Build WebSocket room URL strictly without any token query parameter (`q-009`, `req-sec-011`). */
export function buildRoomWebSocketUrl(wsBaseUrl: string, roomCode: string): string {
  const base = wsBaseUrl.replace(/\/+$/, '');
  const code = roomCode.trim().toUpperCase();
  return `${base}/room/${encodeURIComponent(code)}`;
}

/** Compute reconnect delay in ms with ±20% jitter matching docs/30 backoff schedule. */
export function computeReconnectDelayMs(attempt: number, randomValue = 0.5): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const base =
    RECONNECT_BACKOFF_MS[Math.min(safeAttempt, RECONNECT_BACKOFF_MS.length - 1)] ?? 15_000;
  const clampedRand = Math.max(0, Math.min(1, randomValue));
  const jitterFactor = 0.8 + clampedRand * 0.4; // [0.8, 1.2]
  return Math.round(base * jitterFactor);
}

/** Update EWMA clock offset (`offset = serverTime - clientNow`, α = 0.2). */
export function updateClockOffsetEwma(
  currentOffset: number | null,
  serverTime: number,
  clientNow: number,
  alpha = CLOCK_EWMA_ALPHA,
): number {
  const sample = serverTime - clientNow;
  if (currentOffset === null) return sample;
  return currentOffset + alpha * (sample - currentOffset);
}

export class ZodiacNetClient {
  private readonly opts: NetClientOptions;
  private readonly wsFactory: WebSocketFactory;
  private readonly now: () => number;
  private readonly random: () => number;

  private ws: WebSocketLike | null = null;
  private status: ConnectionStatus = 'disconnected';
  private seat: SeatIndex | null = null;
  private resumeToken: string | null;
  /** Đã nhận welcome ít nhất một lần: cho phép reconnect dù không còn token trong JS. */
  private seatJoined = false;
  /** `welcome` đã tới trên socket hiện tại; chỉ khi đó lệnh mới được gửi đi. */
  private welcomed = false;
  /** Single-use ticket; consumed by the first `hello` and never reused on reconnect. */
  private accountTicket: string | null;
  private matchId: string | null = null;
  private room: RoomSnapshot | null = null;
  private lastReceivedSeq = 0;
  private clockOffsetMs: number | null = null;
  private reconnectAttempt = 0;
  private reconnectStartedAt: number | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private intentionallyClosed = false;
  private pendingCommands = new Map<string, PendingCommand>();

  constructor(opts: NetClientOptions) {
    this.opts = opts;
    this.resumeToken = opts.resumeToken ?? null;
    this.accountTicket = opts.accountTicket ?? null;
    this.wsFactory =
      opts.webSocketFactory ??
      ((url, protocol) => new WebSocket(url, protocol) as unknown as WebSocketLike);
    this.now = opts.now ?? (() => Date.now());
    this.random = opts.random ?? (() => Math.random());
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getSeat(): SeatIndex | null {
    return this.seat;
  }

  getLastReceivedSeq(): number {
    return this.lastReceivedSeq;
  }

  getResumeToken(): string | null {
    return this.resumeToken;
  }

  getMatchId(): string | null {
    return this.matchId;
  }

  getRoomSnapshot(): RoomSnapshot | null {
    return this.room;
  }

  getClockOffsetMs(): number {
    return this.clockOffsetMs ?? 0;
  }

  /** Display-only remaining time using server-synced clock offset (never triggers timeout locally). */
  getRemainingMs(deadlineAt: number): number {
    return Math.max(0, Math.round(deadlineAt - (this.now() + this.getClockOffsetMs())));
  }

  connect(): void {
    this.intentionallyClosed = false;
    this.welcomed = false;
    this.clearReconnectTimer();
    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const url = buildRoomWebSocketUrl(this.opts.wsBaseUrl, this.opts.roomCode);
    const socket = this.wsFactory(url, PROTOCOL_SUBPROTOCOL);
    this.ws = socket;

    socket.onopen = () => {
      // Backoff chỉ được reset sau `welcome`: handshake bị từ chối không terminal
      // (vd. `rate_limited`) phải tiếp tục leo thổn backoff, không quay về 1 s (DIA-189).
      this.startPingLoop();
      this.sendRaw({
        v: PROTOCOL_VERSION,
        type: 'hello',
        roomCode: this.opts.roomCode.trim().toUpperCase(),
        intent: this.opts.intent,
        resumeToken: this.resumeToken,
        guestId: this.opts.guestId ?? null,
        ...(this.accountTicket ? { accountTicket: this.accountTicket } : {}),
        clientVersion: this.opts.clientVersion,
        rulesVersion: this.opts.rulesVersion ?? RULES_VERSION,
        ...(this.opts.displayName ? { displayName: this.opts.displayName } : {}),
      });
      this.accountTicket = null;
    };

    socket.onmessage = (ev) => {
      this.handleRawFrame(ev.data);
    };

    socket.onclose = () => {
      this.stopPingLoop();
      this.ws = null;
      this.welcomed = false;
      if (this.intentionallyClosed) {
        this.setStatus('disconnected');
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      // Close handler manages reconnect scheduling cleanly.
    };
  }

  disconnect(): void {
    this.intentionallyClosed = true;
    this.welcomed = false;
    this.pendingCommands.clear();
    this.clearReconnectTimer();
    this.stopPingLoop();
    if (this.ws) {
      try {
        this.ws.close(1000, 'client_disconnect');
      } catch {
        // Ignore close failures.
      }
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  /** Manual retry after `disconnected` state (e.g. `online` event or button click). */
  retryNow(): void {
    if (!this.resumeToken && this.opts.intent === 'join' && this.status === 'disconnected') {
      this.reconnectAttempt = 0;
      this.reconnectStartedAt = null;
    }
    this.connect();
  }

  requestSnapshot(): void {
    this.sendRaw(createRequestSnapshotMessage(this.lastReceivedSeq));
  }

  /** Send a mutating command with stable `cmdId` for idempotency (`req-proto-013`). */
  sendCommand(message: ClientToServerMessage): string | null {
    // A client that was deliberately closed or hit a terminal error is done: returning
    // null tells the caller the command was not accepted (instead of queueing forever).
    if (this.intentionallyClosed) return null;
    const cmdId = 'cmdId' in message ? message.cmdId : null;
    if (!cmdId) {
      this.sendRaw(message);
      return null;
    }
    this.prunePendingCommands();
    const existing = this.pendingCommands.get(cmdId);
    if (existing) {
      existing.message = message;
      if (!existing.sent) {
        // Still queued: a caller re-sending the same command before it ever left
        // the client spends no retry budget. Transmit now if the socket is ready.
        if (this.canTransmit()) this.transmitPending(existing);
        return cmdId;
      }
      if (existing.retries >= MAX_CMD_RETRIES) {
        this.pendingCommands.delete(cmdId);
        this.requestSnapshot();
        return null;
      }
      existing.retries += 1;
      this.sendRaw(message);
      return cmdId;
    }
    const pending: PendingCommand = {
      cmdId,
      message,
      retries: 0,
      sentAt: this.now(),
      sent: false,
    };
    this.pendingCommands.set(cmdId, pending);
    // Commands issued while the socket is closed/reconnecting/before `welcome` are
    // queued, never dropped: `flushPendingCommands` transmits them after `welcome`
    // with the same `cmdId`, so a server dedupe replay cannot apply them twice.
    if (this.canTransmit()) this.transmitPending(pending);
    return cmdId;
  }

  /** Commands leave only on an open socket that already delivered `welcome`. */
  private canTransmit(): boolean {
    return this.ws !== null && this.ws.readyState === 1 && this.welcomed;
  }

  private transmitPending(pending: PendingCommand): void {
    if (this.sendRaw(pending.message)) pending.sent = true;
  }

  /**
   * Flush after `welcome` (fresh or resumed socket): transmit queued commands in
   * insertion order and replay commands that had left an earlier socket without an
   * acknowledging event. Same `cmdId` keeps the retry idempotent on the server; a
   * replay spends one retry and falls back to `requestsnapshot` when exhausted.
   */
  private flushPendingCommands(): void {
    if (!this.canTransmit() || this.pendingCommands.size === 0) return;
    this.prunePendingCommands();
    // Chụp lại hàng đợi trước khi lặp: thân vòng lặp xoá/gửi lại và có thể
    // gọi requestSnapshot; dùng Array.from để giữ ngữ nghĩa snapshot thay vì spread.
    for (const pending of Array.from(this.pendingCommands.values())) {
      if (this.pendingCommands.get(pending.cmdId) !== pending) continue;
      if (pending.sent) {
        if (pending.retries >= MAX_CMD_RETRIES) {
          this.pendingCommands.delete(pending.cmdId);
          this.requestSnapshot();
          continue;
        }
        pending.retries += 1;
      }
      this.transmitPending(pending);
    }
  }

  /**
   * Drop pending commands acknowledged by `msg` (oldest first). Matching requires
   * both the command's ack event type and, when the event names a seat, that seat
   * equals ours (welcome.seat); events without a seat (e.g. `matchstarted`) match
   * by type alone.
   */
  private retirePendingCommandFor(msg: ServerToClientMessage): void {
    const seat = eventSeat(msg);
    for (const [cmdId, pending] of this.pendingCommands) {
      const ackEvents = COMMAND_ACK_EVENTS[pending.message.type];
      if (!ackEvents || !ackEvents.includes(msg.type)) continue;
      if (seat !== null) {
        // `setcharacter` is acknowledged by `playerjoined` for the character's seat,
        // which the host may change for another player; other commands act on our seat.
        const expectedSeat =
          pending.message.type === 'setcharacter' ? pending.message.seat : this.seat;
        if (expectedSeat !== null && seat !== expectedSeat) continue;
      }
      this.pendingCommands.delete(cmdId);
      return;
    }
  }

  /** Forget pending commands older than the server dedupe window so the map cannot grow forever. */
  private prunePendingCommands(): void {
    if (this.pendingCommands.size === 0) return;
    const cutoff = this.now() - CMD_DEDUPE_TTL_MS;
    for (const [cmdId, pending] of this.pendingCommands) {
      if (pending.sentAt <= cutoff) this.pendingCommands.delete(cmdId);
    }
  }

  handleRawFrame(rawData: unknown): void {
    if (typeof rawData !== 'string') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    const msg = parseServerEnvelope(parsed);
    if (!msg) return;
    this.handleServerMessage(msg);
  }

  private handleServerMessage(msg: ServerToClientMessage): void {
    if (msg.type === 'pong') {
      this.clockOffsetMs = updateClockOffsetEwma(this.clockOffsetMs, msg.serverTime, this.now());
      return;
    }

    if (msg.type === 'error') {
      this.opts.onError?.(msg);
      if (TERMINAL_ERROR_CODES.has(msg.code)) {
        this.intentionallyClosed = true;
        this.welcomed = false;
        this.pendingCommands.clear();
        this.clearReconnectTimer();
        this.stopPingLoop();
        this.setStatus('disconnected');
        return;
      }
      if (RESYNC_ERROR_CODES.has(msg.code)) {
        this.pendingCommands.clear();
        this.requestSnapshot();
      }
      return;
    }

    if (msg.type === 'welcome') {
      this.seat = msg.seat;
      this.room = msg.room;
      if (msg.resumeToken) {
        this.resumeToken = msg.resumeToken;
        this.opts.onResumeToken?.(msg.resumeToken);
      }
      if (msg.snapshot) {
        this.lastReceivedSeq = msg.snapshot.seq;
        this.room = msg.snapshot.room;
        this.opts.onSnapshot?.(msg.snapshot);
      } else {
        this.lastReceivedSeq = msg.seq;
      }
      this.matchId = msg.matchId;
      this.seatJoined = true;
      this.welcomed = true;
      this.reconnectAttempt = 0;
      this.reconnectStartedAt = null;
      this.setStatus('connected');
      // Commands issued while offline/connecting waited for this welcome; they go
      // out before the app enqueues any fresh onWelcome commands.
      this.flushPendingCommands();
      this.opts.onWelcome?.(msg);
      return;
    }

    if (msg.type === 'snapshot') {
      // The server pushes a snapshot after each game-event batch (ADR-0044). A replayed
      // or stale snapshot must not rewind state already advanced by newer events.
      if (msg.snapshot.seq < this.lastReceivedSeq) return;
      const wasCatchUp = msg.snapshot.seq > this.lastReceivedSeq;
      this.lastReceivedSeq = msg.snapshot.seq;
      this.room = msg.snapshot.room;
      // Only an authoritative catch-up (explicit resync) discards in-flight commands;
      // a batch snapshot that trails events we already applied keeps their retry state.
      if (wasCatchUp) this.pendingCommands.clear();
      this.opts.onSnapshot?.(msg.snapshot);
      return;
    }

    // Strict continuous seq check (req-proto-005): NEVER apply out-of-order or skip gaps.
    if ('seq' in msg && typeof msg.seq === 'number') {
      if (!isNextExpectedSeq(this.lastReceivedSeq, msg.seq)) {
        this.requestSnapshot();
        return;
      }
      this.lastReceivedSeq = msg.seq;
    }

    // Retire only the pending command that this event actually acknowledges; an
    // unrelated event (e.g. another player's chat/ready) must not clear an in-flight command.
    this.retirePendingCommandFor(msg);

    this.opts.onEvent?.(msg);
  }

  private scheduleReconnect(): void {
    // With the HttpOnly resume cookie the client no longer holds a token, so a
    // seat that was joined once is enough to attempt a reconnect.
    if (!this.resumeToken && !this.seatJoined) {
      this.setStatus('disconnected');
      return;
    }
    const nowMs = this.now();
    if (this.reconnectStartedAt === null) {
      this.reconnectStartedAt = nowMs;
    }
    if (nowMs - this.reconnectStartedAt >= RECONNECT_MAX_DURATION_MS) {
      this.setStatus('disconnected');
      return;
    }
    this.setStatus('reconnecting');
    const delay = computeReconnectDelayMs(this.reconnectAttempt, this.random());
    this.reconnectAttempt += 1;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionallyClosed) {
        this.connect();
      }
    }, delay);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      this.sendRaw({ v: PROTOCOL_VERSION, type: 'ping', t: this.now() });
    }, PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRaw(msg: ClientToServerMessage): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      // Socket close handler manages reconnect.
      return false;
    }
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.opts.onStatusChange?.(next);
  }
}
