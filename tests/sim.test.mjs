import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { chooseBotChain } from '../src/game/bot.ts';
import {
  TURN_CAP,
  apply,
  assertInvariants,
  createGame,
  createRngState,
  nextIntFromRngState,
  turnCapWinner,
} from '../src/game/rules.ts';

// Ngưỡng 12 §đo chất lượng và DIA-72: thởi gian chọn nước bot p95 ≤ 5 ms
// (chỉ đo chooseBotChain, không tính apply() và không tính độ trễ UI 600–900 ms).
const DECISION_P95_BUDGET_MS = 5;
const WIN_BAND_PCT = [35, 55];
// DIA-190 / adr-0051: dải riêng cho finished.smartWinPct; một xúc xắc dùng sàn 30%.
const FINISHED_WIN_BAND_PCT = { one: [30, 55], two: [35, 55] };
// DIA-191: các mốc lượt đo "ghế dẫn đầu ở lượt N thắng chung cuộc".
const LEADER_CHECKPOINTS = [800, 1200, 1600];

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx];
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function emptyLeaderBucket() {
  return { gamesReached: 0, leaderWins: 0, ties: 0 };
}

function finalizeLeaderBucket(bucket) {
  return {
    gamesReached: bucket.gamesReached,
    leaderWins: bucket.leaderWins,
    ties: bucket.ties,
    pct: bucket.gamesReached ? round((bucket.leaderWins / bucket.gamesReached) * 100, 2) : null,
  };
}

function summarizeDecisionTimes(timesMs) {
  const sorted = [...timesMs].sort((a, b) => a - b);
  const p95Raw = percentile(sorted, 0.95);
  return {
    raw: { p50: percentile(sorted, 0.5), p95: p95Raw, max: sorted[sorted.length - 1] ?? 0 },
    summary: {
      count: sorted.length,
      p50Ms: round(percentile(sorted, 0.5)),
      p95Ms: round(p95Raw),
      maxMs: round(sorted[sorted.length - 1] ?? 0),
    },
  };
}

function turnLengthStats(turns) {
  const sorted = [...turns].sort((a, b) => a - b);
  const buckets = new Map();
  for (const t of sorted) {
    const label = t >= TURN_CAP ? `${TURN_CAP}` : `${Math.floor(t / 100) * 100}-${Math.floor(t / 100) * 100 + 99}`;
    buckets.set(label, (buckets.get(label) ?? 0) + 1);
  }
  return {
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    p50: percentile(sorted, 0.5),
    p75: percentile(sorted, 0.75),
    p95: percentile(sorted, 0.95),
    histogram: Array.from(buckets.entries()).map(([range, count]) => ({ range, count })),
  };
}

// Tagged runner so gen:traceability sees the sim/property gates (scripts/gen-traceability.mjs).
// The tag lives in the title; this helper only executes the block and prints its status.
function check(title, fn) {
  const started = Date.now();
  fn();
  console.log(`ok  - ${title} (${Date.now() - started} ms)`);
}

function playBotGame(diceMode, matchId, seed, levels, timing = null, checkpoints = []) {
  let state = createGame({
    diceMode,
    matchId,
    seed,
    seats: levels.map((botLevel, i) => ({
      control: 'bot',
      botLevel,
      name: `B${i}`,
    })),
  });
  let captures = 0;
  let blockedRolls = 0;
  let blockedTurns = 0;
  let invariantChecks = 0;
  let guard = 0;
  const leadersAtTurn = {};
  const pendingCheckpoints = new Set(checkpoints);
  const recordLeaders = (events, nextState) => {
    if (pendingCheckpoints.size === 0) return;
    for (const ev of events) {
      if (ev.type !== 'turnended') continue;
      const n = ev.payload?.turnCount;
      if (!pendingCheckpoints.has(n)) continue;
      // State right after the N-th turn ended (turnCount === N, before turn N+1 rolls).
      leadersAtTurn[n] = turnCapWinner(nextState);
      pendingCheckpoints.delete(n);
    }
  };
  while (state.phase !== 'ENDED') {
    guard += 1;
    // một lượt gốc tối đa 3 lần tung + 3 pha đi quân, nên 8 vòng lặp mỗi lượt gốc là đủ rộng
    assert.ok(guard < TURN_CAP * 8, `${matchId}: exceeded move safety guard`);
    if (state.phase === 'ROLL') {
      const res = apply(state, { type: 'roll' });
      for (const ev of res.events) {
        if (ev.type === 'rolled' && ev.payload?.skipped === true) blockedRolls += 1;
        if (ev.type === 'turnended' && ev.payload?.reason === 'no_moves') blockedTurns += 1;
      }
      assertInvariants(res.state, { prevSeq: state.seq, events: res.events });
      invariantChecks += 1;
      recordLeaders(res.events, res.state);
      state = res.state;
      continue;
    }
    const level = state.players[state.currentSeat].botLevel;
    const startedAt = performance.now();
    const chain = chooseBotChain(state, level);
    const elapsedMs = performance.now() - startedAt;
    if (timing) {
      timing.all.push(elapsedMs);
      if (level === 'smart') timing.smart.push(elapsedMs);
    }
    assert.ok(chain && chain.length > 0, `${matchId}: MOVE phase without legal chain`);
    for (const move of chain) {
      if (state.phase !== 'MOVE') break;
      const res = apply(state, { type: 'move', move });
      for (const ev of res.events) {
        if (ev.type === 'moved' && ev.payload.captured) captures += 1;
        if (ev.type === 'turnended' && ev.payload?.reason === 'no_moves') blockedTurns += 1;
      }
      assertInvariants(res.state, { prevSeq: state.seq, events: res.events });
      invariantChecks += 1;
      recordLeaders(res.events, res.state);
      state = res.state;
    }
  }
  if (state.endReason === 'turn_cap') {
    assert.equal(state.winner, turnCapWinner(state), `${matchId}: cap winner must be the standings leader`);
  }
  return {
    winner: state.winner,
    topSeat: state.ranking?.[0]?.seat ?? null,
    endReason: state.endReason,
    turns: state.turnCount,
    captures,
    blockedRolls,
    blockedTurns,
    invariantChecks,
    leadersAtTurn,
  };
}

const simulationResults = {};

function runSmartVsCasual(label, diceMode, games) {
  const turns = [];
  let finishedWins = 0;
  let finishedGames = 0;
  let wins = 0;
  let capDraws = 0;
  let turnCaps = 0;
  let turnCapSmartWins = 0;
  let totalCaptures = 0;
  let blockedTurns = 0;
  let blockedRolls = 0;
  let invariantChecks = 0;
  const winsBySeat = [0, 0, 0, 0];
  const smartWinsBySeat = [0, 0, 0, 0];
  const smartGamesBySeat = [0, 0, 0, 0];
  const timing = { all: [], smart: [] };
  const leaderStats = Object.fromEntries(
    LEADER_CHECKPOINTS.map((n) => [
      n,
      { all: emptyLeaderBucket(), finished: emptyLeaderBucket(), turnCap: emptyLeaderBucket() },
    ])
  );

  for (let i = 0; i < games; i++) {
    const smartSeat = Math.floor(i / (games / 4));
    const levels = ['casual', 'casual', 'casual', 'casual'];
    levels[smartSeat] = 'smart';
    const res = playBotGame(diceMode, `${label}-${i}`, `${label}-seed-${i}`, levels, timing, LEADER_CHECKPOINTS);
    turns.push(res.turns);
    totalCaptures += res.captures;
    blockedTurns += res.blockedTurns;
    blockedRolls += res.blockedRolls;
    invariantChecks += res.invariantChecks;
    smartGamesBySeat[smartSeat] += 1;
    for (const n of LEADER_CHECKPOINTS) {
      if (!(n in res.leadersAtTurn)) continue;
      const leader = res.leadersAtTurn[n];
      const group = res.endReason === 'turn_cap' ? 'turnCap' : 'finished';
      for (const bucket of [leaderStats[n].all, leaderStats[n][group]]) {
        bucket.gamesReached += 1;
        if (leader === null) bucket.ties += 1;
        else if (leader === res.winner) bucket.leaderWins += 1;
      }
    }
    if (res.endReason === 'turn_cap') {
      turnCaps += 1;
      if (res.winner === smartSeat) turnCapSmartWins += 1;
    } else {
      finishedGames += 1;
      if (res.winner === smartSeat) finishedWins += 1;
    }
    if (res.winner === null) capDraws += 1;
    if (res.winner !== null) winsBySeat[res.winner] += 1;
    if (res.winner === smartSeat) {
      wins += 1;
      smartWinsBySeat[smartSeat] += 1;
    }
  }
  const stats = turnLengthStats(turns);
  const smartDecision = summarizeDecisionTimes(timing.smart);
  const allDecision = summarizeDecisionTimes(timing.all);
  const winPct = (wins / games) * 100;
  const turnCapPct = (turnCaps / games) * 100;
  const inBand = winPct >= WIN_BAND_PCT[0] && winPct <= WIN_BAND_PCT[1];
  const finishedWinPct = finishedGames ? (finishedWins / finishedGames) * 100 : 0;
  const finishedBand = FINISHED_WIN_BAND_PCT[diceMode] ?? WIN_BAND_PCT;
  const finishedInBand =
    finishedGames > 0 && finishedWinPct >= finishedBand[0] && finishedWinPct <= finishedBand[1];
  const band = inBand ? 'IN ADR-0038 BAND' : 'OUTSIDE ADR-0038 BAND';
  const status = inBand ? 'ok  ' : 'warn';
  console.log(
    `${status}- ${label} (${diceMode} die, ${games} games): smartWins=${wins}/${games} (${winPct.toFixed(1)}%, ${band}), finishedWins=${finishedWins}/${finishedGames}, turnCaps=${turnCaps}/${games} (${turnCapPct.toFixed(1)}%, draws=${capDraws}), p50=${stats.p50} p75=${stats.p75} p95=${stats.p95}, blockedTurns=${blockedTurns} (${round((blockedTurns / turns.reduce((a, b) => a + b, 0)) * 100, 2)}% lượt), blockedRolls=${blockedRolls}, avgCaptures=${(totalCaptures / games).toFixed(2)}, bySeat=[${winsBySeat.join(',')}], smartWinPctBySeat=[${smartWinsBySeat.map((w, s) => round((w / smartGamesBySeat[s]) * 100, 1)).join(',')}]%, decisionP95Ms(smart/all)=${smartDecision.summary.p95Ms}/${allDecision.summary.p95Ms} (budget ≤ ${DECISION_P95_BUDGET_MS})`
  );
  console.log(
    `     ${label} finished band — finishedSmartWinPct=${finishedWinPct.toFixed(2)}% (${finishedWins}/${finishedGames}), band=${finishedBand[0]}–${finishedBand[1]}% ${finishedInBand ? 'IN BAND' : 'OUTSIDE BAND'}`
  );
  const leaderAtTurn = {
    checkpoints: LEADER_CHECKPOINTS,
    definition:
      'ghế dẫn đầu ở lượt N = turnCapWinner(state) ngay sau event turnended thứ N (turnCount === N, trước khi lượt N+1 tung); ván kết thúc trước khi hoàn tất N lượt bị loại khỏi mẫu số; ties = số ván đồng hạng ở đầu bảng tại mốc N (không có ghế dẫn đầu duy nhất)',
    byCheckpoint: Object.fromEntries(
      LEADER_CHECKPOINTS.map((n) => [
        String(n),
        {
          all: finalizeLeaderBucket(leaderStats[n].all),
          finished: finalizeLeaderBucket(leaderStats[n].finished),
          turnCap: finalizeLeaderBucket(leaderStats[n].turnCap),
        },
      ])
    ),
  };
  const leaderLine = LEADER_CHECKPOINTS.map((n) => {
    const all = leaderAtTurn.byCheckpoint[String(n)].all;
    const fin = leaderAtTurn.byCheckpoint[String(n)].finished;
    const cap = leaderAtTurn.byCheckpoint[String(n)].turnCap;
    return `N=${n}: all=${all.pct}% (${all.leaderWins}/${all.gamesReached}, ties=${all.ties}), finished=${fin.pct}% (${fin.leaderWins}/${fin.gamesReached}), turnCap=${cap.pct}% (${cap.leaderWins}/${cap.gamesReached})`;
  }).join(' | ');
  console.log(`     ${label} leaderAtTurn — ${leaderLine}`);
  assert.ok(
    inBand,
    `${label}: smart bot win rate (${winPct.toFixed(1)}%) fell outside ADR-0038 band (35%–55%)`
  );
  assert.ok(finishedGames > 0, `${label}: expected at least one finished game for the DIA-190 band check`);
  assert.ok(
    finishedInBand,
    `${label}: finished smart win rate (${finishedWinPct.toFixed(2)}%) fell outside ${finishedBand[0]}%–${finishedBand[1]}% band (adr-0051)`
  );

  const result = {
    label,
    diceMode,
    games,
    seedPattern: `${label}-seed-<0..${games - 1}>`,
    smartSeatRotation: 'Math.floor(i / (games / 4)) — 250 ván mỗi ghế cho games=1000',
    smartWins: wins,
    smartWinPct: round(winPct, 2),
    targetSmartWinPct: 40,
    winBandPct: WIN_BAND_PCT,
    inBand,
    finishedWinBandPct: finishedBand,
    finished: {
      games: finishedGames,
      pct: round((finishedGames / games) * 100, 2),
      smartWins: finishedWins,
      smartWinPct: round(finishedWinPct, 2),
      winBandPct: finishedBand,
      inBand: finishedInBand,
    },
    turnCap: {
      games: turnCaps,
      pct: round(turnCapPct, 2),
      draws: capDraws,
      smartWins: turnCapSmartWins,
      smartWinPct: turnCaps ? round((turnCapSmartWins / turnCaps) * 100, 2) : 0,
    },
    turnLength: stats,
    leaderAtTurn,
    blockedTurns,
    blockedTurnPct: round((blockedTurns / turns.reduce((a, b) => a + b, 0)) * 100, 2),
    blockedRolls,
    captures: { total: totalCaptures, avgPerGame: round(totalCaptures / games, 2) },
    winsBySeat: { counts: winsBySeat, pct: winsBySeat.map((w) => round((w / games) * 100, 2)) },
    smartWinByRotatedSeat: {
      gamesBySeat: smartGamesBySeat,
      winsBySeat: smartWinsBySeat,
      winPctBySeat: smartWinsBySeat.map((w, s) => round((w / smartGamesBySeat[s]) * 100, 2)),
    },
    decisionLatencyMs: {
      budgetP95Ms: DECISION_P95_BUDGET_MS,
      excludesUiDelayMs: '600-900',
      smart: smartDecision.summary,
      all: allDecision.summary,
    },
    invariantChecks,
  };
  simulationResults[label] = { report: result, rawDecisionP95: { smart: smartDecision.raw.p95, all: allDecision.raw.p95 } };
  return result;
}

const suiteStartedAt = performance.now();
const results = { prop004: null, sim001: null, sim002: simulationResults };

// 1. Dice fairness (test-prop-004): >= 1,000,000 PCG32 rolls, chi-square alpha=0.01 (df=5, crit=15.086)
check('[req-dice-001] test-prop-004: xúc xắc trong [1,6] và phân phối đều (chi-square α=0.01)', () => {
  const ROLLS = 1_000_000;
  const counts = [0, 0, 0, 0, 0, 0];
  let rng = createRngState('fairness-seed-2026', 'test-prop-004');
  for (let i = 0; i < ROLLS; i++) {
    const drawn = nextIntFromRngState(rng, 6);
    counts[drawn.value] += 1;
    rng = drawn.rng;
  }
  const expected = ROLLS / 6;
  const chiSquare = counts.reduce((sum, obs) => sum + ((obs - expected) ** 2) / expected, 0);
  assert.ok(chiSquare < 15.086, `chi-square ${chiSquare.toFixed(3)} exceeded critical value 15.086`);
  console.log(`     ${ROLLS} PCG32 rolls chi2=${chiSquare.toFixed(3)} (< 15.086) counts=[${counts.join(', ')}]`);
  results.prop004 = { rolls: ROLLS, chiSquare: round(chiSquare, 3), criticalValue: 15.086, counts };
});

// 2. test-sim-001: 200 4-seat casual games terminate with zero invariant violations
check('[req-eng-005] test-sim-001: 200 ván casual 4 ngườoi kết thúc 100%, 0 vi phạm bất biến', () => {
  const GAMES = 200;
  const turns = [];
  let turnCaps = 0;
  let finished = 0;
  let blockedTurns = 0;
  let blockedRolls = 0;
  let invariantChecks = 0;
  let totalCaptures = 0;
  for (let i = 0; i < GAMES; i++) {
    const res = playBotGame('one', `sim001-${i}`, `sim001-seed-${i}`, [
      'casual',
      'casual',
      'casual',
      'casual',
    ]);
    assert.ok(res.turns <= TURN_CAP);
    assert.ok(res.endReason === 'finished' || res.endReason === 'turn_cap');
    turns.push(res.turns);
    if (res.endReason === 'turn_cap') turnCaps += 1;
    else finished += 1;
    blockedTurns += res.blockedTurns;
    blockedRolls += res.blockedRolls;
    invariantChecks += res.invariantChecks;
    totalCaptures += res.captures;
  }
  const stats = turnLengthStats(turns);
  console.log(
    `     ${GAMES} casual games, 0 invariant errors (${invariantChecks} invariant checks), p50=${stats.p50} p75=${stats.p75} p95=${stats.p95} turnCaps=${turnCaps} finished=${finished} blockedTurns=${blockedTurns} avgCaptures=${(totalCaptures / GAMES).toFixed(2)}`
  );
  results.sim001 = {
    games: GAMES,
    seedPattern: 'sim001-seed-<0..199>',
    finished,
    turnCaps,
    turnLength: stats,
    blockedTurns,
    blockedRolls,
    captures: { total: totalCaptures, avgPerGame: round(totalCaptures / GAMES, 2) },
    invariantChecks,
    invariantViolations: 0,
  };
});

// 3. test-sim-002: 1,000 games (1 smart + 3 casual, rotating seat) in one-die and two-dice modes
check('[r-adr-0038][r-adr-0041] test-sim-002: 1000 ván 1 smart + 3 casual, tỷ lệ thắng smart trong dải 35–55% (adr-0038)', () => {
  runSmartVsCasual('test-sim-002-one', 'one', 1000);
  runSmartVsCasual('test-sim-002-two', 'two', 1000);
  // DIA-191: báo cáo phải có đủ ba mốc cho cả hai chế độ xúc xắc.
  for (const label of ['test-sim-002-one', 'test-sim-002-two']) {
    const report = simulationResults[label].report;
    for (const n of LEADER_CHECKPOINTS) {
      const entry = report.leaderAtTurn.byCheckpoint[String(n)];
      assert.ok(entry && entry.all.gamesReached > 0, `${label}: leaderAtTurn N=${n} has games reaching the checkpoint`);
    }
  }
});

// 4. test-sim-003: bot decision latency p95 ≤ 5 ms (DIA-72 / 12 §đo chất lượng, nền tảng cho adr-0049 main thread)
check('[r-adr-0049] test-sim-003: thởi gian chọn nước bot p95 ≤ 5 ms trong simulation (không tính delay 600–900 ms)', () => {
  for (const [label, entry] of Object.entries(simulationResults)) {
    const { rawDecisionP95, report } = entry;
    assert.ok(report.decisionLatencyMs.smart.count > report.games * 100, `${label}: enough smart decisions measured`);
    assert.ok(
      rawDecisionP95.smart <= DECISION_P95_BUDGET_MS,
      `${label}: smart decision p95 ${rawDecisionP95.smart.toFixed(3)} ms exceeded ${DECISION_P95_BUDGET_MS} ms`
    );
    assert.ok(
      rawDecisionP95.all <= DECISION_P95_BUDGET_MS,
      `${label}: overall decision p95 ${rawDecisionP95.all.toFixed(3)} ms exceeded ${DECISION_P95_BUDGET_MS} ms`
    );
  }
  const measured = Object.values(simulationResults).map(
    (e) => `${e.report.label}: smart p95=${e.report.decisionLatencyMs.smart.p95Ms} ms (max ${e.report.decisionLatencyMs.smart.maxMs} ms), all p95=${e.report.decisionLatencyMs.all.p95Ms} ms`
  );
  console.log(`     decision latency p95 ≤ ${DECISION_P95_BUDGET_MS} ms OK — ${measured.join(' | ')}`);
});

function resolveCommitSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
}

const durationMs = Math.round(performance.now() - suiteStartedAt);
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  commitSha: resolveCommitSha(),
  durationMs,
  environment: {
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.arch()}`,
    cpuModel: os.cpus()?.[0]?.model ?? 'unknown',
    ci: process.env.GITHUB_ACTIONS === 'true',
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    githubEventName: process.env.GITHUB_EVENT_NAME ?? null,
    githubRef: process.env.GITHUB_REF ?? null,
  },
  notes: [
    'Thởi gian chọn nước đo bằng performance.now() quanh chooseBotChain, không gồm apply() và không gồm độ trễ UI 600–900 ms.',
    'Ngưỡng chặn merge: p95 ≤ 5 ms (docs/12 §đo chất lượng); mô phỏng chạy trong Node trên runner CI/máy dev, không thay thế phép đo thiết bị thật.',
    'blockedRolls = số event rolled có skipped=true; blockedTurns = số event turnended với reason="no_moves" (lượt gốc kết thúc vì bị chặn).',
    'leaderAtTurn (DIA-191): ghế dẫn đầu tại lượt N = turnCapWinner(state) ngay sau event turnended thứ N; báo cáo tách theo all / finished / turnCap cho N = 800, 1200, 1600 và cho từng chế độ xúc xắc.',
    'DIA-190 / adr-0051: test-sim-002 chặn cả tỷ lệ thắng tổng (35–55%) lẫn finished.smartWinPct — hai xúc xắc 35–55%, một xúc xắc 30–55%.',
  ],
  definitions: {
    blockedRolls: 'count(rolled.payload.skipped === true)',
    blockedTurns: 'count(turnended.payload.reason === "no_moves")',
  },
  thresholds: {
    smartWinPct: { min: WIN_BAND_PCT[0], max: WIN_BAND_PCT[1], target: 40 },
    finishedSmartWinPct: {
      one: { min: FINISHED_WIN_BAND_PCT.one[0], max: FINISHED_WIN_BAND_PCT.one[1] },
      two: { min: FINISHED_WIN_BAND_PCT.two[0], max: FINISHED_WIN_BAND_PCT.two[1] },
    },
    decisionP95Ms: DECISION_P95_BUDGET_MS,
    turnCap: TURN_CAP,
  },
  testProp004: results.prop004,
  testSim001: results.sim001,
  testSim002: Object.fromEntries(Object.entries(simulationResults).map(([k, v]) => [k, v.report])),
  testSim003: {
    pass: true,
    budgetP95Ms: DECISION_P95_BUDGET_MS,
    scenarios: Object.fromEntries(
      Object.entries(simulationResults).map(([k, v]) => [k, v.report.decisionLatencyMs])
    ),
  },
};

const outIdx = process.argv.indexOf('--out');
const outPath = resolve(outIdx >= 0 && process.argv[outIdx + 1] ? process.argv[outIdx + 1] : 'reports/sim-latest.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(`\nWrote simulation JSON report to ${outPath} (commit ${report.commitSha}, ${durationMs} ms)`);
