import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterMcqQuestions,
  gradeMcqSelection,
  parseBulkMcqInput,
  validateBackupPayload,
} from './mcq';
import type { McqAttempt, McqQuestion } from '../types/lockin';

const sampleQuestions: McqQuestion[] = [
  {
    id: 'q1',
    subject: 'physics',
    unitId: 'phys-02',
    year: 2023,
    questionNumber: 4,
    stem: 'A particle moves with constant acceleration.',
    options: ['1', '2', '3', '4', '5'],
    correctOption: 3,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'q2',
    subject: 'physics',
    unitId: 'phys-08',
    year: 2022,
    questionNumber: 12,
    stem: 'Kirchhoff junction rule expresses conservation of?',
    options: ['Energy', 'Charge', 'Momentum', 'Mass', 'Flux'],
    correctOption: 2,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

test('filterMcqQuestions filters classified, full-year, and smart-retry modes accurately', () => {
  const attempts: McqAttempt[] = [
    {
      id: 'a1',
      questionId: 'q1',
      subject: 'physics',
      unitId: 'phys-02',
      selectedOption: 1,
      isCorrect: false,
      flagged: false,
      errorTag: 'Concept Gap',
      attemptedAt: '2026-01-02T00:00:00Z',
    },
    {
      id: 'a2',
      questionId: 'q2',
      subject: 'physics',
      unitId: 'phys-08',
      selectedOption: 2,
      isCorrect: true,
      flagged: true,
      errorTag: null,
      attemptedAt: '2026-01-02T00:00:00Z',
    },
  ];

  const classified = filterMcqQuestions({
    questions: sampleQuestions,
    attempts,
    subject: 'physics',
    mode: 'classified',
    unitId: 'phys-02',
  });
  assert.equal(classified.length, 1);
  assert.equal(classified[0].id, 'q1');

  const fullYear = filterMcqQuestions({
    questions: sampleQuestions,
    attempts,
    subject: 'physics',
    mode: 'full-year',
    year: 2022,
  });
  assert.equal(fullYear.length, 1);
  assert.equal(fullYear[0].id, 'q2');

  const retry = filterMcqQuestions({
    questions: sampleQuestions,
    attempts,
    subject: 'physics',
    mode: 'smart-retry',
  });
  assert.equal(retry.length, 2);
});

test('gradeMcqSelection evaluates options 1-5 accurately', () => {
  assert.equal(gradeMcqSelection(sampleQuestions[0], 3), true);
  assert.equal(gradeMcqSelection(sampleQuestions[0], 2), false);
});

test('parseBulkMcqInput parses both JSON and CSV rows cleanly', () => {
  const csv = [
    'year,questionNumber,unitId,stem,opt1,opt2,opt3,opt4,opt5,correctOption,explanation,wiwaranaBook,wiwaranaPage',
    '2023,1,phys-01,"SI unit of pressure?",N,Pa,J,W,Hz,2,"Force per area","Rosa Sir 2023",14',
  ].join('\n');
  const csvRes = parseBulkMcqInput(csv, 'physics');
  assert.equal(csvRes.errors.length, 0);
  assert.equal(csvRes.imported.length, 1);
  assert.equal(csvRes.imported[0].correctOption, 2);
  assert.equal(csvRes.imported[0].wiwarana?.pageOffset, 14);

  const jsonRes = parseBulkMcqInput(
    JSON.stringify([
      {
        year: 2024,
        questionNumber: 5,
        unitId: 'bio-06',
        stem: 'Test cross ratio for monohybrid?',
        options: ['1:1', '3:1', '1:2:1', '9:3:3:1', '2:1'],
        correctOption: 1,
      },
    ]),
    'biology',
  );
  assert.equal(jsonRes.errors.length, 0);
  assert.equal(jsonRes.imported.length, 1);
  assert.equal(jsonRes.imported[0].unitId, 'bio-06');
});

test('validateBackupPayload rejects malformed backups and accepts valid backups', () => {
  assert.equal(validateBackupPayload(null).valid, false);
  assert.equal(
    validateBackupPayload({
      version: 1,
      exportedAt: '2026-12-23T00:00:00Z',
      study_sessions: [],
      todos: [],
      unit_statuses: {},
      mcq_questions: [],
      mcq_attempts: [],
      past_paper_logs: [],
      mistakes: [],
      app_settings: { topicMedium: 'en', hasSelectedMedium: true, examDate: '2027-08-09', ambientPreset: 'off', ambientVolume: 0.35 },
    }).valid,
    true,
  );
});
