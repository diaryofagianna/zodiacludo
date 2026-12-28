import assert from 'node:assert/strict';
import {
  apply,
  createGame,
  createRngState,
  nextIntFromRngState,
  replayGame,
  rollDice,
  applyMove,
  legalMoves,
  legalChains,
  assertInvariants,
  completedPieces,
  progressPoints,
  getNextTarget,
  getStandings,
  rankSeats,
  turnCapWinner,
  computeStateHash,
  trackGlobalIndex,
  TRACK_LAST,
  GATE_INDEX,
  TURN_CAP,
} from '../src/game/rules.ts';
import { OUTER_TRACK_COORDS, SEAT_THEMES, getGlobalTrackIndex } from '../src/game/boardGeometry.ts';
import {
  chooseBotChain,
  chooseBotMove,
  computeCaptureProbability,
  scoreChain,
} from '../src/game/bot.ts';
import {
  EMPTY_PROFILE,
  encodeBoardSnapshot,
  hasReplayData,
  rebuildReplayFromCommandLog,
  recordMatch,
  winRate,
} from '../src/game/playerProfile.ts';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seqRng(values) {
  let i = 0;
  return () => {
    const v = values[i++ % values.length];
    return (v - 1) / 6 + 0.001; // maps die value -> [0,1)
  };
}

function baseGame(overrides = {}) {
  return createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    ...overrides,
  });
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok  -', name);
  } catch (e) {
    console.error('FAIL-', name);
    console.error(e);
    process.exitCode = 1;
  }
}

// 1. deploy on 6, capture opponent on start cell
test('test-unit-011 [req-rule-005][req-rule-006][req-rule-010][req-dice-011][ac-10][ac-12] deploy on 6 captures opponent sitting on start cell', () => {
  let s = baseGame();
  s = rollDice(s, seqRng([6]));
  assert.equal(s.phase, 'MOVE');
  const moves = legalMoves(s);
  assert.equal(moves.length, 4);
  assert.ok(moves.every((m) => m.kind === 'deploy' && m.toProgress === 0));
  // place opponent piece on seat0 start cell (global 0)
  const g = structuredClone(s);
  g.horses[2][0] = { ...g.horses[2][0], zone: 'TRACK', progress: 0 }; // seat2 start=26, so put o=26 -> global (26+26)%52=0
  g.horses[2][0].progress = 26;
  const m2 = legalMoves(g).find((m) => m.kind === 'deploy');
  assert.deepEqual(m2.kicks, [8]);
  const after = applyMove(g, m2);
  assert.equal(after.horses[2][0].zone, 'STABLE');
  assert.equal(after.horses[0][0].zone, 'TRACK');
  assert.equal(after.horses[0][0].progress, 0);
  // 6 grants bonus roll
  assert.equal(after.phase, 'ROLL');
  assert.equal(after.currentSeat, 0);
});

test('test-unit-011 [req-rule-006][ac-10] deploy blocked when own piece on start cell', () => {
  let s = baseGame();
  s = rollDice(s, seqRng([6]));
  const move = legalMoves(s)[0];
  s = applyMove(s, move); // deploy piece 0, bonus roll
  s = rollDice(s, seqRng([6]));
  const moves = legalMoves(s);
  const deploys = moves.filter((m) => m.kind === 'deploy');
  assert.equal(deploys.length, 0, 'no other piece may deploy onto the occupied start cell');
  assert.equal(moves.length, 1, 'only the piece already on the track can advance 6');
  assert.equal(moves[0].horseId, 0);
  assert.equal(moves[0].kind, 'track');
  assert.equal(moves[0].toProgress, 6);
});

// 2. three sixes in a row ends turn without move
test('test-unit-024 [req-dice-011][r-adr-0040] three consecutive sixes end the turn immediately', () => {
  let s = baseGame();
  s = rollDice(s, seqRng([6]));
  s = applyMove(s, legalMoves(s)[0]);
  assert.equal(s.phase, 'ROLL');
  assert.equal(s.currentSeat, 0);
  s = rollDice(s, seqRng([6]));
  s = applyMove(s, legalMoves(s)[0]);
  assert.equal(s.phase, 'ROLL');
  s = rollDice(s, seqRng([6]));
  assert.equal(s.currentSeat, 2, 'turn passes to seat 2 on third six');
  assert.equal(s.phase, 'ROLL');
  assert.equal(s.rollsThisTurn, 0);
});

// 3. movement path blocking & exact gate stop
test('test-unit-012 [req-rule-008][req-rule-012][ac-11][ac-13] track move blocked by any piece in between; cannot overshoot gate', () => {
  let s = baseGame();
  s.phase = 'MOVE';
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 3 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 8 };
  s.roll = { id: 1, dice: [5], used: [false], mode: null, reachedGate: [] };
  const moves = legalMoves(s);
  assert.equal(moves.filter((m) => m.horseId === 0).length, 0, 'o=3 + 5 = 8 occupied path');
  assert.equal(moves.filter((m) => m.horseId === 1).length, 1, 'piece at 8 can move 5');
  // overshoot gate
  const g = structuredClone(s);
  g.horses[0][0] = { ...g.horses[0][0], zone: 'TRACK', progress: 48 };
  g.horses[0][1] = { ...g.horses[0][1], zone: 'STABLE', progress: 0 };
  g.roll = { id: 2, dice: [4], used: [false], mode: null, reachedGate: [] };
  assert.equal(legalMoves(g).length, 0, '48 + 4 = 52 > 51 invalid');
  g.roll = { id: 3, dice: [3], used: [false], mode: null, reachedGate: [] };
  assert.equal(legalMoves(g).length, 1);
  assert.equal(legalMoves(g)[0].toProgress, 51);
});

// 4. gate -> home enter requires next roll; target order 6,5,4,3; cannot exceed target
test('test-unit-013 / 014 [req-rule-012][req-rule-013][req-dice-010][ac-13][ac-14][ac-21] home entry assigns targets 6,5,4,3 and blocks entry in same roll as reaching gate', () => {
  let s = baseGame();
  s.phase = 'MOVE';
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 48 };
  s.roll = { id: 1, dice: [3], used: [false], mode: null, reachedGate: [] };
  let moves = legalMoves(s);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].toProgress, 51);
  s = applyMove(s, moves[0]);
  assert.equal(s.phase, 'ROLL'); // non-6 -> next turn
  // seat 0's next turn: at gate, roll 4 -> enter home at s=4 target 6
  s.currentSeat = 0;
  s.phase = 'MOVE';
  s.roll = { id: 2, dice: [4], used: [false], mode: null, reachedGate: [] };
  moves = legalMoves(s);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].kind, 'home-enter');
  assert.equal(moves[0].toProgress, 4);
  assert.equal(moves[0].finishes, false);
  const entered = applyMove(s, moves[0]);
  assert.equal(entered.horses[0][0].target, 6);
  assert.equal(entered.horses[0][0].zone, 'FINISH');
  assert.equal(entered.horses[0][0].progress, 4);
  // next piece entering gets target 5; roll 6 invalid (> 5), roll 2 valid
  const g = structuredClone(entered);
  g.currentSeat = 0;
  g.phase = 'MOVE';
  g.horses[0][1] = { ...g.horses[0][1], zone: 'TRACK', progress: 51 };
  g.roll = { id: 3, dice: [6], used: [false], mode: null, reachedGate: [] };
  assert.equal(
    legalMoves(g).filter((m) => m.horseId === 1).length,
    0,
    'die 6 > next target 5 invalid; target 5 not consumed'
  );
  assert.equal(getNextTarget(g, 0), 5);
  g.roll = { id: 4, dice: [2], used: [false], mode: null, reachedGate: [] };
  const m = legalMoves(g).filter((x) => x.horseId === 1);
  assert.equal(m.length, 1);
  assert.equal(m[0].toProgress, 2);
  const entered2 = applyMove(g, m[0]);
  assert.equal(entered2.horses[0][1].target, 5);
  assert.equal(entered2.horses[0][1].entryOrder, 2);
  assert.equal(getNextTarget(entered2, 0), 4);
});

// 5. two-dice: sum, split maximality, bonus on doubles / 1-6
test('test-unit-029 [req-dice-004][req-dice-011][r-adr-0014][r-adr-0040] two dice: doubles allow deploy and grant bonus, capped at three rolls per turn', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s = rollDice(s, () => 0.5); // 4,4 doubles
  assert.deepEqual(s.lastDice, [4, 4]);
  assert.equal(s.phase, 'MOVE');
  assert.equal(s.rollsThisTurn, 1);
  const deploy = legalMoves(s).find((m) => m.kind === 'deploy');
  assert.ok(deploy, 'doubles allow deploying');
  assert.deepEqual(deploy.dieIndices, [0, 1]);
  s = applyMove(s, deploy); // consumes whole roll, bonus granted
  assert.equal(s.phase, 'ROLL');
  assert.equal(s.currentSeat, 0);
  assert.equal(s.rollsThisTurn, 1);
  // roll 2: 4,4 again -> start cell occupied by own piece, so use the sum move 8 -> bonus
  s = rollDice(s, () => 0.5);
  assert.equal(s.rollsThisTurn, 2);
  const sum2 = legalMoves(s).find((m) => m.kind === 'track' && m.dieIndices.length === 2);
  assert.ok(sum2, 'sum move 4+4 available');
  s = applyMove(s, sum2);
  assert.equal(s.phase, 'ROLL');
  assert.equal(s.currentSeat, 0);
  assert.equal(s.rollsThisTurn, 2);
  // roll 3: 4,4 -> sum again -> no fourth roll, turn passes
  s = rollDice(s, () => 0.5);
  assert.equal(s.rollsThisTurn, 3);
  const sum3 = legalMoves(s).find((m) => m.kind === 'track' && m.dieIndices.length === 2);
  assert.ok(sum3, 'sum move 4+4 available on third roll');
  s = applyMove(s, sum3);
  assert.equal(s.currentSeat, 2);
  assert.equal(s.rollsThisTurn, 0);
  assert.equal(s.phase, 'ROLL');
});

test('test-unit-025 [req-dice-004][req-dice-011] two dice: 1-6 pair grants bonus, deploy consumes both dice', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  const rng = seqRng([1, 6]);
  s = rollDice(s, rng);
  assert.deepEqual(s.lastDice, [1, 6]);
  const moves = legalMoves(s);
  const deploy = moves.filter((m) => m.kind === 'deploy');
  assert.equal(deploy.length, 4);
  assert.deepEqual(deploy[0].dieIndices, [0, 1]);
  const after = applyMove(s, deploy[0]);
  assert.equal(after.horses[0][0].zone, 'TRACK');
  assert.equal(after.phase, 'ROLL', '1-6 grants bonus roll');
  assert.equal(after.currentSeat, 0);
});

test('test-unit-026 [req-dice-005] two dice: sum move consumes both dice', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s.phase = 'MOVE';
  s.roll = { id: 1, dice: [2, 5], used: [false, false], mode: null, reachedGate: [] };
  const moves = legalMoves(s);
  const sum = moves.find((m) => m.dieIndices.length === 2 && m.kind === 'track');
  assert.ok(sum, 'sum move exists');
  assert.equal(sum.toProgress, 17);
  const after = applyMove(s, sum);
  assert.equal(after.roll, null);
  assert.equal(after.currentSeat, 2);
});

test('test-unit-020 [ac-20][req-dice-006][req-dice-008] two dice: maximal split chain filter rejects non-maximal first move', () => {
  // Example 4 from docs/10: dice 1 and 6; piece a at 40, piece b at 45, cells 46..51 empty
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 40 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 45 };
  s.phase = 'MOVE';
  s.roll = { id: 1, dice: [1, 6], used: [false, false], mode: null, reachedGate: [] };
  const chains = legalChains(s).filter((c) => c.length === 2);
  assert.ok(chains.length > 0);
  const firstMoves = legalMoves(s);
  // using 1 on piece b (45->46) cannot be extended by 6 (52 invalid), so it must not be offered
  const bad = firstMoves.find((m) => m.horseId === 1 && m.dieIndices.length === 1 && m.diceValues[0] === 1);
  assert.equal(bad, undefined, 'non-maximal first move rejected');
  // 1 on piece a must be allowed
  const good = firstMoves.find((m) => m.horseId === 0 && m.diceValues[0] === 1);
  assert.ok(good);
  const after = applyMove(s, good);
  assert.equal(after.phase, 'MOVE');
  assert.equal(after.roll.mode, 'split');
  const remaining = legalMoves(after);
  assert.ok(remaining.length > 0);
  assert.ok(remaining.every((m) => m.diceValues[0] === 6));
});

test('test-unit-021 [ac-21][req-dice-010] two dice: cannot enter home with second die after reaching gate in same roll', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 49 };
  s.phase = 'MOVE';
  s.roll = { id: 1, dice: [2, 3], used: [false, false], mode: null, reachedGate: [] };
  const moves = legalMoves(s);
  const toGate = moves.find((m) => m.horseId === 0 && m.toProgress === 51);
  assert.ok(toGate, '2 moves piece to gate');
  const after = applyMove(s, toGate);
  // remaining die 3: piece at gate reached this roll -> cannot enter home
  assert.equal(after.phase, 'ROLL', 'no remaining moves -> turn ends (no bonus for 2-3)');
  assert.equal(after.currentSeat, 2);
});

// 6. ranking & progress points
test('test-unit-036 [req-eng-010][req-rule-018] progress points and ranking', () => {
  let s = baseGame();
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 4 }; // 5 pts
  s.horses[0][1] = { ...s.horses[0][1], zone: 'FINISH', progress: 2, target: 6, entryOrder: 1 }; // 54
  assert.equal(progressPoints(s, 0), 59);
  assert.equal(completedPieces(s, 0), 0);
  s.horses[0][1].progress = 6; // completed -> no points
  assert.equal(progressPoints(s, 0), 5);
  assert.equal(completedPieces(s, 0), 1);
  const ranking = rankSeats(s);
  assert.equal(ranking.find((r) => r.seat === 0).rank, 1);
  assert.equal(ranking.find((r) => r.seat === 2).rank, 2);
});

test('test-unit-017 [req-rule-017][req-rule-018][ac-17][ac-18] rankSeats returns sorted order with competitive ties and excluded bots last', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty' }, // seat 0: 0 pts -> tied 3rd (wait: rank 3 after two 1sts)
      { control: 'bot', character: 'suu' },  // seat 1: bot -> excluded last with null rank
      { control: 'human', character: 'dan' }, // seat 2: 5 pts -> tied 1st
      { control: 'human', character: 'mao' }, // seat 3: 5 pts -> tied 1st
    ],
    firstSeat: 0,
    matchId: 'rank-sort',
    seed: 'rank-seed',
  });
  s.horses[2][0] = { ...s.horses[2][0], zone: 'TRACK', progress: 4 }; // 5 pts
  s.horses[3][0] = { ...s.horses[3][0], zone: 'TRACK', progress: 4 }; // 5 pts
  s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: 30 }; // bot with highest progress still excluded

  const ranking = rankSeats(s);
  assert.deepEqual(
    ranking.map((r) => ({ seat: r.seat, group: r.group, rank: r.rank, tiedRank: r.tiedRank })),
    [
      { seat: 2, group: 'a', rank: 1, tiedRank: 1 },
      { seat: 3, group: 'a', rank: 1, tiedRank: 1 },
      { seat: 0, group: 'a', rank: 3, tiedRank: 3 },
      { seat: 1, group: 'excluded', rank: null, tiedRank: null },
    ]
  );
});

// 7. random playouts with both dice modes and bot levels, invariants + termination
test('test-unit-082 [req-eng-005][req-rule-022] random playouts keep invariants and terminate (one die)', () => {
  for (let g = 0; g < 60; g++) {
    const rng = mulberry32(1000 + g);
    let s = createGame({
      diceMode: 'one',
      seats: [
        { control: 'human', character: 'ty' },
        { control: 'off' },
        { control: 'human', character: 'dan' },
        { control: 'off' },
      ],
      firstSeat: 0,
    });
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 6000) {
      if (s.phase === 'ROLL') {
        s = rollDice(s, rng);
      } else {
        const moves = legalMoves(s);
        assert.ok(moves.length > 0);
        const move = moves[Math.floor(rng() * moves.length)];
        s = applyMove(s, move);
      }
      assertInvariants(s);
      steps++;
    }
    assert.equal(s.phase, 'ENDED', 'match should end');
    assert.ok(s.turnCount <= TURN_CAP);
  }
});

test('test-unit-082 [req-eng-005][req-rule-022][req-eng-007][req-eng-008] bot playouts keep invariants and terminate (two dice, smart vs casual)', () => {
  for (let g = 0; g < 40; g++) {
    const rng = mulberry32(5000 + g);
    let s = createGame({
      diceMode: 'two',
      seats: [
        { control: 'human', character: 'ty', botLevel: 'smart' },
        { control: 'off' },
        { control: 'human', character: 'dan', botLevel: 'casual' },
        { control: 'off' },
      ],
      firstSeat: 0,
    });
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 8000) {
      if (s.phase === 'ROLL') {
        s = rollDice(s, rng);
      } else {
        const level = s.players[s.currentSeat].botLevel;
        const move = chooseBotMove(s, level, rng);
        assert.ok(move, 'bot must find a move');
        s = applyMove(s, move);
      }
      assertInvariants(s);
      steps++;
    }
    assert.equal(s.phase, 'ENDED');
  }
});

test('test-unit-082 [req-rule-003][req-rule-017][req-rule-018][req-eng-005] four-seat bot game terminates and produces ranking', () => {
  const rng = mulberry32(42);
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty', botLevel: 'smart' },
      { control: 'human', character: 'suu', botLevel: 'casual' },
      { control: 'human', character: 'dan', botLevel: 'smart' },
      { control: 'human', character: 'mao', botLevel: 'casual' },
    ],
    firstSeat: 1,
  });
  let steps = 0;
  while (s.phase !== 'ENDED' && steps < 20000) {
    if (s.phase === 'ROLL') s = rollDice(s, rng);
    else {
      const move = chooseBotMove(s, s.players[s.currentSeat].botLevel, rng);
      s = applyMove(s, move);
    }
    assertInvariants(s);
    steps++;
  }
  assert.equal(s.phase, 'ENDED');
  assert.ok(Array.isArray(s.ranking));
  assert.equal(s.ranking.length, 4);
  console.log('   4-seat game ended in', s.turnCount, 'turns, winner seat', s.winner, 'reason', s.endReason);
});

// 8. turn cap: the last base turn (TURN_CAP) ends the match, no bonus roll is issued; the standings leader wins
test('test-unit-083 [req-rule-017][req-dice-011] turn cap: no bonus roll after the last base turn ends (one die, roll 6)', () => {
  let s = baseGame();
  s.turnCount = TURN_CAP - 1; // the last base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, seqRng([6]));
  assert.equal(s.phase, 'MOVE');
  const { state: after, events } = apply(s, { type: 'move', move: legalMoves(s)[0] });
  assert.equal(after.phase, 'ENDED', 'match must end instead of granting a bonus roll');
  assert.equal(after.currentSeat, 0, 'currentSeat must stay on the seat that played the last turn');
  assert.equal(after.endReason, 'turn_cap');
  assert.equal(after.turnCount, TURN_CAP);
  assert.equal(after.bonusRollsUsed, 0);
  assert.equal(after.roll, null);
  assert.equal(after.winner, 0, 'seat 0 is the only seat with a piece on the board, so it leads the standings');
  assert.equal(after.endDetail, 'turn_cap');
  assert.equal(events.find((e) => e.type === 'turnended')?.payload.nextSeat, null);
  assert.equal(events.find((e) => e.type === 'matchended')?.payload.winner, 0);
  assert.ok(Array.isArray(after.ranking));
  assertInvariants(after, { prevSeq: s.seq, events });
});

test('test-unit-083 [req-rule-017][req-dice-011] turn cap: no bonus roll after the last base turn ends (two dice, doubles)', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.turnCount = TURN_CAP - 1; // the last base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, () => 0.5); // 4,4 doubles -> bonus eligible
  assert.deepEqual(s.lastDice, [4, 4]);
  const sum = legalMoves(s).find((m) => m.kind === 'track' && m.dieIndices.length === 2);
  assert.ok(sum, 'sum move available');
  const { state: after, events } = apply(s, { type: 'move', move: sum });
  assert.equal(after.phase, 'ENDED', 'match must end instead of granting a bonus roll');
  assert.equal(after.currentSeat, 0, 'currentSeat must stay on the seat that played the last turn');
  assert.equal(after.endReason, 'turn_cap');
  assert.equal(after.turnCount, TURN_CAP);
  assert.equal(after.bonusRollsUsed, 0);
  assert.equal(after.roll, null);
  assert.equal(after.winner, 0);
  assert.equal(events.find((e) => e.type === 'turnended')?.payload.nextSeat, null);
  assertInvariants(after, { prevSeq: s.seq, events });
});

test('test-unit-083 [req-rule-017][req-dice-011] turn cap: bonus roll still granted in the second-to-last base turn', () => {
  let s = baseGame();
  s.turnCount = TURN_CAP - 2; // the second-to-last base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, seqRng([6]));
  const after = applyMove(s, legalMoves(s)[0]);
  assert.equal(after.phase, 'ROLL');
  assert.equal(after.currentSeat, 0);
  assert.equal(after.turnCount, TURN_CAP - 2);
  assert.equal(after.bonusRollsUsed, 1);
});

function capSeats(...seats) {
  return createGame({ diceMode: 'one', seats, firstSeat: 0 });
}

test('test-unit-016 [req-rule-017][ac-17] turn cap winner: more completed pieces beats more progress points', () => {
  const s = capSeats(
    { control: 'human', character: 'ty' },
    { control: 'human', character: 'suu' },
    { control: 'off' },
    { control: 'off' }
  );
  s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 0 };
  s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: 40 };
  assert.equal(turnCapWinner(s), 0);
});

test('test-unit-016 [req-rule-017][ac-17] turn cap winner: bots are compared too, so a lone human cannot win by default', () => {
  const s = capSeats(
    { control: 'human', character: 'ty' },
    { control: 'bot', botLevel: 'casual', character: 'suu' },
    { control: 'bot', botLevel: 'casual', character: 'dan' },
    { control: 'off' }
  );
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: 40 };
  assert.equal(rankSeats(s)[0].seat, 0, 'standings table still lists the human first and leaves bots unranked');
  assert.equal(turnCapWinner(s), 1, 'but the bot that is far ahead wins at the cap');
});

test('test-unit-016 [req-rule-017][req-rule-018][ac-17][ac-18] turn cap winner: tie at the top is a draw, forfeited humans cannot win', () => {
  const tied = capSeats(
    { control: 'human', character: 'ty' },
    { control: 'human', character: 'suu' },
    { control: 'off' },
    { control: 'off' }
  );
  assert.equal(turnCapWinner(tied), null, 'nobody has moved: tied at 0/0');
  tied.horses[0][0] = { ...tied.horses[0][0], zone: 'TRACK', progress: 10 };
  tied.horses[1][0] = { ...tied.horses[1][0], zone: 'TRACK', progress: 10 };
  assert.equal(turnCapWinner(tied), null, 'equal progress points: still a draw');

  const forfeit = capSeats(
    { control: 'human', character: 'ty' },
    { control: 'off' },
    { control: 'human', character: 'dan' },
    { control: 'off' }
  );
  forfeit.players[0] = { ...forfeit.players[0], humanStatus: 'forfeited' };
  forfeit.horses[0][0] = { ...forfeit.horses[0][0], zone: 'TRACK', progress: 40 };
  forfeit.horses[2][0] = { ...forfeit.horses[2][0], zone: 'TRACK', progress: 5 };
  assert.equal(turnCapWinner(forfeit), 2, 'the forfeited seat is ahead on the board but ineligible');
});

test('test-unit-014 [req-rule-013][req-rule-014][req-dice-006][ac-14] split chain: second home entry gets the next free target, not 6 again', () => {
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.phase = 'MOVE';
  s.rollsThisTurn = 1;
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 51 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 51 };
  s.roll = { id: 1, dice: [6, 5], used: [false, false], mode: null, reachedGate: [] };

  const chains = legalChains(s);
  const chain = chains.find((c) => c.length === 2);
  assert.ok(chain, 'two pieces at the gate can enter home with 6 then 5');
  assert.deepEqual(chain.map((m) => [m.kind, m.toProgress]), [['home-enter', 6], ['home-enter', 5]]);
  // the second step must not reuse target 6 (that would land two pieces on the same slot)
  assert.deepEqual(chain[1].kicks, []);

  let t = applyMove(s, chain[0]);
  assert.deepEqual(t.horses[0].map((h) => h.target), [6, null, null, null]);
  t = applyMove(t, chain[1]);
  assert.deepEqual(t.horses[0].map((h) => h.target), [6, 5, null, null]);
  assert.equal(completedPieces(t, 0), 2);
  assertInvariants(t);
});

// 9. purity, determinism, PCG32 RNG, apply() events, replay, inv-10..inv-12
test('test-unit-031 [req-eng-002][r-adr-0002] createGame is deterministic and JSON-serializable with PCG32 rng state', () => {
  const cfg = {
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'bot', botLevel: 'smart', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  };
  const a = createGame(cfg);
  const b = createGame(cfg);
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  assert.equal(a.rng.draws, 0);
  assert.match(a.rng.state, /^[0-9a-f]{16}$/);
});

test('test-unit-030 [req-eng-001][r-adr-0002] rollDice and chooseBotMove without injected rng are deterministic via PCG32', () => {
  const cfg = {
    diceMode: 'two',
    seats: [
      { control: 'bot', botLevel: 'smart', character: 'ty' },
      { control: 'bot', botLevel: 'casual', character: 'suu' },
      { control: 'bot', botLevel: 'smart', character: 'dan' },
      { control: 'bot', botLevel: 'casual', character: 'mao' },
    ],
    firstSeat: 0,
    matchId: 'det-match',
    seed: 'fixed-seed-123',
  };

  function runWithDefaults(config) {
    let s = createGame(config);
    const commands = [];
    const allEvents = [];
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 400) {
      const prevSeq = s.seq;
      const prevEpochs = {
        0: s.players[0].controllerEpoch,
        1: s.players[1].controllerEpoch,
        2: s.players[2].controllerEpoch,
        3: s.players[3].controllerEpoch,
      };
      const cmd =
        s.phase === 'ROLL'
          ? { type: 'roll' }
          : { type: 'move', move: chooseBotMove(s, s.players[s.currentSeat].botLevel) };
      commands.push(cmd);
      const res = apply(s, cmd);
      assertInvariants(res.state, {
        prevSeq,
        events: res.events,
        prevControllerEpochs: prevEpochs,
      });
      allEvents.push(...res.events);
      s = res.state;
      steps++;
    }
    return { state: s, commands, events: allEvents };
  }

  const run1 = runWithDefaults(cfg);
  const run2 = runWithDefaults(cfg);
  assert.deepEqual(run1.state, run2.state);
  assert.deepEqual(run1.events, run2.events);
  assert.ok(run1.state.rng.draws > 0);
  assertInvariants(run1.state, { prevSeq: 0, events: run1.events });

  const replayed = replayGame(cfg, run1.commands);
  assert.deepEqual(replayed.state, run1.state);
  assert.deepEqual(replayed.events, run1.events);

  // Different seed produces a different RNG stream / roll sequence.
  const alt = runWithDefaults({ ...cfg, seed: 'other-seed-456' });
  assert.notEqual(alt.state.rng.state, run1.state.rng.state);
});

test('test-unit-031 [req-eng-002][r-adr-0002] PCG32 nextIntFromRngState respects bounds and survives JSON round-trip', () => {
  let rng = createRngState('seed-abc', 'match-1');
  const counts = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 600; i++) {
    if (i === 300) rng = JSON.parse(JSON.stringify(rng));
    const step = nextIntFromRngState(rng, 6);
    assert.ok(step.value >= 0 && step.value <= 5);
    counts[step.value] += 1;
    rng = step.rng;
  }
  assert.ok(rng.draws >= 600);
  assert.ok(counts.every((c) => c > 50));
});

test('test-unit-084 [req-eng-005] assertInvariants enforces inv-10, inv-11, and inv-12', () => {
  const s = baseGame({ matchId: 'inv-check', seed: 'inv-seed' });
  const r = apply(s, { type: 'roll', rng: seqRng([6]) });
  assertInvariants(r.state, { prevSeq: 0, events: r.events });

  // inv-10: seq mismatch
  assert.throws(
    () => assertInvariants({ ...r.state, seq: r.state.seq + 1 }, { prevSeq: 0, events: r.events }),
    /inv-10/
  );

  // inv-11: controllerEpoch decrease
  assert.throws(
    () => assertInvariants(r.state, { prevControllerEpochs: { 0: 1 } }),
    /inv-11/
  );

  // inv-12: duplicate matchended events
  const endEvent = { seq: 2, type: 'matchended', v: 1, payload: {} };
  assert.throws(
    () =>
      assertInvariants(
        { ...r.state, seq: 3 },
        {
          prevSeq: 0,
          events: [...r.events, endEvent, { ...endEvent, seq: 3 }],
        }
      ),
    /inv-12/
  );
});

test('test-unit-084 [req-eng-005] assertInvariants catches STABLE/TRACK stale fields, per-seat inv-01, inv-09, and inv-14 lastDice', () => {
  const s = baseGame({ matchId: 'inv-strict', seed: 'inv-strict-seed' });
  assertInvariants(s);

  // inv-01: uneven piece counts still totaling 16
  const uneven = structuredClone(s);
  uneven.horses[0].push(uneven.horses[1].pop());
  assert.throws(() => assertInvariants(uneven), /inv-01/);

  // inv-04 / inv-05: STABLE piece with non-zero progress or stale target
  const stableProg = structuredClone(s);
  stableProg.horses[0][0].progress = 3;
  assert.throws(() => assertInvariants(stableProg), /inv-04/);

  const stableTarget = structuredClone(s);
  stableTarget.horses[0][0].target = 6;
  assert.throws(() => assertInvariants(stableTarget), /inv-05/);

  // inv-05: TRACK piece with stale entryOrder
  const trackStale = structuredClone(s);
  trackStale.horses[0][0] = { ...trackStale.horses[0][0], zone: 'TRACK', progress: 2, entryOrder: 1 };
  assert.throws(() => assertInvariants(trackStale), /inv-05/);

  // inv-09: rollsThisTurn === 0 rejected in MOVE or during bonus ROLL
  const moveZero = structuredClone(s);
  moveZero.phase = 'MOVE';
  moveZero.rollsThisTurn = 0;
  assert.throws(() => assertInvariants(moveZero), /inv-09/);

  const bonusZero = structuredClone(s);
  bonusZero.phase = 'ROLL';
  bonusZero.bonusRollsUsed = 1;
  bonusZero.rollsThisTurn = 0;
  assert.throws(() => assertInvariants(bonusZero), /inv-09/);

  // inv-14: out-of-range lastDice
  const badLastDice = structuredClone(s);
  badLastDice.lastDice = [7];
  assert.throws(() => assertInvariants(badLastDice), /inv-14/);
});

test('test-unit-085 [req-dice-006][req-dice-008][ac-20] two dice doubles: legalChains keeps distinct tails sharing the same first move while legalMoves deduplicates', () => {
  const s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'dbl-chains',
    seed: 'dbl-seed',
  });
  s.phase = 'MOVE';
  s.rollsThisTurn = 1;
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 20 };
  s.horses[0][2] = { ...s.horses[0][2], zone: 'TRACK', progress: 30 };
  s.roll = { id: 1, dice: [4, 4], used: [false, false], mode: null, reachedGate: [] };

  const h0FirstChains = legalChains(s).filter(
    (c) => c.length === 2 && c[0].horseId === 0
  );
  const tails = new Set(h0FirstChains.map((c) => `${c[1].horseId}:${c[1].toProgress}`));
  assert.ok(tails.has('0:18'), 'tail advancing horse 0 again must be kept');
  assert.ok(tails.has('1:24'), 'tail advancing horse 1 must be kept');
  assert.ok(tails.has('2:34'), 'tail advancing horse 2 must be kept');

  const h0FirstMoves = legalMoves(s).filter(
    (m) => m.horseId === 0 && m.dieIndices.length === 1
  );
  assert.equal(h0FirstMoves.length, 1, 'legalMoves must deduplicate identical first moves');
});

test('test-unit-034 [req-dice-008][req-eng-008] scoreChain evaluates tail moves on the simulated intermediate state and chooseBotChain returns full chain', () => {
  const s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'bot', botLevel: 'smart', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'score-chain',
    seed: 'score-chain-seed',
  });
  s.phase = 'MOVE';
  s.rollsThisTurn = 1;
  // Seat 0 horse 0 at o=10 (global 10); seat 2 horse 0 at global 14 (seat2 start 26 => o=40).
  // Seat 0 horse 1 at o=15 (global 15); step 1 (die 4) kicks opponent at global 14,
  // so step 2 (die 4) landing at global 19 is no longer threatened by the kicked piece!
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 15 };
  s.horses[2][0] = { ...s.horses[2][0], zone: 'TRACK', progress: 40 };
  s.roll = { id: 1, dice: [4, 4], used: [false, false], mode: null, reachedGate: [] };

  const chain = legalChains(s).find(
    (c) => c.length === 2 && c[0].horseId === 0 && c[1].horseId === 1
  );
  assert.ok(chain, 'expected kick + advance chain');
  assert.deepEqual(chain[0].kicks, [8]);

  // Step 1: kick (+100) + 4*5 (+20) = 120.
  // Step 2 on intermediate state: 4*5 (+20), opponent at 14 was kicked (no -30 penalty),
  // and horse 0 at 14 is 5 behind horse 1 at 19 -> blocksOwnPiece (-15) => 125.
  // (On stale initial state, opponent at 14 would give -30 and horse 0 at 10 wouldn't block => 110.)
  assert.equal(scoreChain(s, chain), 125);

  const chosen = chooseBotChain(s, 'smart');
  assert.ok(chosen && chosen.length === 2);
  let cursor = s;
  for (const move of chosen) {
    const res = apply(cursor, { type: 'move', move });
    assertInvariants(res.state, { prevSeq: cursor.seq, events: res.events });
    cursor = res.state;
  }
  assert.equal(cursor.phase, 'ROLL');
});

test('test-unit-068 [r-adr-0032][req-prod-004] recordMatch keeps local pass-and-play matches in history without skewing personal stats', () => {
  let profile = EMPTY_PROFILE;
  profile = recordMatch(profile, {
    id: 'local-1',
    finishedAt: 1000,
    mode: 'local',
    players: 2,
    diceMode: 'one',
    winnerSeat: 0,
    winnerCharacter: 'dan',
    humanWon: true, // even if caller passes true, local mode must not count as a personal win
    turns: 42,
    kicks: 5,
    reason: 'finished',
  });

  assert.equal(profile.gamesPlayed, 0);
  assert.equal(profile.wins, 0);
  assert.equal(profile.kicks, 0);
  assert.equal(winRate(profile), 0);
  assert.equal(profile.history.length, 1);
  assert.equal(profile.history[0].id, 'local-1');
  assert.equal(profile.history[0].humanWon, false);

  profile = recordMatch(profile, {
    id: 'bot-1',
    finishedAt: 2000,
    mode: 'bot',
    players: 2,
    diceMode: 'two',
    winnerSeat: 0,
    winnerCharacter: 'dan',
    humanWon: true,
    turns: 30,
    kicks: 3,
    reason: 'finished',
  });
  profile = recordMatch(profile, {
    id: 'bot-2',
    finishedAt: 3000,
    mode: 'bot',
    players: 2,
    diceMode: 'two',
    winnerSeat: 2,
    winnerCharacter: 'mao',
    humanWon: false,
    turns: 35,
    kicks: 1,
    reason: 'finished',
  });

  assert.equal(profile.gamesPlayed, 2);
  assert.equal(profile.wins, 1);
  assert.equal(profile.kicks, 4);
  assert.equal(winRate(profile), 50);
  assert.equal(profile.history.length, 3);
});

test('test-unit-017 [req-rule-018][ac-18] rankSeats places forfeited human seats in group b after group a and before excluded bots', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'bot', botLevel: 'smart', character: 'suu' },
      { control: 'human', character: 'dan' },
      { control: 'human', character: 'mao' },
    ],
    firstSeat: 0,
    matchId: 'forfeit-rank',
    seed: 'forfeit-seed',
  });
  // Seat 0 (forfeited) has 2 completed pieces; seats 2 and 3 (active) tie at 0.
  s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'FINISH', progress: 5, target: 5, entryOrder: 2 };
  s.horses[1][0] = { ...s.horses[1][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };

  const ranking = rankSeats(s, new Set([0]));
  assert.deepEqual(
    ranking.map((r) => [r.seat, r.group, r.rank, r.tiedRank]),
    [
      [2, 'a', 1, 1],
      [3, 'a', 1, 1],
      [0, 'b', 3, 3],
      [1, 'excluded', null, null],
    ]
  );
});

test('test-unit-086 [req-eng-008] computeCaptureProbability matches exact 1-die and 2-dice reach and deploy odds', () => {
  // 1-die mode: seat 0 at opponent seat 2's start cell (global 26)
  const oneDie = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'prob-1',
    seed: 'prob-1',
  });
  oneDie.horses[0][0] = { ...oneDie.horses[0][0], zone: 'TRACK', progress: 26 };
  // Only deploy on 1 or 6 => 2/6
  assert.ok(Math.abs(computeCaptureProbability(oneDie, 0, 26) - 2 / 6) < 1e-9);

  // 2-dice mode: deploy on 1, 6, or double => 24/36
  const twoDice = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
    matchId: 'prob-2',
    seed: 'prob-2',
  });
  twoDice.horses[0][0] = { ...twoDice.horses[0][0], zone: 'TRACK', progress: 26 };
  assert.ok(Math.abs(computeCaptureProbability(twoDice, 0, 26) - 24 / 36) < 1e-9);

  // 2-dice mode: exact sum gap = 7 (6/36), no deploy risk
  twoDice.horses[0][0] = { ...twoDice.horses[0][0], zone: 'TRACK', progress: 10 };
  twoDice.horses[2][0] = { ...twoDice.horses[2][0], zone: 'TRACK', progress: 29 }; // global (26+29)%52 = 3
  assert.ok(Math.abs(computeCaptureProbability(twoDice, 0, 10) - 6 / 36) < 1e-9);

  // 2-dice mode: gap = 4 (single die 4 = 11 outcomes + (1,3),(2,2),(3,1) = 14/36)
  twoDice.horses[2][0] = { ...twoDice.horses[2][0], zone: 'TRACK', progress: 32 }; // global (26+32)%52 = 6
  assert.ok(Math.abs(computeCaptureProbability(twoDice, 0, 10) - 14 / 36) < 1e-9);

  // Blocker between opponent (global 6) and target (global 10) reduces risk to 0
  twoDice.horses[0][1] = { ...twoDice.horses[0][1], zone: 'TRACK', progress: 8 };
  assert.equal(computeCaptureProbability(twoDice, 0, 10), 0);
});

test('test-unit-087 [req-rule-017][req-rule-018][ac-17][ac-18] getStandings consumes state.ranking directly with tie, forfeited, and excluded flags', () => {
  const s = createGame({
    diceMode: 'one',
    seats: [
      { control: 'human', character: 'ty', name: 'Alice' },
      { control: 'bot', character: 'suu', name: 'Bot B' },
      { control: 'human', character: 'dan', name: 'Bob' },
      { control: 'human', character: 'mao', name: 'Carol' },
    ],
    firstSeat: 0,
    matchId: 'standings-1',
    seed: 'standings-1',
  });
  s.horses[2][0] = { ...s.horses[2][0], zone: 'TRACK', progress: 4 }; // 5 pts
  s.horses[3][0] = { ...s.horses[3][0], zone: 'TRACK', progress: 4 }; // 5 pts
  s.horses[1][0] = { ...s.horses[1][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };

  // Fallback when state.ranking is null
  const fallback = getStandings(s);
  assert.deepEqual(
    fallback.map((r) => ({
      seat: r.seat,
      rank: r.rank,
      group: r.group,
      isTied: r.isTied,
      isExcluded: r.isExcluded,
      isForfeited: r.isForfeited,
    })),
    [
      { seat: 2, rank: 1, group: 'a', isTied: true, isExcluded: false, isForfeited: false },
      { seat: 3, rank: 1, group: 'a', isTied: true, isExcluded: false, isForfeited: false },
      { seat: 0, rank: 3, group: 'a', isTied: false, isExcluded: false, isForfeited: false },
      { seat: 1, rank: null, group: 'excluded', isTied: false, isExcluded: true, isForfeited: false },
    ]
  );

  // Consumes explicit state.ranking (including forfeited group b) directly without re-sorting
  const explicitRanking = rankSeats(s, new Set([0]));
  const ended = {
    ...s,
    phase: 'ENDED',
    winner: null,
    endReason: 'turn_cap',
    ranking: explicitRanking,
  };
  const standings = getStandings(ended);
  assert.deepEqual(
    standings.map((r) => ({
      seat: r.seat,
      rank: r.rank,
      isTied: r.isTied,
      isForfeited: r.isForfeited,
      isExcluded: r.isExcluded,
    })),
    [
      { seat: 2, rank: 1, isTied: true, isForfeited: false, isExcluded: false },
      { seat: 3, rank: 1, isTied: true, isForfeited: false, isExcluded: false },
      { seat: 0, rank: 3, isTied: false, isForfeited: true, isExcluded: false },
      { seat: 1, rank: null, isTied: false, isForfeited: false, isExcluded: true },
    ]
  );

  // Must not override state.ranking even if local horse state differs from snapshot
  const mutatedAfterEnd = {
    ...ended,
    horses: {
      ...ended.horses,
      0: ended.horses[0].map((h, i) =>
        i === 0 ? { ...h, zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 } : h
      ),
    },
  };
  assert.deepEqual(
    getStandings(mutatedAfterEnd).map((r) => [r.seat, r.rank, r.completedPieces]),
    explicitRanking.map((r) => [r.seat, r.rank, r.completedPieces])
  );
});

test('[req-eng-007] casual bot follows full priority order including advance-further tie-break (test-unit-033)', () => {
  const makeState = (dice) => {
    const s = createGame({
      diceMode: dice.length === 1 ? 'one' : 'two',
      seats: [
        { control: 'bot', botLevel: 'casual', character: 'ty' },
        { control: 'off' },
        { control: 'human', character: 'dan' },
        { control: 'off' },
      ],
      firstSeat: 0,
      matchId: 'casual-prio',
      seed: 'casual-prio',
    });
    return {
      ...s,
      phase: 'MOVE',
      lastDice: [...dice],
      rollsThisTurn: 1,
      roll: { id: 1, dice: [...dice], used: dice.map(() => false), mode: null, reachedGate: [] },
    };
  };

  // 1) Within rank 1 (non-finishing moves), higher step count wins deterministically:
  // Dice [2, 4], single horse in home lane at s=1 with target=6 -> 1+2+4=7 > 6, so maxLen=1.
  // Legal chains are [move +2] (rank 1, 2 steps) and [move +4] (rank 1, 4 steps).
  // Casual bot MUST prefer +4 regardless of rng.
  {
    const s = makeState([2, 4]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 1, target: 6, entryOrder: 1 };
    const chosenLow = chooseBotChain(s, 'casual', () => 0);
    const chosenHigh = chooseBotChain(s, 'casual', () => 0.9999);
    assert.equal(chosenLow.length, 1);
    assert.equal(chosenLow[0].toProgress, 5, 'must prefer 4 steps over 2 steps inside rank 1');
    assert.equal(chosenHigh[0].toProgress, 5, 'step preference must not depend on rng');
  }

  // 2) Truly equal (rank=1, steps=7) chains still break ties randomly
  {
    const s = makeState([2, 5]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
    s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 20 };
    const chosenFirst = chooseBotChain(s, 'casual', () => 0);
    const chosenLast = chooseBotChain(s, 'casual', () => 0.9999);
    const stepsOfChain = (chain) =>
      chain.reduce((sum, m) => sum + m.diceValues.reduce((a, b) => a + b, 0), 0);
    assert.equal(stepsOfChain(chosenFirst), 7);
    assert.equal(stepsOfChain(chosenLast), 7);
    assert.notDeepEqual(
      chosenFirst.map((m) => [m.horseId, m.toProgress]),
      chosenLast.map((m) => [m.horseId, m.toProgress]),
      'equal rank and steps should break ties randomly'
    );
  }

  // 3) Capture (rank 5, 1 step) outranks advancing further (rank 1, 6 steps)
  {
    const s = makeState([1, 5]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
    s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 30 };
    s.horses[2][0] = { ...s.horses[2][0], zone: 'TRACK', progress: (11 - 26 + 52) % 52 };
    const chosen = chooseBotChain(s, 'casual', () => 0);
    assert.ok(chosen.some((m) => m.kicks.length > 0), 'capture outranks advancing further');
  }

  // 4) Finish (rank 4) outranks home-enter (rank 3) and deploy (rank 2)
  {
    const s = makeState([1, 6]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 5, target: 6, entryOrder: 1 };
    s.horses[0][1] = { ...s.horses[0][1], zone: 'TRACK', progress: 51 };
    s.horses[0][2] = { ...s.horses[0][2], zone: 'STABLE', progress: 0 };
    const chosen = chooseBotChain(s, 'casual', () => 0);
    assert.ok(chosen.some((m) => m.finishes), 'finish outranks home-enter and deploy');
  }

  // 5) Home-enter (rank 3) outranks deploy (rank 2)
  {
    const s = makeState([1, 6]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 51 };
    s.horses[0][1] = { ...s.horses[0][1], zone: 'STABLE', progress: 0 };
    const chosen = chooseBotChain(s, 'casual', () => 0);
    assert.ok(chosen.some((m) => m.kind === 'home-enter'), 'home-enter outranks deploy');
  }

  // 6) Deploy (rank 2) outranks plain track advance (rank 1)
  {
    const s = makeState([6]);
    s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
    s.horses[0][1] = { ...s.horses[0][1], zone: 'STABLE', progress: 0 };
    const chosen = chooseBotChain(s, 'casual', () => 0);
    assert.equal(chosen[0].kind, 'deploy', 'deploy outranks plain track move');
  }
});

test('test-unit-088 [req-eng-006] command-log replay matches replayGame and preserves legacy compatibility', () => {
  const config = {
    diceMode: 'two',
    firstSeat: 0,
    seed: 'replay-cmd-log-parity-seed',
    matchId: 'replay-test-1',
    seats: [
      { control: 'bot', botLevel: 'smart', character: 'ty', name: 'Bot 0' },
      { control: 'bot', botLevel: 'casual', character: 'suu', name: 'Bot 1' },
      { control: 'off' },
      { control: 'off' },
    ],
  };

  let state = createGame(config);
  const commands = [];
  let guard = 0;
  while (state.phase !== 'ENDED' && guard++ < TURN_CAP * 8) {
    if (state.phase === 'ROLL') {
      const cmd = { type: 'roll' };
      commands.push(cmd);
      state = apply(state, cmd).state;
    } else if (state.phase === 'MOVE') {
      const chain = chooseBotChain(state, 'casual', mulberry32(guard));
      assert.ok(chain.length > 0, 'bot must choose a legal move chain');
      const cmd = { type: 'move', move: chain[0] };
      commands.push(cmd);
      state = apply(state, cmd).state;
    }
  }

  assert.equal(state.phase, 'ENDED', 'simulated match should reach ENDED');
  const commandLog = { config, commands };
  const rebuilt = rebuildReplayFromCommandLog(commandLog);
  assert.ok(rebuilt, 'rebuildReplayFromCommandLog should succeed');
  assert.equal(rebuilt.verifiedEnded, true, 'rebuilt replay must verify ENDED state');
  assert.equal(rebuilt.events[0].kind, 'start', 'first replay event must be start');
  assert.equal(
    rebuilt.events[rebuilt.events.length - 1].kind,
    'win',
    'last replay event must be win',
  );
  assert.equal(
    rebuilt.events.length,
    commands.length + 1,
    'command-log replay must not truncate intermediate events',
  );

  const replayed = replayGame(config, commands);
  assert.deepEqual(
    rebuilt.finalState,
    replayed.state,
    'rebuilt finalState must match replayGame(config, commands).state exactly',
  );

  const legacyEvent = {
    turn: 0,
    seat: 0,
    kind: 'start',
    board: encodeBoardSnapshot(createGame(config)),
  };
  assert.equal(hasReplayData({ id: 'a', finishedAt: 1, mode: 'bot', players: 2, diceMode: 'two', winnerSeat: 0, winnerCharacter: 'ty', humanWon: false, turns: 1, kicks: 0, reason: 'finished', commandLog }), true);
  assert.equal(hasReplayData({ id: 'b', finishedAt: 1, mode: 'bot', players: 2, diceMode: 'two', winnerSeat: 0, winnerCharacter: 'ty', humanWon: false, turns: 1, kicks: 0, reason: 'finished', replay: [legacyEvent] }), true);
  assert.equal(hasReplayData({ id: 'c', finishedAt: 1, mode: 'bot', players: 2, diceMode: 'two', winnerSeat: 0, winnerCharacter: 'ty', humanWon: false, turns: 1, kicks: 0, reason: 'finished' }), false);

  const saved = recordMatch(EMPTY_PROFILE, {
    id: 'm1',
    finishedAt: Date.now(),
    mode: 'bot',
    players: 2,
    diceMode: 'two',
    winnerSeat: state.winner,
    winnerCharacter: 'ty',
    humanWon: false,
    turns: state.turnCount,
    kicks: 0,
    reason: state.endReason,
    commandLog,
    replay: [legacyEvent],
  });
  assert.equal(saved.history[0].replay, undefined, 'redundant snapshot must be dropped when commandLog exists');
  assert.equal(saved.history[0].commandLog.commands.length, commands.length, 'commandLog must be preserved untruncated');
});

// DIA-187: resolve the planned ids that the AC table and quality goals still pointed at
// (prop-001, unit-010, prop-003, unit-015, unit-022, unit-019, prop-006, prop-008).

test('test-unit-010 [req-rule-002][ac-09] start(k)=13k and gate(k)=(13k+51) mod 52 for every seat', () => {
  for (let k = 0; k < 4; k++) {
    assert.equal(SEAT_THEMES[k].startTrackIndex, 13 * k, `seat ${k} startTrackIndex`);
    assert.equal(SEAT_THEMES[k].gateTrackIndex, (13 * k + 51) % 52, `seat ${k} gateTrackIndex`);
    assert.equal(trackGlobalIndex(k, 0), 13 * k, `seat ${k} trackGlobalIndex(0)`);
    assert.equal(trackGlobalIndex(k, 51), (13 * k + 51) % 52, `seat ${k} trackGlobalIndex(51)`);
    assert.equal(getGlobalTrackIndex(k, 51), (13 * k + 51) % 52, `seat ${k} getGlobalTrackIndex(51)`);
  }
  assert.deepEqual([0, 1, 2, 3].map((k) => SEAT_THEMES[k].startTrackIndex), [0, 13, 26, 39]);
  assert.deepEqual([0, 1, 2, 3].map((k) => SEAT_THEMES[k].gateTrackIndex), [51, 12, 25, 38]);
});

test('test-prop-001 [req-rule-001][ac-08] board has 52 outer cells and at most one piece per cell', () => {
  assert.equal(OUTER_TRACK_COORDS.length, 52, '52 outer track coordinates');
  assert.equal(TRACK_LAST, 51);
  assert.equal(GATE_INDEX, 51);
  for (let g = 0; g < 30; g++) {
    const rng = mulberry32(2000 + g);
    let s = createGame({
      diceMode: 'one',
      seats: [
        { control: 'human', character: 'ty' },
        { control: 'off' },
        { control: 'human', character: 'dan' },
        { control: 'off' },
      ],
      firstSeat: 0,
    });
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 6000) {
      if (s.phase === 'ROLL') {
        s = rollDice(s, rng);
      } else {
        const moves = legalMoves(s);
        s = applyMove(s, moves[Math.floor(rng() * moves.length)]);
      }
      const cells = new Set();
      for (const seat of [0, 1, 2, 3]) {
        for (const horse of s.horses[seat]) {
          if (horse.zone !== 'TRACK') continue;
          const cell = trackGlobalIndex(seat, horse.progress);
          assert.ok(Number.isInteger(cell) && cell >= 0 && cell <= 51, `cell ${cell} within 0..51`);
          assert.ok(!cells.has(cell), `cell ${cell} holds at most one piece`);
          cells.add(cell);
        }
      }
      steps++;
    }
    assert.equal(s.phase, 'ENDED', `playout ${g} should end`);
  }
  // negative: two pieces sharing a cell must trip inv-02
  const dup = baseGame();
  dup.horses[0][0] = { ...dup.horses[0][0], zone: 'TRACK', progress: 0 };
  dup.horses[2][0] = { ...dup.horses[2][0], zone: 'TRACK', progress: 26 };
  assert.throws(() => assertInvariants(dup), /inv-02/);
});

test('test-prop-003 [req-rule-014][ac-15] home lane never overtakes (inv-07) across playouts and rejects overtaking state', () => {
  for (let g = 0; g < 30; g++) {
    const rng = mulberry32(3000 + g);
    let s = createGame({
      diceMode: 'one',
      seats: [
        { control: 'human', character: 'ty' },
        { control: 'off' },
        { control: 'human', character: 'dan' },
        { control: 'off' },
      ],
      firstSeat: 0,
    });
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 6000) {
      if (s.phase === 'ROLL') {
        s = rollDice(s, rng);
      } else {
        const moves = legalMoves(s);
        s = applyMove(s, moves[Math.floor(rng() * moves.length)]);
      }
      for (const seat of [0, 1, 2, 3]) {
        const lane = s.horses[seat]
          .filter((h) => h.zone === 'FINISH' && h.entryOrder !== null)
          .sort((a, b) => (a.entryOrder ?? 0) - (b.entryOrder ?? 0));
        for (let i = 1; i < lane.length; i++) {
          assert.ok(
            lane[i].progress < lane[i - 1].progress,
            `playout ${g} seat ${seat}: piece entering later (${lane[i].progress}) overtook earlier (${lane[i - 1].progress})`
          );
        }
      }
      steps++;
    }
    assert.equal(s.phase, 'ENDED', `playout ${g} should end`);
  }
  // negative: entryOrder 1 at progress 3 and entryOrder 2 at progress 4 is overtaking
  const bad = baseGame();
  bad.horses[0][0] = { ...bad.horses[0][0], zone: 'FINISH', progress: 3, target: 6, entryOrder: 1 };
  bad.horses[0][1] = { ...bad.horses[0][1], zone: 'FINISH', progress: 4, target: 5, entryOrder: 2 };
  assert.throws(() => assertInvariants(bad), /inv-07/);
});

test('test-unit-015 [req-rule-015][req-rule-016][ac-16] all four pieces finished ends the match with winner and matchended', () => {
  let s = baseGame();
  s.horses[0][0] = { ...s.horses[0][0], zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };
  s.horses[0][1] = { ...s.horses[0][1], zone: 'FINISH', progress: 5, target: 5, entryOrder: 2 };
  s.horses[0][2] = { ...s.horses[0][2], zone: 'FINISH', progress: 4, target: 4, entryOrder: 3 };
  s.horses[0][3] = { ...s.horses[0][3], zone: 'FINISH', progress: 2, target: 3, entryOrder: 4 };
  assert.equal(completedPieces(s, 0), 3, 'three completed before the final move');
  s = rollDice(s, seqRng([1]));
  assert.deepEqual(s.lastDice, [1]);
  const finishing = legalMoves(s).filter((m) => m.kind === 'home-move' && m.finishes);
  assert.equal(finishing.length, 1, 'exactly one finishing move with die 1');
  assert.equal(finishing[0].horseId, 3);
  const res = apply(s, { type: 'move', move: finishing[0] });
  assert.equal(res.state.phase, 'ENDED');
  assert.equal(res.state.winner, 0);
  assert.equal(res.state.endReason, 'finished');
  assert.equal(completedPieces(res.state, 0), 4);
  const ended = res.events.filter((e) => e.type === 'matchended');
  assert.equal(ended.length, 1, 'one matchended event');
  assert.equal(ended[0], res.events[res.events.length - 1], 'matchended is last');
  assert.equal(ended[0].payload.winner, 0);
  assert.equal(ended[0].payload.endReason, 'finished');
  assert.equal(res.state.ranking[0].seat, 0);
});

test('test-unit-019 [req-rule-007][req-rule-020][ac-30] die used to deploy never moves the piece that just entered the board in the same roll', () => {
  // two dice [1,5]: deploy consumes both dice; the 5 cannot move the freshly deployed piece
  let s = createGame({
    diceMode: 'two',
    seats: [
      { control: 'human', character: 'ty' },
      { control: 'off' },
      { control: 'human', character: 'dan' },
      { control: 'off' },
    ],
    firstSeat: 0,
  });
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, seqRng([1, 5]));
  assert.deepEqual(s.lastDice, [1, 5]);
  const chains = legalChains(s);
  const deployChains = chains.filter((c) => c[0].kind === 'deploy');
  assert.ok(deployChains.length > 0, 'deploy is offered');
  for (const chain of deployChains) {
    assert.equal(chain.length, 1, 'deploy consumes the whole roll: no follow-up move on the deployed piece');
    assert.deepEqual(chain[0].dieIndices, [0, 1]);
  }
  const after = applyMove(s, deployChains[0][0]);
  assert.equal(after.horses[0][1].zone, 'TRACK');
  assert.equal(after.horses[0][1].progress, 0, 'deployed piece stays at progress 0 for the whole roll');
  assert.equal(after.roll, null, 'no die left after deploy');
  assert.equal(after.currentSeat, 2, 'turn passes to the next active seat');
  for (const chain of chains.filter((c) => c[0].kind !== 'deploy')) {
    assert.ok(chain.every((m) => m.horseId !== 1), 'stable piece only enters the board via deploy');
  }
  // one die [1]: deploy is the only action; the turn ends without a second move
  let one = baseGame();
  one = rollDice(one, seqRng([1]));
  const oneDeploy = legalMoves(one).filter((m) => m.kind === 'deploy');
  assert.ok(oneDeploy.length > 0);
  const afterOne = applyMove(one, oneDeploy[0]);
  assert.equal(afterOne.horses[0][0].progress, 0);
  assert.notEqual(afterOne.phase, 'MOVE', 'no extra move after deploying with one die');
});

test('test-unit-022 [req-rule-019][ac-29] no safe cell: every seat start and gate cell can be captured', () => {
  // every outer cell is on some seat's path, so no cell is exempt from capture
  const reachable = new Set();
  for (let seat = 0; seat < 4; seat++) {
    for (let o = 0; o <= GATE_INDEX; o++) reachable.add(trackGlobalIndex(seat, o));
  }
  assert.equal(reachable.size, 52, 'all 52 outer cells lie on a seat path');
  const seatsFor = (k, oppSeat) =>
    [0, 1, 2, 3].map((seat) => ({
      control: seat === k || seat === oppSeat ? 'human' : 'off',
      character: ['ty', 'suu', 'dan', 'mao'][seat],
    }));
  for (let k = 0; k < 4; k++) {
    const oppSeat = (k + 1) % 4;
    const startCell = 13 * k;
    const gateCell = (13 * k + 51) % 52;
    // start cell of seat k: opponent sits there, seat k deploys on 6 and captures it
    let start = createGame({ diceMode: 'one', seats: seatsFor(k, oppSeat), firstSeat: k });
    start.horses[oppSeat][0] = { ...start.horses[oppSeat][0], zone: 'TRACK', progress: (startCell - 13 * oppSeat + 52) % 52 };
    start = rollDice(start, seqRng([6]));
    assert.equal(start.currentSeat, k);
    const startDeploy = legalMoves(start).find((m) => m.kind === 'deploy' && m.kicks.length === 1);
    assert.ok(startDeploy, `seat ${k} can capture on its start cell ${startCell}`);
    const afterStart = applyMove(start, startDeploy);
    assert.equal(afterStart.horses[oppSeat][0].zone, 'STABLE', `opponent kicked from start cell ${startCell}`);
    // gate cell of seat k: opponent sits on the gate, seat k lands there from progress 50 with die 1
    let gate = createGame({ diceMode: 'one', seats: seatsFor(k, oppSeat), firstSeat: k });
    gate.horses[k][0] = { ...gate.horses[k][0], zone: 'TRACK', progress: 50 };
    gate.horses[oppSeat][1] = {
      ...gate.horses[oppSeat][1],
      zone: 'TRACK',
      progress: (gateCell - 13 * oppSeat + 52) % 52,
    };
    gate = rollDice(gate, seqRng([1]));
    const gateMove = legalMoves(gate).find((m) => m.kind === 'track' && m.kicks.length === 1);
    assert.ok(gateMove, `seat ${k} can capture on its gate cell ${gateCell}`);
    const afterGate = applyMove(gate, gateMove);
    assert.equal(afterGate.horses[oppSeat][1].zone, 'STABLE', `opponent kicked from gate cell ${gateCell}`);
  }
});

test('test-prop-006 [req-eng-004] seq increases by exactly the number of events on every command', () => {
  for (let g = 0; g < 20; g++) {
    const rng = mulberry32(6000 + g);
    let s = baseGame({ matchId: `seq-${g}`, seed: `seq-seed-${g}` });
    let totalEvents = 0;
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 6000) {
      let res;
      if (s.phase === 'ROLL') {
        res = apply(s, { type: 'roll', rng });
      } else {
        const moves = legalMoves(s);
        res = apply(s, { type: 'move', move: moves[Math.floor(rng() * moves.length)] });
      }
      assert.equal(res.state.seq, s.seq + res.events.length, `state.seq after step ${steps}`);
      res.events.forEach((ev, i) => assert.equal(ev.seq, s.seq + 1 + i, `event seq ${i} after step ${steps}`));
      totalEvents += res.events.length;
      s = res.state;
      steps++;
    }
    assert.equal(s.phase, 'ENDED', `playout ${g} should end`);
    assert.equal(s.seq, totalEvents, 'final seq equals total events');
  }
});

test('test-prop-008 [req-eng-006] replaying a command log reproduces the same state hash and one final matchended', () => {
  for (let g = 0; g < 12; g++) {
    const config = {
      diceMode: 'one',
      firstSeat: 0,
      matchId: `replay-prop-${g}`,
      seed: `replay-prop-seed-${g}`,
      seats: [
        { control: 'human', character: 'ty' },
        { control: 'off' },
        { control: 'human', character: 'dan' },
        { control: 'off' },
      ],
    };
    const rollRng = mulberry32(7000 + g);
    const pickRng = mulberry32(9000 + g);
    let s = createGame(config);
    const commands = [];
    const events = [];
    let steps = 0;
    while (s.phase !== 'ENDED' && steps < 6000) {
      let cmd;
      if (s.phase === 'ROLL') {
        cmd = { type: 'roll', rng: rollRng };
      } else {
        const moves = legalMoves(s);
        cmd = { type: 'move', move: moves[Math.floor(pickRng() * moves.length)] };
      }
      commands.push(cmd);
      const res = apply(s, cmd);
      s = res.state;
      events.push(...res.events);
      steps++;
    }
    assert.equal(s.phase, 'ENDED', `playout ${g} should end`);
    const replayRng = mulberry32(7000 + g);
    const replayCommands = commands.map((c) => (c.type === 'roll' ? { type: 'roll', rng: replayRng } : c));
    const replayed = replayGame(config, replayCommands);
    assert.equal(computeStateHash(replayed.state), computeStateHash(s), 'same state hash after replay');
    assert.deepEqual(replayed.events, events, 'same event log after replay');
    const ended = replayed.events.filter((e) => e.type === 'matchended');
    assert.equal(ended.length, 1, 'matchended exactly once');
    assert.equal(ended[0], replayed.events[replayed.events.length - 1], 'matchended is the last event');
  }
});

console.log(`\n${passed} tests passed`);
