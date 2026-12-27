/**
 * DIA-129 / req-ops-004: evaluate config/slo-alerts.json against live probes and report
 * breaches as GitHub issues carrying the owner, response time and runbook link from docs/41.
 *
 * Modes:
 *   --health          probe /health and report health_probe_success_rate (outage fails the job)
 *   --d1              query D1 via wrangler (needs Cloudflare ids + token) and derive all 6
 *                     D1 alert metrics from slo_samples, matches and reports
 *   --backup          check the latest successful d1-backup.yml run via GitHub API and derive
 *                     offsite_backup_age_hours (the 7th rule: 30-hour backup freshness)
 *   --metrics <json>  evaluate a supplied JSON object of metric values (tests / manual)
 *   --dry-run         evaluate and print without opening or closing issues
 *
 * command_success_rate, event_latency_ms (p95) and reconnect_* come from the Worker's
 * 5-minute `slo_samples` aggregation (workers/room/sloMetrics.ts, migration 0005).
 * Telemetry is best-effort: rooms with no activity in a window contribute no samples.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  LATENCY_BOUNDARIES_MS,
  SLO_BUCKET_MS,
  bucketStartFor,
  parseLatencyHist,
  percentileFromHistogram,
} from '../workers/room/sloMetrics.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
export const DOCS_RUNBOOK_BASE =
  'https://github.com/diaryofagianna/zodiacludo/blob/main/docs/41-operations-delivery.md';
export const ALERT_LABEL = 'slo-alert';
export const RESPONSE_TEXT = {
  15: '≤ 15 phút',
  60: '≤ 1 giờ',
  1440: '≤ 1 ngày',
  10080: '≤ 1 tuần',
};

export function loadConfig() {
  return JSON.parse(readFileSync(path.join(root, 'config/slo-alerts.json'), 'utf8'));
}

function formatNumber(value) {
  if (value === null || value === undefined || value === '') return 'no-data';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(2) : 'no-success-run';
}

/** Pure threshold evaluation shared by every rule in config/slo-alerts.json. */
export function evaluateRule(rule, value) {
  if (value === null || value === undefined || value === '' || Number.isNaN(Number(value))) {
    return { firing: false, reason: 'no-data' };
  }
  const observed = Number(value);
  const firing =
    rule.operator === '<'
      ? observed < rule.threshold
      : rule.operator === '>'
        ? observed > rule.threshold
        : false;
  return { firing, observed, threshold: rule.threshold, operator: rule.operator };
}

/** Percent of probes that returned HTTP 200 with the expected worker health payload. */
export function probeSuccessRate(results) {
  if (!Array.isArray(results) || results.length === 0) return null;
  return (100 * results.filter((result) => result.ok).length) / results.length;
}

export async function probeHealth(
  url,
  count = 5,
  intervalMs = 1000,
  timeoutMs = 5000,
  fetchFn = fetch
) {
  const results = [];
  for (let i = 0; i < count; i += 1) {
    if (i > 0 && intervalMs > 0) await new Promise((resolve) => setTimeout(resolve, intervalMs));
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      const data = await response.json();
      results.push({
        ok: response.status === 200 && data?.ok === true && data?.protocol === 'zodiac-ludo.v2',
        status: response.status,
      });
    } catch {
      results.push({ ok: false, status: null });
    }
  }
  return results;
}

/** Extract the first row from `wrangler d1 execute --json` output. */
export function parseD1Result(stdout) {
  const parsed = JSON.parse(stdout);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return entry?.results?.[0] ?? null;
}

/** Extract all rows from `wrangler d1 execute --json` output. */
export function parseD1Rows(stdout) {
  const parsed = JSON.parse(stdout);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return Array.isArray(entry?.results) ? entry.results : [];
}

/** SQL queries against the Worker's 5-minute `slo_samples` aggregation. */
export function sliQueries(now = Date.now()) {
  // Align to flushed 5-minute buckets: the in-progress bucket lives only in DO memory
  // until rollover, so querying `now - 5min` would almost always miss the just-flushed
  // bucket. The most recently completed bucket matches the p1 5-minute window; the two
  // most recent completed buckets match the p2 10-minute window.
  const currentBucket = bucketStartFor(now);
  const fiveMinFrom = currentBucket - SLO_BUCKET_MS;
  const tenMinFrom = currentBucket - 2 * SLO_BUCKET_MS;
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  return {
    fiveMin:
      `SELECT SUM(commands_total) AS commands_total, SUM(commands_success) AS commands_success, ` +
      `SUM(reconnect_attempts) AS reconnect_attempts, SUM(reconnect_success) AS reconnect_success, ` +
      `SUM(reconnect_failures) AS reconnect_failures FROM slo_samples ` +
      `WHERE bucket_start >= ${fiveMinFrom} AND bucket_start < ${currentBucket}`,
    tenMinHist:
      `SELECT latency_hist_json FROM slo_samples ` +
      `WHERE bucket_start >= ${tenMinFrom} AND bucket_start < ${currentBucket}`,
    week:
      `SELECT SUM(reconnect_attempts) AS reconnect_attempts, SUM(reconnect_success) AS reconnect_success, ` +
      `SUM(reconnect_failures) AS reconnect_failures FROM slo_samples WHERE bucket_start >= ${weekAgo}`,
  };
}

/** Derive the 4 Worker SLI metrics from aggregated slo_samples rows; null means no data. */
export function aggregateSliMetrics({ fiveMinRow, histRows, weekRow }) {
  const totalCommands = Number(fiveMinRow?.commands_total ?? 0);
  const latencyHist = LATENCY_BOUNDARIES_MS.map(() => 0);
  for (const row of histRows ?? []) {
    const bins = parseLatencyHist(row?.latency_hist_json);
    bins.forEach((count, index) => {
      latencyHist[index] += count;
    });
  }
  const weekAttempts = Number(weekRow?.reconnect_attempts ?? 0);
  const rate = (part, total) => (total > 0 ? (100 * Number(part ?? 0)) / total : null);
  return {
    command_success_rate: rate(fiveMinRow?.commands_success, totalCommands),
    event_latency_ms: percentileFromHistogram(latencyHist, 95),
    reconnect_success_rate: rate(weekRow?.reconnect_success, weekAttempts),
    reconnect_failure_rate: rate(weekRow?.reconnect_failures, weekAttempts),
  };
}

export function d1Queries(now = Date.now()) {
  const fiveMinAgo = now - 5 * 60 * 1000;
  const dayAgo = now - 24 * 60 * 60 * 1000;
  return [
    {
      metric: 'reports_open',
      sql: "SELECT count(*) AS reports_open FROM reports WHERE status = 'open'",
      read: (row) => row?.reports_open ?? null,
    },
    {
      metric: 'archive_loss_rate',
      sql: `SELECT count(*) AS total, sum(CASE WHEN EXISTS
        (SELECT 1 FROM match_events e WHERE e.match_id = m.id) THEN 0 ELSE 1 END) AS missing
        FROM matches m WHERE m.ended_at >= ${fiveMinAgo}`,
      read: (row) => (row?.total > 0 ? (100 * row.missing) / row.total : null),
    },
    {
      metric: 'replay_match_events_available',
      sql: `SELECT count(*) AS total, sum(CASE WHEN m.replay_expires_at > ${now}
        AND EXISTS (SELECT 1 FROM match_events e WHERE e.match_id = m.id) THEN 1 ELSE 0 END) AS available
        FROM matches m WHERE m.ended_at >= ${dayAgo}`,
      read: (row) => (row?.total > 0 ? (100 * row.available) / row.total : null),
    },
  ];
}

export function evaluateMetrics(metrics, alerts = loadConfig().alerts) {
  return alerts.map((alert) => {
    const raw = metrics[alert.metric];
    const evaluated =
      Object.hasOwn(metrics, alert.metric) && raw !== null && raw !== undefined && !Number.isNaN(Number(raw));
    return {
      alert,
      evaluated,
      ...(evaluated ? evaluateRule(alert, raw) : { firing: false, reason: 'no-data' }),
    };
  });
}

export function buildAlertIssue(alert, observed, runUrl = '') {
  const response = RESPONSE_TEXT[alert.responseMinutes] ?? `${alert.responseMinutes} phút`;
  const runbookUrl = `${DOCS_RUNBOOK_BASE}${alert.runbook}`;
  const window = alert.windowMinutes === null ? 'tức thời' : `${alert.windowMinutes} phút`;
  const body = [
    `**Mức:** ${alert.sev.toUpperCase()} (${alert.severity})`,
    `**Người nhận:** ${alert.owner}`,
    `**Thời gian phản hồi:** ${response}`,
    `**Điều kiện:** ${alert.condition}`,
    `**Giá trị đo được:** \`${alert.metric} = ${formatNumber(observed)}\` (ngưỡng ${alert.operator} ${alert.threshold}, cửa sổ ${window})`,
    `**Runbook:** [${alert.runbook.slice(1)}](${runbookUrl})`,
    runUrl ? `**Phiên giám sát:** ${runUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    title: `[SLO ${alert.severity.toUpperCase()}] ${alert.id}: ${alert.condition}`,
    body,
    labels: [ALERT_LABEL, `${ALERT_LABEL}:${alert.id}`, alert.sev],
  };
}

async function githubRequest(token, method, urlPath, body) {
  const response = await fetch(`https://api.github.com${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'zodiacludo-slo-monitor',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${method} ${urlPath}: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

/** Age in hours of the latest successful D1 off-site backup run; Infinity when none exists. */
export function backupFreshnessHours(runs, now = Date.now()) {
  const successes = (Array.isArray(runs) ? runs : [])
    .filter((run) => run?.conclusion === 'success')
    .map((run) => Date.parse(run.created_at))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => b - a);
  if (successes.length === 0) return Number.POSITIVE_INFINITY;
  return Number(((now - successes[0]) / 3_600_000).toFixed(2));
}

/** Derive offsite_backup_age_hours from GitHub Actions; null on API failure (never a false alarm). */
export async function collectBackupFreshness({
  token,
  repo,
  now = Date.now(),
  workflow = 'd1-backup.yml',
  request = githubRequest,
}) {
  if (!token || !repo) {
    console.log('Backup freshness skipped: missing GH_TOKEN / GITHUB_REPOSITORY');
    return null;
  }
  try {
    const payload = await request(
      token,
      'GET',
      `/repos/${repo}/actions/workflows/${workflow}/runs?status=success&per_page=10`
    );
    return backupFreshnessHours(payload?.workflow_runs, now);
  } catch (error) {
    console.error(`Backup freshness query failed: ${error.message}`);
    return null;
  }
}

/** Open or refresh an issue on breach; close it with a recovery comment when back within budget. */
export async function syncAlertIssues({ findings, token, repo, runUrl = '', dryRun = false }) {
  // Never close an active incident because a probe or D1 query failed to produce data.
  const active = findings.filter((finding) => finding.evaluated && finding.reason !== 'no-data');
  for (const finding of active) {
    const { alert } = finding;
    const label = `${ALERT_LABEL}:${alert.id}`;
    const payload = buildAlertIssue(alert, finding.observed, runUrl);
    if (dryRun || !token || !repo) {
      console.log(
        `${finding.firing ? 'FIRING' : 'OK    '} ${alert.id} metric=${alert.metric} observed=${formatNumber(finding.observed)} runbook=${alert.runbook}`
      );
      continue;
    }
    const [owner, name] = repo.split('/');
    const base = `/repos/${owner}/${name}`;
    const open = await githubRequest(
      token,
      'GET',
      `${base}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=5`
    );
    const issue = Array.isArray(open) ? open.find((item) => !item.pull_request) : null;
    if (finding.firing) {
      if (issue) {
        await githubRequest(token, 'PATCH', `${base}/issues/${issue.number}`, { body: payload.body });
        console.log(`updated #${issue.number} for ${alert.id}`);
      } else {
        const created = await githubRequest(token, 'POST', `${base}/issues`, {
          title: payload.title,
          body: payload.body,
          labels: payload.labels,
        });
        console.log(`opened #${created.number} for ${alert.id}`);
      }
    } else if (issue) {
      await githubRequest(token, 'PATCH', `${base}/issues/${issue.number}`, { state: 'closed' });
      await githubRequest(token, 'POST', `${base}/issues/${issue.number}/comments`, {
        body: `Đã phục hồi: \`${alert.metric} = ${formatNumber(finding.observed)}\` nằm trong ngưỡng (${alert.operator} ${alert.threshold}).`,
      });
      console.log(`closed #${issue.number} for ${alert.id}`);
    }
  }
}

/** `JSON.stringify` renders Infinity as null, which would hide the no-success-run case from the summary. */
export function serializeMetrics(metrics) {
  return JSON.stringify(metrics, (key, value) =>
    typeof value === 'number' && !Number.isFinite(value) ? formatNumber(value) : value
  );
}

function writeSummary(findings, metrics) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const lines = [
    '## SLO monitor (req-ops-004)',
    '',
    '| rule | metric | observed | firing | runbook |',
    '| --- | --- | --- | --- | --- |',
    ...findings
      .filter((finding) => finding.evaluated)
      .map(
        (finding) =>
          `| ${finding.alert.id} | \`${finding.alert.metric}\` | ${formatNumber(finding.observed)} | ${finding.firing ? 'yes' : 'no'} | ${finding.alert.runbook} |`
      ),
    '',
    `Metrics raw: \`${serializeMetrics(metrics)}\``,
    '',
  ];
  appendFileSync(summaryPath, `${lines.join('\n')}\n`);
}

function runD1Sql(sql, configPath, token) {
  return execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'DB', '--remote', '-y', '--json', '--command', sql, '--config', configPath],
    { encoding: 'utf8', env: { ...process.env, CLOUDFLARE_API_TOKEN: token } }
  );
}

function collectD1Metrics() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !databaseId || !token) {
    console.log('D1 metrics skipped: missing CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_D1_DATABASE_ID / CLOUDFLARE_API_TOKEN');
    return {};
  }
  const configPath = path.join(process.env.RUNNER_TEMP ?? os.tmpdir(), 'wrangler.slo.toml');
  execFileSync(process.execPath, [path.join(root, 'scripts/render-wrangler-config.mjs'), '--out', configPath], {
    stdio: 'inherit',
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId, CLOUDFLARE_D1_DATABASE_ID: databaseId },
  });
  const metrics = {};
  for (const query of d1Queries()) {
    try {
      metrics[query.metric] = query.read(parseD1Result(runD1Sql(query.sql, configPath, token)));
    } catch (error) {
      console.error(`D1 query failed for ${query.metric}: ${error.message}`);
      metrics[query.metric] = null;
    }
  }
  const sql = sliQueries();
  try {
    const fiveMinRow = parseD1Result(runD1Sql(sql.fiveMin, configPath, token));
    const histRows = parseD1Rows(runD1Sql(sql.tenMinHist, configPath, token));
    const weekRow = parseD1Result(runD1Sql(sql.week, configPath, token));
    Object.assign(metrics, aggregateSliMetrics({ fiveMinRow, histRows, weekRow }));
  } catch (error) {
    console.error(`D1 SLI query failed: ${error.message}`);
    for (const metric of [
      'command_success_rate',
      'event_latency_ms',
      'reconnect_success_rate',
      'reconnect_failure_rate',
    ]) {
      metrics[metric] = null;
    }
  }
  return metrics;
}

function parseArgs(argv) {
  const args = {
    health: false,
    d1: false,
    backup: false,
    dryRun: false,
    metricsInput: null,
    url: process.env.SLO_MONITOR_URL ?? 'https://zodiac-ludo-worker.diaryofagianna.workers.dev/health',
    count: Number(process.env.SLO_MONITOR_PROBES ?? 5),
    intervalMs: Number(process.env.SLO_MONITOR_INTERVAL_MS ?? 1000),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--health') args.health = true;
    else if (arg === '--d1') args.d1 = true;
    else if (arg === '--backup') args.backup = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--metrics') args.metricsInput = argv[++i];
    else if (arg === '--url') args.url = argv[++i];
    else if (arg === '--count') args.count = Number(argv[++i]);
    else if (arg === '--interval') args.intervalMs = Number(argv[++i]);
    else throw new Error(`unknown argument: ${arg}`);
  }
  return args;
}

async function main(argv) {
  const args = parseArgs(argv);
  const metrics = {};
  if (args.health) {
    const results = await probeHealth(args.url, args.count, args.intervalMs);
    metrics.health_probe_success_rate = probeSuccessRate(results);
    console.log(`health probes: ${results.filter((r) => r.ok).length}/${results.length} ok`);
  }
  if (args.d1) Object.assign(metrics, collectD1Metrics());
  if (args.backup) {
    metrics.offsite_backup_age_hours = await collectBackupFreshness({
      token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
      repo: process.env.GITHUB_REPOSITORY,
    });
  }
  if (args.metricsInput) {
    const raw = args.metricsInput.startsWith('{')
      ? args.metricsInput
      : readFileSync(path.resolve(args.metricsInput), 'utf8');
    Object.assign(metrics, JSON.parse(raw));
  }
  const findings = evaluateMetrics(metrics);
  writeSummary(findings, metrics);
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : '';
  await syncAlertIssues({
    findings,
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
    repo: process.env.GITHUB_REPOSITORY,
    runUrl,
    dryRun: args.dryRun || process.env.SLO_MONITOR_DRY_RUN === 'true',
  });
  const healthDown = args.health && metrics.health_probe_success_rate !== null && metrics.health_probe_success_rate < 100;
  return findings.some((finding) => finding.firing) || healthDown ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
