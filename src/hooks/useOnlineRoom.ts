import { useCallback, useEffect, useRef, useState } from 'react';
import type { SeatIndex } from '../game/boardGeometry.ts';
import type { CharacterId } from '../game/characters.ts';
import { authClient } from '../game/authClient.ts';
import { loadOrCreateGuestId } from '../game/guestId.ts';
import {
  ZodiacNetClient,
  buildRoomWebSocketUrl,
  createCommandId,
  type ConnectionStatus,
  type WebSocketFactory,
} from '../game/netClient.ts';
import {
  COLD_START_BUDGET_MS,
  WAKING_NOTICE_DELAY_MS,
  createRoomRequestId,
  getHttpAttemptTimeoutMs,
  getRetryBackoffMs,
  isRetryableRoomEntryFailure,
} from '../game/roomEntryRetry.ts';
import type {
  ClientToServerMessage,
  ProtocolSnapshotPayload,
  RoomSnapshot,
  ServerToClientMessage,
} from '../game/protocol.ts';
import { RULES_VERSION, type DiceMode } from '../game/rules.ts';
import { soundFx } from '../utils/sound.ts';

const RESUME_KEY = 'zodiacludo.online.resume.v1';
const CLIENT_VERSION = __APP_VERSION__;
const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

interface StoredResume {
  roomCode: string;
}

/**
 * Chỉ mã phòng nằm ở localStorage (risk-016): resume token do Worker giữ trong
 * cookie HttpOnly, JavaScript không bao giờ đọc được. Bản ghi cũ có token bị
 * viết đè ngay khi đọc để không còn token nằm trong storage.
 */
function readResume(): StoredResume | null {
  try {
    const raw = window.localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as { roomCode?: unknown; resumeToken?: unknown };
    if (typeof value.roomCode !== 'string' || !/^[A-Z0-9]{6}$/.test(value.roomCode)) return null;
    if ('resumeToken' in value) {
      window.localStorage.setItem(RESUME_KEY, JSON.stringify({ roomCode: value.roomCode }));
    }
    return { roomCode: value.roomCode };
  } catch {
    /* ignore malformed storage */
  }
  return null;
}

function writeResume(value: StoredResume | null): void {
  try {
    if (value === null) window.localStorage.removeItem(RESUME_KEY);
    else window.localStorage.setItem(RESUME_KEY, JSON.stringify(value));
  } catch {
    /* storage blocked — resume will not survive a reload */
  }
}

function generateRoomCode(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

export interface OnlineRoomOptions {
  wsBaseUrl: string;
  apiBaseUrl?: string;
  playerName: string;
  webSocketFactory?: WebSocketFactory;
  onGameState?: (snapshot: ProtocolSnapshotPayload) => void;
  onMatchEnded?: (msg: Extract<ServerToClientMessage, { type: 'matchended' }>) => void;
}

/** Owns the single WebSocket connection for an online room. Local/bot play never instantiates it. */
export function useOnlineRoom({
  wsBaseUrl,
  apiBaseUrl = '',
  playerName,
  webSocketFactory,
  onGameState,
  onMatchEnded,
}: OnlineRoomOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [mySeat, setMySeat] = useState<SeatIndex | null>(null);
  const [clientId, setClientId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const wakingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [resumableRoom, setResumableRoom] = useState<string | null>(
    () => readResume()?.roomCode ?? null
  );
  const [lastMatchEnded, setLastMatchEnded] = useState<Extract<ServerToClientMessage, { type: 'matchended' }> | null>(null);
  // Server-authoritative matches never run the local engine, so the 3D dice would
  // otherwise stay still. A `rolled` event (any seat, human or bot) is followed by the
  // batch snapshot in the same broadcast; bump a counter when that snapshot lands so
  // the board animates the dice from it, mirroring the local rollSignal. The snapshot
  // and the new gameState are set in the same callback, so the canvas already sees
  // the new `lastDice` when the signal effect runs.
  const [rollSignal, setRollSignal] = useState(0);
  const pendingRollRef = useRef(false);
  const clientRef = useRef<ZodiacNetClient | null>(null);
  const onGameStateRef = useRef(onGameState);
  const onMatchEndedRef = useRef(onMatchEnded);
  onGameStateRef.current = onGameState;
  onMatchEndedRef.current = onMatchEnded;

  const clearWakingNotice = useCallback(() => {
    if (wakingTimerRef.current !== null) {
      clearTimeout(wakingTimerRef.current);
      wakingTimerRef.current = null;
    }
    setServerWaking(false);
  }, []);

  const startWakingNotice = useCallback(() => {
    if (wakingTimerRef.current !== null) clearTimeout(wakingTimerRef.current);
    setServerWaking(false);
    // Bắt đầu tính từ lúc mở phòng (kể cả preflight HTTP): Worker/DO nguội có thể
    // mất 45–105 s để đánh thức; sau 3,5 s hiện thông báo thay vì spinner vô nghĩa.
    wakingTimerRef.current = setTimeout(() => {
      wakingTimerRef.current = null;
      setServerWaking(true);
    }, WAKING_NOTICE_DELAY_MS);
  }, []);

  const disconnect = useCallback(() => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setRoom(null);
    setMySeat(null);
    setClientId('');
    setConnecting(false);
    clearWakingNotice();
  }, [clearWakingNotice]);

  useEffect(() => () => {
    clientRef.current?.disconnect();
    if (wakingTimerRef.current !== null) clearTimeout(wakingTimerRef.current);
  }, []);

  const open = useCallback(
    async (
      roomCode: string,
      intent: 'create' | 'join',
      options?: { diceMode?: DiceMode; characters?: Partial<Record<SeatIndex, CharacterId>> },
    ) => {
      clientRef.current?.disconnect();
      setError(null);
      setConnecting(true);
      startWakingNotice();
      setLastMatchEnded(null);
      const guestId = loadOrCreateGuestId();
      setClientId(guestId);
      // Đặt resume token vào cookie HttpOnly trước khi mở WebSocket (risk-016):
      // token không bao giờ đi qua JavaScript, và browser tự gửi cookie ở handshake.
      // Dùng roomEntryRetry (ADR-0029) cho timeout/idempotency/backoff thực tế.
      if (apiBaseUrl) {
        const requestId = createRoomRequestId();
        const deadline = Date.now() + COLD_START_BUDGET_MS;
        for (let attempt = 0; ; attempt += 1) {
          const remaining = deadline - Date.now();
          const timeoutMs = getHttpAttemptTimeoutMs(remaining);
          if (timeoutMs <= 0) break;
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
          try {
            const resumeUrl = `${apiBaseUrl.replace(/\/+$/, '')}/api/resume-session?requestId=${encodeURIComponent(requestId)}`;
            const res = await fetch(resumeUrl, {
              method: 'POST',
              credentials: 'include',
              signal: controller?.signal,
            });
            if (timer !== null) window.clearTimeout(timer);
            if (res.ok || res.status === 404) break; // 404 = endpoint not deployed; don't burn retry budget.
            if (
              !isRetryableRoomEntryFailure({ status: res.status, isNetworkOrTimeoutError: false })
            ) {
              break;
            }
          } catch {
            if (timer !== null) window.clearTimeout(timer);
            if (!isRetryableRoomEntryFailure({ isNetworkOrTimeoutError: true })) break;
          }
          if (attempt >= 2) break; // best-effort preflight: cap retries to avoid blocking room open
          const backoffMs = getRetryBackoffMs(attempt);
          if (deadline - Date.now() <= backoffMs) break;
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, backoffMs);
          });
        }
      }
      // v1.2: obtain a single-use account ticket (browser WS cannot send Authorization).
      const accountTicket = apiBaseUrl ? await authClient.getWsTicket() : null;
      if (authClient.getState().account) void authClient.linkGuest(guestId);
      // Create-time settings belong to the first welcome only: on a resume welcome
      // the net client replays any unacknowledged command itself with its original
      // cmdId, so sending them again here would duplicate the setup and could revert
      // host edits made after creation (e.g. a different diceMode chosen in lobby).
      let initialSettingsSent = false;
      const client = new ZodiacNetClient({
        wsBaseUrl,
        roomCode,
        intent,
        clientVersion: CLIENT_VERSION,
        rulesVersion: RULES_VERSION,
        guestId,
        displayName: playerName,
        accountTicket,
        webSocketFactory,
        onStatusChange: (next) => {
          setStatus(next);
          if (next === 'connected' || next === 'disconnected') {
            setConnecting(false);
            clearWakingNotice();
          }
        },
        onWelcome: (msg) => {
          setMySeat(msg.seat);
          if (msg.room) setRoom(msg.room);
          // Chỉ lưu mã phòng; token nằm trong cookie HttpOnly.
          writeResume({ roomCode });
          setResumableRoom(roomCode);
          // Create/join intent lives in `hello`; settings commands follow once connected.
          if (intent === 'create' && !initialSettingsSent) {
            initialSettingsSent = true;
            client.sendCommand({
              v: 2,
              type: 'updatesettings',
              cmdId: createCommandId(),
              settings: options?.diceMode ? { diceMode: options.diceMode } : {},
            });
            for (const [seat, characterId] of Object.entries(options?.characters ?? {})) {
              client.sendCommand({
                v: 2,
                type: 'setcharacter',
                cmdId: createCommandId(),
                seat: Number(seat) as SeatIndex,
                characterId,
              });
            }
          }
        },
        onSnapshot: (snapshot) => {
          setRoom(snapshot.room);
          if (pendingRollRef.current) {
            pendingRollRef.current = false;
            setRollSignal((value) => value + 1);
          }
          onGameStateRef.current?.(snapshot);
        },
        onEvent: (msg: ServerToClientMessage) => {
          // Board state arrives in the snapshot pushed at the end of every game-event
          // batch (ADR-0044). Keep one initial snapshot request as a rollback-safe
          // fallback for an older worker that only announces `matchstarted`; a
          // duplicate snapshot at the same seq is idempotent on the client.
          if (msg.type === 'rolled') {
            pendingRollRef.current = true;
            // Same dice rattle as local play (useGameSession.handleRoll / bot loop), for
            // every seat's confirmed roll. Local play calls playDiceRoll on the click
            // itself; App skips that call online so an own roll is not heard twice.
            soundFx.playDiceRoll();
            if (msg.skipped) soundFx.playNoMoves();
          }
          if (msg.type === 'moved') {
            // Cùng âm thanh với `playMoveFeedback` của ván local, phát cho mọi ghế.
            if (msg.captured) soundFx.playKick();
            else if (msg.finishes) soundFx.playFinishSlot();
            else if (msg.kind === 'deploy') soundFx.playDeploy();
            else soundFx.playHop();
          }
          if (msg.type === 'matchstarted') {
            pendingRollRef.current = false;
            client.requestSnapshot();
          }
          if (msg.type === 'matchended') {
            setLastMatchEnded(msg);
            onMatchEndedRef.current?.(msg);
          }
        },
        onError: (msg) => setError(msg.message),
      });
      clientRef.current = client;
      client.connect();
    },
    [apiBaseUrl, clearWakingNotice, playerName, startWakingNotice, webSocketFactory, wsBaseUrl]
  );

  const createRoom = useCallback(
    (diceMode: DiceMode, characters?: Partial<Record<SeatIndex, CharacterId>>) => {
      const roomCode = generateRoomCode();
      // Thiết lập đã chọn được gửi ngay sau welcome (updatesettings + setcharacter).
      void open(roomCode, 'create', { diceMode, characters });
      return roomCode;
    },
    [open]
  );

  const joinRoom = useCallback(
    (roomCode: string) => void open(roomCode, 'join'),
    [open]
  );

  const resumeRoom = useCallback(() => {
    const saved = readResume();
    if (saved) void open(saved.roomCode, 'join');
  }, [open]);

  const clearResumableRoom = useCallback((code?: string) => {
    if (!code || readResume()?.roomCode === code) {
      writeResume(null);
      setResumableRoom(null);
    }
  }, []);

  /** Accepts a command with or without `cmdId`; the hook adds one for mutating commands. */
  const send = useCallback((message: ClientToServerMessage): string | null => {
    const client = clientRef.current;
    if (!client) return null;
    if ('cmdId' in message && typeof message.cmdId === 'string' && message.cmdId.length > 0) {
      return client.sendCommand(message);
    }
    const withCmdId = {
      ...message,
      cmdId: createCommandId(),
    } as unknown as ClientToServerMessage;
    return client.sendCommand(withCmdId);
  }, []);

  const requestSnapshot = useCallback(() => clientRef.current?.requestSnapshot(), []);
  const retryNow = useCallback(() => clientRef.current?.retryNow(), []);

  return {
    status,
    room,
    mySeat,
    clientId,
    error,
    connecting,
    serverWaking,
    resumableRoom,
    lastMatchEnded,
    rollSignal,
    getMatchId: () => clientRef.current?.getMatchId() ?? null,
    wsUrl: (code: string) => buildRoomWebSocketUrl(wsBaseUrl, code),
    createRoom,
    joinRoom,
    resumeRoom,
    clearResumableRoom,
    disconnect,
    send,
    requestSnapshot,
    retryNow,
    setError,
  };
}

export type OnlineRoomController = ReturnType<typeof useOnlineRoom>;
export type { ConnectionStatus };
