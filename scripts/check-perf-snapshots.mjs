import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const args = process.argv.slice(2);
const enforce = !args.includes('--no-enforce');
// Default: only the newest snapshot per device is the current result; older
// files stay in reports/ as history and are listed as superseded. `--all`
// evaluates every file (old behaviour).
const checkAll = args.includes('--all');
const files = args.filter((a) => !a.startsWith('--'));
const reportDir = path.join(root, 'reports');

function listSnapshots() {
  if (!fs.existsSync(reportDir)) return [];
  return fs
    .readdirSync(reportDir)
    .filter((name) => /^pc-002-.*\.json$/i.test(name))
    .map((name) => path.join(reportDir, name))
    .sort();
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function pick(snapshot) {
  // Supports both shapes:
  // - report file: { measurement: {...}, thresholds: {...}, deviceId/deviceModel/... }
  // - raw devicePerf.snapshot(): { drawCallsMax, trianglesAvg, fpsAvg60s, thresholds, pass, ... }
  const m = snapshot?.measurement && typeof snapshot.measurement === 'object' ? snapshot.measurement : snapshot;
  const t =
    (snapshot?.thresholds && typeof snapshot.thresholds === 'object' ? snapshot.thresholds : null) ??
    (m?.thresholds && typeof m.thresholds === 'object' ? m.thresholds : null) ??
    {};
  return { m, t };
}

function evaluate(snapshot) {
  const { m, t } = pick(snapshot);
  const drawCallsMax = num(m.drawCallsMax);
  const trianglesAvg = num(m.trianglesAvg);
  const fps = num(m.fpsAvg60s);
  const drawBudget = num(t.drawCallsMax) ?? 160;
  const triBudget = num(t.trianglesMax) ?? 150000;
  const fpsBudget =
    snapshot?.deviceModel === 'mid-range-android' || m?.deviceModel === 'mid-range-android'
      ? (num(t.fpsAvgMinMidRangeAndroidChrome) ?? 30)
      : (num(t.fpsAvgMinIPhone17ProMaxSafari) ?? 60);

  const problems = [];
  const deviceId = snapshot?.deviceId ?? m?.deviceId;
  const deviceModel = snapshot?.deviceModel ?? m?.deviceModel;
  if (!deviceId) problems.push('missing deviceId');
  if (!deviceModel) problems.push('missing deviceModel');
  if (drawCallsMax == null) problems.push('missing drawCallsMax');
  if (trianglesAvg == null) problems.push('missing trianglesAvg');
  if (fps == null) problems.push('missing fpsAvg60s');
  if (m.status !== 'ready') problems.push(`status must be ready (got ${String(m.status)})`);
  if (m.playing !== true) problems.push('playing must be true');
  if (m.softwareWebGL === true) problems.push('softwareWebGL must not be true');

  const drawOk = drawCallsMax == null ? null : drawCallsMax <= drawBudget;
  const triOk = trianglesAvg == null ? null : trianglesAvg <= triBudget;
  // Tolerance is carried by snapshot when present (same rule as devicePerf).
  const fpsTol = num(m.fpsRoundingTolerance) ?? 0;
  const fpsOk = fps == null ? null : fps + fpsTol + Number.EPSILON >= fpsBudget;

  if (drawOk === false) problems.push(`drawCallsMax ${drawCallsMax} > ${drawBudget}`);
  if (triOk === false) problems.push(`trianglesAvg ${trianglesAvg} > ${triBudget}`);
  if (fpsOk === false) problems.push(`fpsAvg60s ${fps} < ${fpsBudget}`);

  return { deviceId, deviceModel, drawCallsMax, trianglesAvg, fps, drawBudget, triBudget, fpsBudget, drawOk, triOk, fpsOk, problems };
}

const targets = (files.length ? files : listSnapshots()).map((f) => path.resolve(f));
if (targets.length === 0) {
  console.log('perf-snapshots: no reports/pc-002-*.json files found (skip)');
  process.exit(0);
}

/** Newest snapshot per device: measuredAt wins, file name breaks ties / missing dates. */
function measuredMs(file, snapshot) {
  const raw = snapshot?.measurement?.measuredAt ?? snapshot?.measuredAt;
  const ms = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
}

const loaded = [];
for (const file of targets) {
  try {
    const snapshot = readJson(file);
    const { m } = pick(snapshot);
    const device = snapshot?.deviceId ?? m?.deviceId ?? `file:${path.basename(file)}`;
    loaded.push({ file, snapshot, device, at: measuredMs(file, snapshot) });
  } catch (err) {
    loaded.push({ file, snapshot: null, device: null, at: -Infinity, error: err.message });
  }
}

const newest = new Map();
for (const entry of loaded) {
  if (!entry.device) continue;
  const prev = newest.get(entry.device);
  if (
    !prev ||
    entry.at > prev.at ||
    (entry.at === prev.at && path.basename(entry.file) > path.basename(prev.file))
  ) {
    newest.set(entry.device, entry);
  }
}
const current = new Set([...newest.values()].map((entry) => entry.file));

let bad = 0;
let currentCount = 0;
let superseded = 0;
for (const entry of loaded) {
  const { file } = entry;
  if (entry.error !== undefined) {
    bad += 1;
    currentCount += 1;
    console.log(`FAIL ${path.relative(root, file)}: invalid JSON (${entry.error})`);
    continue;
  }
  if (!checkAll && !current.has(file)) {
    superseded += 1;
    const winner = newest.get(entry.device);
    console.log(
      `history ${path.relative(root, file)} (superseded by ${winner ? path.relative(root, winner.file) : '?'})`
    );
    continue;
  }
  currentCount += 1;
  const r = evaluate(entry.snapshot);
  const status = r.problems.length === 0 ? 'PASS' : 'FAIL';
  if (status === 'FAIL') bad += 1;
  console.log(`${status} ${path.relative(root, file)}`);
  console.log(`  device=${r.deviceId ?? '?'} model=${r.deviceModel ?? '?'} fps=${r.fps ?? '?'} drawCallsMax=${r.drawCallsMax ?? '?'}/${r.drawBudget} trianglesAvg=${r.trianglesAvg ?? '?'}/${r.triBudget}`);
  for (const p of r.problems) console.log(`  - ${p}`);
}

const suffix = superseded > 0 ? `; ${superseded} older file(s) kept as history` : '';
if (bad > 0) {
  console.log(`\nperf-snapshots: ${bad}/${currentCount} current file(s) failed${suffix}.`);
  if (enforce) process.exit(1);
  console.log('perf-snapshots: --no-enforce set, exiting 0.');
  process.exit(0);
}
console.log(`\nperf-snapshots: ${currentCount} file(s) passed${suffix}.`);
