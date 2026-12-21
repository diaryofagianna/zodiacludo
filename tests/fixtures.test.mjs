import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EngineError,
  apply,
  assertInvariants,
  computeStateHash,
} from '../src/game/rules.ts';

const FIXTURES_DIR = path.resolve('tests/fixtures');
const EXPECTED_COUNT = 12;

const files = fs
  .readdirSync(FIXTURES_DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();

assert.equal(
  files.length,
  EXPECTED_COUNT,
  `expected ${EXPECTED_COUNT} canonical fixtures in tests/fixtures, found ${files.length}`
);

let passed = 0;
for (const file of files) {
  const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
  const beforeHash = computeStateHash(fixture.state);
  assert.equal(beforeHash, fixture.stateHashBefore, `${file}: stateHashBefore mismatch`);

  if (fixture.expected.error !== null) {
    assert.throws(
      () => apply(fixture.state, fixture.command),
      (err) => err instanceof EngineError && err.code === fixture.expected.error,
      `${file}: expected error ${fixture.expected.error}`
    );
    assert.equal(computeStateHash(fixture.state), fixture.expected.stateHash, `${file}: state mutated on error`);
  } else {
    const result = apply(fixture.state, fixture.command);
    assertInvariants(result.state, { prevSeq: fixture.state.seq, events: result.events });
    assert.deepEqual(result.events, fixture.expected.events, `${file}: events mismatch`);
    assert.equal(
      computeStateHash(result.state),
      fixture.expected.stateHash,
      `${file}: stateHash mismatch`
    );
  }

  passed += 1;
  console.log(`ok  - fixture ${fixture.name}`);
}

console.log(`${passed} canonical fixtures passed`);
