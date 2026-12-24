import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  History,
  RefreshCw,
  Trophy,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { CharacterId } from '../game/characters.ts';
import {
  hasReplayData,
  winRate as calcWinRate,
  type MatchRecord,
  type PlayerProfile,
} from '../game/playerProfile.ts';
import type { BotDifficulty } from '../game/rules.ts';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { fetchLeaderboard, type LeaderboardFetch } from '../game/onlineReplay.ts';
import { HorsePiece } from './HorsePiece.tsx';

export type RecordsTab = 'PROFILE' | 'HISTORY' | 'LEADERBOARD';

interface RecordsModalProps {
  open: boolean;
  initialTab?: RecordsTab;
  lang: Lang;
  playerProfile: PlayerProfile;
  favoriteCharacter: CharacterId;
  onClose: () => void;
  onSaveProfile: (name: string, botDifficulty: BotDifficulty) => void;
  onOpenReplay?: (match: MatchRecord) => void;
  /** v1.2: when set, the leaderboard tab reads the official D1 read model. */
  apiBaseUrl?: string;
}

export const RecordsModal: React.FC<RecordsModalProps> = ({
  open,
  initialTab = 'PROFILE',
  lang,
  playerProfile,
  favoriteCharacter,
  onClose,
  onSaveProfile,
  onOpenReplay,
  apiBaseUrl = '',
}) => {
  const t = I18N[lang];
  const [tab, setTab] = useState<RecordsTab>(initialTab);
  const [draftName, setDraftName] = useState(playerProfile.displayName);
  const [draftDiff, setDraftDiff] = useState<BotDifficulty>(playerProfile.botDifficulty);
  const [savedNotice, setSavedNotice] = useState(false);
  // DIA-151: null = loading (or no API configured); a failed/disabled fetch is
  // distinct from an empty leaderboard so the UI can offer a retry.
  const [leaderboard, setLeaderboard] = useState<LeaderboardFetch | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setDraftName(playerProfile.displayName);
      setDraftDiff(playerProfile.botDifficulty);
      setSavedNotice(false);
    }
  }, [open, initialTab, playerProfile.displayName, playerProfile.botDifficulty]);

  useEffect(() => {
    if (!open || tab !== 'LEADERBOARD' || !apiBaseUrl) return;
    let active = true;
    setLeaderboard(null);
    void fetchLeaderboard(apiBaseUrl).then((result) => {
      if (active) setLeaderboard(result);
    });
    return () => {
      active = false;
    };
  }, [open, tab, apiBaseUrl, retryTick]);

  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);

  if (!open) return null;

  const rate = calcWinRate(playerProfile);
  const shownHistory = playerProfile.history;

  const formatModeLabel = (mode: MatchRecord['mode']) =>
    mode === 'local' ? t.recordsModeLocal : t.recordsModeAi;

  const formatDate = (ms: number) => {
    try {
      return new Intl.DateTimeFormat(lang === 'vn' ? 'vi-VN' : lang === 'ru' ? 'ru-RU' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(ms));
    } catch {
      return '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="records-modal-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/55 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-full flex flex-col bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-[#321E14]/20 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FAD282] border border-[#321E14]/40 flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4 text-[#321E14]" />
            </span>
            <h2 id="records-modal-title" className="font-display text-base sm:text-xl font-extrabold truncate">
              {t.recordsModalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.recordsCloseAria}
            className="w-10 h-10 rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 flex items-center justify-center hover:bg-[#FAD282] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 sm:px-6 pt-3 flex items-center gap-1.5 shrink-0">
          {(
            [
              { id: 'PROFILE', label: t.recordsTabProfile, Icon: UserIcon },
              { id: 'HISTORY', label: t.recordsTabHistory, Icon: History },
              { id: 'LEADERBOARD', label: t.recordsTabLeaderboard, Icon: Trophy },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex-1 min-w-0 h-10 px-2 sm:px-3 rounded-xl text-[11px] sm:text-sm font-bold flex items-center justify-center gap-1 sm:gap-1.5 border transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                  : 'bg-[#FFF9ED] border-[#321E14]/25 text-[#321E14] hover:bg-[#FAD282]/55'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-4">
          {tab === 'PROFILE' && (
            <>
              <div className="p-3.5 sm:p-4 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-[#C3DCCA] border border-[#321E14]/30 flex items-center justify-center shrink-0 overflow-hidden">
                    <HorsePiece
                      seat={3}
                      horseId={0}
                      character={favoriteCharacter}
                      size={36}
                      lang={lang}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm sm:text-base font-extrabold truncate normal-case">
                      {playerProfile.displayName || t.defaultOnlinePlayer}
                    </div>
                    <div className="text-xs text-[#5B4435] truncate">
                      {t.recordsGuestHint}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  { label: t.recordsStatGames, value: playerProfile.gamesPlayed },
                  { label: t.recordsStatWins, value: playerProfile.wins },
                  { label: t.recordsStatWinRate, value: `${rate}%` },
                  { label: t.recordsStatKicks, value: playerProfile.kicks },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-3 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 text-center"
                  >
                    <div className="font-mono text-xl font-extrabold tabular-nums text-[#321E14]">
                      {stat.value}
                    </div>
                    <div className="mt-0.5 text-[11px] font-bold text-[#5B4435]">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] leading-relaxed text-[#6B5547]">
                {t.recordsLocalStatsNote}
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveProfile(draftName.trim().slice(0, 24), draftDiff);
                  setSavedNotice(true);
                  window.setTimeout(() => setSavedNotice(false), 1800);
                }}
                className="p-4 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 space-y-3"
              >
                <div>
                  <label htmlFor="profile-name-input" className="block text-xs font-bold text-[#321E14]">
                    {t.displayNameLabel}
                  </label>
                  <input
                    id="profile-name-input"
                    type="text"
                    maxLength={24}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder={t.displayNamePlaceholder}
                    className="mt-1.5 w-full h-11 px-3.5 rounded-xl border border-[#321E14]/35 bg-[#FAF0DC] text-base sm:text-sm font-bold text-[#321E14] focus:outline-none focus:border-[#321E14]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#321E14]">{t.botDifficultyLabel}</span>
                  <div className="flex items-center gap-1 p-1 bg-[#E8EFCF] border border-[#321E14]/25 rounded-xl">
                    {(['casual', 'smart'] as BotDifficulty[]).map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => setDraftDiff(diff)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                          draftDiff === diff ? 'bg-[#321E14] text-[#FAF0DC]' : 'text-[#321E14]'
                        }`}
                      >
                        {diff === 'casual' ? t.botCasual : t.botSmart}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full h-11 px-4 rounded-xl bg-[#321E14] text-[#FAF0DC] text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[#492C1E] cursor-pointer"
                >
                  {savedNotice ? (
                    <>
                      <Check className="w-4 h-4 text-[#C3DCCA]" />
                      {t.recordsSavedNotice}
                    </>
                  ) : (
                    t.recordsSaveProfile
                  )}
                </button>
              </form>
            </>
          )}

          {tab === 'HISTORY' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#5B4435] min-w-0">
                  {t.recordsHistoryGuestNote}
                </span>
              </div>

              {shownHistory.length === 0 ? (
                <div className="p-6 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 text-center text-sm text-[#5B4435]">
                  {t.recordsHistoryEmpty}
                </div>
              ) : (
                <div className="space-y-2">
                  {shownHistory.map((m) => {
                    const winnerLabel =
                      m.winnerName ??
                      (m.winnerSeat !== null ? t.seatNames[m.winnerSeat] : t.victoryDrawTitle);
                    return (
                      <div
                        key={m.id}
                        className="p-3 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold ${
                                m.mode === 'local'
                                  ? 'bg-[#FAD282]/75 text-[#321E14]'
                                  : m.humanWon
                                    ? 'bg-[#C3DCCA] text-[#321E14]'
                                    : 'bg-[#FAB4B4]/55 text-[#321E14]'
                              }`}
                            >
                              {m.mode === 'local'
                                ? t.recordsLocalBadge
                                : m.humanWon
                                  ? t.recordsWonBadge
                                  : t.recordsLostBadge}
                            </span>
                            <span className="text-xs font-extrabold text-[#321E14] normal-case">
                              {t.victoryWinner(winnerLabel)}
                            </span>
                            <span className="text-[11px] font-semibold text-[#5B4435]">
                              · {formatModeLabel(m.mode)}
                            </span>
                          </div>
                          {m.participantNames && m.participantNames.length > 0 && (
                            <div className="text-[11px] text-[#5B4435] truncate normal-case">
                              {m.participantNames.join(' · ')}
                            </div>
                          )}
                          <div className="text-[11px] font-mono tabular-nums text-[#5B4435] flex flex-wrap items-center gap-2">
                            <span>{t.victoryStatsTurns(m.turns)}</span>
                            <span>·</span>
                            <span>{t.victoryStatsKicks(m.kicks)}</span>
                            <span>·</span>
                            <span>{m.diceMode === 'two' ? t.twoDiceShort : t.oneDice}</span>
                            {m.finishedAt > 0 && (
                              <>
                                <span>·</span>
                                <span>{formatDate(m.finishedAt)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        {onOpenReplay && hasReplayData(m) && (
                          <button
                            type="button"
                            onClick={() => onOpenReplay(m)}
                            className="h-9 px-3 rounded-xl bg-[#E8EFCF] border border-[#321E14]/35 text-xs font-bold text-[#321E14] inline-flex items-center gap-1.5 hover:bg-[#FAD282] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Film className="w-3.5 h-3.5" />
                            {t.replayButton}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'LEADERBOARD' && (
            <div className="space-y-3">
              {leaderboard && leaderboard.ok ? (
                <>
                  <p className="text-[11px] leading-relaxed text-[#6B5547]">
                    {t.leaderboardGlobalTitle} · {t.leaderboardMinGames(10)}
                  </p>
                  {leaderboard.entries.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 text-center text-sm text-[#5B4435]">
                      {t.leaderboardEmpty}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {leaderboard.entries.map((entry, idx) => (
                        <div
                          key={entry.account_id}
                          className="p-3 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-xl font-mono text-xs font-extrabold flex items-center justify-center shrink-0 bg-[#FAD282] border border-[#321E14] text-[#321E14]">
                              #{idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-extrabold text-[#321E14] truncate normal-case">
                                {entry.display_name || `Player ${entry.account_id.slice(-4)}`}
                              </div>
                              <div className="text-[11px] text-[#5B4435] font-mono tabular-nums">
                                {t.recordsStatGames}: {entry.games} · {t.recordsStatWins}: {entry.wins}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono text-sm font-extrabold tabular-nums text-[#321E14]">
                              {entry.points} {t.leaderboardPoints}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p
                    className="text-[11px] leading-relaxed text-[#6B5547]"
                    data-testid="leaderboard-status"
                  >
                    {!apiBaseUrl
                      ? t.recordsLeaderboardLocalHint
                      : leaderboard === null
                        ? t.leaderboardLoading
                        : leaderboard.reason === 'disabled'
                          ? t.leaderboardDisabled
                          : t.leaderboardError}
                  </p>
                  {apiBaseUrl && leaderboard && !leaderboard.ok && leaderboard.reason === 'error' && (
                    <button
                      type="button"
                      data-testid="leaderboard-retry"
                      onClick={() => setRetryTick((n) => n + 1)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAD282] border border-[#321E14] text-xs font-extrabold text-[#321E14] hover:bg-[#F5C76A] transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {t.leaderboardRetry}
                    </button>
                  )}

              {playerProfile.gamesPlayed === 0 ? (
                <div className="p-6 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 text-center text-sm text-[#5B4435]">
                  {t.recordsLeaderboardEmpty}
                </div>
              ) : (
                <div className="p-3 rounded-2xl border bg-[#C3DCCA]/75 border-[#321E14] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl font-mono text-xs font-extrabold flex items-center justify-center shrink-0 bg-[#FAD282] border border-[#321E14] text-[#321E14]">
                      #1
                    </span>
                    <HorsePiece
                      seat={3}
                      horseId={0}
                      character={favoriteCharacter}
                      size={28}
                      lang={lang}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-[#321E14] truncate normal-case">
                        {playerProfile.displayName || t.defaultOnlinePlayer} {t.youTag}
                      </div>
                      <div className="text-[11px] text-[#5B4435] font-mono tabular-nums">
                        {t.careerStats(playerProfile.gamesPlayed, playerProfile.wins, playerProfile.kicks)}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-extrabold tabular-nums text-[#321E14]">
                      {playerProfile.wins} {t.recordsStatWins}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#5B4435]">
                      {rate}%
                    </div>
                  </div>
                </div>
              )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
