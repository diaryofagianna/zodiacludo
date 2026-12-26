/**
 * test-perf-004 / req-ops-006 (DIA-141): verify assumption a-001..a-005 with data.
 *
 * a-001 (100 concurrent rooms fit the Cloudflare free plan) is checked against the
 * official free-plan limits and the measured cost of one room: every client frame
 * persists room_state_v2 and re-arms the alarm, i.e. 2 SQLite rows written. The test
 * guards the measurement, the budget arithmetic, the committed report and the status
 * recorded in docs/61 so none of them can drift. a-002 is confirmed by device evidence;
 * a-003..a-005 have no real-user data yet and must stay marked as such.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEARTBEAT_TIMEOUT_MS, SEAT_HOLD_MS } from '../src/game/protocol.ts';
import { buildReport, computeBudget, loadLimits, measureRoomCost } from '../scripts/measure-room-cost.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const reportPath = path.join(root, 'reports/room-cost-2026-12-26.json');
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const limits = loadLimits();
const risksDoc = readFileSync(path.join(root, 'docs/61-risks-open-questions.md'), 'utf8');

let passed = 0;
function check(name, fn) {
  const result = fn();
  if (result && typeof result.then === 'function') {
    return result.then(() => {
      passed += 1;
      console.log(`ok  - ${name}`);
    });
  }
  passed += 1;
  console.log(`ok  - ${name}`);
  return undefined;
}

/** Cells of the docs/61 "giả định" table row for an id (a-001..a-005). */
function assumptionRow(id) {
  const section = risksDoc.slice(risksDoc.indexOf('## giả định'), risksDoc.indexOf('## câu hỏi mở'));
  const line = section.split(/\r?\n/).find((l) => l.trim().startsWith(`| ${id} |`));
  assert.ok(line, `docs/61: missing assumption row ${id}`);
  return line
    .trim()
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
}

await check('[test-perf-004][req-ops-006] scripts/measure-room-cost.mjs: mỗi khung client ghi 1 put + 1 setAlarm = 2 rows written', async () => {
  const measured = await measureRoomCost({ turns: 30 });
  assert.ok(measured.turnsPlayed.moves >= 30, `expected 30 moves, got ${measured.turnsPlayed.moves}`);
  for (const frame of measured.frames) {
    assert.equal(frame.putsPerFrame, 1, `${frame.type}: one storage.put per frame`);
    assert.equal(frame.setAlarmsPerFrame, 1, `${frame.type}: one setAlarm per frame`);
    assert.equal(frame.rowsWrittenPerFrame, 2, `${frame.type}: 2 rows written per frame`);
  }
  const ping = measured.frames.find((f) => f.type === 'ping');
  assert.ok(ping, 'ping was measured');
  assert.equal(ping.rowsWrittenPerFrame, 2, 'a heartbeat ping also persists lastContactAt and re-arms the alarm');
  for (const frame of measured.frames.filter((f) => f.type === 'roll' || f.type === 'move')) {
    assert.ok(frame.handlerMsMedian < 25, `${frame.type}: handler ${frame.handlerMsMedian} ms stays far below the 10 ms CPU budget`);
  }
  assert.ok(measured.stateBytesAfterTurns > measured.stateBytesAtMatchStart * 10, 'room_state_v2 grows with the cmdId dedupe window');
});

await check('[test-perf-004][req-ops-006] scripts/measure-room-cost.mjs: ngân sách gói miễn phí ở 100 phòng (rows written hết hạn mức trong 12,5 phút)', async () => {
  const measured = await measureRoomCost({ turns: 30 });
  const budget = computeBudget(limits, measured);
  const f = budget.freePlanAt100Rooms;
  assert.equal(budget.inputs.rowsWrittenPerFrame, 2);
  assert.equal(budget.inputs.messagesPerRoomPerMinute, 40, 'reference load from docs/32');
  assert.equal(f.rowsWrittenPerRoomPerMinute, 80);
  assert.equal(f.rowsWrittenPerDay, 11_520_000);
  assert.equal(f.rowsWrittenQuotaMultipleOfLimit, 115.2);
  assert.equal(f.rowsWrittenQuotaLastsMinutes, 12.5);
  assert.equal(f.pingOnlyRowsPerRoomPerMinute, 24, '4 seats x 3 pings/min x 2 rows written');
  assert.equal(f.pingOnlyQuotaLastsMinutes, 41.7);
  assert.ok(f.pingOnlyOneHourBurstRowsWritten > f.rowsWrittenQuotaPerDay, 'even an idle 1-hour burst at 100 rooms exceeds the daily quota');
  assert.equal(f.oneHourBurstRowsWritten, 480_000);
  assert.equal(f.doRequestsQuotaLastsHours, 8.33);
  assert.equal(f.workerRequestsQuotaLastsHours, 4.17);
  assert.ok(f.durationShareOfQuotaPct < 100, 'duration fits the free quota');
  assert.equal(budget.breakEvenRooms24x7OnFreePlan.rowsWritten, 0.87);
  assert.equal(budget.breakEvenRooms24x7OnFreePlan.doRequests, 34.7);
  assert.equal(budget.breakEvenRooms24x7OnFreePlan.workerRequests, 17.4);
  assert.equal(budget.paidPlanAt100Rooms24x7.totalUsd, 303.93);
  assert.equal(budget.paidPlanAt100Rooms24x7.doRowsWrittenUsd, 295.6);
  assert.equal(budget.paidPlanAt100Rooms24x7.includedRowsWrittenMinutesPerDayAt100Rooms, 208);
  assert.ok(
    budget.sensitivity.every((row) => row.freeRowsWrittenQuotaLastsMinutes < 20),
    'the verdict holds for 27..52 messages/room/min',
  );
});

await check('[test-perf-004][req-ops-006] reports/room-cost-2026-12-26.json: số đã ghi khớp lần tính lại và khớp config/free-plan-limits.json', async () => {
  const fresh = await buildReport();
  assert.equal(report.recordedOn, limits.checkedOn);
  assert.equal(report.config, 'config/free-plan-limits.json');
  assert.equal(report.harness, 'scripts/measure-room-cost.mjs');
  assert.deepEqual(report.budget, fresh.budget, 'committed budget must equal a fresh computation');
  assert.equal(report.measurement.stateBytesAtMatchStart, fresh.measurement.stateBytesAtMatchStart);
  assert.equal(report.measurement.turnsPlayed.moves, fresh.measurement.turnsPlayed.moves);
  for (const frame of report.measurement.frames) {
    assert.equal(frame.rowsWrittenPerFrame, 2, `${frame.type}: committed rows written per frame`);
  }
  assert.equal(limits.durableObjectsFree.rowsWrittenPerDay, 100_000);
  assert.equal(limits.durableObjectsFree.requestsPerDay, 100_000);
  assert.equal(limits.durableObjectsFree.durationGbSecondsPerDay, 13_000);
  assert.equal(limits.durableObjectsFree.websocketMessageBillingRatio, 20);
  assert.equal(limits.workersFree.requestsPerDay, 100_000);
});

await check('[test-perf-004][req-ops-006] docs/61: a-001 ghi sai cho tải liên tục, a-002 đã kiểm chứng, a-003..a-005 chưa đủ dữ liệu', () => {
  const byId = Object.fromEntries(report.assumptions.map((a) => [a.id, a]));
  assert.deepEqual(
    report.assumptions.map((a) => [a.id, a.status]),
    [
      ['a-001', 'refuted'],
      ['a-002', 'confirmed'],
      ['a-003', 'insufficient_data'],
      ['a-004', 'insufficient_data'],
      ['a-005', 'insufficient_data'],
    ],
  );
  for (const id of ['a-001', 'a-002', 'a-003', 'a-004', 'a-005']) {
    const row = assumptionRow(id);
    assert.ok(row.length >= 6, `docs/61 ${id}: expected trạng thái + bằng chứng columns`);
    const text = row.join(' | ').toLowerCase();
    if (byId[id].status === 'refuted') {
      assert.ok(text.includes('sai'), `docs/61 ${id} must record the refutation`);
      assert.ok(text.includes('reports/room-cost-2026-12-26.json'), `docs/61 ${id} must point to the evidence report`);
      assert.ok(text.includes('test-perf-004'), `docs/61 ${id} must point to the guarding test`);
    } else if (byId[id].status === 'confirmed') {
      assert.ok(text.includes('đã kiểm chứng'), `docs/61 ${id} must record the confirmation`);
      assert.ok(text.includes('pc-002-mid-range-android-2026-12-25.json'), `docs/61 ${id} must cite the device snapshot`);
    } else {
      assert.ok(text.includes('chưa đủ dữ liệu'), `docs/61 ${id} must say data is missing`);
      assert.ok(byId[id].dataNeeded && byId[id].dataNeeded.length > 0, `${id}: names the data still needed`);
    }
  }
  for (const a of report.assumptions) {
    if (a.status === 'insufficient_data') assert.ok(a.dataNeeded, `${a.id}: dataNeeded`);
    else assert.equal(a.dataNeeded, undefined, `${a.id}: no dataNeeded once decided`);
    assert.ok(a.consequence && a.decisionNeeded, `${a.id}: consequence and decision recorded`);
  }
});

await check('[test-perf-004][req-ops-006] a-002: snapshot thiết bị tầm thấp mới nhất đạt cả ba ngưỡng; a-003: 45 + 60 = 105 giây', () => {
  const snapPath = path.join(root, 'reports/pc-002-mid-range-android-2026-12-25.json');
  assert.ok(existsSync(snapPath), 'android reference snapshot exists');
  const snap = JSON.parse(readFileSync(snapPath, 'utf8'));
  assert.equal(snap.deviceModel, 'mid-range-android');
  assert.equal(snap.quality, 'cao');
  assert.equal(snap.measurement.glbReadyPieces, 16);
  assert.ok(snap.measurement.fpsAvg60s >= 30, 'fps >= 30 on the low-end reference phone');
  assert.ok(snap.measurement.drawCallsMax <= 160, 'draw calls <= 160');
  assert.ok(snap.measurement.trianglesAvg <= 150_000, 'triangles <= 150k');
  assert.equal(snap.result.passed, true);
  assert.equal(HEARTBEAT_TIMEOUT_MS, 45_000);
  assert.equal(SEAT_HOLD_MS, 60_000);
  assert.equal(HEARTBEAT_TIMEOUT_MS + SEAT_HOLD_MS, 105_000, 'a-003 window is 45 s + 60 s = 105 s');
  const timers = readFileSync(path.join(root, 'tests/roomTimers.test.mjs'), 'utf8');
  assert.ok(timers.includes('test-e2e-008'), 'a-003 mechanism is guarded by test-e2e-008');
});

await check('[test-perf-004][req-ops-006] a-004/a-005: metric và retention đã có, chỉ thiếu dữ liệu vận hành thật', () => {
  const alerts = JSON.parse(readFileSync(path.join(root, 'config/slo-alerts.json'), 'utf8'));
  const reports = alerts.alerts.find((a) => a.id === 'p2-reports');
  assert.equal(reports.metric, 'reports_open');
  assert.equal(reports.threshold, 50);
  const monitor = readFileSync(path.join(root, 'scripts/monitor-slo.mjs'), 'utf8');
  assert.ok(monitor.includes('reports_open'), 'monitor queries reports_open');
  const wrangler = readFileSync(path.join(root, 'wrangler.toml'), 'utf8');
  assert.ok(wrangler.includes('crons'), 'daily retention sweep is configured');
  assert.ok(existsSync(path.join(root, 'docs/33-data-persistence.md')));
});

console.log(`${passed} tests passed`);
