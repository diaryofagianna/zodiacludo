import React from 'react';
import {
  Camera,
  Check,
  Compass,
  Copy,
  Dices,
  Flag,
  History,
  Lock,
  MessageSquare,
  Pause,
  Send,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CLOCKWISE_SEATS, SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import type { CharacterId } from '../game/characters.ts';
import type { RoomSnapshot } from '../game/protocol.ts';
import {
  completedPieces,
  type GameState,
} from '../game/rules.ts';
import { I18N, formatGameLog, type GameLogEntry, type Lang } from '../i18n.ts';
import type { QualityTier } from '../perf/qualityGovernor.ts';
import {
  ConnectionStatusBadge,
  type ConnectionStatus,
} from './ConnectionStatusBadge.tsx';
import { DieFace } from './DiceTray.tsx';
import { HorsePiece } from './HorsePiece.tsx';
import { SettingsMenu } from './SettingsMenu.tsx';
import { SeatShapeBadge } from './SeatShapeBadge.tsx';

const QUICK_EMOJIS = ['👏', '🔥', '😂', '🍀', '😱', '🐴'] as const;

interface PlayingHudProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  activeGameState: GameState;
  activeSeatCharacters: Record<SeatIndex, CharacterId>;
  logs?: GameLogEntry[];
  isOnline: boolean;
  room: RoomSnapshot | null;
  mySeat: SeatIndex | null;
  canHumanAct: boolean;
  showTwoDice: boolean;
  rollingAnim: boolean;
  selectedHorse: { seat: SeatIndex; horseId: number } | null;
  selectedDieFilter: number | null;
  onSelectDieFilter: React.Dispatch<React.SetStateAction<number | null>>;
  wsReconnecting: boolean;
  connectionStatus?: ConnectionStatus;
  logOpen: boolean;
  onToggleLog: () => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  unreadChat: number;
  chatInput: string;
  onChangeChatInput: (val: string) => void;
  onSendChat: (text: string, isReaction?: boolean) => void;
  onReportChat?: (messageSeq: number) => void;
  onTakeControl?: () => void;
  copiedRoomLink: boolean;
  onCopyRoomLink: () => void;
  muted: boolean;
  onToggleMute: () => void;
  qualityTier?: QualityTier;
  onSelectQuality?: (tier: QualityTier) => void;
  onResetCamera?: () => void;
  cameraLocked?: boolean;
  onToggleCameraLock?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onExportBoard?: () => void;
  onOpenRules: () => void;
  onOpenOnboarding?: () => void;
  onOpenMascotExport?: () => void;
  onOpenAccount?: () => void;
  onOpenPause: () => void;
  onRoll: () => void;
}

const PlayingHud: React.FC<PlayingHudProps> = ({
  lang,
  onChangeLang,
  activeGameState,
  activeSeatCharacters,
  logs = [],
  isOnline,
  room,
  mySeat,
  canHumanAct,
  showTwoDice,
  rollingAnim,
  selectedHorse,
  selectedDieFilter,
  onSelectDieFilter,
  wsReconnecting,
  connectionStatus,
  logOpen,
  onToggleLog,
  chatOpen,
  onToggleChat,
  unreadChat,
  chatInput,
  onChangeChatInput,
  onSendChat,
  onReportChat,
  onTakeControl,
  copiedRoomLink,
  onCopyRoomLink,
  muted,
  onToggleMute,
  qualityTier,
  onSelectQuality,
  onResetCamera,
  cameraLocked = false,
  onToggleCameraLock,
  onZoomIn,
  onZoomOut,
  onExportBoard,
  onOpenRules,
  onOpenOnboarding,
  onOpenMascotExport,
  onOpenAccount,
  onOpenPause,
  onRoll,
}) => {
  const t = I18N[lang];
  const currentTheme = SEAT_THEMES[activeGameState.currentSeat];
  const currentPlayer = activeGameState.players[activeGameState.currentSeat];
  const [nowMs, setNowMs] = React.useState(() => Date.now());
  const turnDeadline = isOnline ? room?.turnDeadline ?? null : null;

  React.useEffect(() => {
    if (!turnDeadline) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [turnDeadline]);

  const remainingSec =
    turnDeadline && activeGameState.phase !== 'ENDED'
      ? Math.max(0, Math.ceil((turnDeadline - nowMs) / 1000))
      : null;

  const mySeatInfo = isOnline && mySeat !== null && room ? room.seats[mySeat] : null;
  const canTakeControl = Boolean(
    mySeatInfo &&
      mySeatInfo.controller === 'bot' &&
      mySeatInfo.humanStatus !== 'forfeited' &&
      onTakeControl
  );

  const roll = activeGameState.roll;
  const diceValues = roll?.dice ?? (activeGameState.lastDice.length > 0 ? activeGameState.lastDice : [1]);
  const usedFlags = roll?.used ?? [];
  const remainingDice = roll
    ? roll.dice.filter((_, idx) => !roll.used[idx])
    : [];
  const hasBonusRoll = activeGameState.bonusRollsUsed > 0;
  const canFilterDie =
    canHumanAct &&
    activeGameState.phase === 'MOVE' &&
    roll !== null &&
    roll.dice.length === 2 &&
    roll.mode === null;

  const latestLog = logs[0] ?? null;
  const liveAnnouncement =
    activeGameState.phase === 'ENDED'
      ? activeGameState.winner !== null
        ? t.victoryWinner(activeGameState.players[activeGameState.winner].name)
        : t.victoryDrawTitle
      : latestLog
        ? `${t.turnLabel(activeGameState.turnCount)}. ${formatGameLog(lang, latestLog)}`
        : `${t.turnLabel(activeGameState.turnCount)}. ${currentPlayer.name}`;

  return (
    <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between safe-hud">
      <div className="sr-only normal-case" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      {/* Top HUD Bar */}
      <header className="flex flex-col gap-1.5 sm:gap-2 [@media(max-height:500px)]:gap-1">
        <div className="flex items-center justify-between gap-2">
          {/* Active Turn Banner */}
          <div
            className="pointer-events-auto flex-1 sm:flex-initial flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-[#FAF0DC] border-2 shadow-lg min-w-0"
            style={{ borderColor: currentTheme.primary }}
          >
            <div
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 border border-[#321E14]/15"
              style={{ backgroundColor: currentTheme.light }}
            >
              <HorsePiece
                seat={activeGameState.currentSeat}
                horseId={0}
                character={
                  currentPlayer.character ?? activeSeatCharacters[activeGameState.currentSeat]
                }
                size={26}
                lang={lang}
              />
            </div>
            <div className="min-w-0 flex-1 sm:flex-initial">
              <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] sm:text-[11px] font-bold tracking-wide text-[#5B4435] min-w-0">
                <SeatShapeBadge seat={activeGameState.currentSeat} size={11} />
                <span className="whitespace-nowrap">
                  {t.turnLabel(activeGameState.turnCount)}
                </span>
                {remainingSec !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-extrabold whitespace-nowrap ${
                      remainingSec <= 5
                        ? 'bg-[#B93B34] text-[#FAF0DC]'
                        : 'bg-[#E8EFCF] text-[#321E14]'
                    }`}
                  >
                    {remainingSec}s
                  </span>
                )}
                {hasBonusRoll && (
                  <span className="px-1.5 py-0.5 rounded bg-[#FAB4B4]/55 text-[#321E14] text-[10px] font-extrabold whitespace-nowrap">
                    {t.bonusRollBadge}
                  </span>
                )}
              </div>
              <div className="font-display text-xs sm:text-base font-extrabold text-[#321E14] truncate max-w-full sm:max-w-[200px] normal-case">
                {currentPlayer.name}
                {isOnline && mySeat === activeGameState.currentSeat ? ` ${t.youTag}` : ''}
              </div>
            </div>

            {isOnline && room && (
              <div className="hidden sm:flex items-center gap-1.5 pl-2.5 ml-1 border-l border-[#321E14]/20 shrink-0">
                {connectionStatus && (
                  <ConnectionStatusBadge lang={lang} status={connectionStatus} compact />
                )}
                <span className="font-mono text-xs font-extrabold text-[#321E14] whitespace-nowrap">
                  {room.roomCode}
                </span>
                <button
                  type="button"
                  onClick={onCopyRoomLink}
                  className="h-8 px-2.5 rounded-lg bg-[#C3DCCA] border border-[#321E14]/30 text-[#321E14] text-xs font-bold inline-flex items-center gap-1 hover:bg-[#B2D3BC] cursor-pointer whitespace-nowrap"
                >
                  {copiedRoomLink ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      {t.copiedShort}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {t.inviteShort}
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Desktop 4-Seat Compact Roster Strip */}
          <div className="hidden lg:flex items-center gap-2 pointer-events-auto">
            {CLOCKWISE_SEATS.map((seat) => {
              const player = activeGameState.players[seat];
              if (player.control === 'off') return null;
              const theme = SEAT_THEMES[seat];
              const isActive = activeGameState.currentSeat === seat;
              const finCount = completedPieces(activeGameState, seat);

              return (
                <div
                  key={seat}
                  className={`px-3 py-1.5 rounded-2xl border-2 flex items-center gap-2 bg-[#FAF0DC] shadow-md transition-transform ${
                    isActive ? 'scale-[1.03]' : 'opacity-85'
                  }`}
                  style={{
                    borderColor: isActive ? theme.primary : '#321E14',
                  }}
                >
                  <HorsePiece
                    seat={seat}
                    horseId={0}
                    character={player.character ?? activeSeatCharacters[seat]}
                    size={24}
                    lang={lang}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs font-bold text-[#321E14] max-w-[110px]">
                      <SeatShapeBadge seat={seat} size={10} />
                      <span className="truncate normal-case">{player.name}</span>
                    </div>
                    <div className="text-[11px] font-semibold text-[#5B4435] flex items-center gap-1 whitespace-nowrap">
                      {isActive ? (
                        <span style={{ color: theme.dark }} className="font-extrabold">
                          {t.playingStatus}
                        </span>
                      ) : (
                        <span>{t.seatNames[seat]}</span>
                      )}
                      <span>·</span>
                      <span className="font-mono tabular-nums font-bold text-[#321E14]">
                        {finCount}/4
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Utility Buttons */}
          <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleLog}
              aria-label={t.matchLogButton}
              title={t.matchLogTitle}
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center shadow-md transition-colors cursor-pointer ${
                logOpen
                  ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                  : 'bg-[#FAF0DC] border-[#321E14]/35 text-[#321E14] hover:bg-[#FAD282]'
              }`}
            >
              <History className="w-4 h-4" />
            </button>
            {onToggleCameraLock && (
              <button
                type="button"
                onClick={onToggleCameraLock}
                aria-pressed={cameraLocked}
                aria-label={cameraLocked ? t.cameraUnlockTitle : t.cameraLockTitle}
                title={cameraLocked ? t.cameraUnlockTitle : t.cameraLockTitle}
                className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center shadow-md transition-colors cursor-pointer ${
                  cameraLocked
                    ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                    : 'bg-[#FAF0DC] border-[#321E14]/35 text-[#321E14] hover:bg-[#FAD282]'
                }`}
              >
                {cameraLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              </button>
            )}
            {onResetCamera && (
              <button
                type="button"
                onClick={onResetCamera}
                aria-label={t.resetCameraTitle}
                title={t.resetCameraTitle}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/35 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] transition-colors cursor-pointer"
              >
                <Compass className="w-4 h-4" />
              </button>
            )}
            <SettingsMenu
              lang={lang}
              onChangeLang={onChangeLang}
              muted={muted}
              onToggleMute={onToggleMute}
              qualityTier={qualityTier}
              onSelectQuality={onSelectQuality}
              onOpenRules={onOpenRules}
              onOpenOnboarding={onOpenOnboarding}
              onOpenMascotExport={onOpenMascotExport}
              onOpenAccount={onOpenAccount}
              buttonClassName="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center shadow-md transition-colors cursor-pointer shrink-0"
            />
            <button
              type="button"
              onClick={onOpenPause}
              aria-label={t.pauseTitle}
              title={t.pauseTitle}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/35 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] transition-colors cursor-pointer"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Compact 4-Seat Strip */}
        <div className="grid grid-cols-4 lg:hidden gap-1 pointer-events-auto">
          {CLOCKWISE_SEATS.map((seat) => {
            const player = activeGameState.players[seat];
            const theme = SEAT_THEMES[seat];
            if (player.control === 'off') {
              return (
                <div
                  key={seat}
                  className="px-1.5 py-1 [@media(max-height:500px)]:py-0.5 rounded-xl border border-[#321E14]/25 bg-[#FAF0DC]/70 text-[10px] font-semibold text-[#5B4435] text-center truncate opacity-60"
                >
                  {t.closedSeat}
                </div>
              );
            }
            const isActive = activeGameState.currentSeat === seat;
            const finCount = completedPieces(activeGameState, seat);

            return (
              <div
                key={seat}
                className={`px-1.5 py-1 [@media(max-height:500px)]:py-0.5 rounded-xl border-2 bg-[#FAF0DC] flex items-center justify-center gap-1 shadow-sm min-w-0 ${
                  isActive ? 'ring-1 ring-[#321E14]/20' : 'opacity-80'
                }`}
                style={{
                  borderColor: isActive ? theme.primary : '#321E14',
                }}
              >
                <SeatShapeBadge seat={seat} size={10} />
                <span className="text-[10px] font-bold text-[#321E14] whitespace-nowrap truncate">
                  {t.seatShortNames[seat]}
                </span>
                <span className="font-mono text-[10px] font-extrabold text-[#5B4435] tabular-nums shrink-0">
                  {finCount}/4
                </span>
              </div>
            );
          })}
        </div>

        {isOnline && room && (
          <div className="flex sm:hidden justify-between items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={onCopyRoomLink}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FAF0DC] border border-[#321E14]/35 text-[11px] font-mono font-extrabold text-[#321E14] cursor-pointer whitespace-nowrap shadow-sm"
            >
              {copiedRoomLink ? t.copiedInvite : t.roomInviteMobile(room.roomCode)}
            </button>
            {connectionStatus && (
              <ConnectionStatusBadge lang={lang} status={connectionStatus} compact />
            )}
          </div>
        )}

        {(wsReconnecting || connectionStatus === 'disconnected') && (
          <div className="pointer-events-auto self-center px-3.5 py-1.5 rounded-full bg-[#FAB4B4] border border-[#321E14] text-xs font-bold text-[#321E14] shadow-md">
            {connectionStatus === 'disconnected' ? t.connDisconnected : t.reconnectingBanner}
          </div>
        )}

        {/* Accessible Zoom & Export Controls */}
        {(onZoomIn || onZoomOut || onExportBoard) && (
          <div className="hidden sm:flex pointer-events-auto self-end flex-col gap-1 mt-1">
            {onZoomIn && (
              <button
                type="button"
                onClick={onZoomIn}
                aria-label={t.zoomInTitle}
                title={t.zoomInTitle}
                className="w-10 h-10 rounded-xl bg-[#FAF0DC]/95 border border-[#321E14]/35 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            )}
            {onZoomOut && (
              <button
                type="button"
                onClick={onZoomOut}
                aria-label={t.zoomOutTitle}
                title={t.zoomOutTitle}
                className="w-10 h-10 rounded-xl bg-[#FAF0DC]/95 border border-[#321E14]/35 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
            )}
            {onExportBoard && (
              <button
                type="button"
                onClick={onExportBoard}
                aria-label={t.exportBoardTitle}
                title={t.exportBoardTitle}
                className="w-10 h-10 rounded-xl bg-[#FAF0DC]/95 border border-[#321E14]/35 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </header>

      {/* Bottom Interactive Action Bar + Optional Popover Drawers */}
      <div className="flex flex-col items-center gap-2 pb-0.5">
        {logOpen && (
          <div className="pointer-events-auto w-full max-w-[min(28rem,calc(100vw-1rem))] bg-[#FAF0DC]/96 border-2 border-[#321E14] rounded-2xl p-3 shadow-xl space-y-1.5">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#321E14]/15">
              <span className="font-display text-xs font-extrabold tracking-wide text-[#321E14]">
                {t.matchLogTitle}
              </span>
              <button
                type="button"
                onClick={onOpenRules}
                className="sm:hidden min-h-[36px] px-2 py-1 text-xs font-bold text-[#C43C34] cursor-pointer"
              >
                {t.rulesButton}
              </button>
            </div>
            <div className="max-h-[min(9rem,24dvh)] overflow-y-auto custom-scrollbar space-y-1.5 text-xs text-[#321E14] pr-1.5">
              {logs.length === 0 ? (
                <div className="text-[#5B4435] text-[11px]">{t.replayEventStart}</div>
              ) : (
                logs.slice(0, 12).map((entry) => (
                  <div key={entry.id} className="flex items-start gap-2">
                    <SeatShapeBadge seat={entry.seat} size={11} className="mt-0.5" />
                    <span className="leading-snug">{formatGameLog(lang, entry)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {isOnline && room && chatOpen && (
          <div className="pointer-events-auto w-full max-w-[min(28rem,calc(100vw-1rem))] max-h-[min(17rem,48dvh)] overflow-y-auto custom-scrollbar bg-[#FAF0DC] border-2 border-[#321E14] rounded-2xl p-3 shadow-xl space-y-2">
            <div className="flex items-center gap-1.5" role="group" aria-label={t.emojiReactionsLabel}>
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSendChat(emoji, true)}
                  className="flex-1 h-9 rounded-xl bg-[#FFF9ED] border border-[#321E14]/25 text-base hover:bg-[#FAD282] cursor-pointer transition-colors"
                >
                  {emoji}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {t.quickReactions.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  onClick={() => onSendChat(phrase, true)}
                  className="px-2.5 py-1.5 rounded-xl bg-[#FAD282] text-xs font-bold text-[#321E14] hover:bg-[#F5C569] cursor-pointer whitespace-nowrap"
                >
                  {phrase}
                </button>
              ))}
            </div>
            {room.chat.length > 0 && (
              <div className="max-h-[min(6rem,20dvh)] overflow-y-auto custom-scrollbar space-y-1 text-xs text-[#321E14] pr-1.5">
                {room.chat.slice(-6).map((msg) => (
                  <div key={msg.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0 break-words normal-case">
                      <strong className="normal-case">{msg.sender}:</strong> {msg.text}
                    </div>
                    {onReportChat && msg.seat !== null && msg.seat !== mySeat && msg.seq !== undefined && (
                      <button
                        type="button"
                        onClick={() => onReportChat(msg.seq as number)}
                        aria-label={t.chatReportAria}
                        title={t.chatReportAria}
                        className="shrink-0 p-1 rounded text-[#5B4435] hover:text-[#A93229] hover:bg-[#FAB4B4]/35 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSendChat(chatInput);
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                value={chatInput}
                maxLength={120}
                onChange={(e) => onChangeChatInput(e.target.value)}
                placeholder={t.chatPlaceholder}
                aria-label={t.chatPlaceholder}
                className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[#321E14]/35 bg-[#FFF9ED] text-base sm:text-xs font-medium text-[#321E14] focus:outline-none focus:border-[#321E14]"
              />
              <button
                type="submit"
                aria-label={t.chatSendAria}
                className="w-11 h-11 rounded-xl bg-[#321E14] text-[#FAF0DC] flex items-center justify-center hover:bg-[#462B1D] cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        <div className="flex items-center justify-center gap-1.5 sm:gap-2 max-w-full">
          <div className="pointer-events-auto inline-flex items-center gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-2xl bg-[#FAF0DC]/95 border-2 border-[#321E14]/45 text-xs sm:text-sm font-bold text-[#321E14] shadow-lg min-w-0 max-w-full">
            <div className="flex items-center gap-1.5 shrink-0">
              {(showTwoDice ? diceValues.slice(0, 2) : diceValues.slice(0, 1)).map((val, idx) => {
                const isUsed = activeGameState.phase === 'MOVE' && usedFlags[idx] === true;
                const clickable = canFilterDie && !isUsed;
                const isActive = clickable && selectedDieFilter === idx;

                return (
                  <DieFace
                    key={idx}
                    compact
                    value={val}
                    rolling={rollingAnim}
                    used={isUsed}
                    active={isActive}
                    onClick={
                      clickable
                        ? () => onSelectDieFilter((prev) => (prev === idx ? null : idx))
                        : canHumanAct && activeGameState.phase === 'ROLL'
                          ? onRoll
                          : undefined
                    }
                    label={
                      clickable
                        ? t.dieFilterTitle(val)
                        : canHumanAct && activeGameState.phase === 'ROLL'
                          ? t.rollDiceBtn
                          : undefined
                    }
                  />
                );
              })}
            </div>

            {canTakeControl && onTakeControl ? (
              <button
                type="button"
                onClick={onTakeControl}
                className="h-10 px-3.5 rounded-xl bg-[#228BE6] border border-[#321E14] text-[#FAF0DC] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
              >
                {t.takeControlBtn}
              </button>
            ) : canHumanAct && activeGameState.phase === 'ROLL' ? (
              <button
                type="button"
                onClick={onRoll}
                disabled={rollingAnim}
                className="h-10 px-3.5 rounded-xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Dices className="w-4 h-4 shrink-0" />
                {t.rollDiceBtn}
              </button>
            ) : (
              <span className="truncate flex-1 min-w-0 sm:flex-initial normal-case">
                {canHumanAct && activeGameState.phase === 'MOVE'
                  ? selectedHorse
                    ? t.promptChooseCell
                    : t.promptPickHorse(remainingDice.join(' & '))
                  : currentPlayer.control === 'bot'
                    ? t.promptBotThinking(currentPlayer.name)
                    : t.promptWaitingPlayer(currentPlayer.name)}
              </span>
            )}
          </div>

          {isOnline && room && (
            <button
              type="button"
              onClick={onToggleChat}
              className={`pointer-events-auto relative h-11 px-3.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer whitespace-nowrap ${
                chatOpen
                  ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                  : 'bg-[#FAF0DC] border-[#321E14]/45 text-[#321E14] hover:bg-[#FAD282]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span className="hidden sm:inline">{t.chatButton}</span>
              {unreadChat > 0 && !chatOpen && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#C43C34] text-[#FAF0DC] text-[10px] font-extrabold font-mono flex items-center justify-center">
                  {unreadChat > 9 ? '9+' : unreadChat}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default PlayingHud;
