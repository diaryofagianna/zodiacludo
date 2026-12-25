import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLowEndDevice } from '../src/scene/deviceTier.ts';
import {
  createQualityGovernor,
  parseQualityTier,
  pickStartupTier,
  qualityEffects,
  readStoredQualityTier,
  writeStoredQualityTier,
  QUALITY_STORAGE_KEY,
  SPARK_COUNT,
  REDUCED_SPARK_COUNT,
} from '../src/perf/qualityGovernor.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

check('[test-perf-002][req-cli-006] src/scene/deviceTier.ts: quality tier: a browser without deviceMemory is not low-end on core count alone', () => {
  assert.equal(isLowEndDevice({ deviceMemory: undefined, cpuCores: 4, isSmallViewport: true }), false);
});

check('[test-perf-002][req-cli-006] src/scene/deviceTier.ts: quality tier: low memory, or few cores on a small screen, is still low-end', () => {
  assert.equal(isLowEndDevice({ deviceMemory: 2, cpuCores: 8, isSmallViewport: false }), true);
  assert.equal(isLowEndDevice({ deviceMemory: 4, cpuCores: 4, isSmallViewport: true }), true);
  assert.equal(isLowEndDevice({ deviceMemory: 4, cpuCores: 4, isSmallViewport: false }), false);
  assert.equal(isLowEndDevice({ deviceMemory: 8, cpuCores: 8, isSmallViewport: true }), false);
});

// The probe reads these globals at import time.
globalThis.window = { location: { search: '?perf=1' } };
globalThis.__BUILD_ID__ = 'test';
let clock = 0;
performance.now = () => clock;
const { recordPerfFrame, resetPerf, snapshot } = await import('../src/perf/devicePerf.ts');

const renderer = {
  getContext: () => ({ getExtension: () => null, getParameter: () => 'test gpu', RENDERER: 0 }),
  getPixelRatio: () => 1.5,
  info: { render: { calls: 100, triangles: 10 } },
};
const run = (frames, playing, glbReadyPieces = 16) => {
  for (let i = 0; i < frames; i++) {
    clock += 20;
    recordPerfFrame(renderer, { playing, seats: 4, glbReadyPieces });
  }
};

const runWithInterval = (frames, intervalMs) => {
  for (let i = 0; i < frames; i++) {
    clock += intervalMs;
    recordPerfFrame(renderer, { playing: true, seats: 4, glbReadyPieces: 16 });
  }
};

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: perf window: menu frames are not sampled', () => {
  run(100, false);
  assert.equal(snapshot().samples, 0);
  assert.equal(snapshot().elapsedMs, 0);
});

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: perf window: it starts with the match and restarts when the pieces finish loading', () => {
  run(50, true, 8);
  assert.equal(snapshot().elapsedMs, 980);
  run(11, true, 16);
  assert.equal(snapshot().samples, 10);
  assert.equal(snapshot().elapsedMs, 200);
});

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: perf window: it freezes after the match and restarts on the next one', () => {
  run(100, false);
  assert.equal(snapshot().elapsedMs, 200);
  run(6, true);
  assert.equal(snapshot().samples, 5);
  assert.equal(snapshot().elapsedMs, 100);
});

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: perf fps pass: an average rounded down to 59.99 passes within the 0.01 fps tolerance', () => {
  resetPerf();
  runWithInterval(320, 1000 / 59.991);
  const s = snapshot();
  assert.equal(s.fpsAvg60s, 59.99);
  assert.equal(s.fpsRoundingTolerance, 0.01);
  assert.equal(s.pass.fpsAtLeast60HighEnd, true);
});

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: perf fps pass: an average below the tolerance still fails the high-end gate', () => {
  resetPerf();
  runWithInterval(320, 1000 / 59.98);
  const s = snapshot();
  assert.equal(s.fpsAvg60s, 59.98);
  assert.equal(s.pass.fpsAtLeast60HighEnd, false);
});

check('[test-perf-002][req-cli-006] src/perf/devicePerf.ts: triangle budget uses 150k avg threshold (DIA-169)', () => {
  resetPerf();
  const renderer150k = {
    getContext: () => ({ getExtension: () => null, getParameter: () => 'test gpu', RENDERER: 0 }),
    getPixelRatio: () => 1.5,
    info: { render: { calls: 100, triangles: 150_000 } },
  };
  for (let i = 0; i < 60; i++) {
    clock += 20;
    recordPerfFrame(renderer150k, { playing: true, seats: 4, glbReadyPieces: 16 });
  }
  const s = snapshot();
  assert.equal(s.trianglesAvg, 150_000);
  assert.equal(s.thresholds.trianglesMax, 150_000);
  assert.equal(s.pass.trianglesWithinBudget, true);

  resetPerf();
  const rendererOver = {
    getContext: () => ({ getExtension: () => null, getParameter: () => 'test gpu', RENDERER: 0 }),
    getPixelRatio: () => 1.5,
    info: { render: { calls: 100, triangles: 150_001 } },
  };
  for (let i = 0; i < 60; i++) {
    clock += 20;
    recordPerfFrame(rendererOver, { playing: true, seats: 4, glbReadyPieces: 16 });
  }
  const s2 = snapshot();
  assert.equal(s2.trianglesAvg, 150_001);
  assert.equal(s2.pass.trianglesWithinBudget, false);
});

check('[test-perf-002][req-cli-006] check-perf-snapshots: the newest snapshot per device is the current result and older ones stay as history', () => {
  const script = fileURLToPath(new URL('../scripts/check-perf-snapshots.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zodiac-perf-snap-'));
  const reports = path.join(dir, 'reports');
  fs.mkdirSync(reports);
  const snapshot = (deviceId, deviceModel, measuredAt, trianglesAvg) => ({
    deviceId,
    deviceModel,
    measurement: {
      measuredAt,
      status: 'ready',
      playing: true,
      softwareWebGL: false,
      drawCallsMax: 109,
      trianglesAvg,
      fpsAvg60s: 59.99,
    },
    thresholds: {
      drawCallsMax: 160,
      trianglesMax: 150000,
      fpsAvgMinIPhone17ProMaxSafari: 60,
      fpsAvgMinMidRangeAndroidChrome: 30,
    },
  });
  const write = (name, data) => fs.writeFileSync(path.join(reports, name), JSON.stringify(data));
  const run = (...extra) =>
    spawnSync(process.execPath, [script, ...extra], { cwd: dir, encoding: 'utf8' });
  try {
    write('pc-002-phone-a-2026-12-20.json', snapshot('phone-a', 'mid-range-android', '2026-12-20T01:00:00.000Z', 294608));
    write('pc-002-phone-a-2026-12-25.json', snapshot('phone-a', 'mid-range-android', '2026-12-25T01:00:00.000Z', 112776));
    write('pc-002-phone-b-2026-12-20.json', snapshot('phone-b', 'iphone-17-pro-max', '2026-12-20T01:00:00.000Z', 294608));

    const first = run();
    assert.equal(first.status, 1, 'an outdated snapshot on another device must still fail the gate');
    assert.match(first.stdout, /history reports[\\/]pc-002-phone-a-2026-12-20\.json/);
    assert.match(first.stdout, /PASS reports[\\/]pc-002-phone-a-2026-12-25\.json/);
    assert.match(first.stdout, /FAIL reports[\\/]pc-002-phone-b-2026-12-20\.json/);
    assert.match(first.stdout, /1\/2 current file\(s\) failed; 1 older file\(s\) kept as history/);

    fs.rmSync(path.join(reports, 'pc-002-phone-b-2026-12-20.json'));
    const second = run();
    assert.equal(second.status, 0, 'once every device has a passing newest snapshot the gate passes');
    assert.match(second.stdout, /1 file\(s\) passed; 1 older file\(s\) kept as history/);

    write('pc-002-phone-b-2026-12-20.json', snapshot('phone-b', 'iphone-17-pro-max', '2026-12-20T01:00:00.000Z', 294608));
    const strict = run('--all');
    assert.equal(strict.status, 1, '--all still evaluates every snapshot in reports/');
    assert.match(strict.stdout, /2\/3 current file\(s\) failed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// --- req-cli-006 adaptive quality (docs/22 "suy giảm chất lượng" / "thiết bị yếu") ---
const Q_BASE = { software: false, deviceMaxPixelRatio: 2 };

/** Feeds frames into a governor and returns every change it reported, in order. */
const feedFrames = (governor, frames, dtMs, playing = true) => {
  const changes = [];
  for (let i = 0; i < frames; i++) {
    const change = governor.recordFrame(dtMs, playing);
    if (change) changes.push(change);
  }
  return changes;
};

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: tier storage reads back only known tiers and survives hostile storage', () => {
  const map = new Map();
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
  assert.equal(readStoredQualityTier(null), null);
  assert.equal(readStoredQualityTier(storage), null);
  writeStoredQualityTier(storage, 'medium');
  assert.equal(map.get(QUALITY_STORAGE_KEY), 'medium');
  assert.equal(readStoredQualityTier(storage), 'medium');
  storage.setItem(QUALITY_STORAGE_KEY, 'ultra');
  assert.equal(readStoredQualityTier(storage), null);
  assert.equal(parseQualityTier('low'), 'low');
  assert.equal(parseQualityTier(''), null);
  const hostile = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  assert.equal(readStoredQualityTier(hostile), null);
  writeStoredQualityTier(hostile, 'low');
  writeStoredQualityTier(null, 'low');
});

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: startup thresholds pick low below 30 fps, medium below 45 fps, else high', () => {
  assert.equal(pickStartupTier(29.99), 'low');
  assert.equal(pickStartupTier(30), 'medium');
  assert.equal(pickStartupTier(44.99), 'medium');
  assert.equal(pickStartupTier(45), 'high');
});

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: tier effects drop shadows and particles on medium, add DPR 1 and no transitions on low', () => {
  assert.deepEqual(qualityEffects('high', Q_BASE), {
    castShadows: true,
    maxPixelRatio: 2,
    sparkCount: SPARK_COUNT,
    transitions: true,
  });
  assert.deepEqual(qualityEffects('medium', Q_BASE), {
    castShadows: false,
    maxPixelRatio: 2,
    sparkCount: REDUCED_SPARK_COUNT,
    transitions: true,
  });
  assert.deepEqual(qualityEffects('low', Q_BASE), {
    castShadows: false,
    maxPixelRatio: 1,
    sparkCount: REDUCED_SPARK_COUNT,
    transitions: false,
  });
  // Software WebGL (CI proxy) never gets shadows and always renders at pixel ratio 1.
  assert.deepEqual(qualityEffects('high', { software: true, deviceMaxPixelRatio: 2 }), {
    castShadows: false,
    maxPixelRatio: 1,
    sparkCount: SPARK_COUNT,
    transitions: true,
  });
  // Low never raises a device-hint cap that is already below 1.
  assert.equal(qualityEffects('low', { software: false, deviceMaxPixelRatio: 0.75 }).maxPixelRatio, 0.75);
});

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: startup probe measures 10 s of match frames once and picks the tier', () => {
  const at50 = createQualityGovernor({ tier: 'high', base: Q_BASE, startupProbe: true });
  assert.equal(at50.recordFrame(16.6667, false), null, 'menu frames are not sampled');
  assert.equal(at50.recordFrame(1500, true), null, 'a stall is not a slow frame');
  assert.equal(at50.recordFrame(0, true), null);
  assert.equal(at50.recordFrame(-5, true), null);
  // 500 frames at 50 fps = 10 s -> high, reported once.
  assert.deepEqual(feedFrames(at50, 500, 20), [{ tier: 'high', source: 'startup-probe' }]);
  assert.equal(at50.tier(), 'high');
  assert.deepEqual(feedFrames(at50, 60, 20), [], 'the probe does not run a second time');

  const at40 = createQualityGovernor({ tier: 'high', base: Q_BASE, startupProbe: true });
  assert.deepEqual(feedFrames(at40, 400, 25), [{ tier: 'medium', source: 'startup-probe' }]);
  assert.equal(at40.effects().castShadows, false);
  assert.equal(at40.effects().maxPixelRatio, 2);

  const at20 = createQualityGovernor({ tier: 'high', base: Q_BASE, startupProbe: true });
  assert.deepEqual(feedFrames(at20, 200, 50), [{ tier: 'low', source: 'startup-probe' }]);
  assert.equal(at20.effects().maxPixelRatio, 1);
  assert.equal(at20.effects().transitions, false);
});

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: a 3 s window under 30 fps drops to low, notifies once, and can be overridden by the player', () => {
  const g = createQualityGovernor({ tier: 'high', base: Q_BASE });
  assert.deepEqual(feedFrames(g, 145, 20), [], '2,9 s of smooth frames is not a full window yet');
  assert.deepEqual(feedFrames(g, 5, 20), [], 'a 3 s window at 50 fps closes without a change');
  assert.deepEqual(feedFrames(g, 75, 40), [{ tier: 'low', source: 'sustained-low-fps' }]);
  assert.equal(g.tier(), 'low');
  assert.equal(g.effects().castShadows, false);
  assert.equal(g.effects().maxPixelRatio, 1);
  assert.equal(g.effects().transitions, false);
  assert.equal(g.effects().sparkCount, REDUCED_SPARK_COUNT);
  assert.deepEqual(feedFrames(g, 75, 40), [], 'already low: no repeated notice');

  // A window at 32 fps keeps the current tier.
  const ok = createQualityGovernor({ tier: 'high', base: Q_BASE });
  assert.deepEqual(feedFrames(ok, 96, 31.25), []);
  assert.equal(ok.tier(), 'high');

  // Medium also degrades on a sustained window below 30 fps.
  const medium = createQualityGovernor({ tier: 'medium', base: Q_BASE });
  assert.deepEqual(feedFrames(medium, 75, 40), [{ tier: 'low', source: 'sustained-low-fps' }]);

  // The player can pick any tier; selecting the same tier reports no change.
  assert.equal(g.selectTier('high'), true);
  assert.equal(g.tier(), 'high');
  assert.equal(g.effects().castShadows, true);
  assert.equal(g.selectTier('high'), false);
  assert.deepEqual(feedFrames(g, 75, 40), [{ tier: 'low', source: 'sustained-low-fps' }]);
});

check('[test-perf-002][req-cli-006] src/perf/qualityGovernor.ts: a manual choice ends the startup probe and menu frames never degrade', () => {
  const g = createQualityGovernor({ tier: 'high', base: Q_BASE, startupProbe: true });
  assert.equal(g.recordFrame(20, true), null);
  assert.equal(g.selectTier('low'), true);
  assert.equal(g.tier(), 'low');
  // 10 s more at 50 fps must not report a startup-probe change any more.
  assert.deepEqual(feedFrames(g, 500, 20), []);
  // A slow menu (not a match) never degrades either.
  const menu = createQualityGovernor({ tier: 'high', base: Q_BASE });
  assert.deepEqual(feedFrames(menu, 100, 50, false), []);
  assert.equal(menu.tier(), 'high');
});

console.log(`\n${passed} tests passed`);
