import React from 'react';
import { Bot, ChevronLeft, Play, Users } from 'lucide-react';
import { I18N, type Lang } from '../../i18n.ts';

interface ModeScreenProps {
  lang: Lang;
  onChoose: (mode: 'bot' | 'local') => void;
  onBack: () => void;
}

/**
 * Bước chọn chế độ nằm giữa Home và Setup (PreGameScreen 'MODE').
 * Trước đây ba nút chế độ nằm ngay trên Home; giờ Home dành chỗ cho bảng chọn linh vật.
 */
export const ModeScreen: React.FC<ModeScreenProps> = ({ lang, onChoose, onBack }) => {
  const t = I18N[lang];

  const options: {
    mode: 'bot' | 'local';
    title: string;
    desc: string;
    Icon: typeof Bot;
    tone: string;
    hover: string;
  }[] = [
    {
      mode: 'bot',
      title: t.modeBot,
      desc: t.modeBotDesc,
      Icon: Bot,
      tone: 'bg-[#F15F57] text-[#FAF0DC]',
      hover: 'hover:bg-[#E04E46]',
    },
    {
      mode: 'local',
      title: t.modeLocal,
      desc: t.modeLocalDesc,
      Icon: Users,
      tone: 'bg-[#49BBA4] text-[#FAF0DC]',
      hover: 'hover:bg-[#3AA791]',
    },
  ];

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex flex-col safe-frame">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto inline-flex min-h-[44px] items-center gap-1 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 px-3 text-xs font-extrabold text-[#321E14] shadow-toy-sm transition-colors hover:bg-[#FAD282] cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
          {t.back}
        </button>
      </header>

      <div className="mt-2 flex min-h-0 flex-1 items-center justify-center">
        <div className="pointer-events-auto w-full max-w-md animate-rise-in rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/95 p-4 shadow-toy sm:p-5">
          <h2 className="font-display text-xl font-black text-[#321E14] sm:text-2xl">
            {t.modeTitle}
          </h2>
          <p className="mt-1 text-xs font-bold text-[#5B4435] sm:text-sm">{t.modePickHint}</p>

          <div className="mt-4 flex flex-col gap-2">
            {options.map(({ mode, title, desc, Icon, tone, hover }) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChoose(mode)}
                className={`group flex min-h-[58px] w-full items-center gap-3 rounded-2xl border-2 border-[#321E14] px-4 py-2.5 text-left shadow-toy-sm transition-all hover:-translate-y-0.5 active:translate-y-0.5 cursor-pointer ${tone} ${hover}`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAF0DC]/20">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-base font-extrabold leading-tight">
                    {title}
                  </span>
                  <span className="block truncate text-[11px] font-semibold text-[#FAF0DC]/85">
                    {desc}
                  </span>
                </span>
                <Play className="h-4 w-4 shrink-0 opacity-80 transition-transform group-hover:translate-x-0.5" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModeScreen;
