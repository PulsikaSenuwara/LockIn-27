import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  appendUniquePastPaperLog,
  buildExamModeScoreLogEntry,
  evaluateMcqAnswer,
  filterReviewQuestionNumbers,
  formatExamScoreLogDurationNote,
  getLatestPaperAttemptMap,
  getPhysicsWiwaranaPath,
  getPreloadQuestionIndex,
  gradePaperAttempt,
  hasValidImageMagicBytes,
  isSafePaperPackAssetPath,
  isSafeWiwaranaAssetPath,
  isWiwaranaAllowedForSubject,
  normalizePaperPack,
  parsePaperPackZip,
  parsePaperPackZipFilename,
  sanitizeAnswerKeyMap,
} from './paperPacks';
import type { PaperPack } from '../types/lockin';

// Minimal valid WebP header (RIFF....WEBP + padding)
const VALID_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

// Minimal valid PNG signature + padding
const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

test('parsePaperPackZipFilename validates strict lockin27-<subject>-<year>.zip naming', () => {
  assert.deepEqual(parsePaperPackZipFilename('lockin27-physics-2024.zip'), {
    subject: 'physics',
    year: 2024,
  });
  assert.deepEqual(parsePaperPackZipFilename('LOCKIN27-Biology-2023.ZIP'), {
    subject: 'biology',
    year: 2023,
  });
  assert.deepEqual(parsePaperPackZipFilename('lockin27-chemistry-2019.zip'), {
    subject: 'chemistry',
    year: 2019,
  });
  assert.equal(parsePaperPackZipFilename('physics-2024.zip'), null);
  assert.equal(parsePaperPackZipFilename('lockin27-maths-2024.zip'), null);
  assert.equal(parsePaperPackZipFilename('lockin27-physics-2024.tar'), null);
  assert.equal(parsePaperPackZipFilename('lockin27-physics-1800.zip'), null);
});

test('isWiwaranaAllowedForSubject and storage path guards strictly enforce Physics-only Wiwarana', () => {
  assert.equal(isWiwaranaAllowedForSubject('physics'), true);
  assert.equal(isWiwaranaAllowedForSubject('biology'), false);
  assert.equal(isWiwaranaAllowedForSubject('chemistry'), false);

  assert.equal(isSafePaperPackAssetPath('physics/2024/questions/q01.webp'), true);
  assert.equal(isSafePaperPackAssetPath('biology/2023/questions/q50.png'), true);
  assert.equal(isSafePaperPackAssetPath('physics/2024/wiwarana/w01.webp'), true);
  // Biology/Chemistry Wiwarana paths are NEVER considered safe asset paths!
  assert.equal(isSafePaperPackAssetPath('biology/2024/wiwarana/w01.webp'), false);
  assert.equal(isSafePaperPackAssetPath('chemistry/2024/wiwarana/w01.webp'), false);
  assert.equal(isSafeWiwaranaAssetPath('physics/2024/wiwarana/w12.png'), true);
  assert.equal(isSafeWiwaranaAssetPath('biology/2024/wiwarana/w12.png'), false);
  assert.equal(isSafePaperPackAssetPath('../physics/2024/questions/q01.webp'), false);
  assert.equal(isSafePaperPackAssetPath('/physics/2024/questions/q01.webp'), false);

  assert.equal(hasValidImageMagicBytes(VALID_WEBP, 'webp'), true);
  assert.equal(hasValidImageMagicBytes(VALID_PNG, 'png'), true);
  assert.equal(hasValidImageMagicBytes(VALID_PNG, 'webp'), false);
  assert.equal(hasValidImageMagicBytes(new TextEncoder().encode('<svg></svg>'), 'webp'), false);
});

test('parsePaperPackZip extracts Physics ZIP with questions, answers.json, manifest.json, and Wiwarana', async () => {
  const zip = new JSZip();
  zip.file('questions/q01.webp', VALID_WEBP);
  zip.file('questions/q02.png', VALID_PNG);
  zip.file('wiwarana/w01.webp', VALID_WEBP);
  zip.file('wiwarana/w02.png', VALID_PNG);
  zip.file(
    'answers.json',
    JSON.stringify({
      subject: 'physics',
      year: 2024,
      totalQuestions: 2,
      answers: { '1': 3, '2': 5 },
    }),
  );
  zip.file(
    'manifest.json',
    JSON.stringify({
      subject: 'physics',
      year: 2024,
      totalQuestions: 2,
      questions: ['q01.webp', 'q02.png'],
      wiwarana: ['w01.webp', 'w02.png'],
      hasAnswers: true,
    }),
  );

  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const res = await parsePaperPackZip({
    filename: 'lockin27-physics-2024.zip',
    data: bytes,
    expectedSubject: 'physics',
  });

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.pack.id, 'physics-2024');
    assert.equal(res.pack.totalQuestions, 2);
    assert.deepEqual(res.pack.questionPaths, [
      'physics/2024/questions/q01.webp',
      'physics/2024/questions/q02.png',
    ]);
    assert.equal(res.pack.hasAnswers, true);
    assert.deepEqual(res.pack.answers, { '1': 3, '2': 5 });
    assert.equal(res.pack.hasWiwarana, true);
    assert.deepEqual(res.pack.wiwaranaPaths, {
      '1': 'physics/2024/wiwarana/w01.webp',
      '2': 'physics/2024/wiwarana/w02.png',
    });
    assert.equal(res.pack.wiwaranaAssets.length, 2);
  }
});

test('parsePaperPackZip strictly strips Wiwarana entries for Biology and Chemistry', async () => {
  for (const subject of ['biology', 'chemistry'] as const) {
    const zip = new JSZip();
    // Also test single top-level wrapper folder support
    zip.file(`lockin27-${subject}-2023/questions/q01.webp`, VALID_WEBP);
    zip.file(`lockin27-${subject}-2023/wiwarana/w01.webp`, VALID_WEBP);

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const res = await parsePaperPackZip({
      filename: `lockin27-${subject}-2023.zip`,
      data: bytes,
      expectedSubject: subject,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.pack.hasWiwarana, false);
      assert.equal(res.pack.wiwaranaAssets.length, 0);
      assert.deepEqual(res.pack.wiwaranaPaths, {});
      assert.equal(res.pack.hasAnswers, false);
      assert.equal(res.pack.answers, null);
    }
  }
});

test('parsePaperPackZip rejects fake images, path traversal, and subject mismatches', async () => {
  // Fake WebP bytes
  const fakeImgZip = new JSZip();
  fakeImgZip.file('questions/q01.webp', 'not actually a webp file');
  const fakeRes = await parsePaperPackZip({
    filename: 'lockin27-biology-2024.zip',
    data: await fakeImgZip.generateAsync({ type: 'uint8array' }),
  });
  assert.equal(fakeRes.ok, false);

  // Missing valid questions/qXX images
  const emptyQZip = new JSZip();
  emptyQZip.file('notes/readme.txt', 'hello');
  const emptyQRes = await parsePaperPackZip({
    filename: 'lockin27-biology-2024.zip',
    data: await emptyQZip.generateAsync({ type: 'uint8array' }),
  });
  assert.equal(emptyQRes.ok, false);

  // Invalid answers.json (out-of-range options)
  const badAnswersZip = new JSZip();
  badAnswersZip.file('questions/q01.webp', VALID_WEBP);
  badAnswersZip.file('answers.json', JSON.stringify({ subject: 'biology', year: 2024, answers: { '1': 9 } }));
  const badAnswersRes = await parsePaperPackZip({
    filename: 'lockin27-biology-2024.zip',
    data: await badAnswersZip.generateAsync({ type: 'uint8array' }),
  });
  assert.equal(badAnswersRes.ok, false);

  // Subject mismatch
  const mismatchZip = new JSZip();
  mismatchZip.file('questions/q01.webp', VALID_WEBP);
  const mismatchRes = await parsePaperPackZip({
    filename: 'lockin27-chemistry-2024.zip',
    data: await mismatchZip.generateAsync({ type: 'uint8array' }),
    expectedSubject: 'physics',
  });
  assert.equal(mismatchRes.ok, false);
});

test('normalizePaperPack and getPhysicsWiwaranaPath enforce Physics-only Wiwarana even on raw rows', () => {
  const bioRow = normalizePaperPack({
    id: 'biology-2024',
    subject: 'biology',
    year: 2024,
    total_questions: 1,
    question_paths: ['biology/2024/questions/q01.webp'],
    wiwarana_paths: { '1': 'physics/2024/wiwarana/w01.webp' },
    has_wiwarana: true,
    answers: { '1': 2 },
  });
  assert.ok(bioRow);
  assert.equal(bioRow.hasWiwarana, false);
  assert.deepEqual(bioRow.wiwaranaPaths, {});
  assert.equal(getPhysicsWiwaranaPath(bioRow, 1), null);

  const physRow = normalizePaperPack({
    id: 'physics-2024',
    subject: 'physics',
    year: 2024,
    total_questions: 2,
    question_paths: [
      'physics/2024/questions/q01.webp',
      'physics/2024/questions/q02.webp',
    ],
    wiwarana_paths: { '1': 'physics/2024/wiwarana/w01.webp' },
    has_wiwarana: true,
    answers: { '1': 3, '2': 4 },
  });
  assert.ok(physRow);
  assert.equal(physRow.hasWiwarana, true);
  assert.equal(getPhysicsWiwaranaPath(physRow, 1), 'physics/2024/wiwarana/w01.webp');
  assert.equal(getPhysicsWiwaranaPath(physRow, 2), null);
});

test('gradePaperAttempt handles graded and ungraded packs, review filters, latest attempt map, and Q+1 preload', () => {
  const gradedPack: PaperPack = {
    id: 'physics-2024',
    subject: 'physics',
    year: 2024,
    totalQuestions: 4,
    questionPaths: [
      'physics/2024/questions/q01.webp',
      'physics/2024/questions/q02.webp',
      'physics/2024/questions/q03.webp',
      'physics/2024/questions/q04.webp',
    ],
    wiwaranaPaths: {},
    answers: { '1': 2, '2': 4, '3': 1, '4': 5 },
    hasAnswers: true,
    hasWiwarana: false,
    storagePrefix: 'physics/2024',
    createdAt: '2026-12-25T00:00:00Z',
    updatedAt: '2026-12-25T00:00:00Z',
  };

  const graded = gradePaperAttempt({
    pack: gradedPack,
    userAnswers: { '1': 2, '2': 3, '3': 1 }, // Q4 skipped -> wrong
    flaggedNumbers: [4, 2, 2],
    durationSeconds: 1800,
    completedAt: '2026-12-25T02:00:00Z',
  });

  assert.equal(graded.graded, true);
  assert.equal(graded.score, 2);
  assert.equal(graded.maxScore, 4);
  assert.equal(graded.accuracyPercent, 50);
  assert.deepEqual(graded.wrongNumbers, [2, 4]);
  assert.deepEqual(graded.flaggedNumbers, [2, 4]);
  assert.deepEqual(filterReviewQuestionNumbers(4, graded, 'all'), [1, 2, 3, 4]);
  assert.deepEqual(filterReviewQuestionNumbers(4, graded, 'wrong'), [2, 4]);
  assert.deepEqual(filterReviewQuestionNumbers(4, graded, 'flagged'), [2, 4]);

  const ungradedPack: PaperPack = {
    ...gradedPack,
    id: 'biology-2024',
    subject: 'biology',
    answers: null,
    hasAnswers: false,
  };
  const ungraded = gradePaperAttempt({
    pack: ungradedPack,
    userAnswers: { '1': 1 },
    flaggedNumbers: [3],
    durationSeconds: 900,
    completedAt: '2026-12-25T03:00:00Z',
  });
  assert.equal(ungraded.graded, false);
  assert.equal(ungraded.score, null);
  assert.equal(ungraded.maxScore, null);
  assert.deepEqual(ungraded.wrongNumbers, []);

  const latestMap = getLatestPaperAttemptMap([
    { ...graded, id: 'old', completedAt: '2026-12-25T01:00:00Z' },
    graded,
  ]);
  assert.equal(latestMap.get('physics-2024')?.id, graded.id);

  assert.equal(getPreloadQuestionIndex(0, 50), 1);
  assert.equal(getPreloadQuestionIndex(49, 50), null);
});

test('sanitizeAnswerKeyMap, parsePaperPackZip, evaluateMcqAnswer, and gradePaperAttempt support case-insensitive "ALL" full credit', async () => {
  const sanitized = sanitizeAnswerKeyMap({ '1': 2, '2': 'all', '3': ' ALL ', '4': 9 }, 10);
  assert.deepEqual(sanitized, { '1': 2, '2': 'ALL', '3': 'ALL' });

  const zip = new JSZip();
  zip.file('questions/q01.webp', VALID_WEBP);
  zip.file('questions/q02.webp', VALID_WEBP);
  zip.file('questions/q03.webp', VALID_WEBP);
  zip.file(
    'answers.json',
    JSON.stringify({
      subject: 'chemistry',
      year: 2023,
      answers: { '1': 4, '2': 'all', '3': 'ALL' },
    }),
  );
  const parsed = await parsePaperPackZip({
    filename: 'lockin27-chemistry-2023.zip',
    data: await zip.generateAsync({ type: 'uint8array' }),
    expectedSubject: 'chemistry',
  });
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.pack.answers, { '1': 4, '2': 'ALL', '3': 'ALL' });
  }

  assert.equal(evaluateMcqAnswer(4, 4), 'correct');
  assert.equal(evaluateMcqAnswer(2, 4), 'incorrect');
  assert.equal(evaluateMcqAnswer(null, 4), 'unanswered');
  assert.equal(evaluateMcqAnswer(1, 'ALL'), 'all');
  assert.equal(evaluateMcqAnswer(5, 'ALL'), 'all');
  assert.equal(evaluateMcqAnswer(3, null), 'ungraded');

  const packWithAll: PaperPack = {
    id: 'chemistry-2023',
    subject: 'chemistry',
    year: 2023,
    totalQuestions: 3,
    questionPaths: [
      'chemistry/2023/questions/q01.webp',
      'chemistry/2023/questions/q02.webp',
      'chemistry/2023/questions/q03.webp',
    ],
    wiwaranaPaths: {},
    answers: { '1': 4, '2': 'ALL', '3': 2 },
    hasAnswers: true,
    hasWiwarana: false,
    storagePrefix: 'chemistry/2023',
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
  };

  const graded = gradePaperAttempt({
    pack: packWithAll,
    userAnswers: { '1': 4, '2': 1, '3': 5 },
    flaggedNumbers: [],
    durationSeconds: 7512, // 2h + 5m12s overtime
  });

  assert.equal(graded.graded, true);
  assert.equal(graded.score, 2); // Q1 correct + Q2 ALL full credit
  assert.equal(graded.maxScore, 3);
  assert.deepEqual(graded.wrongNumbers, [3]);
  assert.equal(graded.durationSeconds, 7512);
});

test('formatExamScoreLogDurationNote formats normal durations and negative overtime cleanly without timezone labels', () => {
  assert.equal(formatExamScoreLogDurationNote(112 * 60), '1h 52m');
  assert.equal(formatExamScoreLogDurationNote(45 * 60), '45m');
  assert.equal(formatExamScoreLogDurationNote(120 * 60), '2h 00m');
  assert.equal(formatExamScoreLogDurationNote(128 * 60), '2h 08m · +8m overtime');
  assert.equal(formatExamScoreLogDurationNote(7200 + 35), '2h 00m · +35s overtime');
  assert.equal(formatExamScoreLogDurationNote(185 * 60), '3h 05m · +1h 5m overtime');
});

test('buildExamModeScoreLogEntry auto-logs ONLY graded Exam Mode submissions (counting ALL full credit) and skips Practice Mode or ungraded papers', () => {
  const gradedPack: PaperPack = {
    id: 'physics-2024',
    subject: 'physics',
    year: 2024,
    totalQuestions: 4,
    questionPaths: [
      'physics/2024/questions/q01.webp',
      'physics/2024/questions/q02.webp',
      'physics/2024/questions/q03.webp',
      'physics/2024/questions/q04.webp',
    ],
    wiwaranaPaths: {},
    answers: { '1': 2, '2': 'ALL', '3': 4, '4': 1 },
    hasAnswers: true,
    hasWiwarana: false,
    storagePrefix: 'physics/2024',
    createdAt: '2026-12-26T00:00:00Z',
    updatedAt: '2026-12-26T00:00:00Z',
  };

  const gradedAttempt = gradePaperAttempt({
    pack: gradedPack,
    userAnswers: { '1': 2, '2': 5, '3': 4, '4': 3 }, // 3/4 (Q2 ALL awards full credit)
    flaggedNumbers: [],
    durationSeconds: 128 * 60, // 2h 08m (+8m overtime)
    completedAt: '2026-12-26T18:40:00.000Z',
  });

  // 1. Exam Mode + graded -> produces exact Score Log entry
  const examEntry = buildExamModeScoreLogEntry({
    attempt: gradedAttempt,
    sessionMode: 'exam',
    dateKey: '2026-12-27', // Asia/Colombo date evaluated silently
  });
  assert.ok(examEntry);
  assert.equal(examEntry.id, `ppl-mcq-${gradedAttempt.id}`);
  assert.equal(examEntry.subject, 'physics');
  assert.equal(examEntry.year, 2024);
  assert.equal(examEntry.paperLabel, '2024 Past Paper · MCQ Exam');
  assert.equal(examEntry.paperType, 'Paper I (MCQ)');
  assert.equal(examEntry.score, 3);
  assert.equal(examEntry.maxScore, 4);
  assert.equal(examEntry.dateKey, '2026-12-27');
  assert.equal(examEntry.notes, '2h 08m · +8m overtime');
  assert.equal(examEntry.createdAt, '2026-12-26T18:40:00.000Z');

  // 2. Practice Mode + graded -> MUST NOT auto-log
  const practiceEntry = buildExamModeScoreLogEntry({
    attempt: gradedAttempt,
    sessionMode: 'practice',
    dateKey: '2026-12-27',
  });
  assert.equal(practiceEntry, null);

  // 3. Exam Mode + ungraded (missing answers.json) -> MUST NOT auto-log
  const ungradedPack: PaperPack = {
    ...gradedPack,
    id: 'biology-2024',
    subject: 'biology',
    answers: null,
    hasAnswers: false,
  };
  const ungradedAttempt = gradePaperAttempt({
    pack: ungradedPack,
    userAnswers: { '1': 2, '2': 1 },
    flaggedNumbers: [],
    durationSeconds: 112 * 60,
  });
  assert.equal(ungradedAttempt.graded, false);
  const ungradedEntry = buildExamModeScoreLogEntry({
    attempt: ungradedAttempt,
    sessionMode: 'exam',
    dateKey: '2026-12-27',
  });
  assert.equal(ungradedEntry, null);

  // 4. Deduplication: appending the same attempt twice logs exactly once and keeps manual entries
  const manualLog = {
    id: 'ppl-manual-1',
    subject: 'physics' as const,
    year: 2023,
    paperType: 'Paper II (Essay / Structured)' as const,
    score: 74,
    maxScore: 100,
    notes: 'Timed essay practice',
    dateKey: '2026-12-25',
    createdAt: '2026-12-25T10:00:00.000Z',
  };
  const afterFirst = appendUniquePastPaperLog([manualLog], examEntry);
  assert.equal(afterFirst.length, 2);
  assert.equal(afterFirst[0].id, examEntry.id);
  const afterDuplicate = appendUniquePastPaperLog(afterFirst, examEntry);
  assert.equal(afterDuplicate.length, 2);
  assert.equal(afterDuplicate[0].id, examEntry.id);
  assert.equal(afterDuplicate[1].id, manualLog.id);
});
