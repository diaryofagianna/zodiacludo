import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Film,
  Home,
  Play,
  RotateCcw,
  Share2,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SEAT_THEMES, type SeatIndex } from '../game/boardGeometry.ts';
import { DEFAULT_SEAT_CHARACTERS } from '../game/characters.ts';
import {
  getStandings,
  type GameState,
  type StandingRow,
} from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { HorsePiece } from './HorsePiece.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { SeatShapeBadge } from './SeatShapeBadge.tsx';

interface PauseModalProps {
  open: boolean;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  isOnline: boolean;
  isHost: boolean;
  onResume: () => void;
  onRestart: () => void;
  onBackToLobby?: () => void;
  onExportBoard?: () => void;
  onQuitToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  open,
  lang,
  onChangeLang,
  isOnline,
  isHost,
  onResume,
  onRestart,
  onBackToLobby,
  onExportBoard,
  onQuitToTitle,
}) => {
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [exported, setExported] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);
  if (!open) return null;
  const t = I18N[lang];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/55 pointer-events-auto"
    >
      <div className="w-full max-w-sm max-h-full overflow-y-auto custom-scrollbar bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl p-5 sm:p-6 text-center text-[#321E14]">
        <h2 id="pause-title" className="font-display text-2xl font-extrabold text-[#321E14]">
          {t.pauseModalTitle}
        </h2>
        <p className="mt-1.5 text-sm text-[#5B4435]">
          {isOnline ? t.pauseOnlineNote : t.pauseLocalNote}
        </p>

        <div className="mt-4 flex justify-center">
          <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full h-12 px-4 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            {t.resumeGame}
          </button>

          {/* An online room has no restart transition (docs/31), so the host does not get
              the button either — quitting is the only way out and it forfeits the seat. */}
          {!isOnline && (
            <button
              type="button"
              onClick={onRestart}
              className="w-full h-12 px-4 rounded-2xl bg-[#FAD282] border border-[#321E14]/40 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#F5C569] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              {t.restartGame}
            </button>
          )}

          {isOnline && isHost && onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="w-full h-12 px-4 rounded-2xl bg-[#C3DCCA] border border-[#321E14]/40 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#B2D3BC] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4" />
              {t.backToLobby}
            </button>
          )}

          {onExportBoard && (
            <button
              type="button"
              onClick={() => {
                onExportBoard();
                setExported(true);
                window.setTimeout(() => setExported(false), 1800);
              }}
              className="w-full h-12 px-4 rounded-2xl bg-[#E8EFCF] border border-[#321E14]/40 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#FAD282] transition-colors cursor-pointer whitespace-nowrap"
            >
              {exported ? <Check className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {exported ? t.exportBoardSaved : t.exportBoardTitle}
            </button>
          )}

          {isOnline && confirmQuit ? (
            <div className="p-3 rounded-2xl bg-[#FAB4B4]/45 border border-[#F15F57] text-left space-y-2.5">
              <div className="text-xs font-extrabold text-[#321E14]">{t.quitOnlineConfirmTitle}</div>
              <p className="text-[11px] text-[#5B4435] leading-snug">{t.quitOnlineConfirmDesc}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmQuit(false)}
                  className="flex-1 h-10 px-3 rounded-xl bg-[#FAF0DC] border border-[#321E14]/35 text-xs font-bold text-[#321E14] cursor-pointer"
                >
                  {t.cancelBtn}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmQuit(false);
                    onQuitToTitle();
                  }}
                  className="flex-1 h-10 px-3 rounded-xl bg-[#C43C34] border border-[#321E14] text-xs font-extrabold text-[#FAF0DC] cursor-pointer"
                >
                  {t.quitOnlineConfirmBtn}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (isOnline) {
                  setConfirmQuit(true);
                } else {
                  onQuitToTitle();
                }
              }}
              className="w-full h-12 px-4 rounded-2xl border border-[#321E14]/40 text-[#321E14] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#E8EFCF] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Home className="w-4 h-4" />
              {t.backToHome}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface VictoryModalProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  gameState: GameState;
  /**
   * Rank/points/forfeit state as announced by the room object. Online matches must render
   * these rows instead of a local recompute, because the server is authoritative (docs/31).
   */
  serverStandings?: StandingRow[] | null;
  /** Local-session tally only; an online match has no client-side kick counter to show. */
  kicksBySeat?: Partial<Record<SeatIndex, number>> | null;
  isOnline: boolean;
  isHost: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onPlayAgain: () => void;
  onBackToLobby?: () => void;
  onQuitToTitle: () => void;
  canReplay?: boolean;
  onOpenReplay?: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  lang,
  onChangeLang,
  gameState,
  serverStandings = null,
  kicksBySeat = null,
  isOnline,
  isHost,
  muted,
  onToggleMute,
  onPlayAgain,
  onBackToLobby,
  onQuitToTitle,
  canReplay = false,
  onOpenReplay,
}) => {
  const [shared, setShared] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(gameState.phase === 'ENDED', containerRef);

  if (gameState.phase !== 'ENDED') return null;
  const t = I18N[lang];
  const winnerSeat: SeatIndex | null = gameState.winner;

  const standings = (serverStandings ?? getStandings(gameState)).map((entry) => ({
    ...entry,
    name: gameState.players[entry.seat]?.name ?? t.seatNames[entry.seat],
  }));
  const rankedRows = standings.filter((row) => !row.isExcluded);
  const excludedRows = standings.filter((row) => row.isExcluded);
  const botWon = winnerSeat !== null && gameState.players[winnerSeat]?.control === 'bot';

  const displaySeat: SeatIndex =
    winnerSeat ?? rankedRows[0]?.seat ?? excludedRows[0]?.seat ?? 0;
  const winnerTheme = SEAT_THEMES[displaySeat];
  const winnerColorName = t.seatNames[displaySeat];
  const winnerName =
    winnerSeat !== null ? gameState.players[winnerSeat].name : t.victoryDrawTitle;
  const kicks = kicksBySeat ? (kicksBySeat[displaySeat] ?? 0) : null;
  const kickerText =
    gameState.endReason === 'turn_cap' ? t.victoryTurnLimitKicker : t.victoryKicker;

  const handleShare = () => {
    const summary = t.shareSummary(winnerName, winnerColorName, gameState.turnCount, kicks);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      navigator
        .share({
          title: t.brandTitle,
          text: summary,
          url: window.location.origin + window.location.pathname,
        })
        .catch(() => {});
    }
    navigator.clipboard?.writeText(summary).catch(() => {});
    setShared(true);
    window.setTimeout(() => setShared(false), 2000);
  };

  const resultAnnouncement =
    winnerSeat !== null ? t.victoryWinner(winnerName) : t.victoryDrawTitle;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-40 flex flex-col items-center justify-between safe-frame pointer-events-none"
    >
      <div className="sr-only normal-case" role="status" aria-live="polite" aria-atomic="true">
        {resultAnnouncement}
      </div>
      <div className="relative w-full flex items-start justify-center mt-0.5 sm:mt-2 select-none">
        <div className="text-center px-14 sm:px-44 md:px-48 min-w-0">
          <div
            className="font-display text-2xl sm:text-4xl md:text-5xl lg:text-6xl font-black tracking-tight text-[#C3DCCA] truncate"
            style={{ textShadow: '0 4px 20px rgba(8, 14, 36, 0.9)' }}
          >
            {t.brandTitle}
          </div>
          <div className="mt-0.5 sm:mt-1 inline-flex items-center gap-1.5 text-[11px] sm:text-sm font-bold tracking-widest text-[#FAD282] [@media(max-height:500px)]:hidden">
            <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>{kickerText}</span>
          </div>
        </div>
        <div className="pointer-events-auto absolute right-0 top-0 flex items-center gap-1.5">
          <div className="hidden sm:block">
            <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
          </div>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? t.muteOn : t.muteOff}
            title={muted ? `${t.muteOn} (M)` : `${t.muteOff} (M)`}
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/45 text-[#321E14] flex items-center justify-center shadow-lg hover:bg-[#FAD282] transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="pointer-events-auto w-full max-w-xl max-h-[min(62dvh,460px)] [@media(max-height:500px)]:max-h-[68dvh] overflow-y-auto custom-scrollbar bg-[#FAF0DC]/96 border-2 border-[#321E14] rounded-3xl shadow-2xl p-4 sm:p-6 text-[#321E14]">
        <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
          <div
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0 border-2 border-[#321E14]"
            style={{ backgroundColor: winnerTheme.light }}
          >
            <HorsePiece
              seat={displaySeat}
              horseId={0}
              character={gameState.players[displaySeat].character ?? DEFAULT_SEAT_CHARACTERS[displaySeat]}
              size={44}
              justMoved
              lang={lang}
            />
          </div>

          <div className="flex-1 text-center sm:text-left min-w-0">
            <h2
              id="victory-title"
              className="font-display text-xl sm:text-2xl font-extrabold text-[#321E14] truncate normal-case"
            >
              {winnerSeat !== null ? t.victoryWinner(winnerName) : t.victoryDrawTitle}
            </h2>
            <div className="mt-1 text-xs sm:text-sm text-[#5B4435] flex flex-wrap justify-center sm:justify-start items-center gap-2 font-semibold">
              <span className="inline-flex items-center gap-1">
                <SeatShapeBadge seat={displaySeat} size={12} />
                {winnerColorName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {t.victoryStatsTurns(gameState.turnCount)}
              </span>
              {kicks !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {t.victoryStatsKicks(kicks)}
                  </span>
                </>
              )}
            </div>
            {botWon && (
              <p className="mt-1 text-xs font-semibold text-[#5B4435]">
                {t.victoryBotExcludedNote}
              </p>
            )}
            {isOnline && (
              <p className="mt-1 text-xs font-semibold text-[#5B4435]">
                {t.victoryFinishedRoomNote}
              </p>
            )}
          </div>
        </div>

        {rankedRows.length > 0 && (
          <div className="mt-3.5">
            {excludedRows.length > 0 && (
              <div className="mb-1.5 text-[11px] font-bold tracking-wide text-[#5B4435]">
                {t.playerStandingsTitle}
              </div>
            )}
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label={t.playerStandingsTitle}>
              {rankedRows.map((row) => (
                <li
                  key={row.seat}
                  data-seat={row.seat}
                  data-rank={row.rank ?? undefined}
                  data-tied={row.isTied ? 'true' : undefined}
                  className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                    row.seat === winnerSeat
                      ? 'bg-[#FAD282]/35 border-[#321E14]/55'
                      : 'bg-[#FFF9ED] border-[#321E14]/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-bold text-[#C9423B]">
                      <SeatShapeBadge seat={row.seat} size={10} />
                      <span>
                        {row.isTied && row.rank !== null
                          ? t.rankTiedLabel(row.rank)
                          : t.rankLabel(row.rank!)}
                      </span>
                      {row.isForfeited && (
                        <span className="font-semibold text-[#5B4435]">
                          · {t.groupForfeitedTag}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold truncate text-[#321E14] normal-case">{row.name}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs font-extrabold tabular-nums text-[#321E14]">
                      {row.completedPieces}/4
                    </div>
                    {gameState.endReason !== 'finished' && (
                      <div className="font-mono text-[10px] font-semibold tabular-nums text-[#5B4435]">
                        {row.progressPoints}pt
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {excludedRows.length > 0 && (
          <div
            className={`${
              rankedRows.length > 0 ? 'mt-3 pt-2.5 border-t border-[#321E14]/15' : 'mt-3.5'
            }`}
          >
            <div className="mb-1.5 text-[11px] font-bold tracking-wide text-[#5B4435]">
              {t.excludedBotsTitle}
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label={t.excludedBotsTitle}>
              {excludedRows.map((row) => {
                const isBotWinner = row.seat === winnerSeat;
                return (
                  <li
                    key={row.seat}
                    data-seat={row.seat}
                    data-rank="excluded"
                    className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                      isBotWinner
                        ? 'bg-[#FAD282]/30 border-[#321E14]/45'
                        : 'bg-[#EFE3CA]/70 border-[#321E14]/18'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-bold text-[#5B4435]">
                        <SeatShapeBadge seat={row.seat} size={10} />
                        <span>{t.rankExcludedTag}</span>
                        {isBotWinner && (
                          <span className="inline-flex items-center gap-0.5 text-[#9A5B00]">
                            <Trophy className="w-3 h-3 shrink-0" />
                            {t.finishedFirstTag}
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold truncate text-[#321E14] normal-case">{row.name}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-extrabold tabular-nums text-[#321E14]">
                        {row.completedPieces}/4
                      </div>
                      {gameState.endReason !== 'finished' && (
                        <div className="font-mono text-[10px] font-semibold tabular-nums text-[#5B4435]">
                          {row.progressPoints}pt
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          {/* A finished room has no rematch transition (docs/31), so the online flow
              never offers play-again — not even to the host. */}
          {!isOnline && (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="flex-1 min-w-[120px] h-12 px-4 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              {t.playAgain}
            </button>
          )}
          {isOnline && isHost && onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="h-12 px-4 rounded-2xl bg-[#C3DCCA] border border-[#321E14]/45 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#B2D3BC] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4" />
              {t.backToLobby}
            </button>
          )}
          {canReplay && onOpenReplay && (
            <button
              type="button"
              onClick={onOpenReplay}
              className="h-12 px-4 rounded-2xl bg-[#E8EFCF] border border-[#321E14]/45 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#FAD282] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Film className="w-4 h-4" />
              {t.replayButton}
            </button>
          )}
          <button
            type="button"
            onClick={handleShare}
            className="h-12 px-4 rounded-2xl bg-[#FAD282] border border-[#321E14]/45 text-[#321E14] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#F5C569] transition-colors cursor-pointer whitespace-nowrap"
          >
            {shared ? <Check className="w-4 h-4 text-[#321E14]" /> : <Share2 className="w-4 h-4" />}
            {shared ? t.copiedResult : t.shareResult}
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="h-12 px-4 rounded-2xl bg-[#321E14] text-[#FAF0DC] font-semibold text-sm flex items-center justify-center gap-2 hover:bg-[#4A2E20] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Home className="w-4 h-4" />
            {t.backToHome}
          </button>
        </div>

        <p className="mt-3.5 pt-2.5 border-t border-[#321E14]/12 text-center text-[11px] font-medium text-[#5B4435]">
          © 2026 diaryofagianna. All rights reserved.
        </p>
      </div>
    </div>
  );
};
