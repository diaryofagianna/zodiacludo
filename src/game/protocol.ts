import type { SeatIndex } from './boardGeometry.ts';
import type { CharacterId } from './characters.ts';
import type { BotDifficulty, DiceMode, GameState, MoveOption, SeatControl } from './rules.ts';

export type TurnTimerSeconds = 20 | 30 | 60;
export type StartingSeatMode = 'random' | SeatIndex;
export type SeatType = 'human' | 'native-bot';
export type SeatController = 'human' | 'bot';
export type HumanStatus = 'connected' | 'disconnected' | 'forfeited';
export type BotReason = 'configured' | 'timeout' | 'disconnect' | 'forfeited';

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
}

export interface ChatMessage {
  id: string;
  seat: SeatIndex | null;
  sender: string;
  text: string;
  timestamp: number;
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

export type ClientToServerMessage =
  | {
      type: 'room:create';
      playerName: string;
      diceMode: DiceMode;
      clientId: string;
      seatCharacters?: Record<SeatIndex, CharacterId>;
      requestId?: string;
    }
  | { type: 'room:join'; roomCode: string; playerName: string; clientId: string; resumeToken?: string }
  | { type: 'auth:ticket'; ticket: string }
  | { type: 'room:leave' }
  | { type: 'room:delete' }
  | { type: 'room:set_ready'; ready: boolean }
  | { type: 'room:claim_seat'; targetSeat: SeatIndex }
  | { type: 'room:configure_seat'; seat: SeatIndex; control: SeatControl }
  | { type: 'room:set_seat_character'; seat: SeatIndex; character: CharacterId }
  | { type: 'room:set_dice_mode'; diceMode: DiceMode }
  | {
      type: 'room:set_settings';
      turnTimerSeconds?: TurnTimerSeconds;
      startingSeatMode?: StartingSeatMode;
      seatBotDifficulty?: Partial<Record<SeatIndex, BotDifficulty>>;
    }
  | { type: 'room:start' }
  | { type: 'game:roll'; controllerEpoch?: number }
  | { type: 'game:move'; move: MoveOption; controllerEpoch?: number }
  | { type: 'game:take_control'; controllerEpoch?: number }
  | { type: 'game:restart'; backToLobby?: boolean }
  | { type: 'chat:send'; text: string; isReaction?: boolean }
  | { type: 'chat:report'; messageId: string; reason?: string };

export type ServerToClientMessage =
  | { type: 'room:joined'; roomCode: string; clientId: string; mySeat: SeatIndex | null; resumeToken?: string; room: RoomSnapshot }
  | { type: 'room:state'; room: RoomSnapshot; event?: 'rolled' | 'moved' | 'kicked' | 'won' | 'chat' }
  | { type: 'room:error'; message: string; code?: number }
  | { type: 'room:closed'; message: string }
  | { type: 'room:resume_token'; roomCode: string; clientId: string; resumeToken: string }
  | { type: 'chat:reported'; messageId: string };
