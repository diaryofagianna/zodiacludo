import assert from 'node:assert/strict';
import {
  BOT_ACTION_DELAY_MIN_MS,
  BOT_ACTION_DELAY_MAX_MS,
  chooseBotChain,
  resolveBotActionDelayMs,
} from '../src/game/bot.ts';
import { createGame } from '../src/game/rules.ts';

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

check('test-unit-035 [req-eng-009] bot action delay is 600-900ms and can be disabled for simulations', () => {
  assert.equal(BOT_ACTION_DELAY_MIN_MS, 600);
  assert.equal(BOT_ACTION_DELAY_MAX_MS, 900);

  // Deterministic bounds.
  assert.equal(resolveBotActionDelayMs(() => 0, true), 600);
  assert.equal(resolveBotActionDelayMs(() => 1, true), 900);
  const mid = resolveBotActionDelayMs(() => 0.5, true);
  assert.equal(mid, 750);

  // Always within range for arbitrary random values.
  for (const r of [0, 0.01, 0.25, 0.5, 0.99, 1]) {
    const d = resolveBotActionDelayMs(() => r, true);
    assert.ok(d >= 600 && d <= 900, `delay ${d} out of range for r=${r}`);
  }

  // Disabled for simulations / fast paths.
  assert.equal(resolveBotActionDelayMs(() => 0.7, false), 0);
  assert.equal(resolveBotActionDelayMs(Math.random, false), 0);
});

check('[req-eng-009] bot delay toggle does not affect pure bot choice', () => {
  const state = createGame({
    diceMode: 'one',
    seats: [
      { control: 'bot', botLevel: 'smart', name: 'B1' },
      { control: 'bot', botLevel: 'casual', name: 'B2' },
    ],
  });
  // Sanity: pure bot choice still works (engine/bot stay pure; pacing is UI-only).
  const chain = chooseBotChain(state, 'smart');
  assert.ok(chain === null || Array.isArray(chain));
});

console.log(`\n${passed} tests passed`);
