import React, { useRef } from 'react';
import { BookOpen, UserRound, X } from 'lucide-react';
import { I18N, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';
import { nextOnboardingStep } from '../onboarding/onboarding.ts';

interface OnboardingModalProps {
  open: boolean;
  lang: Lang;
  step: number;
  onStepChange: (step: number) => void;
  onClose: () => void;
  onOpenRules?: () => void;
  onOpenAccount?: () => void;
}

/**
 * DIA-17 / req-prod-007: first-run onboarding in at most three steps (req-prod-001).
 * Explains seat/zodiac choice, legal-move guidance and guest-data persistence, and points
 * to the full rules modal and optional account link. Skipping/finishing persists locally.
 */
export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  lang,
  step,
  onStepChange,
  onClose,
  onOpenRules,
  onOpenAccount,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);
  if (!open) return null;

  const t = I18N[lang];
  const steps = t.onboardingSteps;
  const index = Math.min(Math.max(step, 0), steps.length - 1);
  const current = steps[index];
  const isLast = index === steps.length - 1;

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="onboarding-modal"
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/60 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-full flex flex-col overflow-hidden bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#321E14]/20 shrink-0">
          <div className="min-w-0">
            <h2 id="onboarding-title" className="font-display text-lg sm:text-xl font-extrabold truncate">
              {t.onboardingTitle}
            </h2>
            <p
              data-testid="onboarding-step"
              className="text-[11px] font-bold text-[#5B4435]"
            >
              {t.onboardingStepLabel(index + 1, steps.length)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.onboardingCloseAria}
            className="w-11 h-11 flex items-center justify-center rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 text-[#321E14] hover:bg-[#FAD282] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          data-testid="onboarding-body"
          className="flex-1 overflow-y-auto custom-scrollbar px-4 sm:px-6 py-4 sm:py-5 space-y-3 text-sm sm:text-[15px] leading-relaxed text-[#4C3427]"
        >
          <h3 className="font-display font-bold text-base text-[#321E14]">{current.title}</h3>
          <p>{current.body}</p>

          {isLast && (
            <div className="flex flex-wrap gap-2 pt-1">
              {onOpenRules && (
                <button
                  type="button"
                  data-testid="onboarding-rules"
                  onClick={onOpenRules}
                  className="h-11 px-4 rounded-xl bg-[#FFF9ED] border border-[#321E14]/30 text-xs font-bold text-[#321E14] inline-flex items-center gap-2 hover:bg-[#FAD282] transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>{t.rulesButton}</span>
                </button>
              )}
              {onOpenAccount && (
                <button
                  type="button"
                  data-testid="onboarding-link-account"
                  onClick={onOpenAccount}
                  className="h-11 px-4 rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 text-xs font-bold text-[#321E14] inline-flex items-center gap-2 hover:bg-[#FAD282] transition-colors cursor-pointer"
                >
                  <UserRound className="w-4 h-4 shrink-0" />
                  <span>{t.onboardingLinkAccount}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 border-t border-[#321E14]/20 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            data-testid="onboarding-skip"
            onClick={onClose}
            className="h-11 px-4 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/30 text-xs font-bold text-[#5B4435] hover:bg-[#FAD282] transition-colors cursor-pointer"
          >
            {t.onboardingSkip}
          </button>
          {isLast ? (
            <button
              type="button"
              data-testid="onboarding-finish"
              onClick={onClose}
              className="h-11 px-6 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-bold text-sm hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.onboardingFinish}
            </button>
          ) : (
            <button
              type="button"
              data-testid="onboarding-next"
              onClick={() => onStepChange(nextOnboardingStep(index, steps.length))}
              className="h-11 px-6 rounded-2xl bg-[#C43C34] border border-[#321E14] text-[#FAF0DC] font-bold text-sm hover:bg-[#A93229] transition-colors cursor-pointer whitespace-nowrap"
            >
              {t.onboardingNext}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
