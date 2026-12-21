import React from 'react';
import { ChevronLeft, Users } from 'lucide-react';
import { I18N, type Lang } from '../../i18n.ts';

interface OnlineEntryScreenProps {
  lang: Lang;
  onBack: () => void;
}

/**
 * Cửa vào phòng online (PreGameScreen 'ONLINE_ENTRY').
 * Bản scaffold chưa có Worker/Durable Object nên màn này chỉ giới thiệu v1.1 thay vì mã phòng giả.
 */
export const OnlineEntryScreen: React.FC<OnlineEntryScreenProps> = ({ lang, onBack }) => {
  const t = I18N[lang];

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
        <div className="pointer-events-auto w-full max-w-md animate-rise-in rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/95 p-5 text-center shadow-toy">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#321E14]/20 bg-[#FFF9ED] text-[#321E14]">
            <Users className="h-5 w-5" />
          </span>
          <h2 className="mt-3 font-display text-xl font-black text-[#321E14]">
            {t.onlineEntryTitle}
          </h2>
          <span className="mt-1 inline-block rounded-lg border border-[#321E14]/25 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#5B4435]">
            v1.1
          </span>
          <p className="mt-3 text-xs font-semibold leading-relaxed text-[#5B4435]">
            {t.onlineEntryBody}
          </p>
          <p className="mt-2 text-[11px] font-semibold leading-relaxed text-[#5B4435]/85">
            {t.onlineEntryNote}
          </p>
        </div>
      </div>
    </div>
  );
};

export default OnlineEntryScreen;
