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
  resumeToken: string;
}

function readResume(): StoredResume | null {
  try {
    const raw = window.localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredResume>;
    if (
      typeof value.roomCode === 'string' &&
      /^[A-Z0-9]{6}$/.test(value.roomCode) &&
      typeof value.resumeToken === 'string' &&
      value.resumeToken.length > 0
    ) {
      return { roomCode: value.roomCode, resumeToken: value.resumeToken };
    }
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

  const disconnect = useCallback(() => {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setRoom(null);
    setMySeat(null);
    setClientId('');
    setConnecting(false);
  }, []);

  useEffect(() => () => clientRef.current?.disconnect(), []);

  const open = useCallback(
    async (roomCode: string, intent: 'create' | 'join', resumeToken?: string | null) => {
      clientRef.current?.disconnect();
      setError(null);
      setConnecting(true);
      setLastMatchEnded(null);
      const guestId = loadOrCreateGuestId();
      setClientId(guestId);
      // v1.2: obtain a single-use account ticket (browser WS cannot send Authorization).
      const accountTicket = apiBaseUrl ? await authClient.getWsTicket() : null;
      if (authClient.getState().account) void authClient.linkGuest(guestId);
      const client = new ZodiacNetClient({
        wsBaseUrl,
        roomCode,
        intent,
        clientVersion: CLIENT_VERSION,
        rulesVersion: RULES_VERSION,
        guestId,
        displayName: playerName,
        resumeToken: resumeToken ?? null,
        accountTicket,
        webSocketFactory,
        onStatusChange: (next) => {
          setStatus(next);
          if (next === 'connected' || next === 'disconnected') setConnecting(false);
        },
        onWelcome: (msg) => {
          setMySeat(msg.seat);
          if (msg.room) setRoom(msg.room);
          if (msg.resumeToken) writeResume({ roomCode, resumeToken: msg.resumeToken });
          setResumableRoom(roomCode);
          // Create/join intent lives in `hello`; settings commands follow once connected.
          if (intent === 'create') {
            client.sendCommand({ v: 2, type: 'updatesettings', cmdId: createCommandId(), settings: {} });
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
        onResumeToken: (token) => writeResume({ roomCode, resumeToken: token }),
      });
      clientRef.current = client;
      client.connect();
    },
    [apiBaseUrl, playerName, webSocketFactory, wsBaseUrl]
  );

  const createRoom = useCallback(
    (diceMode: DiceMode, characters?: Partial<Record<SeatIndex, CharacterId>>) => {
      const roomCode = generateRoomCode();
      void open(roomCode, 'create');
      // diceMode/characters are applied via updatesettings/set ready once welcome arrives;
      // kept in the signature so the UI can pass setup without breaking protocol v2.
      void diceMode;
      void characters;
      return roomCode;
    },
    [open]
  );

  const joinRoom = useCallback(
    (roomCode: string, resumeToken?: string | null) => void open(roomCode, 'join', resumeToken),
    [open]
  );

  const resumeRoom = useCallback(() => {
    const saved = readResume();
    if (saved) void open(saved.roomCode, 'join', saved.resumeToken);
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
    resumableRoom,
    lastMatchEnded,
    rollSignal,
    getResumeToken: () => clientRef.current?.getResumeToken() ?? readResume()?.resumeToken ?? null,
    getMatchId: () => clientRef.current?.getMatchId() ?? null,
    isHost: room !== null && clientId !== '' && room.hostClientId === clientId,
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
