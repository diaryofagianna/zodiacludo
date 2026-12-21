import assert from 'node:assert/strict';
import {
  createGame,
  rollDice,
  applyMove,
  legalMoves,
  legalChains,
  assertInvariants,
  completedPieces,
  progressPoints,
  getNextTarget,
  rankSeats,
  TURN_CAP,
} from '../src/game/rules.ts';
import { chooseBotMove } from '../src/game/bot.ts';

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
test('deploy on 6 captures opponent sitting on start cell', () => {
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

test('deploy blocked when own piece on start cell', () => {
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
test('three consecutive sixes end the turn immediately', () => {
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
test('track move blocked by any piece in between; cannot overshoot gate', () => {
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
test('home entry assigns targets 6,5,4,3 and blocks entry in same roll as reaching gate', () => {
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
test('two dice: doubles allow deploy and grant bonus, capped at three rolls per turn', () => {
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

test('two dice: 1-6 pair grants bonus, deploy consumes both dice', () => {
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

test('two dice: sum move consumes both dice', () => {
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

test('two dice: maximal split chain filter rejects non-maximal first move', () => {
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

test('two dice: cannot enter home with second die after reaching gate in same roll', () => {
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
test('progress points and ranking', () => {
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

// 7. random playouts with both dice modes and bot levels, invariants + termination
test('random playouts keep invariants and terminate (one die)', () => {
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

test('bot playouts keep invariants and terminate (two dice, smart vs casual)', () => {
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

test('four-seat bot game terminates and produces ranking', () => {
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

// 8. turn cap: the 400th base turn ends the match, no bonus roll is issued
test('turn cap: no bonus roll after the 400th base turn ends (one die, roll 6)', () => {
  let s = baseGame();
  s.turnCount = TURN_CAP - 1; // the 400th base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, seqRng([6]));
  assert.equal(s.phase, 'MOVE');
  const after = applyMove(s, legalMoves(s)[0]);
  assert.equal(after.phase, 'ENDED', 'match must end instead of granting a bonus roll');
  assert.equal(after.endReason, 'turn_cap');
  assert.equal(after.turnCount, TURN_CAP);
  assert.equal(after.bonusRollsUsed, 0);
  assert.equal(after.roll, null);
  assert.equal(after.winner, null);
  assert.ok(Array.isArray(after.ranking));
  assertInvariants(after);
});

test('turn cap: no bonus roll after the 400th base turn ends (two dice, doubles)', () => {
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
  s.turnCount = TURN_CAP - 1; // the 400th base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, () => 0.5); // 4,4 doubles -> bonus eligible
  assert.deepEqual(s.lastDice, [4, 4]);
  const sum = legalMoves(s).find((m) => m.kind === 'track' && m.dieIndices.length === 2);
  assert.ok(sum, 'sum move available');
  const after = applyMove(s, sum);
  assert.equal(after.phase, 'ENDED', 'match must end instead of granting a bonus roll');
  assert.equal(after.endReason, 'turn_cap');
  assert.equal(after.turnCount, TURN_CAP);
  assert.equal(after.bonusRollsUsed, 0);
  assert.equal(after.roll, null);
  assertInvariants(after);
});

test('turn cap: bonus roll still granted in the 399th base turn', () => {
  let s = baseGame();
  s.turnCount = TURN_CAP - 2; // the 399th base turn is in progress
  s.horses[0][0] = { ...s.horses[0][0], zone: 'TRACK', progress: 10 };
  s = rollDice(s, seqRng([6]));
  const after = applyMove(s, legalMoves(s)[0]);
  assert.equal(after.phase, 'ROLL');
  assert.equal(after.currentSeat, 0);
  assert.equal(after.turnCount, TURN_CAP - 2);
  assert.equal(after.bonusRollsUsed, 1);
});

test('split chain: second home entry gets the next free target, not 6 again', () => {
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

console.log(`\n${passed} tests passed`);
