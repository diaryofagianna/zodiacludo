import type { SeatIndex } from './boardGeometry.ts';
import type { CharacterId } from './characters.ts';
import type {
  BotDifficulty,
  BotReason,
  DiceMode,
  GameState,
  HorseZone,
  HumanStatus,
  MoveKind,
  SeatControl,
  SeatController,
} from './rules.ts';

export type { BotReason, HumanStatus, SeatController };

/**
 * Zodiac Ludo Multiplayer Protocol v2 (`docs/30-multiplayer-protocol.md`, ADR-0003).
 *
 * Aligns client/shared types and runtime guards with the approved `docs/30` spec:
 * - Subprotocol: `zodiac-ludo.v2`, flat JSON envelope `{ v: 2, type, ... }`
 * - Handshake: `hello` / `welcome` (resume token ONLY in `hello`, never in URL/query/logs)
 * - Ordering: continuous server `seq` starting at 1; missing `seq` triggers `requestsnapshot`
 * - Idempotency: `cmdId` carried on mutating client commands (256-entry / 10-min DO cache)
 * - Errors: prefix-free codes matching `docs/30`
 *
 * `ONLINE_ENABLED` stays `false` until the Worker + Durable Object backend (v1.1) exists.
 */

export const PROTOCOL_VERSION = 2 as const;
export const SUPPORTED_PROTOCOL_VERSIONS = [2] as const;
export const PROTOCOL_SUBPROTOCOL = 'zodiac-ludo.v2' as const;
export const MAX_MESSAGE_BYTES = 4 * 1024;
export const MAX_CHAT_LENGTH = 120;
export const PING_INTERVAL_MS = 20_000;
export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const SEAT_HOLD_MS = 60_000;
export const CMD_DEDUPE_WINDOW_SIZE = 256;
export const CMD_DEDUPE_TTL_MS = 10 * 60 * 1000;
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ' as const;

export type TurnTimerSeconds = 20 | 30 | 60;
export type StartingSeatMode = 'random' | SeatIndex;
export type SeatType = 'human' | 'native-bot';
export type DieSelection = 1 | 2 | 'sum';
export type RoomIntent = 'create' | 'join';

export const PROTOCOL_ERROR_CODES = [
  'rules_version_mismatch',
  'room_exists',
  'room_not_found',
  'room_full',
  'character_taken',
  'room_closed',
  'invalid_token',
  'session_replaced',
  'match_finished',
  'stale_controller_epoch',
  'stale_roll',
  'not_your_turn',
  'illegal_move',
  'rate_limited',
  'message_too_large',
  'unsupported_type',
  'internal_error',
] as const;

export type ProtocolErrorCode = (typeof PROTOCOL_ERROR_CODES)[number];

export interface RoomSeatInfo {
  seat: SeatIndex;
  control: SeatControl;
  name: string;
  character?: CharacterId;
  occupantClientId: string | null;
  connected: boolean;
  ready?: boolean;
  seatType?: SeatType;
  controller?: SeatController;
  humanStatus?: HumanStatus;
  botReason?: BotReason;
  controllerEpoch?: number;
  botDifficulty?: BotDifficulty;
  consecutiveTimeouts?: number;
  seatHoldDeadlineAt?: number | null;
}

export interface ChatMessage {
  id: string;
  seat: SeatIndex | null;
  sender: string;
  text: string;
  timestamp: number;
  seq?: number;
  isReaction?: boolean;
}

export interface RoomSnapshot {
  roomCode: string;
  hostClientId: string;
  status: 'LOBBY' | 'PLAYING';
  diceMode: DiceMode;
  turnTimerSeconds?: TurnTimerSeconds;
  startingSeatMode?: StartingSeatMode;
  turnDeadline?: number | null;
  seats: Record<SeatIndex, RoomSeatInfo>;
  gameState: GameState | null;
  chat: ChatMessage[];
}

export interface ProtocolSnapshotPayload {
  seq: number;
  room: RoomSnapshot;
  gameState: GameState | null;
  controllerEpoch: Record<SeatIndex, number>;
  seatHoldDeadlineAt: Record<SeatIndex, number | null>;
  activeRollId?: string | null;
  currentTurnDeadline?: number | null;
  rulesVersion: string;
}

export interface RoomSettingsPatch {
  diceMode?: DiceMode;
  turnTimerSeconds?: TurnTimerSeconds;
  startingSeatMode?: StartingSeatMode;
  seatBotDifficulty?: Partial<Record<SeatIndex, BotDifficulty>>;
}

export interface SeatEndSummary {
  seat: SeatIndex;
  completedPieces: number;
  progressPoints: number;
  rank: number | null;
  tiedRank: boolean;
  forfeited: boolean;
  excluded: boolean;
}

interface EnvelopeBase {
  v: typeof PROTOCOL_VERSION;
}

export type ClientToServerMessage =
  | (EnvelopeBase & {
      type: 'hello';
      roomCode: string;
      intent: RoomIntent;
      resumeToken?: string | null;
      guestId?: string | null;
      /** v1.2: single-use account ticket from POST /api/auth/ws-ticket (never a raw access token). */
      accountTicket?: string | null;
      clientVersion: string;
      rulesVersion: string;
      displayName?: string;
    })
  | (EnvelopeBase & {
      type: 'roll';
      cmdId: string;
      controllerEpoch: number;
    })
  | (EnvelopeBase & {
      type: 'move';
      cmdId: string;
      rollId: string;
      controllerEpoch: number;
      pieceId: number;
      die: DieSelection;
    })
  | (EnvelopeBase & {
      type: 'take_control';
      cmdId: string;
      controllerEpoch: number;
    })
  | (EnvelopeBase & {
      type: 'ready';
      cmdId: string;
      characterId: CharacterId | 'classic';
      /** Optional two-way flag; omitted means `true` for v2 clients (DIA-184). */
      ready?: boolean;
    })
  | (EnvelopeBase & {
      type: 'setcharacter';
      cmdId: string;
      seat: SeatIndex;
      characterId: CharacterId | 'classic';
    })
  | (EnvelopeBase & {
      type: 'claimseat';
      cmdId: string;
      seat: SeatIndex;
    })
  | (EnvelopeBase & {
      type: 'startmatch';
      cmdId: string;
    })
  | (EnvelopeBase & {
      type: 'updatesettings';
      cmdId: string;
      settings: RoomSettingsPatch;
    })
  | (EnvelopeBase & {
      type: 'leave';
      cmdId: string;
    })
  | (EnvelopeBase & {
      type: 'chat';
      cmdId: string;
      text: string;
    })
  | (EnvelopeBase & {
      type: 'reaction';
      cmdId: string;
      emoji: string;
    })
  | (EnvelopeBase & {
      type: 'report';
      cmdId: string;
      seq: number;
      reason?: string;
    })
  | (EnvelopeBase & {
      type: 'requestsnapshot';
      fromSeq: number;
    })
  | (EnvelopeBase & {
      type: 'ping';
      t: number;
    });

export type ServerToClientMessage =
  | (EnvelopeBase & {
      type: 'welcome';
      matchId: string;
      seat: SeatIndex;
      seq: number;
      resumeToken?: string;
      room: RoomSnapshot;
      snapshot?: ProtocolSnapshotPayload;
      availableCharacters?: (CharacterId | 'classic')[];
    })
  | (EnvelopeBase & {
      type: 'snapshot';
      seq: number;
      snapshot: ProtocolSnapshotPayload;
    })
  | (EnvelopeBase & {
      type: 'settingsupdated';
      seq: number;
      settings: RoomSettingsPatch;
      changedBySeat: SeatIndex;
    })
  | (EnvelopeBase & {
      type: 'playerjoined';
      seq: number;
      seat: SeatIndex;
      displayName: string;
      characterId?: CharacterId | 'classic';
    })
  | (EnvelopeBase & {
      type: 'playerleft';
      seq: number;
      seat: SeatIndex;
      displayName: string;
    })
  | (EnvelopeBase & {
      type: 'matchstarted';
      seq: number;
      firstSeat: SeatIndex;
      seats: RoomSeatInfo[];
      diceMode: DiceMode;
      seedCommitment?: string;
    })
  | (EnvelopeBase & {
      type: 'turnstarted';
      seq: number;
      seat: SeatIndex;
      deadline: number;
      turnCount: number;
    })
  | (EnvelopeBase & {
      type: 'rolled';
      seq: number;
      seat: SeatIndex;
      rollId: string;
      dice: number[];
      rollIndex: number;
      bonusGranted: boolean;
      /** Không có nước đi hợp lệ nên lượt bị bỏ (client phát âm "không có nước"). */
      skipped?: boolean;
    })
  | (EnvelopeBase & {
      type: 'moved';
      seq: number;
      seat: SeatIndex;
      rollId: string;
      pieceId: number;
      from: number;
      to: number;
      captured: boolean;
      diceUsed: number[];
      remainingDice: number[];
      /** Loại nước đi và vùng đích để client phát đúng âm thanh. */
      kind?: MoveKind;
      toZone?: HorseZone;
      finishes?: boolean;
    })
  | (EnvelopeBase & {
      type: 'turnended';
      seq: number;
      seat: SeatIndex;
      nextSeat: SeatIndex;
      reason: string;
    })
  | (EnvelopeBase & {
      type: 'seatstatechanged';
      seq: number;
      seat: SeatIndex;
      seatType: SeatType;
      controller: SeatController;
      humanStatus?: HumanStatus;
      botReason?: BotReason;
      controllerEpoch: number;
      seatHoldDeadlineAt?: number | null;
    })
  | (EnvelopeBase & {
      type: 'hostchanged';
      seq: number;
      seat: SeatIndex;
    })
  | (EnvelopeBase & {
      type: 'matchended';
      seq: number;
      reason: 'finished' | 'human_finished' | 'turn_cap' | 'remaining_human_wins' | 'no_human_remaining';
      firstFinishedSeat: SeatIndex | null;
      humanWinnerSeat: SeatIndex | null;
      winnerSeat: SeatIndex | null;
      standings: SeatEndSummary[];
    })
  | (EnvelopeBase & {
      type: 'chat';
      seq: number;
      seat: SeatIndex;
      text: string;
      at: number;
    })
  | (EnvelopeBase & {
      type: 'reaction';
      seq: number;
      seat: SeatIndex;
      emoji: string;
    })
  | (EnvelopeBase & {
      type: 'error';
      code: ProtocolErrorCode;
      message: string;
      seq?: number;
      retryAfter?: number;
      supported?: readonly number[];
    })
  | (EnvelopeBase & {
      type: 'pong';
      t: number;
      serverTime: number;
    });

const ERROR_CODE_SET: ReadonlySet<string> = new Set(PROTOCOL_ERROR_CODES);

export function isProtocolErrorCode(value: unknown): value is ProtocolErrorCode {
  return typeof value === 'string' && ERROR_CODE_SET.has(value);
}

const CLIENT_TYPES = new Set<ClientToServerMessage['type']>([
  'hello',
  'roll',
  'move',
  'take_control',
  'ready',
  'setcharacter',
  'claimseat',
  'startmatch',
  'updatesettings',
  'leave',
  'chat',
  'reaction',
  'report',
  'requestsnapshot',
  'ping',
]);

const SERVER_TYPES = new Set<ServerToClientMessage['type']>([
  'welcome',
  'snapshot',
  'settingsupdated',
  'playerjoined',
  'playerleft',
  'matchstarted',
  'turnstarted',
  'rolled',
  'moved',
  'turnended',
  'seatstatechanged',
  'hostchanged',
  'matchended',
  'chat',
  'reaction',
  'error',
  'pong',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Validate basic v2 envelope (`{ v: 2, type }`) for client→server messages; unknown extra fields are ignored (req-proto-001). */
export function parseClientEnvelope(raw: unknown): ClientToServerMessage | null {
  if (!isPlainObject(raw)) return null;
  if (raw.v !== PROTOCOL_VERSION) return null;
  if (typeof raw.type !== 'string' || !CLIENT_TYPES.has(raw.type as ClientToServerMessage['type'])) {
    return null;
  }

  switch (raw.type) {
    case 'hello':
      if (
        !isNonEmptyString(raw.roomCode) ||
        (raw.intent !== 'create' && raw.intent !== 'join') ||
        !isNonEmptyString(raw.clientVersion) ||
        !isNonEmptyString(raw.rulesVersion)
      ) {
        return null;
      }
      break;
    case 'roll':
    case 'take_control':
      if (!isNonEmptyString(raw.cmdId) || !isNonNegativeInt(raw.controllerEpoch)) return null;
      break;
    case 'move':
      if (
        !isNonEmptyString(raw.cmdId) ||
        !isNonEmptyString(raw.rollId) ||
        !isNonNegativeInt(raw.controllerEpoch) ||
        !isNonNegativeInt(raw.pieceId) ||
        (raw.die !== 1 && raw.die !== 2 && raw.die !== 'sum')
      ) {
        return null;
      }
      break;
    case 'chat':
      if (!isNonEmptyString(raw.cmdId) || typeof raw.text !== 'string') return null;
      if (raw.text.trim().length === 0 || raw.text.length > MAX_CHAT_LENGTH) return null;
      break;
    case 'requestsnapshot':
      if (!isNonNegativeInt(raw.fromSeq)) return null;
      break;
    case 'ping':
      if (typeof raw.t !== 'number' || !Number.isFinite(raw.t)) return null;
      break;
    case 'ready':
      if (
        !isNonEmptyString(raw.cmdId) ||
        !isNonEmptyString(raw.characterId) ||
        (raw.ready !== undefined && typeof raw.ready !== 'boolean')
      ) {
        return null;
      }
      break;
    case 'setcharacter':
      if (
        !isNonEmptyString(raw.cmdId) ||
        !isNonNegativeInt(raw.seat) ||
        raw.seat > 3 ||
        !isNonEmptyString(raw.characterId)
      ) {
        return null;
      }
      break;
    case 'claimseat':
      if (!isNonEmptyString(raw.cmdId) || !isNonNegativeInt(raw.seat) || raw.seat > 3) return null;
      break;
    case 'startmatch':
    case 'leave':
      if (!isNonEmptyString(raw.cmdId)) return null;
      break;
    case 'updatesettings':
      if (!isNonEmptyString(raw.cmdId) || !isPlainObject(raw.settings)) return null;
      break;
    case 'reaction':
      if (!isNonEmptyString(raw.cmdId) || !isNonEmptyString(raw.emoji)) return null;
      break;
    case 'report':
      if (!isNonEmptyString(raw.cmdId) || !isNonNegativeInt(raw.seq)) return null;
      break;
    default:
      return null;
  }
  return raw as unknown as ClientToServerMessage;
}

/** Validate basic v2 envelope (`{ v: 2, type }`) for server→client messages; unknown extra fields are ignored (req-proto-001). */
export function parseServerEnvelope(raw: unknown): ServerToClientMessage | null {
  if (!isPlainObject(raw)) return null;
  if (raw.v !== PROTOCOL_VERSION) return null;
  if (typeof raw.type !== 'string' || !SERVER_TYPES.has(raw.type as ServerToClientMessage['type'])) {
    return null;
  }
  if (raw.type === 'error') {
    if (!isProtocolErrorCode(raw.code) || typeof raw.message !== 'string') return null;
  }
  if (raw.type === 'welcome' && (!isNonEmptyString(raw.matchId) || !isNonNegativeInt(raw.seq))) {
    return null;
  }
  return raw as unknown as ServerToClientMessage;
}

/** Strict continuous `seq` check per `docs/30` (req-proto-005): gap or out-of-order MUST trigger `requestsnapshot`. */
export function isNextExpectedSeq(lastReceivedSeq: number, incomingSeq: number): boolean {
  return isNonNegativeInt(lastReceivedSeq) && isNonNegativeInt(incomingSeq) && incomingSeq === lastReceivedSeq + 1;
}

/** Helper to construct a `requestsnapshot` command for resync after a `seq` gap or stale error. */
export function createRequestSnapshotMessage(fromSeq: number): Extract<ClientToServerMessage, { type: 'requestsnapshot' }> {
  return {
    v: PROTOCOL_VERSION,
    type: 'requestsnapshot',
    fromSeq: Math.max(0, Math.floor(fromSeq)),
  };
}
