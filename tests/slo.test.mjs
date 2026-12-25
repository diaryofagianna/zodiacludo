/**
 * test-perf-003 / req-ops-004: SLO and alert policy-as-code consistency and monitor wiring.
 *
 * Checks that config/slo-alerts.json, the alert/SLO tables in docs/41, the runbook anchors,
 * the incident policy and scripts/monitor-slo.mjs + .github/workflows/slo-monitor.yml cannot
 * drift apart. Worker-side SLI instrumentation for p95 latency and reconnect remains open.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DOCS_RUNBOOK_BASE,
  RESPONSE_TEXT,
  buildAlertIssue,
  d1Queries,
  evaluateMetrics,
  evaluateRule,
  parseD1Result,
  probeSuccessRate,
} from '../scripts/monitor-slo.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const config = JSON.parse(readFileSync(path.join(root, 'config/slo-alerts.json'), 'utf8'));
const opsDoc = readFileSync(path.join(root, 'docs/41-operations-delivery.md'), 'utf8');
const monitorWorkflow = readFileSync(path.join(root, '.github/workflows/slo-monitor.yml'), 'utf8');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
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
  assert.equal(config.alerts.length, 6);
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
    ['p1-availability', 'p1-data-loss', 'p1-replay-24h', 'p2-latency', 'p2-reports', 'p3-reconnect']
  );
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
});

console.log(`\n${passed} tests passed`);
