import React from 'react';
import { LANGS, type Lang } from '../i18n.ts';

interface LanguageSwitcherProps {
  lang: Lang;
  onChange: (lang: Lang) => void;
  compact?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ lang, onChange, compact = false }) => {
  return (
    <div
      role="group"
      aria-label="Language"
      className={`inline-flex items-center gap-1 rounded-2xl border-2 border-[#321E14] bg-[#FAF0DC]/95 p-1 shadow-toy-sm ${
        compact ? '' : 'px-1.5'
      }`}
    >
      {LANGS.map((item) => {
        const active = item.id === lang;
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={active}
            title={item.label}
            onClick={() => onChange(item.id)}
            className={`min-h-[36px] rounded-xl font-extrabold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#321E14] ${
              compact ? 'px-2.5 text-[11px]' : 'px-3 text-xs'
            } ${
              active
                ? 'bg-[#321E14] text-[#FAF0DC]'
                : 'text-[#5B4435] hover:bg-[#FAD282] hover:text-[#321E14]'
            }`}
          >
            {compact ? item.short : item.label}
          </button>
        );
      })}
    </div>
  );
};

export default LanguageSwitcher;
