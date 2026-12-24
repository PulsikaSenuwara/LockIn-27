import test from 'node:test';
import assert from 'node:assert/strict';
import { getUnitsBySubject } from '../data/syllabus';
import { parseBulkMcqInput, resolveWiwaranaMapping } from './mcq';
import { buildBackupPayload, createEmptyStoreState, parseAndValidateBackupJson } from './storage';
import {
  buildAllSubjectsHeatmap,
  buildErrorTypeBreakdown,
  buildPaperTrendSeries,
  buildStudyTimeByUnit,
  buildStudyTimeByWeek,
  buildSubjectHeatmap,
} from './subjectStats';
import type {
  BookPageIndexEntry,
  BookVaultEntry,
  McqAttempt,
  McqQuestion,
  MistakeEntry,
  PastPaperLog,
  StudySession,
} from '../types/lockin';

test('parseBulkMcqInput supports Phase 2 subject-prefixed CSV and prompt/opt1..opt5 JSON', () => {
  const csv = [
    'subject,year,q_number,unit_id,prompt,opt1,opt2,opt3,opt4,opt5,correct_option,explanation',
    'physics,2024,1,phys-02,"A block slides on a smooth plane",1 m/s,2 m/s,3 m/s,4 m/s,5 m/s,2,"Use v=u+at"',
  ].join('\n');

  const csvRes = parseBulkMcqInput(csv, 'biology');
  assert.equal(csvRes.errors.length, 0);
  assert.equal(csvRes.imported.length, 1);
  assert.equal(csvRes.imported[0].subject, 'physics');
  assert.equal(csvRes.imported[0].unitId, 'phys-02');
  assert.equal(csvRes.imported[0].correctOption, 2);
  assert.equal(csvRes.imported[0].stem, 'A block slides on a smooth plane');

  const json = JSON.stringify([
    {
      subject: 'physics',
      year: 2023,
      q_number: 5,
      unit_id: 'phys-03',
      prompt: 'Wave speed formula',
      opt1: 'f/lambda',
      opt2: 'f*lambda',
      opt3: 'lambda/f',
      opt4: 'f+lambda',
      opt5: '1/(f*lambda)',
      correct_option: 2,
      explanation: 'v = f lambda',
    },
  ]);
  const jsonRes = parseBulkMcqInput(json, 'physics');
  assert.equal(jsonRes.errors.length, 0);
  assert.equal(jsonRes.imported.length, 1);
  assert.equal(jsonRes.imported[0].questionNumber, 5);
  assert.equal(jsonRes.imported[0].options[1], 'f*lambda');
});

test('resolveWiwaranaMapping computes startPageOffset and respects per-Q override in books_page_index', () => {
  const q: McqQuestion = {
    id: 'q-phys-2024-5',
    subject: 'physics',
    unitId: 'phys-02',
    year: 2024,
    questionNumber: 5,
    stem: 'Sample',
    options: ['1', '2', '3', '4', '5'],
    correctOption: 3,
    createdAt: '2026-12-24T00:00:00Z',
  };

  const vault: BookVaultEntry[] = [
    {
      id: 'book-physics-2024',
      subject: 'physics',
      year: 2024,
      bookTitle: 'Rosa Sir Physics Wiwarana 2024',
      startPageOffset: 10,
      storageBucketPath: 'wiwarana/physics/2024.pdf',
      updatedAt: '2026-12-24T00:00:00Z',
    },
  ];

  // Without per-Q override -> startPageOffset + (5 - 1) = 14
  const autoResolved = resolveWiwaranaMapping({
    question: q,
    booksVault: vault,
    booksPageIndex: [],
    defaultBookTitle: 'Default',
  });
  assert.equal(autoResolved.resolvedPage, 14);
  assert.equal(autoResolved.bookTitle, 'Rosa Sir Physics Wiwarana 2024');

  // With per-Q override -> exact override page 27
  const pageIndex: BookPageIndexEntry[] = [
    {
      id: 'bpi-1',
      bookId: 'book-physics-2024',
      qNumber: 5,
      pageNumber: 27,
      notes: 'Diagram on top right',
      updatedAt: '2026-12-24T00:00:00Z',
    },
  ];
  const overrideResolved = resolveWiwaranaMapping({
    question: q,
    booksVault: vault,
    booksPageIndex: pageIndex,
    defaultBookTitle: 'Default',
  });
  assert.equal(overrideResolved.resolvedPage, 27);
  assert.equal(overrideResolved.notes, 'Diagram on top right');
});

test('subjectStats aggregates unit/week time, heatmap, paper trends, and deduplicated error counts', () => {
  const physUnits = getUnitsBySubject('physics');
  const sessions: StudySession[] = [
    {
      id: 's1',
      subject: 'physics',
      unitId: 'phys-02',
      preset: 'pomo50',
      intention: 'Mechanics past papers',
      durationSeconds: 3600,
      startedAt: '2026-12-24T06:00:00Z',
      endedAt: '2026-12-24T07:00:00Z',
      dateKey: '2026-12-24',
    },
    {
      id: 's2',
      subject: 'physics',
      unitId: null,
      preset: 'pomo25',
      intention: 'General revision',
      durationSeconds: 1800,
      startedAt: '2026-12-23T06:00:00Z',
      endedAt: '2026-12-23T06:30:00Z',
      dateKey: '2026-12-23',
    },
  ];

  const byUnit = buildStudyTimeByUnit(sessions, 'physics', physUnits);
  const mech = byUnit.find((u) => u.unitId === 'phys-02');
  const general = byUnit.find((u) => u.unitId === 'general');
  assert.equal(mech?.minutes, 60);
  assert.equal(general?.minutes, 30);

  const byWeek = buildStudyTimeByWeek(sessions, 'physics', 6, '2026-12-24');
  assert.equal(byWeek.length, 6);
  assert.equal(byWeek.at(-1)?.minutes, 90);

  const heatmap = buildSubjectHeatmap(sessions, 'physics', 35, '2026-12-24');
  assert.equal(heatmap.length, 35);
  assert.equal(heatmap.at(-1)?.minutes, 60);
  assert.equal(heatmap.at(-1)?.level, 2);

  const logs: PastPaperLog[] = [
    {
      id: 'l1',
      subject: 'physics',
      year: 2023,
      paperType: 'Paper I (MCQ)',
      score: 40,
      maxScore: 50,
      notes: '',
      dateKey: '2026-12-20',
      createdAt: '2026-12-20T10:00:00Z',
    },
    {
      id: 'l2',
      subject: 'physics',
      year: 2023,
      paperType: 'Paper II (Essay / Structured)',
      score: 72,
      maxScore: 100,
      notes: '',
      dateKey: '2026-12-22',
      createdAt: '2026-12-22T10:00:00Z',
    },
  ];
  const trends = buildPaperTrendSeries(logs, 'physics');
  assert.equal(trends.paper1.length, 1);
  assert.equal(trends.paper1[0].percent, 80);
  assert.equal(trends.paper2.length, 1);
  assert.equal(trends.paper2[0].percent, 72);

  // Deduplication: MCQ attempt linked to mistake via sourceQuestionId should count ONCE
  const attempts: McqAttempt[] = [
    {
      id: 'a1',
      questionId: 'q1',
      subject: 'physics',
      unitId: 'phys-02',
      selectedOption: 1,
      isCorrect: false,
      flagged: false,
      errorTag: 'Calculation',
      attemptedAt: '2026-12-24T01:00:00Z',
    },
  ];
  const mistakes: MistakeEntry[] = [
    {
      id: 'm1',
      subject: 'physics',
      unitId: 'phys-02',
      title: '2024 Q01',
      details: '',
      resourceUrl: '',
      errorTag: 'Calculation',
      reviewed: false,
      sourceQuestionId: 'q1',
      createdAt: '2026-12-24T01:00:00Z',
    },
    {
      id: 'm2',
      subject: 'physics',
      unitId: 'phys-02',
      title: 'Manual concept note',
      details: '',
      resourceUrl: '',
      errorTag: 'Concept Gap',
      reviewed: false,
      createdAt: '2026-12-24T02:00:00Z',
    },
  ];

  const breakdown = buildErrorTypeBreakdown(attempts, mistakes, 'physics');
  assert.equal(breakdown.find((r) => r.tag === 'Calculation')?.count, 1);
  assert.equal(breakdown.find((r) => r.tag === 'Concept Gap')?.count, 1);
  assert.equal(breakdown.find((r) => r.tag === 'Silly Mistake')?.count, 0);
});

test('Phase 2 backup payload round-trips resources, books_vault, and books_page_index cleanly', () => {
  const state = createEmptyStoreState();
  state.resources.push({
    id: 'res-1',
    subject: 'physics',
    unitId: 'phys-02',
    title: 'Mechanics Past Papers Drive',
    url: 'https://example.com/mechanics',
    createdAt: '2026-12-24T00:00:00Z',
  });
  state.books_vault.push({
    id: 'book-physics-2024',
    subject: 'physics',
    year: 2024,
    bookTitle: 'Rosa Sir Physics Wiwarana',
    startPageOffset: 12,
    updatedAt: '2026-12-24T00:00:00Z',
  });
  state.books_page_index.push({
    id: 'bpi-1',
    bookId: 'book-physics-2024',
    qNumber: 3,
    pageNumber: 19,
    updatedAt: '2026-12-24T00:00:00Z',
  });

  const payload = buildBackupPayload(state);
  const parsed = parseAndValidateBackupJson(JSON.stringify(payload));
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.equal(parsed.state.resources.length, 1);
    assert.equal(parsed.state.books_vault.length, 1);
    assert.equal(parsed.state.books_page_index.length, 1);
    assert.equal(parsed.state.books_page_index[0].pageNumber, 19);
  }
});

test('buildAllSubjectsHeatmap aggregates sessions across all subjects and computes streak and intensity levels', () => {
  const sessions: StudySession[] = [
    {
      id: 'hm-1',
      subject: 'biology',
      unitId: 'bio-01',
      preset: 'pomo50',
      intention: '',
      durationSeconds: 3600,
      startedAt: '2026-12-24T05:00:00Z',
      endedAt: '2026-12-24T06:00:00Z',
      dateKey: '2026-12-24',
    },
    {
      id: 'hm-2',
      subject: 'chemistry',
      unitId: 'chem-01',
      preset: 'pomo50',
      intention: '',
      durationSeconds: 7200,
      startedAt: '2026-12-24T07:00:00Z',
      endedAt: '2026-12-24T09:00:00Z',
      dateKey: '2026-12-24',
    },
    {
      id: 'hm-3',
      subject: 'physics',
      unitId: 'phys-02',
      preset: 'pomo25',
      intention: '',
      durationSeconds: 1800,
      startedAt: '2026-12-23T06:00:00Z',
      endedAt: '2026-12-23T06:30:00Z',
      dateKey: '2026-12-23',
    },
    {
      id: 'hm-4',
      subject: 'biology',
      unitId: 'bio-02',
      preset: 'pomo25',
      intention: '',
      durationSeconds: 1200,
      startedAt: '2026-12-22T06:00:00Z',
      endedAt: '2026-12-22T06:20:00Z',
      dateKey: '2026-12-22',
    },
  ];

  const summary = buildAllSubjectsHeatmap(sessions, 84, '2026-12-24');
  assert.equal(summary.cells.length, 84);
  assert.equal(summary.activeDays, 3);
  assert.equal(summary.currentStreak, 3);
  assert.equal(summary.totalMinutes, 230);
  // 2026-12-24 combined 180 min across bio + chem => level 4 (>= 180m)
  assert.equal(summary.cells.at(-1)?.minutes, 180);
  assert.equal(summary.cells.at(-1)?.level, 4);
  // 2026-12-23 30 min => level 2 (30..89m)
  assert.equal(summary.cells.at(-2)?.minutes, 30);
  assert.equal(summary.cells.at(-2)?.level, 2);
  // 2026-12-22 20 min => level 1 (< 30m)
  assert.equal(summary.cells.at(-3)?.minutes, 20);
  assert.equal(summary.cells.at(-3)?.level, 1);
});

