/**
 * test-perf-003 / req-ops-004: SLO and alert policy-as-code consistency and monitor wiring.
 *
 * Checks that config/slo-alerts.json, the alert/SLO tables in docs/41, the runbook anchors,
 * the incident policy and scripts/monitor-slo.mjs + .github/workflows/slo-monitor.yml cannot
 * drift apart. Worker-side SLI instrumentation lives in workers/room/sloMetrics.ts (migration
 * 0005) and is covered by the bucket, flush and resume checks below.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES_VERSION } from '../src/game/rules.ts';
import {
  DOCS_RUNBOOK_BASE,
  RESPONSE_TEXT,
  aggregateSliMetrics,
  backupFreshnessHours,
  buildAlertIssue,
  collectBackupFreshness,
  d1Queries,
  evaluateMetrics,
  evaluateRule,
  parseD1Result,
  parseD1Rows,
  probeSuccessRate,
  serializeMetrics,
  sliQueries,
} from '../scripts/monitor-slo.mjs';
import { RoomCore } from '../workers/room/core.ts';
import {
  LATENCY_BOUNDARIES_MS,
  createSloBucket,
  flushSloBucket,
  parseLatencyHist,
  percentileFromHistogram,
  recordSloOutcome,
} from '../workers/room/sloMetrics.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const config = JSON.parse(readFileSync(path.join(root, 'config/slo-alerts.json'), 'utf8'));
const opsDoc = readFileSync(path.join(root, 'docs/41-operations-delivery.md'), 'utf8');
const monitorWorkflow = readFileSync(path.join(root, '.github/workflows/slo-monitor.yml'), 'utf8');
const migration = readFileSync(path.join(root, 'workers/migrations/0005-12-25-slo-metrics.sql'), 'utf8');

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

/** Returns the markdown table rows of a section, delimited by its heading and the next heading. */
function sectionRows(heading) {
  const start = opsDoc.indexOf(heading);
  assert.notEqual(start, -1, `missing section ${heading} in docs/41`);
  const rest = opsDoc.slice(start + heading.length);
  const nextHeading = rest.search(/\n#{2,3} /);
  const body = nextHeading === -1 ? rest : rest.slice(0, nextHeading);
  return body
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('|'))
    .map((line) => line.trim().split('|').slice(1, -1).map((cell) => cell.trim()))
    .filter((cells) => cells.length >= 2 && !/^-+$/.test(cells[0]) && cells[0] !== 'mức' && cells[0] !== 'sli');
}

check('[test-perf-003][req-ops-004] config/slo-alerts.json: SLO targets match req-ops-004 and docs/41', () => {
  assert.deepEqual(
    {
      availability: config.slo.availability.target,
      eventLatencyP95Ms: config.slo.eventLatencyP95Ms.target,
      reconnectSuccess: config.slo.reconnectSuccess.target,
      replayAvailability24h: config.slo.replayAvailability24h.target,
    },
    { availability: 99.5, eventLatencyP95Ms: 300, reconnectSuccess: 99, replayAvailability24h: 99 }
  );
  const sloRows = sectionRows('### slo');
  assert.equal(sloRows.length, 4);
  assert.equal(sloRows[0][1], `${config.slo.availability.target}%`);
  assert.equal(sloRows[1][1], `≤ ${config.slo.eventLatencyP95Ms.target} ms`);
  assert.equal(sloRows[2][1], `≥ ${config.slo.reconnectSuccess.target}%`);
  assert.equal(sloRows[3][1], `≥ ${config.slo.replayAvailability24h.target}%`);
});

check('[test-perf-003][req-ops-004] config/slo-alerts.json: every alert has a metric, threshold, window, owner, response time and severity', () => {
  assert.equal(config.owner, 'diaryofagianna');
  assert.equal(config.incident.sev1UpdateMinutes, 30);
  assert.equal(config.incident.postmortemDays, 5);
  assert.match(opsDoc, /cập nhật trạng thái mỗi 30 phút/);
  assert.match(opsDoc, /postmortem không đổ lỗi trong 5 ngày/);

  const metricsLine = opsDoc.match(/^\| metrics \|(.+)\|$/m)?.[1] ?? '';
  assert.equal(config.alerts.length, 7);
  for (const alert of config.alerts) {
    assert.equal(alert.owner, config.owner, `${alert.id} has no owner`);
    assert.match(alert.metric, /^[a-z_]+$/, `${alert.id} has no metric`);
    assert.match(alert.condition, /\S/, `${alert.id} has no condition`);
    assert.ok(['<', '>'].includes(alert.operator), `${alert.id} has no operator`);
    assert.equal(typeof alert.threshold, 'number', `${alert.id} has no threshold`);
    assert.ok(
      alert.windowMinutes === null || (Number.isInteger(alert.windowMinutes) && alert.windowMinutes > 0),
      `${alert.id} has an invalid window`
    );
    assert.ok(RESPONSE_TEXT[alert.responseMinutes], `${alert.id} has an unexpected response time`);
    assert.equal(alert.sev, `sev-${alert.severity.slice(1)}`);
    assert.ok(
      metricsLine.includes(`\`${alert.metric}\``),
      `${alert.id}: metric ${alert.metric} is not listed in docs/41 giám sát`
    );
  }
  assert.deepEqual(
    config.alerts.map((a) => a.id),
    ['p1-availability', 'p1-data-loss', 'p1-replay-24h', 'p2-latency', 'p2-reports', 'p2-d1-backup-freshness', 'p3-reconnect']
  );
});

check('[test-perf-003][req-ops-004] config/slo-alerts.json: D1 off-site backup must have a success run within 30 hours', () => {
  const rule = config.alerts.find((alert) => alert.id === 'p2-d1-backup-freshness');
  assert.ok(rule, 'missing backup freshness rule');
  assert.equal(rule.metric, 'offsite_backup_age_hours');
  assert.equal(rule.operator, '>');
  assert.equal(rule.threshold, 30);
  assert.equal(rule.windowMinutes, 1800);
  assert.equal(rule.severity, 'p2');
  assert.equal(rule.sev, 'sev-2');
  assert.equal(rule.responseMinutes, 60);
  assert.ok(opsDoc.includes(`<a id="${rule.runbook.slice(1)}"></a>`), 'missing backup runbook anchor');
  const finding = (metrics) => evaluateMetrics(metrics).find((item) => item.alert.id === rule.id);
  assert.equal(finding({ offsite_backup_age_hours: 29.5 }).firing, false);
  assert.equal(finding({ offsite_backup_age_hours: 30 }).firing, false);
  assert.equal(finding({ offsite_backup_age_hours: 30.01 }).firing, true);
  assert.equal(finding({ offsite_backup_age_hours: Number.POSITIVE_INFINITY }).firing, true);
  assert.equal(finding({}).evaluated, false);
});

check('[test-perf-003][req-ops-004] docs/41: every alert row points to an existing runbook with the right owner and response time', () => {
  const rows = sectionRows('### cảnh báo');
  assert.equal(rows.length, config.alerts.length, 'docs/41 alert table and config/slo-alerts.json must stay in sync');
  for (const alert of config.alerts) {
    const anchor = alert.runbook.slice(1);
    assert.ok(
      opsDoc.includes(`<a id="${anchor}"></a>`),
      `${alert.id}: runbook anchor ${alert.runbook} does not exist in docs/41`
    );
    const row = rows.find((cells) => cells[0] === alert.severity && cells[1] === alert.condition);
    assert.ok(row, `${alert.id}: no matching row in docs/41 for "${alert.condition}"`);
    assert.equal(row[2], RESPONSE_TEXT[alert.responseMinutes], `${alert.id} response time drift`);
    assert.equal(row[3], alert.owner, `${alert.id} owner drift`);
    assert.ok(row[4].includes(`](${alert.runbook})`), `${alert.id}: runbook link drift`);
  }
  const anchors = [...opsDoc.matchAll(/<a id="([^"]+)"><\/a>/g)].map((match) => match[1]);
  assert.equal(
    new Set(anchors).size,
    anchors.length,
    'a duplicated anchor makes every link resolve to the first heading instead of its runbook'
  );
});

check('[test-perf-003][req-ops-004] scripts/monitor-slo.mjs: rule evaluation uses config operators and thresholds', () => {
  const availability = config.alerts.find((alert) => alert.id === 'p1-availability');
  const reports = config.alerts.find((alert) => alert.id === 'p2-reports');
  assert.equal(evaluateRule(availability, 98.9).firing, true);
  assert.equal(evaluateRule(availability, 99).firing, false);
  assert.equal(evaluateRule(availability, null).reason, 'no-data');
  assert.equal(evaluateRule(reports, 51).firing, true);
  assert.equal(evaluateRule(reports, 50).firing, false);
  assert.equal(probeSuccessRate([{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { ok: false }]), 80);
  assert.equal(probeSuccessRate([]), null);
});

check('[test-perf-003][req-ops-004] scripts/monitor-slo.mjs: alert issues carry owner, response time and runbook link', () => {
  for (const alert of config.alerts) {
    const issue = buildAlertIssue(alert, 0, 'https://github.com/diaryofagianna/zodiacludo/actions/runs/1');
    assert.ok(issue.title.includes(alert.id), `${alert.id}: title does not identify the rule`);
    assert.ok(issue.body.includes(alert.owner), `${alert.id}: owner missing from issue`);
    assert.ok(issue.body.includes(RESPONSE_TEXT[alert.responseMinutes]), `${alert.id}: response time missing`);
    assert.ok(issue.body.includes(`${DOCS_RUNBOOK_BASE}${alert.runbook}`), `${alert.id}: runbook link missing`);
    assert.ok(issue.body.includes(alert.condition), `${alert.id}: condition missing`);
    assert.deepEqual(issue.labels, ['slo-alert', `slo-alert:${alert.id}`, alert.sev]);
  }
});

check('[test-perf-003][req-ops-004] scripts/monitor-slo.mjs: D1 queries cover reported metrics and parse wrangler JSON', () => {
  const queries = d1Queries(1_700_000_000_000);
  assert.deepEqual(
    queries.map((query) => query.metric),
    ['reports_open', 'archive_loss_rate', 'replay_match_events_available']
  );
  assert.deepEqual(parseD1Result(JSON.stringify([{ results: [{ reports_open: 12 }] }])), { reports_open: 12 });
  assert.equal(queries[1].read({ total: 4, missing: 1 }), 25);
  assert.equal(queries[1].read({ total: 0, missing: 0 }), null);
  assert.equal(queries[2].read({ total: 4, available: 3 }), 75);
  const findings = evaluateMetrics({
    command_success_rate: 98,
    archive_loss_rate: 2,
    replay_match_events_available: 98,
    reports_open: 51,
  });
  const firing = findings.filter((finding) => finding.firing).map((finding) => finding.alert.id);
  assert.deepEqual(firing, ['p1-availability', 'p1-data-loss', 'p1-replay-24h', 'p2-reports']);
  assert.equal(findings.filter((finding) => finding.evaluated).length, 4);
  const partial = evaluateMetrics({ command_success_rate: null, archive_loss_rate: 99 });
  assert.equal(partial.find((finding) => finding.alert.id === 'p1-availability').evaluated, false);
  assert.equal(partial.find((finding) => finding.alert.id === 'p1-data-loss').firing, true);
});

check('[test-perf-003][req-ops-004] .github/workflows/slo-monitor.yml: schedule matches p1-availability window and covers health + D1', () => {
  assert.ok(monitorWorkflow.includes("cron: '*/5 * * * *'"), 'schedule must match the 5-minute p1-availability window');
  assert.equal(config.alerts.find((alert) => alert.id === 'p1-availability').windowMinutes, 5);
  assert.ok(monitorWorkflow.includes('node scripts/monitor-slo.mjs --health'));
  assert.ok(monitorWorkflow.includes('node scripts/monitor-slo.mjs --d1'));
  assert.ok(monitorWorkflow.includes('issues: write'));
  assert.ok(monitorWorkflow.includes('environment: backup'));
  assert.ok(monitorWorkflow.includes('actions: read'), 'backup freshness job needs actions: read');
  assert.ok(monitorWorkflow.includes('node scripts/monitor-slo.mjs --backup'));
});

await check('[test-perf-003][req-ops-004] scripts/monitor-slo.mjs: backup freshness derives from the latest successful d1-backup run', async () => {
  const now = Date.parse('2026-12-26T12:00:00Z');
  const runs = [
    { created_at: '2026-12-26T11:50:00Z', conclusion: 'failure' },
    { created_at: '2026-12-26T11:45:00Z', status: 'in_progress', conclusion: null },
    { created_at: '2026-12-26T10:28:50Z', conclusion: 'success' },
    { created_at: '2026-12-25T10:56:55Z', conclusion: 'success' },
  ];
  assert.equal(backupFreshnessHours(runs, now), 1.52);
  assert.equal(backupFreshnessHours([], now), Number.POSITIVE_INFINITY);
  assert.equal(backupFreshnessHours([runs[0]], now), Number.POSITIVE_INFINITY);

  let requested = '';
  const request = async (_token, _method, urlPath) => {
    requested = urlPath;
    return { workflow_runs: runs };
  };
  assert.equal(
    await collectBackupFreshness({ token: 't', repo: 'diaryofagianna/zodiacludo', now, request }),
    1.52
  );
  assert.equal(requested, '/repos/diaryofagianna/zodiacludo/actions/workflows/d1-backup.yml/runs?status=success&per_page=10');
  assert.equal(
    await collectBackupFreshness({
      token: 't',
      repo: 'diaryofagianna/zodiacludo',
      now,
      request: async () => ({ workflow_runs: [] }),
    }),
    Number.POSITIVE_INFINITY
  );
  assert.equal(
    await collectBackupFreshness({
      token: 't',
      repo: 'diaryofagianna/zodiacludo',
      now,
      request: async () => {
        throw new Error('GitHub API 403');
      },
    }),
    null,
    'API failure must yield no-data rather than a false alarm'
  );
  const backupFinding = evaluateMetrics({ offsite_backup_age_hours: Number.POSITIVE_INFINITY }).find(
    (finding) => finding.alert.id === 'p2-d1-backup-freshness'
  );
  assert.equal(backupFinding.firing, true, 'a page with no successful run must fire, not go quiet');
  assert.equal(
    serializeMetrics({ offsite_backup_age_hours: Number.POSITIVE_INFINITY, reports_open: 3 }),
    '{"offsite_backup_age_hours":"no-success-run","reports_open":3}',
    'the step summary must not render the missing-backup age as null'
  );
  assert.equal(serializeMetrics({ reports_open: null }), '{"reports_open":null}');
});

check('[test-perf-003][req-ops-004] workers/room/sloMetrics.ts: buckets aggregate command success, latency histogram and reconnect outcomes', () => {
  const t0 = 1_700_000_000_000;
  let bucket = createSloBucket(t0);
  bucket = recordSloOutcome(bucket, { direct: [{ v: 2, type: 'welcome' }], reconnectAttempt: true }, 120, t0 + 10);
  bucket = recordSloOutcome(bucket, { direct: [{ v: 2, type: 'error' }], reconnectAttempt: true }, 900, t0 + 20);
  bucket = recordSloOutcome(bucket, { direct: [{ v: 2, type: 'snapshot' }] }, 60, t0 + 30);
  assert.equal(bucket.commandsTotal, 3);
  assert.equal(bucket.commandsSuccess, 2);
  assert.equal(bucket.reconnectAttempts, 2);
  assert.equal(bucket.reconnectSuccess, 1);
  assert.equal(bucket.reconnectFailures, 1);
  assert.deepEqual(bucket.latencyHist, [0, 1, 2, 2, 2, 2, 3, 3, 3]);
  assert.deepEqual(LATENCY_BOUNDARIES_MS, [50, 100, 200, 300, 500, 800, 1200, 2000, 5000]);
  assert.equal(percentileFromHistogram(bucket.latencyHist, 95), 1200);
  assert.equal(percentileFromHistogram([0, 0, 0, 0, 0, 0, 0, 0, 0], 95), null);
  assert.deepEqual(parseLatencyHist('corrupt'), [0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const nextBucket = recordSloOutcome(bucket, { direct: [] }, 10, t0 + 5 * 60 * 1000);
  assert.equal(nextBucket.commandsTotal, 1, 'bucket rolls over every 5 minutes');
  assert.notEqual(nextBucket.bucketStart, bucket.bucketStart);
});

await check('[test-perf-003][req-ops-004] workers/room/sloMetrics.ts: flushSloBucket merges into an existing row without losing samples', async () => {
  const bucket = createSloBucket(1_700_000_000_000);
  recordSloOutcome(bucket, { direct: [], reconnectAttempt: true }, 40, 1_700_000_000_010);
  let stored = { commands_total: 7, commands_success: 6, latency_hist_json: JSON.stringify([4, 4, 4, 4, 4, 4, 4, 4, 4]), reconnect_attempts: 3, reconnect_success: 3, reconnect_failures: 0 };
  let inserted = null;
  const fakeDb = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async all() {
              assert.ok(sql.includes('SELECT'));
              return { results: [stored] };
            },
            async run() {
              assert.ok(sql.includes('INSERT OR REPLACE'));
              inserted = values;
              return { success: true };
            },
          };
        },
      };
    },
  };
  await flushSloBucket(fakeDb, bucket, 'ABC123');
  assert.equal(inserted[2], 8);
  assert.equal(inserted[3], 7);
  assert.equal(JSON.parse(inserted[4])[0], 5);
  assert.equal(inserted[5], 4);
  assert.equal(inserted[6], 3);
  assert.equal(inserted[7], 1);
  stored = null;
  await flushSloBucket(fakeDb, bucket, 'ABC123');
  assert.equal(inserted[2], 1, 'flush works when no prior row exists');
});

check('[test-perf-003][req-ops-004] workers/room/coreRoom.ts: resume hello marks reconnectAttempt on success and failure', () => {
  const code = 'SLQR29';
  const t0 = 1_700_000_000_000;
  const room = new RoomCore(code);
  const hello = (connectionId, payload) =>
    room.handleRawMessage(
      connectionId,
      JSON.stringify({ v: 2, type: 'hello', roomCode: code, clientVersion: '1.1.0', rulesVersion: RULES_VERSION, ...payload }),
      'ip-sli',
      t0,
    );
  const created = hello('c1', { intent: 'create', guestId: 'g-sli' });
  assert.equal(created.direct[0].type, 'welcome');
  assert.equal(created.reconnectAttempt, undefined, 'normal create is not a reconnect');
  const token = created.direct[0].resumeToken;
  const resumed = hello('c2', { intent: 'create', guestId: 'g-sli', resumeToken: token });
  assert.equal(resumed.reconnectAttempt, true);
  assert.equal(resumed.direct[0].type, 'welcome');
  const invalid = hello('c3', { intent: 'create', guestId: 'g-sli', resumeToken: 'invalid-token' });
  assert.equal(invalid.reconnectAttempt, true);
  assert.equal(invalid.direct[0].code, 'invalid_token');
});

check('[test-perf-003][req-ops-004] scripts/monitor-slo.mjs: slo_samples aggregates derive the four streaming metrics behind three alerts', () => {
  assert.ok(migration.includes('CREATE TABLE IF NOT EXISTS slo_samples'));
  const sql = sliQueries(1_700_000_000_000);
  assert.ok(sql.fiveMin.includes('bucket_start >= 1699999500000 AND bucket_start < 1699999800000'));
  assert.ok(sql.tenMinHist.includes('bucket_start >= 1699999200000 AND bucket_start < 1699999800000'));
  assert.ok(sql.week.includes('bucket_start >= 1699395200000'));
  const hist = LATENCY_BOUNDARIES_MS.map(() => 0);
  hist[4] = 10; // 10 frames <= 500 ms
  assert.deepEqual(
    aggregateSliMetrics({
      fiveMinRow: { commands_total: 200, commands_success: 199, reconnect_attempts: 10, reconnect_success: 9, reconnect_failures: 1 },
      histRows: [{ latency_hist_json: JSON.stringify(hist) }],
      weekRow: { reconnect_attempts: 100, reconnect_success: 97, reconnect_failures: 3 },
    }),
    {
      command_success_rate: 99.5,
      event_latency_ms: 500,
      reconnect_success_rate: 97,
      reconnect_failure_rate: 3,
    }
  );
  assert.deepEqual(aggregateSliMetrics({ fiveMinRow: null, histRows: [], weekRow: null }), {
    command_success_rate: null,
    event_latency_ms: null,
    reconnect_success_rate: null,
    reconnect_failure_rate: null,
  });
  assert.deepEqual(parseD1Rows(JSON.stringify([{ results: [{ latency_hist_json: '[]' }] }])), [
    { latency_hist_json: '[]' },
  ]);
  const findings = evaluateMetrics({
    command_success_rate: 98,
    event_latency_ms: 900,
    reconnect_failure_rate: 12,
    reconnect_success_rate: 88,
    reports_open: 10,
    archive_loss_rate: 0,
    replay_match_events_available: 100,
  });
  assert.deepEqual(
    findings.filter((finding) => finding.firing).map((finding) => finding.alert.id),
    ['p1-availability', 'p2-latency', 'p3-reconnect']
  );
});

console.log(`\n${passed} tests passed`);
