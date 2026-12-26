import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMcqDraftStorageKey,
  clearMcqPaperDraft,
  hasMcqDraftProgress,
  loadMcqPaperDraft,
  sanitizeMcqPaperDraft,
  saveMcqPaperDraft,
  shouldThrottleSaveTimerTick,
  type McqPaperDraft,
} from './mcqDraft';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('buildMcqDraftStorageKey isolates drafts by user_id + paper_id', () => {
  const k1 = buildMcqDraftStorageKey('user-a', 'physics-2024');
  const k2 = buildMcqDraftStorageKey('user-b', 'physics-2024');
  const k3 = buildMcqDraftStorageKey('user-a', 'chemistry-2024');
  const kLocal = buildMcqDraftStorageKey(null, 'physics-2024');

  assert.notEqual(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, kLocal);
  assert.match(k1, /user-a:physics-2024$/);
  assert.match(kLocal, /local:physics-2024$/);
});

test('saveMcqPaperDraft, loadMcqPaperDraft, and clearMcqPaperDraft round-trip accurately', () => {
  const storage = createMemoryStorage();
  const draft: McqPaperDraft = {
    version: 1,
    paperId: 'physics-2024',
    answers: { '1': 3, '12': 5, '24': 1 },
    flaggedNumbers: [12, 24],
    currentIndex: 23,
    elapsedSeconds: 415,
    startedAt: '2026-12-25T05:00:00.000Z',
    updatedAt: '2026-12-25T05:07:00.000Z',
  };

  saveMcqPaperDraft('user-123', draft, storage);

  // Other users cannot see user-123's draft
  assert.equal(loadMcqPaperDraft('user-999', 'physics-2024', 50, storage), null);

  const loaded = loadMcqPaperDraft('user-123', 'physics-2024', 50, storage);
  assert.deepEqual(loaded, draft);

  // Clearing on SlideToConfirm submit removes the draft
  clearMcqPaperDraft('user-123', 'physics-2024', storage);
  assert.equal(loadMcqPaperDraft('user-123', 'physics-2024', 50, storage), null);
});

test('sanitizeMcqPaperDraft clamps bounds, deduplicates flags, and ignores mismatched or empty drafts', () => {
  const sanitized = sanitizeMcqPaperDraft(
    {
      version: 1,
      paperId: 'biology-2023',
      answers: { '1': 2, '99': 4, '3': 9 },
      flaggedNumbers: [10, 2, 10, -1, 75],
      currentIndex: 120,
      elapsedSeconds: 185.9,
      startedAt: 'not-a-date',
    },
    'biology-2023',
    50,
  );

  assert.ok(sanitized);
  assert.deepEqual(sanitized.answers, { '1': 2 });
  assert.deepEqual(sanitized.flaggedNumbers, [2, 10]);
  assert.equal(sanitized.currentIndex, 49);
  assert.equal(sanitized.elapsedSeconds, 185);

  // Mismatched paperId returns null
  assert.equal(
    sanitizeMcqPaperDraft({ paperId: 'chemistry-2023', currentIndex: 4 }, 'biology-2023', 50),
    null,
  );

  // Untouched empty draft returns null
  assert.equal(
    sanitizeMcqPaperDraft(
      { paperId: 'biology-2023', answers: {}, flaggedNumbers: [], currentIndex: 0, elapsedSeconds: 0 },
      'biology-2023',
      50,
    ),
    null,
  );
});

test('hasMcqDraftProgress and shouldThrottleSaveTimerTick behave predictably', () => {
  assert.equal(
    hasMcqDraftProgress({ answers: {}, flaggedNumbers: [], currentIndex: 0, elapsedSeconds: 0 }),
    false,
  );
  assert.equal(
    hasMcqDraftProgress({ answers: { '1': 1 }, flaggedNumbers: [], currentIndex: 0, elapsedSeconds: 0 }),
    true,
  );
  assert.equal(
    hasMcqDraftProgress({ answers: {}, flaggedNumbers: [], currentIndex: 3, elapsedSeconds: 0 }),
    true,
  );

  assert.equal(shouldThrottleSaveTimerTick(0, 0, 5), false);
  assert.equal(shouldThrottleSaveTimerTick(4, 0, 5), false);
  assert.equal(shouldThrottleSaveTimerTick(5, 0, 5), true);
  assert.equal(shouldThrottleSaveTimerTick(9, 5, 5), false);
  assert.equal(shouldThrottleSaveTimerTick(10, 5, 5), true);
});

test('McqPaperDraft persists sessionMode and overtimeDismissed cleanly', () => {
  const storage = createMemoryStorage();
  const practiceDraft: McqPaperDraft = {
    version: 1,
    paperId: 'chemistry-2023',
    sessionMode: 'practice',
    answers: { '1': 2 },
    flaggedNumbers: [],
    currentIndex: 0,
    elapsedSeconds: 42,
    startedAt: '2026-12-26T05:00:00.000Z',
    updatedAt: '2026-12-26T05:00:42.000Z',
  };
  saveMcqPaperDraft('user-a', practiceDraft, storage);
  const loadedPractice = loadMcqPaperDraft('user-a', 'chemistry-2023', 50, storage);
  assert.deepEqual(loadedPractice, practiceDraft);

  const examOvertimeDraft: McqPaperDraft = {
    version: 1,
    paperId: 'physics-2024',
    sessionMode: 'exam',
    overtimeDismissed: true,
    answers: { '1': 4, '2': 1 },
    flaggedNumbers: [2],
    currentIndex: 1,
    elapsedSeconds: 7512,
    startedAt: '2026-12-26T05:00:00.000Z',
    updatedAt: '2026-12-26T07:05:12.000Z',
  };
  saveMcqPaperDraft('user-a', examOvertimeDraft, storage);
  const loadedExam = loadMcqPaperDraft('user-a', 'physics-2024', 50, storage);
  assert.deepEqual(loadedExam, examOvertimeDraft);

  // Invalid sessionMode values are dropped cleanly
  const sanitizedInvalid = sanitizeMcqPaperDraft(
    {
      paperId: 'biology-2024',
      sessionMode: 'arcade',
      answers: { '1': 1 },
      flaggedNumbers: [],
      currentIndex: 0,
      elapsedSeconds: 10,
    },
    'biology-2024',
    50,
  );
  assert.ok(sanitizedInvalid);
  assert.equal(sanitizedInvalid.sessionMode, undefined);
});
