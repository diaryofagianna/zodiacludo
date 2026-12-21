import React from 'react';
import { BookOpen } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { ModalShell } from './ModalShell.tsx';

interface RulesModalProps {
  lang: Lang;
  onClose: () => void;
}

/** Bảng luật tóm tắt theo docs/10-game-rules.md, chia mục để đọc nhanh trên điện thoại. */
export const RulesModal: React.FC<RulesModalProps> = ({ lang, onClose }) => {
  const t = I18N[lang];

  return (
    <ModalShell
      title={t.rulesTitle}
      closeLabel={t.rulesClose}
      onClose={onClose}
      icon={<BookOpen className="h-4 w-4" />}
    >
      <ol className="custom-scrollbar flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {t.rulesSections.map((section, index) => (
          <li
            key={section.title}
            className="flex gap-2.5 rounded-2xl border border-[#321E14]/15 bg-[#FFF9ED] px-3 py-2.5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#321E14] font-mono text-[11px] font-black text-[#FAD282]">
              {index + 1}
            </span>
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-[#321E14]">{section.title}</h3>
              <p className="mt-0.5 text-[11px] font-semibold leading-relaxed text-[#5B4435]">
                {section.body}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </ModalShell>
  );
};

export default RulesModal;
