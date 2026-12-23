import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

interface ModalShellProps {
  title: string;
  closeLabel: string;
  onClose: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Khung hộp thoại dùng chung cho bảng luật và bảng thành tích.
 * Esc do App xử lý (một chỗ duy nhất) để không đóng nhầm hai lớp phủ cùng lúc.
 */
export const ModalShell: React.FC<ModalShellProps> = ({
  title,
  closeLabel,
  onClose,
  icon,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, containerRef);
  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-[#080E24]/60 p-3 sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={containerRef}
        tabIndex={-1}
        className="flex max-h-[86vh] w-full max-w-lg animate-pop-in flex-col overflow-hidden rounded-3xl border-2 border-[#321E14] bg-[#FAF0DC] shadow-toy"
      >
        <header className="flex items-center justify-between gap-2 border-b-2 border-[#321E14]/12 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {icon && <span className="shrink-0 text-[#321E14]">{icon}</span>}
            <h2 className="truncate font-display text-lg font-black text-[#321E14]">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border-2 border-[#321E14]/25 bg-[#FFF9ED] text-[#321E14] transition-colors hover:bg-[#FAD282] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
};

export default ModalShell;
