/**
 * DIA-17 / req-prod-007: first-run onboarding state.
 *
 * The guide is shown once on the home screen until the player skips or finishes it, and can
 * be reopened from Settings. Persistence is per browser/device like the other UI preferences.
 */
export const ONBOARDING_STORAGE_KEY = 'zodiacludo.onboarding.v1';
export const ONBOARDING_STEP_COUNT = 3;

export interface OnboardingStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function hasSeenOnboarding(storage: OnboardingStorageLike | null | undefined): boolean {
  try {
    return storage?.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(storage: OnboardingStorageLike | null | undefined): void {
  try {
    storage?.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    /* Storage can be disabled in private browsing; onboarding simply repeats next visit. */
  }
}

export function nextOnboardingStep(
  step: number,
  total: number = ONBOARDING_STEP_COUNT
): number {
  return Math.min(Math.max(step, 0) + 1, Math.max(total - 1, 0));
}
