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

const requiredReqIds = [
  'req-rule-001','req-rule-002','req-rule-003','req-rule-004','req-rule-005','req-rule-006','req-rule-007','req-rule-008','req-rule-009','req-rule-010',
  'req-rule-011','req-rule-012','req-rule-013','req-rule-014','req-rule-015','req-rule-016','req-rule-017','req-rule-018','req-rule-019','req-rule-020',
  'req-rule-021','req-rule-022',
  'req-dice-001','req-dice-002','req-dice-003','req-dice-004','req-dice-005','req-dice-006','req-dice-007','req-dice-008','req-dice-009','req-dice-010','req-dice-011',
  'req-seat-001','req-seat-002','req-seat-003','req-seat-004','req-seat-005','req-seat-006','req-seat-007','req-seat-008','req-seat-009','req-seat-010','req-seat-011',
];
const coveredReqIds = new Set();

let passed = 0;
for (const file of files) {
  const fixture = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
  const beforeHash = computeStateHash(fixture.state);
  assert.equal(beforeHash, fixture.stateHashBefore, `${file}: stateHashBefore mismatch`);

  // DIA-137: every rule/dice/seat req must be mapped in fixture `doc`.
  assert.ok(Array.isArray(fixture.doc) && fixture.doc.length > 0, `${file}: doc must be a non-empty req id array`);
  for (const reqId of fixture.doc) {
    assert.match(reqId, /^req-(rule|dice|seat)-\d+$/, `${file}: invalid doc req id ${reqId}`);
    coveredReqIds.add(reqId);
  }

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

for (const reqId of requiredReqIds) {
  assert.ok(coveredReqIds.has(reqId), `missing fixture coverage for ${reqId}`);
}

console.log(`${passed} canonical fixtures passed`);
