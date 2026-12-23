import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

interface RulesModalProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, lang, onClose }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);
  if (!open) return null;
  const t = I18N[lang];

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-title"
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/55 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-full flex flex-col overflow-hidden bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-4 sm:px-7 py-3.5 sm:py-4 border-b border-[#321E14]/20 shrink-0">
          <h2 id="rules-title" className="font-display text-lg sm:text-2xl font-extrabold text-[#321E14]">
            {t.rulesModalTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.rulesCloseAria}
            className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 text-[#321E14] hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-7 py-4 sm:py-5 space-y-4 text-sm sm:text-[15px] leading-relaxed text-[#4C3427]">
          {t.rulesSections.map((sec) => (
            <div key={sec.title}>
              <h3 className="font-display font-bold text-base text-[#321E14]">
                {sec.title}
              </h3>
              <p className="mt-1">{sec.body}</p>
            </div>
          ))}
        </div>

        <div className="px-4 sm:px-7 py-3.5 sm:py-4 border-t border-[#321E14]/20 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-6 rounded-2xl bg-[#F15F57] border border-[#321E14] text-[#FAF0DC] font-bold text-sm hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap"
          >
            {t.rulesAcknowledge}
          </button>
        </div>
      </div>
    </div>
  );
};
