import React from 'react';
import { LANG_OPTIONS, type Lang } from '../i18n.ts';

interface LanguageSwitcherProps {
  lang: Lang;
  onChange: (lang: Lang) => void;
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  lang,
  onChange,
  compact = false,
}) => {
  return (
    <div
      role="group"
      aria-label="language"
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[#FAF0DC]/95 border border-[#321E14]/35 shadow-sm shrink-0 ${
        compact ? 'h-8' : 'h-9'
      }`}
    >
      {LANG_OPTIONS.map((opt) => {
        const active = lang === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => onChange(opt.code)}
            aria-pressed={active}
            className={`${
              compact
                ? 'h-[26px] px-2 text-[11px] rounded-[9px]'
                : 'h-7 px-2.5 text-xs rounded-[10px]'
            } leading-none font-extrabold tracking-wide transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              active
                ? 'bg-[#321E14] text-[#FAF0DC]'
                : 'text-[#321E14]/85 hover:bg-[#FAD282]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
};
