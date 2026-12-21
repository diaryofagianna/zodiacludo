/**
 * On-device measurement harness for docs/41 pc-002 and docs/50 quality goal 2
 * (exempt-002 in docs/61). Enable with `?perf=1` on the deployed URL, open the
 * same URL on the reference device, start a 4-seat match with 16 GLB pieces and
 * leave it running for 60 seconds. Read `window.__zodiacPerf.snapshot()`.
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
  status: 'warming_up' | 'ready';
  elapsedMs: number;
  samples: number;
  fpsAvg60s: number | null;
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
    fpsAvgMinIPhone17ProMaxSafari: number;
    fpsAvgMinMidRangeAndroidChrome: number;
  };
  pass: {
    drawCallsWithin160: boolean | null;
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
let hudUpdatedAt = 0;
let stopped = false;
let firstFrameAt = 0;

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
  const now = firstFrameAt > 0 ? performance.now() : 0;
  const elapsedMs = firstFrameAt > 0 ? Math.max(0, now - firstFrameAt) : 0;
  const intervals = samples.map((sample) => sample.intervalMs).filter((v) => v > 0);
  const calls = samples.map((sample) => sample.calls);
  const fpsAvg = intervals.length > 0 ? 1000 / mean(intervals) : null;
  const cappedElapsed = Math.min(elapsedMs, WINDOW_MS);
  const ready = samples.length >= 30 && cappedElapsed >= 5_000;

  return {
    measuredAt: new Date().toISOString(),
    harness: 'zodiacludo on-device perf probe (docs/41 pc-002, exempt-002)',
    status: ready ? 'ready' : 'warming_up',
    elapsedMs: Math.round(elapsedMs),
    samples: samples.length,
    fpsAvg60s: fpsAvg === null ? null : Math.round(fpsAvg * 10) / 10,
    frameP95Ms: intervals.length === 0 ? null : Math.round(percentile(intervals, 0.95) * 10) / 10,
    drawCallsAvg: calls.length === 0 ? null : Math.round(mean(calls) * 10) / 10,
    drawCallsMax: calls.length === 0 ? null : Math.max(...calls),
    trianglesAvg:
      samples.length === 0
        ? null
        : Math.round(mean(samples.map((sample) => sample.triangles))),
    pixelRatio,
    renderer: rendererLabel,
    softwareWebGL,
    playing: lastContext.playing,
    seats: lastContext.seats,
    glbReadyPieces: lastContext.glbReadyPieces,
    thresholds: {
      drawCallsMax: 160,
      fpsAvgMinIPhone17ProMaxSafari: 60,
      fpsAvgMinMidRangeAndroidChrome: 30,
    },
    pass: {
      drawCallsWithin160: samples.length === 0 ? null : Math.max(...calls) <= 160,
      fpsAtLeast60HighEnd: fpsAvg === null ? null : fpsAvg >= 60,
      fpsAtLeast30MidRange: fpsAvg === null ? null : fpsAvg >= 30,
    },
    note:
      'A rolling 60 s average of rendered frames. Values from a headless/software WebGL container are a proxy only and do not satisfy exempt-002.',
  };
}

function updateHud(now: number): void {
  if (!hud || now - hudUpdatedAt < 1_000) return;
  hudUpdatedAt = now;
  const s = snapshot();
  const fmt = (v: number | null, unit = '') => (v === null ? '…' : `${v}${unit}`);
  hud.textContent = [
    'zodiac perf · ?perf=1',
    `fps avg60 ${fmt(s.fpsAvg60s)} · p95 ${fmt(s.frameP95Ms, ' ms')}`,
    `draw calls ${fmt(s.drawCallsAvg)} avg / ${fmt(s.drawCallsMax)} max`,
    `tris ${fmt(s.trianglesAvg)} · dpr ${fmt(s.pixelRatio)}`,
    `glb ready ${s.glbReadyPieces}/16 · seats ${s.seats} · ${s.playing ? 'PLAYING' : 'not playing'}`,
    `renderer ${s.renderer ?? '…'}${s.softwareWebGL ? ' (SOFTWARE)' : ''}`,
    `elapsed ${(s.elapsedMs / 1000).toFixed(1)} s · samples ${s.samples}`,
    '__zodiacPerf.snapshot()',
  ].join('\n');
}

function ensureHud(): void {
  if (!ENABLED || typeof document === 'undefined' || hud !== null) return;
  hud = document.createElement('div');
  hud.id = 'zodiac-perf-hud';
  hud.setAttribute('aria-hidden', 'true');
  hud.style.cssText = [
    'position:fixed',
    'top:8px',
    'left:8px',
    'z-index:2147483647',
    'pointer-events:none',
    'white-space:pre',
    'font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace',
    'color:#fff',
    'background:rgba(0,0,0,.72)',
    'padding:8px 10px',
    'border-radius:6px',
    'max-width:min(92vw,420px)',
  ].join(';');
  hud.textContent = 'zodiac perf · collecting…';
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
