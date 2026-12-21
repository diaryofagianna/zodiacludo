import React, { useEffect, useState } from 'react';
import { Gamepad2, Swords, Target, Trophy } from 'lucide-react';
import { CHARACTER_EMOJI } from '../game/characters.ts';
import { winRate, type MatchRecord, type PlayerProfile } from '../game/playerProfile.ts';
import { I18N, type Lang } from '../i18n.ts';
import { ModalShell } from './ModalShell.tsx';

export type RecordsTab = 'PROFILE' | 'MATCHES';

interface RecordsModalProps {
  lang: Lang;
  profile: PlayerProfile;
  initialTab?: RecordsTab;
  onClose: () => void;
}

const DATE_LOCALE: Record<Lang, string> = {
  vn: 'vi-VN',
  en: 'en-US',
  ru: 'ru-RU',
};

function formatWhen(timestamp: number, lang: Lang): string {
  try {
    return new Date(timestamp).toLocaleString(DATE_LOCALE[lang], {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

export const RecordsModal: React.FC<RecordsModalProps> = ({
  lang,
  profile,
  initialTab = 'PROFILE',
  onClose,
}) => {
  const [tab, setTab] = useState<RecordsTab>(initialTab);
  const t = I18N[lang];

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const stats = [
    { key: 'games', label: t.recordsGames, value: String(profile.gamesPlayed), Icon: Gamepad2 },
    { key: 'wins', label: t.recordsWins, value: String(profile.wins), Icon: Trophy },
    { key: 'rate', label: t.recordsWinRate, value: `${winRate(profile)}%`, Icon: Target },
    { key: 'kicks', label: t.recordsKicks, value: String(profile.kicks), Icon: Swords },
  ];

  const renderMatch = (record: MatchRecord) => {
    const isDraw = record.winnerSeat === null;
    const resultLabel = record.humanWon ? t.recordsWin : isDraw ? t.recordsDraw : t.recordsLoss;
    const resultClass = record.humanWon
      ? 'border-[#3AA791] bg-[#49BBA4] text-[#FAF0DC]'
      : isDraw
        ? 'border-[#321E14]/25 bg-[#FFF9ED] text-[#5B4435]'
        : 'border-[#321E14]/25 bg-[#321E14]/10 text-[#5B4435]';
    const winnerEmoji =
      record.winnerCharacter !== null ? CHARACTER_EMOJI[record.winnerCharacter] : '🤝';
    const winnerName =
      record.winnerCharacter !== null ? t.characterNames[record.winnerCharacter] : '—';

    return (
      <li
        key={record.id}
        className="flex items-center gap-2.5 rounded-2xl border border-[#321E14]/15 bg-[#FFF9ED] px-3 py-2"
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#321E14]/15 bg-[#FAF0DC] text-lg"
          aria-hidden="true"
        >
          {winnerEmoji}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs font-extrabold text-[#321E14]">
              {record.mode === 'bot' ? t.modeBot : t.modeLocal}
            </span>
            <span className="shrink-0 text-[10px] font-semibold text-[#5B4435]">
              · {record.players}P · {record.diceMode === 'two' ? t.diceTwo : t.diceOne}
            </span>
          </div>
          <div className="mt-0.5 truncate text-[10px] font-semibold text-[#5B4435]">
            {formatWhen(record.finishedAt, lang)} · {t.recordsTurns(record.turns)}
            {!isDraw && ` · ${winnerName}`}
            {record.kicks > 0 && ` · ${t.recordsKicksInMatch(record.kicks)}`}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] font-black uppercase tracking-wide ${resultClass}`}
        >
          {resultLabel}
        </span>
      </li>
    );
  };

  return (
    <ModalShell
      title={t.recordsTitle}
      closeLabel={t.closeButton}
      onClose={onClose}
      icon={<Trophy className="h-4 w-4" />}
    >
      <div
        role="tablist"
        aria-label={t.recordsTitle}
        className="flex gap-1.5 border-b-2 border-[#321E14]/12 px-4 py-2"
      >
        {(['PROFILE', 'MATCHES'] as const).map((item) => {
          const active = tab === item;
          return (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item)}
              className={`min-h-[38px] rounded-xl border-2 px-3 text-xs font-extrabold transition-colors cursor-pointer ${
                active
                  ? 'border-[#321E14] bg-[#321E14] text-[#FAF0DC]'
                  : 'border-[#321E14]/20 bg-[#FFF9ED] text-[#5B4435] hover:border-[#321E14]/50'
              }`}
            >
              {item === 'PROFILE' ? t.recordsTabProfile : t.recordsTabMatches}
            </button>
          );
        })}
      </div>

      {tab === 'PROFILE' ? (
        <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-3">
          <div className="grid grid-cols-2 gap-2">
            {stats.map(({ key, label, value, Icon }) => (
              <div
                key={key}
                className="rounded-2xl border-2 border-[#321E14]/15 bg-[#FFF9ED] px-3 py-2.5"
              >
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wide text-[#5B4435]">
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </div>
                <div className="mt-1 font-display text-2xl font-black tabular-nums text-[#321E14]">
                  {value}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-center text-[11px] font-semibold text-[#5B4435]">
            {t.recordsProfileNote}
          </p>
        </div>
      ) : (
        <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-3">
          {profile.history.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#321E14]/20 bg-[#FFF9ED]/60 px-4 py-6 text-center">
              <span
                className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl border-2 border-[#321E14]/15 bg-[#FAF0DC] text-[#321E14]/70"
                aria-hidden="true"
              >
                <Trophy className="h-5 w-5" />
              </span>
              <p className="mt-1 text-sm font-extrabold text-[#321E14]">{t.recordsNoMatches}</p>
              <p className="mt-1 text-[11px] font-semibold text-[#5B4435]">
                {t.recordsNoMatchesHint}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">{profile.history.map(renderMatch)}</ul>
          )}
        </div>
      )}
    </ModalShell>
  );
};

export default RecordsModal;
