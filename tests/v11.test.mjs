import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  EngineError,
  apply,
  assertInvariants,
  computeStateHash,
  createGame,
  createSeedCommitment,
  legalMoves,
  rankSeats,
  sha256Hex,
  verifySeedReveal,
} from '../src/game/rules.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

const makeFourSeatHumanBot = () =>
  createGame({
    diceMode: 'one',
    matchId: 'v11-test',
    seed: 'seed-initial',
    seats: [
      { control: 'human', name: 'H0' },
      { control: 'human', name: 'H1' },
      { control: 'bot', botLevel: 'casual', name: 'B2' },
      { control: 'bot', botLevel: 'smart', name: 'B3' },
    ],
  });

const rollVal = (v) => () => (v - 1) / 6;

test('[req-dice-001] sha256Hex matches node:crypto and commit-reveal verifies match seed', () => {
  for (const sample of ['', 'abc', 'zodiac-ludo-seed-2026', 'việt nam tiếng trung']) {
    const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Hex(sample), expected);
  }
  const seed = 'secret-match-seed-42';
  const commitment = createSeedCommitment(seed);
  assert.equal(commitment.length, 64);
  assert.equal(verifySeedReveal(seed, commitment), true);
  assert.equal(verifySeedReveal(seed, commitment.toUpperCase()), true);
  assert.equal(verifySeedReveal('wrong-seed', commitment), false);
  assert.equal(verifySeedReveal(seed, commitment.slice(0, 32)), false);
  assert.equal(verifySeedReveal(seed, 'g'.repeat(64)), false);
  assert.equal(verifySeedReveal(seed, ''), false);

  const hashA = computeStateHash({ b: 2, a: 1, skip: undefined });
  const hashB = computeStateHash({ a: 1, b: 2 });
  assert.equal(hashA, hashB);
  assert.match(hashA, /^sha256:[0-9a-f]{64}$/);
});

test('[req-dice-001][req-eng-004] start command emits matchstarted with seedCommitment and at timestamp, rejects double start', () => {
  const initial = makeFourSeatHumanBot();
  const started = apply(initial, {
    type: 'start',
    seed: 'server-seed-99',
    firstSeat: 1,
    diceMode: 'two',
    at: 1700000001000,
  });
  assert.equal(started.events.length, 1);
  assert.equal(started.events[0].type, 'matchstarted');
  assert.equal(started.events[0].seq, 1);
  assert.equal(started.events[0].at, 1700000001000);
  assert.equal(started.state.started, true);
  assert.equal(started.state.currentSeat, 1);
  assert.equal(started.state.diceMode, 'two');
  assert.equal(started.state.seedCommitment, createSeedCommitment('server-seed-99'));
  assert.equal(verifySeedReveal('server-seed-99', started.state.seedCommitment), true);
  assertInvariants(started.state, { prevSeq: initial.seq, events: started.events });

  assert.throws(
    () => apply(started.state, { type: 'start', seed: 'another', at: 1700000002000 }),
    (err) => err instanceof EngineError && err.code === 'already_started'
  );
});

test('[req-seat-003] bot seats omit humanStatus (test-unit-054)', () => {
  const state = makeFourSeatHumanBot();
  assert.equal(state.players[0].humanStatus, 'connected');
  assert.equal(state.players[1].humanStatus, 'connected');
  assert.equal('humanStatus' in state.players[2], false);
  assert.equal('humanStatus' in state.players[3], false);
  assert.equal(state.players[2].botReason, 'configured');
  assert.equal(state.players[2].controller, 'bot');
  assert.equal(state.players[0].controller, 'human');
});

test('[req-proto-008][req-proto-009][req-seat-002][ac-22] controllerEpoch and rollId guards reject stale roll and move commands', () => {
  let state = apply(makeFourSeatHumanBot(), { type: 'start', seed: 'epoch-seed', at: 100 }).state;
  assert.throws(
    () => apply(state, { type: 'roll', rng: rollVal(6), controllerEpoch: 1, at: 101 }),
    (err) => err instanceof EngineError && err.code === 'stale_controller_epoch'
  );

  const rolled = apply(state, { type: 'roll', rng: rollVal(6), controllerEpoch: 0, at: 102 });
  state = rolled.state;
  const move = legalMoves(state)[0];
  assert.ok(move);

  assert.throws(
    () =>
      apply(state, {
        type: 'move',
        move,
        rollId: state.roll.id + 1,
        controllerEpoch: 0,
        at: 103,
      }),
    (err) => err instanceof EngineError && err.code === 'stale_roll'
  );

  assert.throws(
    () =>
      apply(state, {
        type: 'move',
        move,
        rollId: state.roll.id,
        controllerEpoch: 2,
        at: 104,
      }),
    (err) => err instanceof EngineError && err.code === 'stale_controller_epoch'
  );

  const moved = apply(state, {
    type: 'move',
    move,
    rollId: state.roll.id,
    controllerEpoch: 0,
    at: 105,
  });
  assert.equal(moved.events[0].at, 105);
  assertInvariants(moved.state, { prevSeq: state.seq, events: moved.events });
});

test('[req-seat-008][req-seat-007][ac-24] timeout is idempotent on stale expectedSeq and triggers bot takeover after 3 strikes (test-unit-048)', () => {
  let state = createGame({
    diceMode: 'one',
    matchId: 'timeout-test',
    seed: 't-seed',
    seats: [
      { control: 'human', name: 'SoloHuman' },
      { control: 'bot', botLevel: 'casual', name: 'Bot1' },
      { control: 'off' },
      { control: 'off' },
    ],
  });

  // Stale expectedSeq is a no-op (idempotent)
  const noop = apply(state, { type: 'timeout', seat: 0, expectedSeq: 999, at: 10 });
  assert.equal(noop.state, state);
  assert.equal(noop.events.length, 0);

  // Wrong seat throws invalid_command
  assert.throws(
    () => apply(state, { type: 'timeout', seat: 1, expectedSeq: state.seq, at: 11 }),
    (err) => err instanceof EngineError && err.code === 'invalid_command'
  );

  // Strike 1 & 2 leave seat 0 human-controlled
  for (let strike = 1; strike <= 2; strike++) {
    const t = apply(state, { type: 'timeout', seat: 0, expectedSeq: state.seq, at: 100 + strike });
    state = t.state;
    assert.equal(state.players[0].consecutiveTimeouts, strike);
    assert.equal(state.players[0].controller, 'human');
    assert.equal(state.players[0].controllerEpoch, 0);
    assert.equal(t.events.length, 1);
    assert.equal(t.events[0].type, 'turnended');
    assert.equal(t.events[0].at, 100 + strike);

    // Advance bot seat 1 back to seat 0
    const botT = apply(state, { type: 'timeout', seat: 1, expectedSeq: state.seq, at: 200 + strike });
    state = botT.state;
    assert.equal(state.currentSeat, 0);
  }

  // Strike 3 triggers bot takeover with controllerEpoch bump
  const prevEpochs = { 0: state.players[0].controllerEpoch };
  const third = apply(state, { type: 'timeout', seat: 0, expectedSeq: state.seq, at: 300 });
  state = third.state;
  assert.equal(third.events.length, 2);
  assert.equal(third.events[0].type, 'seatstatechanged');
  assert.equal(third.events[0].payload.controller, 'bot');
  assert.equal(third.events[0].payload.botReason, 'timeout');
  assert.equal(third.events[1].type, 'turnended');
  assert.equal(state.players[0].controller, 'bot');
  assert.equal(state.players[0].botReason, 'timeout');
  assert.equal(state.players[0].controllerEpoch, 1);
  assertInvariants(state, {
    prevSeq: third.events[0].seq - 1,
    events: third.events,
    prevControllerEpochs: prevEpochs,
  });

  // take_control rejects stale epoch and succeeds on current epoch
  assert.throws(
    () => apply(state, { type: 'take_control', seat: 0, controllerEpoch: 0, at: 301 }),
    (err) => err instanceof EngineError && err.code === 'stale_controller_epoch'
  );
  const reclaimed = apply(state, { type: 'take_control', seat: 0, controllerEpoch: 1, at: 302 });
  assert.equal(reclaimed.events.length, 1);
  assert.equal(reclaimed.events[0].type, 'seatstatechanged');
  assert.equal(reclaimed.state.players[0].controller, 'human');
  assert.equal(reclaimed.state.players[0].botReason, null);
  assert.equal(reclaimed.state.players[0].consecutiveTimeouts, 0);
  assert.equal(reclaimed.state.players[0].controllerEpoch, 2);

  // Already human-controlled rejects take_control
  assert.throws(
    () => apply(reclaimed.state, { type: 'take_control', seat: 0, controllerEpoch: 2, at: 303 }),
    (err) => err instanceof EngineError && err.code === 'cannot_take_control'
  );

  // Native bot rejects take_control
  assert.throws(
    () => apply(reclaimed.state, { type: 'take_control', seat: 1, controllerEpoch: 0, at: 304 }),
    (err) => err instanceof EngineError && err.code === 'cannot_take_control'
  );
});

test('[req-seat-008] human roll resets consecutiveTimeouts before reaching 3', () => {
  let state = createGame({
    diceMode: 'one',
    matchId: 'timeout-reset',
    seed: 'r-seed',
    seats: [
      { control: 'human', name: 'H0' },
      { control: 'bot', botLevel: 'casual', name: 'B1' },
      { control: 'off' },
      { control: 'off' },
    ],
  });
  state = apply(state, { type: 'timeout', seat: 0, expectedSeq: state.seq }).state;
  assert.equal(state.players[0].consecutiveTimeouts, 1);
  state = apply(state, { type: 'timeout', seat: 1, expectedSeq: state.seq }).state;
  state = apply(state, { type: 'roll', rng: rollVal(2) }).state;
  assert.equal(state.players[0].consecutiveTimeouts, 0);
  assert.equal(state.players[0].controller, 'human');
});

test('[req-seat-006][req-rule-018][ac-18] leave forfeits seat, ends match with remaining_human_wins, and rankSeats reads state forfeits', () => {
  const initial = makeFourSeatHumanBot();
  const res = apply(initial, { type: 'leave', seat: 0, at: 500 });
  assert.equal(res.state.phase, 'ENDED');
  assert.equal(res.state.endReason, 'finished');
  assert.equal(res.state.endDetail, 'remaining_human_wins');
  assert.equal(res.state.winner, 1);
  assert.equal(res.state.players[0].humanStatus, 'forfeited');
  assert.equal(res.state.players[0].controller, 'bot');
  assert.equal(res.state.players[0].botReason, 'forfeited');

  const eventTypes = res.events.map((e) => e.type);
  assert.deepEqual(eventTypes, ['seatstatechanged', 'matchended']);
  assertInvariants(res.state, { prevSeq: initial.seq, events: res.events });

  // rankSeats reads humanStatus === 'forfeited' directly from state without forfeitedSeats arg
  const ranking = rankSeats(res.state);
  const bySeat = Object.fromEntries(ranking.map((r) => [r.seat, r]));
  assert.equal(bySeat[1].group, 'a');
  assert.equal(bySeat[1].rank, 1);
  assert.equal(bySeat[0].group, 'b');
  assert.equal(bySeat[0].rank, 2);
  assert.equal(bySeat[2].group, 'excluded');
  assert.equal(bySeat[2].rank, null);
  assert.equal(bySeat[3].group, 'excluded');
  assert.equal(bySeat[3].rank, null);

  // Double leave rejected (match already ended)
  assert.throws(
    () => apply(res.state, { type: 'leave', seat: 0 }),
    (err) => err instanceof EngineError && err.code === 'match_finished'
  );
});

test('[req-seat-006][req-rule-004] leave with 3 humans keeps match going, skips forfeited seat, and rejects repeat leave', () => {
  let state = createGame({
    diceMode: 'one',
    matchId: 'three-humans',
    seed: 'h3',
    seats: [
      { control: 'human', name: 'H0' },
      { control: 'human', name: 'H1' },
      { control: 'human', name: 'H2' },
      { control: 'bot', botLevel: 'casual', name: 'B3' },
    ],
  });

  // H0 leaves on its turn -> turn advances to H1
  const left0 = apply(state, { type: 'leave', seat: 0, at: 1000 });
  state = left0.state;
  assert.equal(state.phase, 'ROLL');
  assert.equal(state.currentSeat, 1);
  assert.deepEqual(
    left0.events.map((e) => e.type),
    ['seatstatechanged', 'turnended']
  );

  assert.throws(
    () => apply(state, { type: 'leave', seat: 0 }),
    (err) => err instanceof EngineError && err.code === 'already_forfeited'
  );

  // Advance turns from H1 -> H2 -> B3 -> H1 (skipping forfeited H0!)
  state = apply(state, { type: 'timeout', seat: 1, expectedSeq: state.seq }).state;
  assert.equal(state.currentSeat, 2);
  state = apply(state, { type: 'timeout', seat: 2, expectedSeq: state.seq }).state;
  assert.equal(state.currentSeat, 3);
  state = apply(state, { type: 'timeout', seat: 3, expectedSeq: state.seq }).state;
  assert.equal(state.currentSeat, 1);
  assertInvariants(state);

  // Leaving a native bot seat throws invalid_command
  assert.throws(
    () => apply(state, { type: 'leave', seat: 3 }),
    (err) => err instanceof EngineError && err.code === 'invalid_command'
  );
});

test('[req-seat-006][req-rule-018] single human leaving ends match with no_human_remaining', () => {
  const initial = createGame({
    diceMode: 'one',
    matchId: 'solo-leave',
    seed: 'solo',
    seats: [
      { control: 'human', name: 'Solo' },
      { control: 'bot', botLevel: 'casual', name: 'B1' },
      { control: 'off' },
      { control: 'off' },
    ],
  });
  const res = apply(initial, { type: 'leave', seat: 0, at: 77 });
  assert.equal(res.state.phase, 'ENDED');
  assert.equal(res.state.winner, null);
  assert.equal(res.state.endDetail, 'no_human_remaining');
  assertInvariants(res.state, { prevSeq: initial.seq, events: res.events });
});

console.log(`${passed} v1.1 engine tests passed`);
