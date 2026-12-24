/**
 * On-device measurement harness for docs/41 pc-002 and docs/50 quality goal 2
 * (exempt-002 in docs/61). Enable with `?perf=1` on the deployed URL, open the
 * same URL on the reference device, start a 4-seat match with 16 GLB pieces and
 * leave it running for 60 seconds. The window restarts when the match starts.
 * Read `window.__zodiacPerf.snapshot()` or tap
 * "copy JSON" / "download JSON" on the HUD.
 *
 * This module is inert unless the `perf` query parameter is present, so it has
 * no effect on the shipped game or on CI measurements.
 */
import type * as THREE from 'three';

const ENABLED =
  typeof window !== 'undefined' &&
  typeof window.location !== 'undefined' &&
  new URLSearchParams(window.location.search).has('perf');

const WINDOW_MS = 60_000;
const MAX_STALE_INTERVAL_MS = 1_000;
const FPS_AVG_PRECISION = 100;
const FPS_PASS_ROUNDING_TOLERANCE = 1 / FPS_AVG_PRECISION;
// req-cli-006 / DIA-168 / DIA-169: ngân sách tam giác ≤ 150k.
const MAX_TRIANGLES = 150_000;

interface FrameSample {
  t: number;
  intervalMs: number;
  calls: number;
  triangles: number;
}

interface PerfContext {
  playing: boolean;
  seats: number;
  glbReadyPieces: number;
}

export interface DevicePerfSnapshot {
  measuredAt: string;
  harness: 'zodiacludo on-device perf probe (docs/41 pc-002, exempt-002)';
  buildId: string;
  status: 'warming_up' | 'ready';
  elapsedMs: number;
  samples: number;
  fpsAvg60s: number | null;
  fpsAvg60sRaw: number | null;
  fpsRoundingTolerance: number;
  frameP95Ms: number | null;
  drawCallsAvg: number | null;
  drawCallsMax: number | null;
  trianglesAvg: number | null;
  pixelRatio: number | null;
  renderer: string | null;
  softwareWebGL: boolean | null;
  playing: boolean;
  seats: number;
  glbReadyPieces: number;
  thresholds: {
    drawCallsMax: number;
    trianglesMax: number;
    fpsAvgMinIPhone17ProMaxSafari: number;
    fpsAvgMinMidRangeAndroidChrome: number;
  };
  pass: {
    drawCallsWithin160: boolean | null;
    trianglesWithinBudget: boolean | null;
    fpsAtLeast60HighEnd: boolean | null;
    fpsAtLeast30MidRange: boolean | null;
  };
  note: string;
}

const samples: FrameSample[] = [];
let lastFrameAt = 0;
let lastContext: PerfContext = { playing: false, seats: 0, glbReadyPieces: 0 };
let rendererLabel: string | null = null;
let softwareWebGL: boolean | null = null;
let pixelRatio: number | null = null;
let hud: HTMLDivElement | null = null;
let hudStats: HTMLDivElement | null = null;
let hudActionLabel: HTMLSpanElement | null = null;
let hudUpdatedAt = 0;
let stopped = false;
let firstFrameAt = 0;
/** Which match scene the current window measures; empty outside a match. */
let sceneKey = '';

function describeRenderer(renderer: THREE.WebGLRenderer): void {
  if (rendererLabel !== null) return;
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    rendererLabel = String(gl.getParameter(param));
    softwareWebGL = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererLabel);
  } catch {
    rendererLabel = 'unavailable';
    softwareWebGL = null;
  }
  pixelRatio = renderer.getPixelRatio();
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
}

export function snapshot(): DevicePerfSnapshot {
  // Ends at the last sampled frame, so time spent outside the match is not counted.
  const elapsedMs = firstFrameAt > 0 ? Math.max(0, lastFrameAt - firstFrameAt) : 0;
  const intervals = samples.map((sample) => sample.intervalMs).filter((v) => v > 0);
  const calls = samples.map((sample) => sample.calls);
  const fpsAvg = intervals.length > 0 ? 1000 / mean(intervals) : null;
  const fpsAtOrAbove = (threshold: number): boolean | null =>
    fpsAvg === null ? null : fpsAvg + FPS_PASS_ROUNDING_TOLERANCE + Number.EPSILON >= threshold;
  const cappedElapsed = Math.min(elapsedMs, WINDOW_MS);
  const ready = samples.length >= 30 && cappedElapsed >= 5_000;
  const trianglesAvg =
    samples.length === 0 ? null : Math.round(mean(samples.map((sample) => sample.triangles)));

  return {
    measuredAt: new Date().toISOString(),
    harness: 'zodiacludo on-device perf probe (docs/41 pc-002, exempt-002)',
    buildId: __BUILD_ID__,
    status: ready ? 'ready' : 'warming_up',
    elapsedMs: Math.round(cappedElapsed),
    samples: samples.length,
    fpsAvg60s: fpsAvg === null ? null : Math.round(fpsAvg * FPS_AVG_PRECISION) / FPS_AVG_PRECISION,
    fpsAvg60sRaw: fpsAvg === null ? null : Math.round(fpsAvg * 1_000_000) / 1_000_000,
    fpsRoundingTolerance: FPS_PASS_ROUNDING_TOLERANCE,
    frameP95Ms: intervals.length === 0 ? null : Math.round(percentile(intervals, 0.95) * 10) / 10,
    drawCallsAvg: calls.length === 0 ? null : Math.round(mean(calls) * 10) / 10,
    drawCallsMax: calls.length === 0 ? null : Math.max(...calls),
    trianglesAvg,
    pixelRatio,
    renderer: rendererLabel,
    softwareWebGL,
    playing: lastContext.playing,
    seats: lastContext.seats,
    glbReadyPieces: lastContext.glbReadyPieces,
    thresholds: {
      drawCallsMax: 160,
      trianglesMax: MAX_TRIANGLES,
      fpsAvgMinIPhone17ProMaxSafari: 60,
      fpsAvgMinMidRangeAndroidChrome: 30,
    },
    pass: {
      drawCallsWithin160: samples.length === 0 ? null : Math.max(...calls) <= 160,
      trianglesWithinBudget:
        samples.length === 0 || trianglesAvg === null
          ? null
          : trianglesAvg <= MAX_TRIANGLES,
      fpsAtLeast60HighEnd: fpsAtOrAbove(60),
      fpsAtLeast30MidRange: fpsAtOrAbove(30),
    },
    note:
      'A rolling 60 s average of rendered frames. Pass flags allow a 0.01 fps rounding tolerance for the two-decimal fpsAvg60s display. Values from a headless/software WebGL container are a proxy only and do not satisfy exempt-002.',
  };
}

function updateHud(now: number): void {
  if (!hud || !hudStats || now - hudUpdatedAt < 1_000) return;
  hudUpdatedAt = now;
  const s = snapshot();
  const fmt = (v: number | null, unit = '') => (v === null ? '…' : `${v}${unit}`);
  hudStats.textContent = [
    `zodiac perf · ?perf=1 · ${__BUILD_ID__}`,
    `fps avg60 ${fmt(s.fpsAvg60s)} · p95 ${fmt(s.frameP95Ms, ' ms')}`,
    `draw calls ${fmt(s.drawCallsAvg)} avg / ${fmt(s.drawCallsMax)} max`,
    `tris ${fmt(s.trianglesAvg)} · dpr ${fmt(s.pixelRatio)}`,
    `glb ready ${s.glbReadyPieces}/${s.seats * 4} · seats ${s.seats} · ${s.playing ? 'PLAYING' : 'not playing'}`,
    `renderer ${s.renderer ?? '…'}${s.softwareWebGL ? ' (SOFTWARE)' : ''}`,
    `elapsed ${(s.elapsedMs / 1000).toFixed(1)} s · samples ${s.samples}`,
    '__zodiacPerf.snapshot()',
  ].join('\n');
}

function snapshotJson(): string {
  return JSON.stringify(snapshot(), null, 2);
}

function flashHudAction(text: string): void {
  if (!hudActionLabel) return;
  hudActionLabel.textContent = text;
  window.setTimeout(() => {
    if (hudActionLabel?.textContent === text) hudActionLabel.textContent = '';
  }, 1600);
}

/** Sao chép snapshot vào clipboard; Safari cũ rơi về textarea + execCommand. */
async function copySnapshot(): Promise<void> {
  const text = snapshotJson();
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      flashHudAction('copied');
      return;
    }
  } catch {
    // rơi về cách cũ bên dưới
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    flashHudAction(ok ? 'copied' : 'copy failed');
  } catch {
    flashHudAction('copy failed');
  }
}

/** Tải snapshot thành file JSON (dùng được khi clipboard bị chặn). */
function downloadSnapshot(): void {
  try {
    const blob = new Blob([snapshotJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zodiac-perf-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    flashHudAction('downloaded');
  } catch {
    flashHudAction('download failed');
  }
}

function makeHudButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.style.cssText = [
    'pointer-events:auto',
    'min-height:36px',
    'padding:0 10px',
    'border-radius:6px',
    'border:1px solid rgba(255,255,255,.45)',
    'background:rgba(255,255,255,.14)',
    'color:#fff',
    'font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace',
    'cursor:pointer',
  ].join(';');
  button.addEventListener('click', (event) => {
    event.preventDefault();
    onClick();
  });
  return button;
}

function ensureHud(): void {
  if (!ENABLED || typeof document === 'undefined' || hud !== null) return;
  hud = document.createElement('div');
  hud.id = 'zodiac-perf-hud';
  hud.style.cssText = [
    'position:fixed',
    'top:8px',
    'left:8px',
    'z-index:2147483647',
    'pointer-events:none',
    'font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace',
    'color:#fff',
    'background:rgba(0,0,0,.72)',
    'padding:8px 10px',
    'border-radius:6px',
    'max-width:min(92vw,420px)',
  ].join(';');

  hudStats = document.createElement('div');
  hudStats.id = 'zodiac-perf-stats';
  hudStats.style.whiteSpace = 'pre';
  hudStats.textContent = 'zodiac perf · collecting…';

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:6px;flex-wrap:wrap';
  hudActionLabel = document.createElement('span');
  hudActionLabel.style.cssText =
    'font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#9ef0b5';
  actions.append(
    makeHudButton('copy JSON', () => void copySnapshot()),
    makeHudButton('download JSON', downloadSnapshot),
    hudActionLabel
  );

  hud.append(hudStats, actions);
  document.body.appendChild(hud);
}

export function recordPerfFrame(
  renderer: THREE.WebGLRenderer,
  context: PerfContext
): void {
  if (!ENABLED || stopped) return;
  ensureHud();
  const now = performance.now();
  lastContext = context;
  describeRenderer(renderer);

  // Start over when a match starts, or when its seats or loaded pieces change.
  const key = context.playing ? `${context.seats}:${context.glbReadyPieces}` : '';
  if (key !== sceneKey) {
    sceneKey = key;
    if (key) resetPerf();
  }
  if (!context.playing) {
    updateHud(now);
    return;
  }

  if (firstFrameAt === 0) firstFrameAt = now;
  if (lastFrameAt > 0) {
    const intervalMs = now - lastFrameAt;
    if (intervalMs > 0 && intervalMs < MAX_STALE_INTERVAL_MS) {
      samples.push({
        t: now,
        intervalMs,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      });
    }
  }
  lastFrameAt = now;
  const cutoff = now - WINDOW_MS;
  while (samples.length > 0 && samples[0].t < cutoff) samples.shift();
  updateHud(now);
}

export function resetPerf(): void {
  samples.length = 0;
  lastFrameAt = 0;
  firstFrameAt = 0;
}

export function stopPerf(): void {
  stopped = true;
  hud?.remove();
  hud = null;
  hudStats = null;
  hudActionLabel = null;
}

if (ENABLED && typeof window !== 'undefined') {
  interface PerfWindow extends Window {
    __zodiacPerf?: {
      snapshot: typeof snapshot;
      reset: typeof resetPerf;
      stop: typeof stopPerf;
    };
  }
  (window as PerfWindow).__zodiacPerf = { snapshot, reset: resetPerf, stop: stopPerf };
}
