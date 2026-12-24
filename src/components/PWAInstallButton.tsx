import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

interface PWAInstallButtonProps {
  lang: Lang;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang, onInstalled }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(showIOSGuide, containerRef);
  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowIOSGuide(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);
  const t = I18N[lang];

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        role="menuitem"
        onClick={async () => {
          const accepted = await install();
          if (accepted) onInstalled?.();
        }}
        className="w-full h-10 px-2.5 rounded-xl bg-[#C3DCCA]/75 border border-[#321E14]/25 hover:bg-[#C3DCCA] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className="truncate">{t.installAppButton}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          role="menuitem"
          onClick={() => setShowIOSGuide(true)}
          className="w-full h-10 px-2.5 rounded-xl bg-[#C3DCCA]/75 border border-[#321E14]/25 hover:bg-[#C3DCCA] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.installAppButton}</span>
        </button>

        {showIOSGuide &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t.installAppIosTitle}
              data-pwa-ios-guide
              className="fixed inset-0 z-[80] flex items-center justify-center bg-[#080617]/65 p-4"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                ref={containerRef}
                tabIndex={-1}
                className="w-full max-w-sm rounded-3xl bg-[#FAF0DC] border-2 border-[#321E14] p-5 text-[#321E14] shadow-2xl space-y-3"
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className="font-display text-lg font-extrabold">{t.installAppIosTitle}</h3>
                <p className="text-sm font-medium text-[#5B4435] leading-relaxed">
                  {t.installAppIosSteps}
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full h-10 rounded-xl bg-[#321E14] text-[#FAF0DC] text-sm font-bold cursor-pointer hover:bg-[#492C1E] transition-colors"
                >
                  {t.installAppClose}
                </button>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }

  return null;
};
