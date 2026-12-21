import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { I18N, type Lang } from '../../i18n.ts';

interface PreGameShellProps {
  lang: Lang;
  title?: string;
  hint?: string;
  onBack: () => void;
  children: React.ReactNode;
}

/**
 * Khung chung cho các màn trước trận (chọn chế độ, online, thiết lập):
 * nút quay lại trên đầu và một thẻ cuộn được ở giữa, cùng phong cách với SetupScreen.
 */
export const PreGameShell: React.FC<PreGameShellProps> = ({ lang, title, hint, onBack, children }) => {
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

      <div className="mt-2 flex min-h-0 flex-1 justify-center">
        <div className="pointer-events-auto flex max-h-full w-full max-w-lg flex-col overflow-y-auto custom-scrollbar rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC]/97 p-4 shadow-toy">
          {(title || hint) && (
            <div>
              {title && (
                <h2 className="font-display text-xl font-black text-[#321E14]">{title}</h2>
              )}
              {hint && <p className="mt-1 text-xs font-bold text-[#5B4435]">{hint}</p>}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
};

export default PreGameShell;
