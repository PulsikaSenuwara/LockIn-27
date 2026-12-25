import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRetryableUploadError,
  runThrottledUploadQueue,
  uploadItemWithRetry,
} from './uploadQueue';

test('isRetryableUploadError retries CORS/null-status/network/429/5xx errors and fails fast on 403/400', () => {
  assert.equal(
    isRetryableUploadError({
      message: 'CORS request did not succeed',
      statusCode: null,
    }),
    true,
  );
  assert.equal(isRetryableUploadError(new TypeError('Failed to fetch')), true);
  assert.equal(isRetryableUploadError({ message: 'Too Many Requests', statusCode: '429' }), true);
  assert.equal(isRetryableUploadError({ message: 'Bad Gateway', statusCode: 502 }), true);
  assert.equal(isRetryableUploadError({ message: 'Request Timeout', statusCode: 408 }), true);

  assert.equal(
    isRetryableUploadError({ message: 'new row violates row-level security policy', statusCode: 403 }),
    false,
  );
  assert.equal(isRetryableUploadError({ message: 'Unauthorized', statusCode: 401 }), false);
  assert.equal(isRetryableUploadError({ message: 'Bad Request', statusCode: 400 }), false);
  assert.equal(isRetryableUploadError({ message: 'Payload too large', statusCode: 413 }), false);
});

test('uploadItemWithRetry retries transient failures with 1s, 2s, 4s exponential backoff', async () => {
  const sleepCalls: number[] = [];
  let attemptCount = 0;

  const res = await uploadItemWithRetry({
    item: { storagePath: 'physics/2024/wiwarana/w12.webp' },
    retryDelaysMs: [1000, 2000, 4000],
    maxRetries: 3,
    sleepFn: async (ms) => {
      sleepCalls.push(ms);
    },
    uploadFn: async () => {
      attemptCount += 1;
      if (attemptCount < 3) {
        return {
          error: { message: 'CORS request did not succeed', statusCode: null },
        };
      }
      return { error: null };
    },
  });

  assert.deepEqual(res, { ok: true, attempts: 3 });
  assert.deepEqual(sleepCalls, [1000, 2000]);
});

test('uploadItemWithRetry exhausts 3 retries (1s, 2s, 4s) before reporting failure', async () => {
  const sleepCalls: number[] = [];

  const res = await uploadItemWithRetry({
    item: { storagePath: 'physics/2024/wiwarana/w49.webp' },
    retryDelaysMs: [1000, 2000, 4000],
    maxRetries: 3,
    sleepFn: async (ms) => {
      sleepCalls.push(ms);
    },
    uploadFn: async () => ({
      error: { message: 'Service Unavailable', statusCode: 503 },
    }),
  });

  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.attempts, 4);
    assert.match(res.error, /503/);
  }
  assert.deepEqual(sleepCalls, [1000, 2000, 4000]);
});

test('uploadItemWithRetry does not retry deterministic 403 RLS errors', async () => {
  const sleepCalls: number[] = [];
  let calls = 0;

  const res = await uploadItemWithRetry({
    item: { storagePath: 'physics/2024/questions/q01.webp' },
    maxRetries: 3,
    sleepFn: async (ms) => {
      sleepCalls.push(ms);
    },
    uploadFn: async () => {
      calls += 1;
      return {
        error: { message: 'new row violates row-level security policy', statusCode: 403 },
      };
    },
  });

  assert.equal(res.ok, false);
  assert.equal(calls, 1);
  assert.deepEqual(sleepCalls, []);
});

test('runThrottledUploadQueue enforces strict concurrency=2 and supports partial failure + resume', async () => {
  const items = Array.from({ length: 12 }, (_, idx) => ({
    storagePath: `physics/2024/questions/q${String(idx + 1).padStart(2, '0')}.webp`,
  }));

  let inFlight = 0;
  let maxInFlight = 0;
  const progressEvents: Array<{ completed: number; total: number }> = [];

  const result = await runThrottledUploadQueue({
    items,
    concurrency: 2,
    maxRetries: 3,
    retryDelaysMs: [1, 2, 4],
    sleepFn: async () => {},
    onProgress: (p) => {
      progressEvents.push({ completed: p.completed, total: p.total });
    },
    uploadFn: async (item) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;

      if (item.storagePath.endsWith('q05.webp') || item.storagePath.endsWith('q11.webp')) {
        return { error: { message: 'CORS request did not succeed', statusCode: null } };
      }
      return { error: null };
    },
  });

  assert.equal(maxInFlight, 2);
  assert.equal(result.succeeded.length, 10);
  assert.equal(result.failed.length, 2);
  assert.deepEqual(
    result.failed.map((f) => f.storagePath).sort(),
    ['physics/2024/questions/q05.webp', 'physics/2024/questions/q11.webp'],
  );
  assert.equal(progressEvents[progressEvents.length - 1]?.completed, 10);
  assert.equal(progressEvents[progressEvents.length - 1]?.total, 12);

  // Resume ONLY the 2 failed items from initialCompletedCount = 10
  const resumeProgress: Array<{ completed: number; total: number }> = [];
  const resumeRes = await runThrottledUploadQueue({
    items: result.failed.map((f) => f.item),
    concurrency: 2,
    initialCompletedCount: result.succeeded.length,
    totalCount: items.length,
    sleepFn: async () => {},
    onProgress: (p) => {
      resumeProgress.push({ completed: p.completed, total: p.total });
    },
    uploadFn: async () => ({ error: null }),
  });

  assert.equal(resumeRes.failed.length, 0);
  assert.equal(resumeRes.succeeded.length, 2);
  assert.deepEqual(resumeProgress, [
    { completed: 11, total: 12 },
    { completed: 12, total: 12 },
  ]);
});
