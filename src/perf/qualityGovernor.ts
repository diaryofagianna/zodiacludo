/**
 * Adaptive quality policy for req-cli-006 (docs/22 "suy giảm chất lượng" and "thiết bị yếu").
 *
 * Pure logic only: no DOM, no three.js. The board runtime feeds it one rendered frame at a time
 * and applies the returned effects; unit tests in tests/perf.test.mjs exercise it directly.
 *
 * Policy (docs/22):
 *   - fps is sampled in 3 s windows; a window below 30 fps drops the scene to the low tier
 *     (no shadows, pixel ratio 1, fewer particles, no scene transitions) and the player is told.
 *   - the first visit measures the first 10 s of play: below 45 fps picks medium, below 30 picks
 *     low, otherwise high. The chosen tier is stored per device and reused on later visits.
 *   - the player can pick any tier at any time (Settings menu); that choice is stored as well.
 */
export type QualityTier = 'high' | 'medium' | 'low';

export type QualityChangeSource = 'startup-probe' | 'sustained-low-fps';

export interface QualityBase {
  /** Software WebGL (headless/CI): no shadows, pixel ratio 1, never auto-degrades. */
  software: boolean;
  /** Device-hint cap for the pixel ratio (1.25 low-end mobile, 1.5 small viewport, 2 desktop). */
  deviceMaxPixelRatio: number;
}

export interface QualityEffects {
  castShadows: boolean;
  maxPixelRatio: number;
  sparkCount: number;
  transitions: boolean;
}

export interface QualityChange {
  tier: QualityTier;
  source: QualityChangeSource;
}

export interface TierStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const QUALITY_STORAGE_KEY = 'zodiacludo.qualityTier';
export const QUALITY_TIERS: readonly QualityTier[] = ['high', 'medium', 'low'];

/** "đo fps mỗi 3 giây; dưới 30 fps liên tục 3 giây". */
export const FPS_SAMPLE_WINDOW_MS = 3_000;
export const LOW_FPS_THRESHOLD = 30;

/** "dưới 45 FPS trong 10 giây đầu chọn mức vừa, dưới 30 chọn mức thấp". */
export const STARTUP_WINDOW_MS = 10_000;
export const MEDIUM_FPS_THRESHOLD = 45;

/**
 * A frame interval at or above this is a stall (hidden tab, context restore, breakpoint), not
 * a slow frame, so it is left out of both averages — same guard as the ?perf=1 probe.
 */
export const MAX_FRAME_INTERVAL_MS = 1_000;

/** Kick-impact sparkle pool: full size at high, reduced on medium and low. */
export const SPARK_COUNT = 16;
export const REDUCED_SPARK_COUNT = 6;

export function parseQualityTier(raw: unknown): QualityTier | null {
  return raw === 'high' || raw === 'medium' || raw === 'low' ? raw : null;
}

export function readStoredQualityTier(storage: TierStorage | null | undefined): QualityTier | null {
  if (!storage) return null;
  try {
    return parseQualityTier(storage.getItem(QUALITY_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredQualityTier(
  storage: TierStorage | null | undefined,
  tier: QualityTier
): void {
  if (!storage) return;
  try {
    storage.setItem(QUALITY_STORAGE_KEY, tier);
  } catch {
    // Private mode / quota: the tier still applies for this session.
  }
}

export function pickStartupTier(fps: number): QualityTier {
  if (fps < LOW_FPS_THRESHOLD) return 'low';
  if (fps < MEDIUM_FPS_THRESHOLD) return 'medium';
  return 'high';
}

export function qualityEffects(tier: QualityTier, base: QualityBase): QualityEffects {
  const basePixelRatio = base.software ? 1 : base.deviceMaxPixelRatio;
  if (tier === 'high') {
    return {
      castShadows: !base.software,
      maxPixelRatio: basePixelRatio,
      sparkCount: SPARK_COUNT,
      transitions: true,
    };
  }
  if (tier === 'medium') {
    return {
      castShadows: false,
      maxPixelRatio: basePixelRatio,
      sparkCount: REDUCED_SPARK_COUNT,
      transitions: true,
    };
  }
  return {
    castShadows: false,
    maxPixelRatio: Math.min(basePixelRatio, 1),
    sparkCount: REDUCED_SPARK_COUNT,
    transitions: false,
  };
}

export interface QualityGovernor {
  tier(): QualityTier;
  effects(): QualityEffects;
  /**
   * Feed one rendered frame (dtMs = time since the previous frame, playing = a match is running).
   * Returns a change when the startup probe finishes or a 3 s window drops the scene to low.
   */
  recordFrame(dtMs: number, playing: boolean): QualityChange | null;
  /** Player's explicit choice: stops the startup probe. Returns true when the tier changed. */
  selectTier(tier: QualityTier): boolean;
}

export interface QualityGovernorOptions {
  tier: QualityTier;
  base: QualityBase;
  /** Measure the first 10 s of play to choose high/medium/low (first visit, no stored tier). */
  startupProbe?: boolean;
}

export function createQualityGovernor(options: QualityGovernorOptions): QualityGovernor {
  const { base } = options;
  let tier = options.tier;
  let probeActive = Boolean(options.startupProbe);
  let probeMs = 0;
  let probeFrames = 0;
  let windowMs = 0;
  let windowFrames = 0;

  const resetWindow = () => {
    windowMs = 0;
    windowFrames = 0;
  };

  return {
    tier: () => tier,
    effects: () => qualityEffects(tier, base),
    recordFrame(dtMs, playing) {
      if (!playing || !(dtMs > 0) || dtMs >= MAX_FRAME_INTERVAL_MS) return null;
      if (probeActive) {
        probeMs += dtMs;
        probeFrames += 1;
        if (probeMs < STARTUP_WINDOW_MS) return null;
        probeActive = false;
        const fps = probeFrames / (probeMs / 1000);
        probeMs = 0;
        probeFrames = 0;
        resetWindow();
        tier = pickStartupTier(fps);
        return { tier, source: 'startup-probe' };
      }
      windowMs += dtMs;
      windowFrames += 1;
      if (windowMs < FPS_SAMPLE_WINDOW_MS) return null;
      const fps = windowFrames / (windowMs / 1000);
      resetWindow();
      if (fps < LOW_FPS_THRESHOLD && tier !== 'low') {
        tier = 'low';
        return { tier, source: 'sustained-low-fps' };
      }
      return null;
    },
    selectTier(next) {
      probeActive = false;
      probeMs = 0;
      probeFrames = 0;
      resetWindow();
      if (next === tier) return false;
      tier = next;
      return true;
    },
  };
}
