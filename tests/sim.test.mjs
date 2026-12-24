import assert from 'node:assert/strict';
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

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx];
}

// Tagged runner so gen:traceability sees the sim/property gates (scripts/gen-traceability.mjs).
// The tag lives in the title; this helper only executes the block and prints its status.
function check(title, fn) {
  const started = Date.now();
  fn();
  console.log(`ok  - ${title} (${Date.now() - started} ms)`);
}

function playBotGame(diceMode, matchId, seed, levels) {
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
  let guard = 0;
  while (state.phase !== 'ENDED') {
    guard += 1;
    // một lượt gốc tối đa 3 lần tung + 3 pha đi quân, nên 8 vòng lặp mỗi lượt gốc là đủ rộng
    assert.ok(guard < TURN_CAP * 8, `${matchId}: exceeded move safety guard`);
    if (state.phase === 'ROLL') {
      const res = apply(state, { type: 'roll' });
      assertInvariants(res.state, { prevSeq: state.seq, events: res.events });
      state = res.state;
      continue;
    }
    const level = state.players[state.currentSeat].botLevel;
    const chain = chooseBotChain(state, level);
    assert.ok(chain && chain.length > 0, `${matchId}: MOVE phase without legal chain`);
    for (const move of chain) {
      if (state.phase !== 'MOVE') break;
      const res = apply(state, { type: 'move', move });
      for (const ev of res.events) {
        if (ev.type === 'moved' && ev.payload.captured) captures += 1;
      }
      assertInvariants(res.state, { prevSeq: state.seq, events: res.events });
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
  };
}

function runSmartVsCasual(label, diceMode, games) {
  const turns = [];
  let finishedWins = 0;
  let finishedGames = 0;
  let wins = 0;
  let capDraws = 0;
  let turnCaps = 0;
  let totalCaptures = 0;
  const winsBySeat = [0, 0, 0, 0];

  for (let i = 0; i < games; i++) {
    const smartSeat = Math.floor(i / (games / 4));
    const levels = ['casual', 'casual', 'casual', 'casual'];
    levels[smartSeat] = 'smart';
    const res = playBotGame(diceMode, `${label}-${i}`, `${label}-seed-${i}`, levels);
    turns.push(res.turns);
    totalCaptures += res.captures;
    if (res.endReason === 'turn_cap') {
      turnCaps += 1;
    } else {
      finishedGames += 1;
      if (res.winner === smartSeat) finishedWins += 1;
    }
    if (res.winner === null) capDraws += 1;
    if (res.winner === smartSeat) {
      wins += 1;
      winsBySeat[smartSeat] += 1;
    }
  }
  turns.sort((a, b) => a - b);
  const winPct = (wins / games) * 100;
  const turnCapPct = (turnCaps / games) * 100;
  const inBand = winPct >= 35 && winPct <= 55;
  const band = inBand ? 'IN ADR-0038 BAND' : 'OUTSIDE ADR-0038 BAND';
  const status = inBand ? 'ok  ' : 'warn';
  console.log(
    `${status}- ${label} (${diceMode} die, ${games} games): smartWins=${wins}/${games} (${winPct.toFixed(1)}%, ${band}), finishedWins=${finishedWins}/${finishedGames}, turnCaps=${turnCaps}/${games} (${turnCapPct.toFixed(1)}%, draws=${capDraws}), p50=${percentile(turns, 0.5)} p75=${percentile(turns, 0.75)} p95=${percentile(turns, 0.95)}, avgCaptures=${(totalCaptures / games).toFixed(2)}, bySeat=[${winsBySeat.join(',')}]`
  );
  assert.ok(
    inBand,
    `${label}: smart bot win rate (${winPct.toFixed(1)}%) fell outside ADR-0038 band (35%–55%)`
  );
  return { winPct, turnCapPct, finishedWins, finishedGames, turnCaps };
}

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
});

// 2. test-sim-001: 200 4-seat casual games terminate with zero invariant violations
check('[req-eng-005] test-sim-001: 200 ván casual 4 người kết thúc 100%, 0 vi phạm bất biến', () => {
  const GAMES = 200;
  const turns = [];
  let turnCaps = 0;
  for (let i = 0; i < GAMES; i++) {
    const res = playBotGame('one', `sim001-${i}`, `sim001-seed-${i}`, [
      'casual',
      'casual',
      'casual',
      'casual',
    ]);
    assert.ok(res.turns <= TURN_CAP);
    turns.push(res.turns);
    if (res.endReason === 'turn_cap') turnCaps += 1;
  }
  turns.sort((a, b) => a - b);
  console.log(
    `     ${GAMES} casual games, 0 invariant errors, p50=${percentile(turns, 0.5)} p75=${percentile(turns, 0.75)} p95=${percentile(turns, 0.95)} turnCaps=${turnCaps}`
  );
});

// 3. test-sim-002: 1,000 games (1 smart + 3 casual, rotating seat) in one-die and two-dice modes
check('[r-adr-0038][r-adr-0041] test-sim-002: 1000 ván 1 smart + 3 casual, tỷ lệ thắng smart trong dải 35–55% (adr-0038)', () => {
  runSmartVsCasual('test-sim-002-one', 'one', 1000);
  runSmartVsCasual('test-sim-002-two', 'two', 1000);
});
