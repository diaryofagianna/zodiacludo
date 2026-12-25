import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Compass, Gauge, ImageDown, Settings, Trophy, UserRound, Volume2, VolumeX } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { QUALITY_TIERS, type QualityTier } from '../perf/qualityGovernor.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { RecordsTab } from './RecordsModal.tsx';

interface SettingsMenuProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  muted: boolean;
  onToggleMute: () => void;
  onOpenRules?: () => void;
  onOpenOnboarding?: () => void;
  onOpenRecords?: (tab?: RecordsTab) => void;
  onOpenMascotExport?: () => void;
  /** v1.2: open account/OIDC panel (only shown when online mode is deployed). */
  onOpenAccount?: () => void;
  /** req-cli-006: current graphics tier (stored per device) and the player's manual choice. */
  qualityTier?: QualityTier;
  onSelectQuality?: (tier: QualityTier) => void;
  recordsTab?: RecordsTab;
  buttonClassName?: string;
}

export const SettingsMenu: React.FC<SettingsMenuProps> = ({
  lang,
  onChangeLang,
  muted,
  onToggleMute,
  onOpenRules,
  onOpenOnboarding,
  onOpenRecords,
  onOpenMascotExport,
  onOpenAccount,
  qualityTier,
  onSelectQuality,
  recordsTab = 'PROFILE',
  buttonClassName,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const t = I18N[lang];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      // Hướng dẫn cài PWA iOS mở trong portal riêng; không được làm menu cha unmount khi bấm trong đó.
      if (target?.closest('[data-pwa-ios-guide]')) return;
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest('[data-pwa-ios-guide]')) return;
        setOpen(false);
        return;
      }
      // DIA-174: menu keyboard navigation (ArrowUp/ArrowDown/Home/End).
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const menu = rootRef.current;
        if (!menu) return;
        const items = Array.from(menu.querySelectorAll<HTMLElement>('button')).filter(
          (el) => el.offsetParent !== null
        );
        if (items.length === 0) return;
        const currentIndex = items.indexOf(document.activeElement as HTMLElement);
        let nextIndex = currentIndex;
        if (e.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
        else if (e.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
        else if (e.key === 'Home') nextIndex = 0;
        else if (e.key === 'End') nextIndex = items.length - 1;
        if (nextIndex >= 0 && nextIndex < items.length && nextIndex !== currentIndex) {
          e.preventDefault();
          (items[nextIndex] as HTMLElement).focus();
        }
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const defaultButtonClass =
    'w-10 h-10 sm:w-11 sm:h-11 rounded-2xl border flex items-center justify-center shadow-md transition-colors cursor-pointer shrink-0';
  const activeButtonClass = open
    ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
    : 'bg-[#FAF0DC] border-[#321E14]/45 text-[#321E14] hover:bg-[#FAD282]';

  return (
    <div ref={rootRef} className="relative pointer-events-auto shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t.settingsButton}
        title={t.settingsButton}
        className={`${buttonClassName ?? defaultButtonClass} ${activeButtonClass}`}
      >
        <Settings className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t.settingsButton}
          className="absolute right-0 top-full mt-2 z-50 w-56 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-4.5rem)] overflow-y-auto custom-scrollbar rounded-2xl bg-[#FAF0DC] border-2 border-[#321E14] shadow-2xl p-2 flex flex-col gap-1.5 text-[#321E14]"
        >
          {/* Language */}
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/15">
            <span className="text-xs font-bold text-[#5B4435] truncate">
              {t.languageLabel}
            </span>
            <LanguageSwitcher lang={lang} onChange={onChangeLang} compact />
          </div>

          {/* Sound */}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!muted}
            onClick={onToggleMute}
            className="w-full h-10 px-2.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/20 hover:bg-[#FAD282] transition-colors flex items-center justify-between gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              {muted ? (
                <VolumeX className="w-4 h-4 shrink-0 text-[#5B4435]" />
              ) : (
                <Volume2 className="w-4 h-4 shrink-0 text-[#321E14]" />
              )}
              <span className="truncate">{muted ? t.soundOff : t.soundOn}</span>
            </span>
            <span
              aria-hidden="true"
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 border border-[#321E14]/25 ${
                muted ? 'bg-[#E8DDCB] justify-start' : 'bg-[#C3DCCA] justify-end'
              }`}
            >
              <span className="w-3 h-3 rounded-full bg-[#321E14]" />
            </span>
          </button>

          {/* Graphics quality (req-cli-006): chosen per device, also lowered automatically on slow frames */}
          {qualityTier && onSelectQuality && (
            <div className="px-2 py-1.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/15 flex flex-col gap-1.5">
              <span className="flex items-center gap-2 text-xs font-bold text-[#5B4435]">
                <Gauge className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.qualityLabel}</span>
              </span>
              <div role="group" aria-label={t.qualityLabel} className="grid grid-cols-3 gap-1">
                {QUALITY_TIERS.map((tier) => {
                  const active = qualityTier === tier;
                  const label =
                    tier === 'high'
                      ? t.qualityHigh
                      : tier === 'medium'
                        ? t.qualityMedium
                        : t.qualityLow;
                  return (
                    <button
                      key={tier}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => onSelectQuality(tier)}
                      className={`h-10 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#321E14] border-[#321E14] text-[#FAF0DC]'
                          : 'bg-[#FAF0DC] border-[#321E14]/25 text-[#321E14] hover:bg-[#FAD282]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(onOpenRecords || onOpenRules || onOpenOnboarding || onOpenMascotExport) && (
            <div className="h-px bg-[#321E14]/15 my-0.5" />
          )}

          {/* First-run onboarding guide, replayable from settings (DIA-17) */}
          {onOpenOnboarding && (
            <button
              type="button"
              role="menuitem"
              data-testid="settings-onboarding"
              onClick={() => {
                setOpen(false);
                onOpenOnboarding();
              }}
              className="w-full h-10 px-2.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/20 hover:bg-[#FAD282] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
            >
              <Compass className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.onboardingButton}</span>
            </button>
          )}

          {/* Records / Achievements */}
          {onOpenRecords && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenRecords(recordsTab);
              }}
              className="w-full h-10 px-2.5 rounded-xl bg-[#FAD282]/75 border border-[#321E14]/25 hover:bg-[#FAD282] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
            >
              <Trophy className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.recordsButton}</span>
            </button>
          )}

          {/* Rules */}
          {onOpenRules && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenRules();
              }}
              className="w-full h-10 px-2.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/20 hover:bg-[#FAD282] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.rulesButton}</span>
            </button>
          )}

          {/* v1.2 account / OIDC */}
          {onOpenAccount && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenAccount();
              }}
              className="w-full h-10 px-2.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/20 hover:bg-[#FAD282] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
            >
              <UserRound className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.accountButton}</span>
            </button>
          )}

          {/* Export 3D mascots */}
          {onOpenMascotExport && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenMascotExport();
              }}
              className="w-full h-10 px-2.5 rounded-xl bg-[#FFF9ED] border border-[#321E14]/20 hover:bg-[#FAD282] transition-colors flex items-center gap-2 text-xs font-bold text-[#321E14] cursor-pointer"
            >
              <ImageDown className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.mascotExportButton}</span>
            </button>
          )}

          {/* Install PWA */}
          <PWAInstallButton lang={lang} onInstalled={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
};

export default SettingsMenu;
