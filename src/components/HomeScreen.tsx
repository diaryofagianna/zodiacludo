import React from 'react';
import { Bot, Globe, Play, Sparkles, Users, Volume2, VolumeX } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

interface HomeScreenProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  onChooseMode: (mode: 'bot' | 'local') => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  lang,
  onChangeLang,
  soundOn,
  onToggleSound,
  onChooseMode,
}) => {
  const t = I18N[lang];

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between safe-frame">
      {/* Top bar */}
      <header className="flex items-start justify-between gap-2">
        <div className="pointer-events-auto inline-flex max-w-fit items-center gap-2 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-3 py-1.5 shadow-toy-sm">
          <Sparkles className="h-4 w-4 shrink-0 text-[#E6A700]" />
          <span className="truncate text-[11px] font-extrabold tracking-wide text-[#321E14] sm:text-xs">
            {t.brandSubtitle}
          </span>
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5">
          <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={soundOn ? t.soundOn : t.soundOff}
            className="flex h-11 w-11 items-center justify-center rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Bottom panel */}
      <div className="mx-auto w-full max-w-md animate-rise-in">
        <div className="pointer-events-auto rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/95 p-4 shadow-toy sm:p-5">
          <div className="text-center">
            <h1 className="font-display text-3xl font-black leading-tight tracking-tight text-[#321E14] sm:text-4xl">
              {t.brandTitle}
            </h1>
            <p className="mt-1 text-xs font-bold text-[#5B4435] sm:text-sm">{t.homeTagline}</p>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => onChooseMode('bot')}
              className="group flex min-h-[58px] w-full items-center gap-3 rounded-2xl border-2 border-[#321E14] bg-[#F15F57] px-4 py-2.5 text-left text-[#FAF0DC] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#E04E46] active:translate-y-0.5 cursor-pointer"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAF0DC]/20">
                <Bot className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base font-extrabold leading-tight">
                  {t.modeBot}
                </span>
                <span className="block truncate text-[11px] font-semibold text-[#FAF0DC]/85">
                  {t.modeBotDesc}
                </span>
              </span>
              <Play className="h-4 w-4 shrink-0 opacity-80 transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              onClick={() => onChooseMode('local')}
              className="group flex min-h-[58px] w-full items-center gap-3 rounded-2xl border-2 border-[#321E14] bg-[#49BBA4] px-4 py-2.5 text-left text-[#FAF0DC] shadow-toy-sm transition-all hover:-translate-y-0.5 hover:bg-[#3AA791] active:translate-y-0.5 cursor-pointer"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAF0DC]/20">
                <Users className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-base font-extrabold leading-tight">
                  {t.modeLocal}
                </span>
                <span className="block truncate text-[11px] font-semibold text-[#FAF0DC]/85">
                  {t.modeLocalDesc}
                </span>
              </span>
              <Play className="h-4 w-4 shrink-0 opacity-80 transition-transform group-hover:translate-x-0.5" />
            </button>

            <button
              type="button"
              disabled
              className="flex min-h-[52px] w-full cursor-not-allowed items-center gap-3 rounded-2xl border-2 border-dashed border-[#321E14]/35 bg-[#FFF9ED]/70 px-4 py-2 text-left text-[#5B4435]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#321E14]/10">
                <Globe className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-sm font-extrabold leading-tight">
                  {t.modeOnline}
                </span>
                <span className="block truncate text-[11px] font-semibold">{t.modeOnlineSoon}</span>
              </span>
              <span className="rounded-lg border border-[#321E14]/25 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide">
                v1.1
              </span>
            </button>
          </div>

          <p className="mt-3 text-center text-[11px] font-semibold text-[#5B4435]">{t.homeFootnote}</p>
        </div>
      </div>
    </div>
  );
};

export default HomeScreen;
