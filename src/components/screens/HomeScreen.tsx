import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Loader2,
  Play,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SeatIndex } from '../../game/boardGeometry.ts';
import type { CharacterId } from '../../game/characters.ts';
import type { PlayerProfile } from '../../game/playerProfile.ts';
import { I18N, type Lang } from '../../i18n.ts';
import { CharacterSelector } from '../CharacterSelector.tsx';
import { GameIconPicture } from '../GameIconPicture.tsx';
import { LanguageSwitcher } from '../LanguageSwitcher.tsx';
import type { RecordsTab } from '../RecordsModal.tsx';
import type { PreGameScreen } from './roomCode.ts';

interface HomeScreenProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  onNavigate: (s: PreGameScreen) => void;
  seatCharacters: Record<SeatIndex, CharacterId>;
  onChangeSeatCharacter: (seat: SeatIndex, character: CharacterId) => void;
  playerProfile: PlayerProfile;
  onOpenRules: () => void;
  onOpenRecords: (tab?: RecordsTab) => void;
  muted: boolean;
  onToggleMute: () => void;
  onlineEnabled: boolean;
  wsConnecting: boolean;
  serverWaking?: boolean;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  lang,
  onChangeLang,
  onNavigate,
  seatCharacters,
  onChangeSeatCharacter,
  playerProfile,
  onOpenRules,
  onOpenRecords,
  muted,
  onToggleMute,
  onlineEnabled,
  wsConnecting,
  serverWaking = false,
}) => {
  const [iconError, setIconError] = useState(false);
  const t = I18N[lang];

  // Mỗi con giáp chỉ thuộc một ghế: tập linh vật đang được dùng sẽ bị khóa ở các ghế khác.
  // `classic` được miễn (adr-0039) vì là ngựa mặc định, không phải một con giáp trong bộ sưu tập.
  const takenCharacters = useMemo(
    () =>
      new Set<CharacterId>(
        Object.values(seatCharacters).filter((character) => character !== 'classic')
      ),
    [seatCharacters]
  );

  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between safe-frame [@media(max-height:500px)]:gap-1">
      {/* Top bar: zodiac ludo emblem + language switcher + rules/mute buttons */}
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-3 lg:gap-4 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-start [@media(max-height:500px)]:justify-between">
        <div className="pointer-events-auto flex items-center justify-between sm:justify-start gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {!iconError ? (
              <GameIconPicture
                alt={t.brandTitle}
                onAllFailed={() => setIconError(true)}
                className="w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 sm:w-12 sm:h-12 rounded-2xl border-2 border-[#321E14] object-cover shadow-md shrink-0 bg-[#FAF0DC]"
              />
            ) : (
              <svg viewBox="0 0 56 56" className="w-9 h-9 min-[380px]:w-10 min-[380px]:h-10 sm:w-12 sm:h-12 shrink-0" aria-hidden="true">
                <rect
                  x="3"
                  y="3"
                  width="50"
                  height="50"
                  rx="14"
                  fill="#FAF0DC"
                  stroke="#321E14"
                  strokeWidth="2.5"
                />
                {[0, 90, 180, 270].map((deg, idx) => (
                  <path
                    key={deg}
                    d="M28 28 C23 21, 23 13, 28 10 C33 13, 33 21, 28 28 Z"
                    transform={`rotate(${deg} 28 28)`}
                    fill={['#FAD282', '#F5CAD9', '#F15F57', '#C3DCCA'][idx]}
                    stroke="#321E14"
                    strokeWidth="1.2"
                  />
                ))}
                <circle cx="28" cy="28" r="4.5" fill="#321E14" />
              </svg>
            )}
            <div className="min-w-0">
              <h1
                className="font-display text-lg min-[380px]:text-xl md:text-2xl lg:text-4xl font-black tracking-tight leading-snug text-[#FAF0DC] truncate"
                style={{ textShadow: '0 2px 4px rgba(50, 30, 20, 0.48)' }}
              >
                {t.brandTitle}
              </h1>
              <p className="text-[11px] sm:text-xs lg:text-sm font-semibold text-[#FAF0DC]/90 truncate">
                {t.brandSubtitle}
                {playerProfile.gamesPlayed > 0 && (
                  <span className="hidden lg:inline font-mono tabular-nums text-[#FAD282]">
                    {' '}
                    · {t.careerStats(playerProfile.gamesPlayed, playerProfile.wins, playerProfile.kicks)}
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? t.muteOn : t.muteOff}
            className="sm:hidden w-10 h-10 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/45 text-[#321E14] flex items-center justify-center shadow-md hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 lg:gap-2 shrink-0 flex-wrap justify-between sm:justify-end">
          <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
          <div className="flex items-center gap-1 sm:gap-1.5 lg:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onOpenRecords('PROFILE')}
              aria-label={t.recordsButton}
              title={t.recordsButton}
              className="h-10 lg:h-11 px-2 min-[380px]:px-2.5 lg:px-3.5 rounded-2xl bg-[#FAD282] border border-[#321E14]/45 text-[#321E14] font-bold text-[11px] lg:text-sm flex items-center gap-1 lg:gap-1.5 shadow-md hover:bg-[#F5C569] transition-colors cursor-pointer min-w-0"
            >
              <Trophy className="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
              <span className="truncate">{t.recordsButton}</span>
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="h-10 lg:h-11 px-2 min-[380px]:px-2.5 lg:px-4 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/45 text-[#321E14] font-bold text-[11px] lg:text-sm flex items-center gap-1 lg:gap-2 shadow-md hover:bg-[#FAD282] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-3.5 h-3.5 lg:w-4 lg:h-4 shrink-0" />
              <span>{t.rulesButton}</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? t.muteOn : t.muteOff}
              className="hidden sm:flex w-10 h-10 lg:w-11 lg:h-11 rounded-2xl bg-[#FAF0DC] border border-[#321E14]/45 text-[#321E14] items-center justify-center shadow-md hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Bottom Dock: 4-team character selector + primary start playing + play with friends */}
      <div className="flex flex-col items-center gap-1.5 sm:gap-2 pb-0.5 [@media(max-height:500px)]:gap-1">
        <CharacterSelector
          lang={lang}
          seatCharacters={seatCharacters}
          onSelectCharacter={onChangeSeatCharacter}
          disabledCharacters={takenCharacters}
        />

        <div className="pointer-events-auto flex flex-row items-center gap-1.5 sm:gap-2 w-full max-w-lg sm:max-w-2xl bg-[#FAF0DC]/95 border-2 border-[#321E14] rounded-2xl sm:rounded-3xl p-1.5 sm:p-2 shadow-2xl">
          <button
            type="button"
            data-start="true"
            onClick={() => onNavigate('MODE')}
            className="flex-1 min-w-0 h-11 sm:h-14 [@media(max-height:500px)]:h-10 px-2.5 sm:px-6 rounded-xl sm:rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] font-display font-extrabold text-xs min-[380px]:text-sm sm:text-base flex items-center justify-center gap-1.5 sm:gap-2 hover:bg-[#DF4E46] transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current shrink-0" />
            <span className="truncate">{t.startPlaying}</span>
          </button>

          {onlineEnabled ? (
            <button
              type="button"
              onClick={() => onNavigate('ONLINE_ENTRY')}
              className="flex-1 min-w-0 h-11 sm:h-14 [@media(max-height:500px)]:h-10 px-2.5 sm:px-5 rounded-xl sm:rounded-2xl bg-[#321E14] text-[#FAF0DC] font-display font-bold text-[11px] min-[380px]:text-xs sm:text-base flex items-center justify-center gap-1.5 sm:gap-2 hover:bg-[#492C1E] transition-colors cursor-pointer"
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.playWithFriends}</span>
            </button>
          ) : (
            <div className="flex-1 min-w-0 h-11 sm:h-14 [@media(max-height:500px)]:h-10 px-2.5 sm:px-5 rounded-xl sm:rounded-2xl bg-[#321E14]/80 text-[#FAF0DC]/85 font-display font-bold text-[11px] min-[380px]:text-xs sm:text-base flex items-center justify-center gap-1.5 sm:gap-2">
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.onlineComingSoon}</span>
            </div>
          )}
        </div>

        {wsConnecting && (
          <div
            role="status"
            aria-live="polite"
            data-testid="home-connect-status"
            className="pointer-events-auto px-3.5 py-2 rounded-2xl bg-[#FAF0DC]/95 border border-[#321E14] text-xs font-bold text-[#321E14] flex items-center gap-2 shadow-lg"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{serverWaking ? t.wakingServerTitle : t.connectingRoomStatus}</span>
          </div>
        )}

        <p className="hidden sm:block [@media(max-height:500px)]:hidden px-4 py-1.5 rounded-full bg-[#321E14]/90 text-xs font-semibold text-[#FAF0DC] text-center shadow-md">
          {t.homeHint}
        </p>

        <p
          className="[@media(max-height:500px)]:hidden text-[10px] sm:text-[11px] font-medium text-[#FAF0DC]/85 text-center tracking-wide"
          style={{ textShadow: '0 1px 4px rgba(50, 30, 20, 0.55)' }}
        >
          © 2026 diaryofagianna. all rights reserved.
        </p>
      </div>
    </div>
  );
};

export default HomeScreen;
