import React, { Suspense, lazy } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { SeatIndex } from '../game/boardGeometry.ts';
import type { CharacterId } from '../game/characters.ts';
import type { PlayerProfile } from '../game/playerProfile.ts';
import type { BotDifficulty, DiceMode, PlayerConfig, SeatControl } from '../game/rules.ts';
import type { RoomSnapshot, StartingSeatMode, TurnTimerSeconds } from '../game/protocol.ts';
import { I18N, type Lang } from '../i18n.ts';
import type { QualityTier } from '../perf/qualityGovernor.ts';
import { SettingsMenu } from './SettingsMenu.tsx';
import type { ConnectionStatus } from './ConnectionStatusBadge.tsx';
import type { RecordsTab } from './RecordsModal.tsx';
import { extractRoomCode, type PreGameScreen } from './screens/roomCode.ts';

export { extractRoomCode, type PreGameScreen };

const LazyHomeScreen = lazy(() => import('./screens/HomeScreen.tsx'));
const LazyModeScreen = lazy(() => import('./screens/ModeScreen.tsx'));
const LazyLocalSetupScreen = lazy(() => import('./screens/LocalSetupScreen.tsx'));
const LazyOnlineEntryScreen = lazy(() => import('./screens/OnlineEntryScreen.tsx'));
const LazyLobbyScreen = lazy(() => import('./screens/LobbyScreen.tsx'));

interface ScreenOverlaysProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  preGameScreen: PreGameScreen;
  onNavigate: (s: PreGameScreen) => void;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onChangeSeatCharacter: (seat: SeatIndex, character: CharacterId) => void;
  localPlayers: Record<SeatIndex, PlayerConfig>;
  onUpdateLocalPlayer: (seat: SeatIndex, patch: Partial<PlayerConfig>) => void;
  localDiceMode: DiceMode;
  onChangeLocalDiceMode: (mode: DiceMode) => void;
  turnHandoffEnabled?: boolean;
  onChangeTurnHandoffEnabled?: (enabled: boolean) => void;
  botDifficulty: BotDifficulty;
  onChangeBotDifficulty: (diff: BotDifficulty) => void;
  playerProfile: PlayerProfile;
  onStartQuickPlay: () => void;
  onStartVsAi: () => void;
  onStartLocalCustom: () => void;
  onOpenRules: () => void;
  onOpenOnboarding?: () => void;
  onOpenRecords: (tab?: RecordsTab) => void;
  onOpenMascotExport?: () => void;
  onOpenAccount?: () => void;
  muted: boolean;
  onToggleMute: () => void;
  qualityTier?: QualityTier;
  onSelectQuality?: (tier: QualityTier) => void;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  joinCodeInput: string;
  onChangeJoinCodeInput: (code: string) => void;
  room: RoomSnapshot | null;
  myClientId: string;
  mySeat: SeatIndex | null;
  onlineError: string | null;
  wsConnecting: boolean;
  serverWaking?: boolean;
  connectionStatus?: ConnectionStatus;
  onlineEnabled: boolean;
  apiBaseUrl?: string;
  resumableRoomCode?: string | null;
  onResumeSavedRoom?: (code: string) => void;
  onClearResumableRoom?: (code: string) => void;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onLeaveRoom: () => void;
  onClaimSeat: (seat: SeatIndex) => void;
  onConfigureRoomSeat: (seat: SeatIndex, control: SeatControl) => void;
  onSetRoomSeatCharacter: (seat: SeatIndex, character: CharacterId) => void;
  onSetRoomDiceMode: (mode: DiceMode) => void;
  onSetRoomSettings?: (settings: {
    turnTimerSeconds?: TurnTimerSeconds;
    startingSeatMode?: StartingSeatMode;
    seatBotDifficulty?: Partial<Record<SeatIndex, BotDifficulty>>;
  }) => void;
  onSetRoomReady?: (ready: boolean) => void;
  onDeleteRoom?: () => void;
  onStartOnline: () => void;
}

export const ScreenOverlays: React.FC<ScreenOverlaysProps> = ({
  lang,
  onChangeLang,
  preGameScreen,
  onNavigate,
  seatCharacters,
  onChangeSeatCharacter,
  localPlayers,
  onUpdateLocalPlayer,
  localDiceMode,
  onChangeLocalDiceMode,
  turnHandoffEnabled = false,
  onChangeTurnHandoffEnabled,
  botDifficulty,
  onChangeBotDifficulty,
  playerProfile,
  onStartQuickPlay,
  onStartVsAi,
  onStartLocalCustom,
  onOpenRules,
  onOpenOnboarding,
  onOpenRecords,
  onOpenMascotExport,
  onOpenAccount,
  muted,
  onToggleMute,
  qualityTier,
  onSelectQuality,
  playerName,
  onChangePlayerName,
  joinCodeInput,
  onChangeJoinCodeInput,
  room,
  myClientId,
  mySeat,
  onlineError,
  wsConnecting,
  serverWaking = false,
  connectionStatus,
  onlineEnabled,
  apiBaseUrl = '',
  resumableRoomCode = null,
  onResumeSavedRoom,
  onClearResumableRoom,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onClaimSeat,
  onConfigureRoomSeat,
  onSetRoomSeatCharacter,
  onSetRoomDiceMode,
  onSetRoomSettings,
  onSetRoomReady,
  onDeleteRoom,
  onStartOnline,
}) => {
  const t = I18N[lang];

  if (preGameScreen === 'HOME') {
    return (
      <Suspense fallback={null}>
        <LazyHomeScreen
          lang={lang}
          onChangeLang={onChangeLang}
          onNavigate={onNavigate}
          seatCharacters={seatCharacters}
          onChangeSeatCharacter={onChangeSeatCharacter}
          playerProfile={playerProfile}
          onOpenRules={onOpenRules}
          onOpenOnboarding={onOpenOnboarding}
          onOpenRecords={onOpenRecords}
          onOpenMascotExport={onOpenMascotExport}
          onOpenAccount={onOpenAccount}
          muted={muted}
          onToggleMute={onToggleMute}
          qualityTier={qualityTier}
          onSelectQuality={onSelectQuality}
          onlineEnabled={onlineEnabled}
          wsConnecting={wsConnecting}
          serverWaking={serverWaking}
        />
      </Suspense>
    );
  }

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center safe-frame bg-[#321E14]/45 pointer-events-auto">
      <div className="w-full max-w-3xl max-h-full flex flex-col overflow-hidden bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14]">
        <div className="relative z-20 flex items-center justify-between gap-2 sm:gap-3 px-3.5 sm:px-7 pt-3.5 sm:pt-5 pb-3 sm:pb-4 border-b border-[#321E14]/20 shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (preGameScreen === 'LOBBY' && room) {
                  onLeaveRoom();
                } else if (
                  preGameScreen === 'LOCAL_SETUP' ||
                  preGameScreen === 'ONLINE_ENTRY'
                ) {
                  onNavigate('MODE');
                } else {
                  onNavigate('HOME');
                }
              }}
              aria-label={t.backLabel}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#E8EFCF] border border-[#321E14]/35 text-[#321E14] flex items-center justify-center hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h2 className="font-display text-sm sm:text-xl font-extrabold text-[#321E14] leading-snug line-clamp-2 sm:truncate">
              {preGameScreen === 'MODE' && t.modeTitle}
              {preGameScreen === 'LOCAL_SETUP' && t.localSetupTitle}
              {preGameScreen === 'ONLINE_ENTRY' && t.onlineEntryTitle}
              {preGameScreen === 'LOBBY' && t.lobbyTitle}
            </h2>
          </div>

          <SettingsMenu
            lang={lang}
            onChangeLang={onChangeLang}
            muted={muted}
            onToggleMute={onToggleMute}
            qualityTier={qualityTier}
            onSelectQuality={onSelectQuality}
            onOpenRecords={onOpenRecords}
            onOpenRules={onOpenRules}
            onOpenOnboarding={onOpenOnboarding}
            onOpenMascotExport={onOpenMascotExport}
            onOpenAccount={onOpenAccount}
            recordsTab="LEADERBOARD"
            buttonClassName="w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0"
          />
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-7 pb-4 sm:pb-6">
          <Suspense fallback={null}>
            {preGameScreen === 'MODE' && (
              <LazyModeScreen
                lang={lang}
                onNavigate={onNavigate}
                localDiceMode={localDiceMode}
                onChangeLocalDiceMode={onChangeLocalDiceMode}
                botDifficulty={botDifficulty}
                onChangeBotDifficulty={onChangeBotDifficulty}
                playerProfile={playerProfile}
                onStartQuickPlay={onStartQuickPlay}
                onStartVsAi={onStartVsAi}
                onlineEnabled={onlineEnabled}
              />
            )}

            {preGameScreen === 'LOCAL_SETUP' && (
              <LazyLocalSetupScreen
                lang={lang}
                seatCharacters={seatCharacters}
                onChangeSeatCharacter={onChangeSeatCharacter}
                localPlayers={localPlayers}
                onUpdateLocalPlayer={onUpdateLocalPlayer}
                localDiceMode={localDiceMode}
                onChangeLocalDiceMode={onChangeLocalDiceMode}
                turnHandoffEnabled={turnHandoffEnabled}
                onChangeTurnHandoffEnabled={onChangeTurnHandoffEnabled}
                onStartLocalCustom={onStartLocalCustom}
              />
            )}

            {preGameScreen === 'ONLINE_ENTRY' && onlineEnabled && (
              <LazyOnlineEntryScreen
                lang={lang}
                playerName={playerName}
                onChangePlayerName={onChangePlayerName}
                joinCodeInput={joinCodeInput}
                onChangeJoinCodeInput={onChangeJoinCodeInput}
                localDiceMode={localDiceMode}
                onChangeLocalDiceMode={onChangeLocalDiceMode}
                onlineError={onlineError}
                wsConnecting={wsConnecting}
                serverWaking={serverWaking}
                apiBaseUrl={apiBaseUrl}
                resumableRoomCode={resumableRoomCode}
                onResumeSavedRoom={onResumeSavedRoom}
                onClearResumableRoom={onClearResumableRoom}
                onCreateRoom={onCreateRoom}
                onJoinRoom={onJoinRoom}
              />
            )}

            {preGameScreen === 'LOBBY' && room && (
              <LazyLobbyScreen
                lang={lang}
                room={room}
                myClientId={myClientId}
                mySeat={mySeat}
                seatCharacters={seatCharacters}
                onlineError={onlineError}
                connectionStatus={connectionStatus}
                onClaimSeat={onClaimSeat}
                onConfigureRoomSeat={onConfigureRoomSeat}
                onSetRoomSeatCharacter={onSetRoomSeatCharacter}
                onSetRoomDiceMode={onSetRoomDiceMode}
                onSetRoomSettings={onSetRoomSettings}
                onSetRoomReady={onSetRoomReady}
                onDeleteRoom={onDeleteRoom}
                onStartOnline={onStartOnline}
              />
            )}
          </Suspense>
        </div>

        <p className="px-4 sm:px-7 py-3 border-t border-[#321E14]/15 text-center text-[11px] font-medium text-[#5B4435] shrink-0">
          © 2026 diaryofagianna. All rights reserved.
        </p>
      </div>
    </div>
  );
};
