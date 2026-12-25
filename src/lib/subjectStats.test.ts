import test from 'node:test';
import assert from 'node:assert/strict';
import { getUnitsBySubject } from '../data/syllabus';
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
  MistakeEntry,
  PastPaperLog,
  StudySession,
} from '../types/lockin';

test('subjectStats aggregates unit/week time, heatmap, paper trends, and mistake error counts', () => {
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

  const breakdown = buildErrorTypeBreakdown(mistakes, 'physics');
  assert.equal(breakdown.find((r) => r.tag === 'Calculation')?.count, 1);
  assert.equal(breakdown.find((r) => r.tag === 'Concept Gap')?.count, 1);
  assert.equal(breakdown.find((r) => r.tag === 'Silly Mistake')?.count, 0);
});

test('v4 backup payload round-trips resources and paper_attempts cleanly', () => {
  const state = createEmptyStoreState();
  state.resources.push({
    id: 'res-1',
    subject: 'physics',
    unitId: 'phys-02',
    title: 'Mechanics Past Papers Drive',
    url: 'https://example.com/mechanics',
    createdAt: '2026-12-24T00:00:00Z',
  });
  state.paper_attempts.push({
    id: 'pa-physics-2024-1',
    paperId: 'physics-2024',
    subject: 'physics',
    year: 2024,
    totalQuestions: 50,
    answers: { '1': 3, '2': 5 },
    flaggedNumbers: [2],
    wrongNumbers: [2],
    score: 1,
    maxScore: 2,
    accuracyPercent: 50,
    graded: true,
    durationSeconds: 3600,
    completedAt: '2026-12-24T10:00:00Z',
  });

  const payload = buildBackupPayload(state);
  const parsed = parseAndValidateBackupJson(JSON.stringify(payload));
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.equal(parsed.state.resources.length, 1);
    assert.equal(parsed.state.paper_attempts.length, 1);
    assert.equal(parsed.state.paper_attempts[0].score, 1);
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
  assert.equal(summary.cells.at(-1)?.minutes, 180);
  assert.equal(summary.cells.at(-1)?.level, 4);
  assert.equal(summary.cells.at(-2)?.minutes, 30);
  assert.equal(summary.cells.at(-2)?.level, 2);
  assert.equal(summary.cells.at(-3)?.minutes, 20);
  assert.equal(summary.cells.at(-3)?.level, 1);
});
