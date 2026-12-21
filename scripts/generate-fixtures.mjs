import fs from 'node:fs';
import path from 'node:path';
import {
  EngineError,
  TURN_CAP,
  apply,
  assertInvariants,
  computeStateHash,
  createGame,
  legalMoves,
} from '../src/game/rules.ts';

const OUT_DIR = path.resolve('tests/fixtures');
fs.mkdirSync(OUT_DIR, { recursive: true });

function fourSeats() {
  return [
    { control: 'human', name: 'H0' },
    { control: 'human', name: 'H1' },
    { control: 'bot', botLevel: 'casual', name: 'B2' },
    { control: 'bot', botLevel: 'smart', name: 'B3' },
  ];
}

function twoHumanTwoBot(diceMode = 'one', matchId = 'fx') {
  return createGame({
    diceMode,
    matchId,
    seed: `${matchId}-seed`,
    seats: fourSeats(),
  });
}

function withRoll(state, dice) {
  let i = 0;
  const rng = () => (dice[i++] - 1) / 6;
  return apply(state, { type: 'roll', rng }).state;
}

function saveFixture(name, description, state, command, expected) {
  const filePath = path.join(OUT_DIR, `${name}.json`);
  const payload = {
    name,
    description,
    stateHashBefore: computeStateHash(state),
    state,
    command,
    expected,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`wrote ${name}.json`);
}

function runPositive(name, description, state, command) {
  const res = apply(state, command);
  assertInvariants(res.state, { prevSeq: state.seq, events: res.events });
  saveFixture(name, description, state, command, {
    error: null,
    events: res.events,
    stateHash: computeStateHash(res.state),
  });
}

function runNegative(name, description, state, command, expectedCode) {
  try {
    apply(state, command);
    throw new Error(`Expected EngineError(${expectedCode}) for fixture ${name}`);
  } catch (err) {
    if (!(err instanceof EngineError) || err.code !== expectedCode) {
      throw err;
    }
    saveFixture(name, description, state, command, {
      error: err.code,
      events: [],
      stateHash: computeStateHash(state),
    });
  }
}

// 001-deploy-one-six: deploy from STABLE on a 6 in one-die mode
{
  const s = withRoll(twoHumanTwoBot('one', 'fx-001'), [6]);
  const move = legalMoves(s).find((m) => m.kind === 'deploy');
  runPositive('001-deploy-one-six', 'Deploy a piece from stable to o=0 on a 6 (one die)', s, {
    type: 'move',
    move,
  });
}

// 002-start-blocked-by-own: cannot deploy onto own piece at o=0
{
  const s = twoHumanTwoBot('one', 'fx-002');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'TRACK', progress: 0, target: null, entryOrder: null };
  const rolled = withRoll(s, [6]);
  const illegalDeploy = {
    seat: 0,
    horseId: 1,
    pieceId: 1,
    kind: 'deploy',
    dieIndices: [0],
    diceValues: [6],
    toZone: 'TRACK',
    toProgress: 0,
    kicks: [],
    finishes: false,
  };
  runNegative(
    '002-start-blocked-by-own',
    'Reject deploy when seat already occupies its start cell (o=0)',
    rolled,
    { type: 'move', move: illegalDeploy },
    'illegal_move'
  );
}

// 003-no-jump: cannot jump over another piece blocking the track
{
  const s = twoHumanTwoBot('one', 'fx-003');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'TRACK', progress: 2, target: null, entryOrder: null };
  // Spare piece so roll stays in MOVE while horse 0's jump is rejected
  s.horses[0][1] = { id: 1, seat: 0, zone: 'TRACK', progress: 15, target: null, entryOrder: null };
  // Seat 1 start is global 13; seat 0 o=4 is global 4. Put opponent at global 4 (seat 1 o=43).
  s.horses[1][0] = { id: 0, seat: 1, zone: 'TRACK', progress: 43, target: null, entryOrder: null };
  const rolled = withRoll(s, [4]);
  const illegalJump = {
    seat: 0,
    horseId: 0,
    pieceId: 0,
    kind: 'track',
    dieIndices: [0],
    diceValues: [4],
    toZone: 'TRACK',
    toProgress: 6,
    kicks: [],
    finishes: false,
  };
  runNegative(
    '003-no-jump',
    'Reject track move that jumps over a blocking piece',
    rolled,
    { type: 'move', move: illegalJump },
    'illegal_move'
  );
}

// 004-capture: land directly on opponent piece and send it back to STABLE
{
  const s = twoHumanTwoBot('one', 'fx-004');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'TRACK', progress: 1, target: null, entryOrder: null };
  // Seat 0 o=5 is global 5; seat 1 o=44 is global (13+44)%52 = 5.
  s.horses[1][0] = { id: 0, seat: 1, zone: 'TRACK', progress: 44, target: null, entryOrder: null };
  const rolled = withRoll(s, [4]);
  const captureMove = legalMoves(rolled).find((m) => m.kicks.length > 0);
  runPositive('004-capture', 'Capture opponent piece by landing exactly on its cell', rolled, {
    type: 'move',
    move: captureMove,
  });
}

// 005-gate-exact: overshoot past gate (o=51) is rejected
{
  const s = twoHumanTwoBot('one', 'fx-005');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'TRACK', progress: 49, target: null, entryOrder: null };
  // Spare piece so roll stays in MOVE while horse 0's overshoot is rejected
  s.horses[0][1] = { id: 1, seat: 0, zone: 'TRACK', progress: 10, target: null, entryOrder: null };
  const rolled = withRoll(s, [4]);
  const overshoot = {
    seat: 0,
    horseId: 0,
    pieceId: 0,
    kind: 'track',
    dieIndices: [0],
    diceValues: [4],
    toZone: 'TRACK',
    toProgress: 53,
    kicks: [],
    finishes: false,
  };
  runNegative(
    '005-gate-exact',
    'Reject track move that overshoots gate (o=51)',
    rolled,
    { type: 'move', move: overshoot },
    'illegal_move'
  );
}

// 006-target-order: second piece entering home receives target 5 (after first got 6)
{
  const s = twoHumanTwoBot('one', 'fx-006');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'FINISH', progress: 6, target: 6, entryOrder: 1 };
  s.horses[0][1] = { id: 1, seat: 0, zone: 'TRACK', progress: 51, target: null, entryOrder: null };
  const rolled = withRoll(s, [5]);
  const enterMove = legalMoves(rolled).find((m) => m.kind === 'home-enter');
  runPositive('006-target-order', 'Second piece entering home lane is assigned target 5 and finishes', rolled, {
    type: 'move',
    move: enterMove,
  });
}

// 007-no-overtake: second piece in home lane cannot overtake or land on earlier piece
{
  const s = twoHumanTwoBot('one', 'fx-007');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'FINISH', progress: 3, target: 6, entryOrder: 1 };
  s.horses[0][1] = { id: 1, seat: 0, zone: 'FINISH', progress: 1, target: 5, entryOrder: 2 };
  // Spare piece so roll stays in MOVE while horse 1's overtake is rejected
  s.horses[0][2] = { id: 2, seat: 0, zone: 'TRACK', progress: 10, target: null, entryOrder: null };
  const rolled = withRoll(s, [4]);
  const overtake = {
    seat: 0,
    horseId: 1,
    pieceId: 1,
    kind: 'home-move',
    dieIndices: [0],
    diceValues: [4],
    toZone: 'FINISH',
    toProgress: 5,
    kicks: [],
    finishes: true,
  };
  runNegative(
    '007-no-overtake',
    'Reject home-lane move that overtakes an earlier-entered piece',
    rolled,
    { type: 'move', move: overtake },
    'illegal_move'
  );
}

// 008-turn-cap: ending the last base turn (TURN_CAP) ends match with endReason = turn_cap; the standings leader wins
{
  const s = twoHumanTwoBot('one', 'fx-008');
  s.turnCount = TURN_CAP - 1;
  s.seq = 10;
  s.horses[1][0] = { ...s.horses[1][0], zone: 'TRACK', progress: 5 }; // seat 1 leads the standings
  runPositive('008-turn-cap', 'Timeout on the last base turn ends match with turn_cap; standings leader (seat 1) wins', s, {
    type: 'timeout',
    seat: 0,
    expectedSeq: 10,
    at: 4000,
  });
}

// 009-forfeit-last: penultimate human leaving awards remaining_human_wins
{
  const s = twoHumanTwoBot('one', 'fx-009');
  runPositive('009-forfeit-last', 'Human forfeit leaves one human who wins immediately', s, {
    type: 'leave',
    seat: 0,
    at: 9000,
  });
}

// 010-maximal-dice: in two-dice split mode, non-maximal move is rejected
{
  const s = twoHumanTwoBot('two', 'fx-010');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'FINISH', progress: 1, target: 6, entryOrder: 1 };
  s.horses[0][1] = { id: 1, seat: 0, zone: 'TRACK', progress: 50, target: null, entryOrder: null };
  // With [1, 5]: horse 0 can use 5 (s=1->6, then 1 blocked? no, horse 1 moves 50->51).
  // Horse 1 using 5 alone would overshoot 51. Horse 0 using 1 gives s=2, horse 1 using 5 overshoots (len=1).
  // Maximal chain uses length 2 (horse 0 +5, horse 1 +1).
  const rolled = withRoll(s, [1, 5]);
  const nonMaximal = {
    seat: 0,
    horseId: 0,
    pieceId: 0,
    kind: 'home-move',
    dieIndices: [0],
    diceValues: [1],
    toZone: 'FINISH',
    toProgress: 2,
    kicks: [],
    finishes: false,
  };
  runNegative(
    '010-maximal-dice',
    'Reject non-maximal first move when a longer two-die split chain exists',
    rolled,
    { type: 'move', move: nonMaximal },
    'illegal_move'
  );
}

// 011-no-home-same-session: piece reaching gate in this session cannot enter home with second die
{
  const s = twoHumanTwoBot('two', 'fx-011');
  s.horses[0][0] = { id: 0, seat: 0, zone: 'TRACK', progress: 49, target: null, entryOrder: null };
  // Spare piece so roll session stays in MOVE after horse 0 reaches gate (51)
  s.horses[0][1] = { id: 1, seat: 0, zone: 'TRACK', progress: 10, target: null, entryOrder: null };
  const rolled = withRoll(s, [2, 3]);
  // Move horse 0 from 49 -> 51 using die index 0 (value 2)
  const toGate = legalMoves(rolled).find(
    (m) => m.horseId === 0 && m.dieIndices.length === 1 && m.diceValues[0] === 2
  );
  const afterGate = apply(rolled, { type: 'move', move: toGate }).state;
  const illegalEnter = {
    seat: 0,
    horseId: 0,
    pieceId: 0,
    kind: 'home-enter',
    dieIndices: [1],
    diceValues: [3],
    toZone: 'FINISH',
    toProgress: 3,
    kicks: [],
    finishes: false,
  };
  runNegative(
    '011-no-home-same-session',
    'Reject home entry with second die after reaching gate in the same roll session',
    afterGate,
    { type: 'move', move: illegalEnter },
    'illegal_move'
  );
}

// 012-take-control: human reclaims seat after timeout bot takeover
{
  const s = twoHumanTwoBot('one', 'fx-012');
  s.players[0].controller = 'bot';
  s.players[0].botReason = 'timeout';
  s.players[0].controllerEpoch = 1;
  s.players[0].consecutiveTimeouts = 3;
  runPositive('012-take-control', 'Human reclaims bot-controlled seat and increments controllerEpoch', s, {
    type: 'take_control',
    seat: 0,
    controllerEpoch: 1,
    at: 12000,
  });
}
