import React from 'react';
import { Users } from 'lucide-react';
import { I18N, type Lang } from '../../i18n.ts';
import { PreGameShell } from './PreGameShell.tsx';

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
    <PreGameShell lang={lang} title={t.onlineEntryTitle} onBack={onBack}>
      <div className="mt-4 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#321E14]/20 bg-[#FFF9ED] text-[#321E14]">
          <Users className="h-5 w-5" />
        </span>
        <span className="mt-2 inline-block rounded-lg border border-[#321E14]/25 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#5B4435]">
          v1.1
        </span>
        <p className="mt-3 text-xs font-semibold leading-relaxed text-[#5B4435]">
          {t.onlineEntryBody}
        </p>
        <p className="mt-2 text-[11px] font-semibold leading-relaxed text-[#5B4435]/85">
          {t.onlineEntryNote}
        </p>
      </div>
    </PreGameShell>
  );
};

export default OnlineEntryScreen;
