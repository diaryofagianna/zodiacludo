import assert from 'node:assert/strict';
import {
  COLD_START_BUDGET_MS,
  HTTP_ENTRY_ATTEMPT_TIMEOUT_MS,
  RETRY_BACKOFF_SCHEDULE_MS,
  WS_CONNECT_TIMEOUT_MS,
  WS_ENTRY_REPLY_TIMEOUT_MS,
  createCreateRoomRequestId,
  createRoomRequestId,
  getAttemptTimeoutMs,
  getHttpAttemptTimeoutMs,
  getRetryBackoffMs,
  isRetryableRoomEntryFailure,
  shouldShowWakingNotice,
  WAKING_NOTICE_DELAY_MS,
} from '../src/game/roomEntryRetry.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok  - ${name}`);
}

test('[r-adr-0029] constants align with ADR-0029 60s retry budget', () => {
  assert.equal(COLD_START_BUDGET_MS, 60_000);
  assert.ok(HTTP_ENTRY_ATTEMPT_TIMEOUT_MS <= COLD_START_BUDGET_MS);
  assert.ok(WS_CONNECT_TIMEOUT_MS <= COLD_START_BUDGET_MS);
  assert.ok(WS_ENTRY_REPLY_TIMEOUT_MS <= COLD_START_BUDGET_MS);
  assert.deepEqual(RETRY_BACKOFF_SCHEDULE_MS, [1_500, 3_000, 5_000, 8_000]);
});

test('[r-adr-0029] createRoomRequestId and alias return unique non-empty ids', () => {
  assert.equal(createCreateRoomRequestId, createRoomRequestId);
  const ids = new Set();
  for (let i = 0; i < 50; i++) {
    const id = createRoomRequestId();
    assert.equal(typeof id, 'string');
    assert.ok(id.length >= 16);
    ids.add(id);
  }
  assert.equal(ids.size, 50);
});

test('[r-adr-0029] getRetryBackoffMs handles negative, NaN, float, Infinity, and optional jitter', () => {
  assert.equal(getRetryBackoffMs(-5), 1_500);
  assert.equal(getRetryBackoffMs(-Infinity), 1_500);
  assert.equal(getRetryBackoffMs(NaN), 1_500);
  assert.equal(getRetryBackoffMs(0), 1_500);
  assert.equal(getRetryBackoffMs(1.7), 3_000);
  assert.equal(getRetryBackoffMs(2.9), 5_000);
  assert.equal(getRetryBackoffMs(3), 8_000);
  assert.equal(getRetryBackoffMs(99), 8_000);
  assert.equal(getRetryBackoffMs(Infinity), 8_000);

  // Jitter clamped to [0, 0.5] and rng sample clamped to [0, 1]
  assert.equal(getRetryBackoffMs(0, { jitterRatio: 0.2, rng: () => 0 }), 1_200);
  assert.equal(getRetryBackoffMs(0, { jitterRatio: 0.2, rng: () => 1 }), 1_800);
  assert.equal(getRetryBackoffMs(0, { jitterRatio: 0.9, rng: () => 1 }), 2_250);
  assert.equal(getRetryBackoffMs(0, { jitterRatio: NaN, rng: () => 1 }), 1_500);
});

test('[r-adr-0029] getAttemptTimeoutMs and getHttpAttemptTimeoutMs clamp budget and handle NaN/float/Infinity', () => {
  assert.equal(getHttpAttemptTimeoutMs(NaN), 0);
  assert.equal(getHttpAttemptTimeoutMs(0), 0);
  assert.equal(getHttpAttemptTimeoutMs(-100), 0);
  assert.equal(getHttpAttemptTimeoutMs(12_345.9), 12_345);
  assert.equal(getHttpAttemptTimeoutMs(COLD_START_BUDGET_MS), HTTP_ENTRY_ATTEMPT_TIMEOUT_MS);
  assert.equal(getHttpAttemptTimeoutMs(Infinity), HTTP_ENTRY_ATTEMPT_TIMEOUT_MS);

  assert.equal(getAttemptTimeoutMs(30_000, WS_CONNECT_TIMEOUT_MS), WS_CONNECT_TIMEOUT_MS);
  assert.equal(getAttemptTimeoutMs(5_000.8, WS_CONNECT_TIMEOUT_MS), 5_000);
  assert.equal(getAttemptTimeoutMs(10_000, NaN), 0);
  assert.equal(getAttemptTimeoutMs(Infinity, Infinity), 0);
});

test('[r-adr-0029] isRetryableRoomEntryFailure classifies network, 429, 5xx, bare/structured 404, and invalid status', () => {
  assert.equal(
    isRetryableRoomEntryFailure({ isNetworkOrTimeoutError: true }),
    true
  );
  assert.equal(
    isRetryableRoomEntryFailure({ status: 400, isNetworkOrTimeoutError: true }),
    true
  );

  for (const status of [408, 429, 500, 502, 503, 504]) {
    assert.equal(
      isRetryableRoomEntryFailure({ status, isNetworkOrTimeoutError: false }),
      true,
      `expected status ${status} to be retryable`
    );
  }

  for (const status of [400, 401, 403, 409, 422, 501]) {
    assert.equal(
      isRetryableRoomEntryFailure({ status, isNetworkOrTimeoutError: false }),
      false,
      `expected status ${status} not to be retryable`
    );
  }

  // Bare 404 (cold-start proxy/edge) retries; structured room-not-found 404 does not
  assert.equal(
    isRetryableRoomEntryFailure({
      status: 404,
      hasStructuredRoomError: false,
      isNetworkOrTimeoutError: false,
    }),
    true
  );
  assert.equal(
    isRetryableRoomEntryFailure({
      status: 404,
      isNetworkOrTimeoutError: false,
    }),
    true
  );
  assert.equal(
    isRetryableRoomEntryFailure({
      status: 404,
      hasStructuredRoomError: true,
      isNetworkOrTimeoutError: false,
    }),
    false
  );

  // Non-integer / missing status without network error fails fast
  for (const status of [undefined, NaN, Infinity, 503.5]) {
    assert.equal(
      isRetryableRoomEntryFailure({ status, isNetworkOrTimeoutError: false }),
      false
    );
  }
});

test('test-unit-091 [DIA-189][req-cli-015] cold-start notice appears only after WAKING_NOTICE_DELAY_MS (src/game/roomEntryRetry.ts)', () => {
  assert.equal(WAKING_NOTICE_DELAY_MS, 3_500);
  assert.equal(shouldShowWakingNotice(0), false);
  assert.equal(shouldShowWakingNotice(3_499), false);
  assert.equal(shouldShowWakingNotice(3_500), true);
  assert.equal(shouldShowWakingNotice(4_000), true);
  assert.equal(shouldShowWakingNotice(COLD_START_BUDGET_MS), true);
  assert.equal(shouldShowWakingNotice(NaN), false);
  assert.equal(shouldShowWakingNotice(Infinity), false);
});

console.log(`\n${passed} roomEntryRetry tests passed`);
