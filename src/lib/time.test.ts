import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXAM_DATE,
  PERMANENT_EXAM_DATE,
  buildDailyWorkedSeries,
  formatExamCountdownClock,
  formatMinutesHuman,
  formatTimerClock,
  getColomboDateKey,
  getColomboDisplayStamp,
  getDaysUntilExam,
} from './time';
import type { StudySession } from '../types/lockin';

test('getColomboDateKey shifts UTC timestamps by +05:30 accurately', () => {
  // 2026-12-23T20:00:00Z is 2026-12-24 01:30 in Asia/Colombo
  const lateUtc = new Date('2026-12-23T20:00:00Z');
  assert.equal(getColomboDateKey(lateUtc), '2026-12-24');

  // 2026-12-23T18:00:00Z is 2026-12-23 23:30 in Asia/Colombo
  const sameDayUtc = new Date('2026-12-23T18:00:00Z');
  assert.equal(getColomboDateKey(sameDayUtc), '2026-12-23');

  const stamp = getColomboDisplayStamp(lateUtc);
  assert.equal(stamp.includes('LKT'), false);
  assert.equal(stamp.includes('Colombo'), false);
  assert.equal(stamp.includes('05:30'), false);
  assert.equal(stamp.includes('24'), true);
});

test('getDaysUntilExam computes exact remaining days to permanent August 3, 2027 date and clamps past dates to 0', () => {
  assert.equal(PERMANENT_EXAM_DATE, '2027-08-03');
  assert.equal(DEFAULT_EXAM_DATE, '2027-08-03');
  const now = new Date('2027-08-01T06:00:00Z'); // 2027-08-01 11:30 LKT
  assert.equal(getDaysUntilExam(PERMANENT_EXAM_DATE, now), 2);
  assert.equal(getDaysUntilExam('2027-08-01', now), 0);
  assert.equal(getDaysUntilExam('2026-01-01', now), 0);
});

test('buildDailyWorkedSeries aggregates minutes across 7D / 14D / 30D windows', () => {
  const now = new Date('2026-12-23T06:00:00Z'); // 2026-12-23 LKT
  const sessions: StudySession[] = [
    {
      id: 's1',
      subject: 'biology',
      unitId: 'bio-01',
      preset: 'pomo25',
      intention: 'Notes',
      durationSeconds: 1800,
      startedAt: '2026-12-23T03:00:00Z',
      endedAt: '2026-12-23T03:30:00Z',
      dateKey: '2026-12-23',
    },
    {
      id: 's2',
      subject: 'physics',
      unitId: 'phys-02',
      preset: 'stopwatch',
      intention: 'Mechanics',
      durationSeconds: 3600,
      startedAt: '2026-12-23T04:00:00Z',
      endedAt: '2026-12-23T05:00:00Z',
      dateKey: '2026-12-23',
    },
    {
      id: 's3',
      subject: 'chemistry',
      unitId: 'chem-01',
      preset: 'pomo50',
      intention: 'Orbitals',
      durationSeconds: 2700,
      startedAt: '2026-12-21T04:00:00Z',
      endedAt: '2026-12-21T04:45:00Z',
      dateKey: '2026-12-21',
    },
  ];

  const series7 = buildDailyWorkedSeries(sessions, 7, now);
  assert.equal(series7.length, 7);
  assert.equal(series7[6].dateKey, '2026-12-23');
  assert.equal(series7[6].totalMinutes, 90);
  assert.equal(series7[6].bySubject.biology, 30);
  assert.equal(series7[6].bySubject.physics, 60);
  assert.equal(series7[4].dateKey, '2026-12-21');
  assert.equal(series7[4].totalMinutes, 45);

  assert.equal(buildDailyWorkedSeries([], 14, now).length, 14);
  assert.equal(buildDailyWorkedSeries([], 30, now).length, 30);
});

test('formatMinutesHuman and formatTimerClock format reliably', () => {
  assert.equal(formatMinutesHuman(0), '0m');
  assert.equal(formatMinutesHuman(45), '45m');
  assert.equal(formatMinutesHuman(120), '2h');
  assert.equal(formatMinutesHuman(135), '2h 15m');
  assert.equal(formatTimerClock(0), '00:00');
  assert.equal(formatTimerClock(125), '02:05');
  assert.equal(formatTimerClock(3661), '01:01:01');

  assert.equal(formatExamCountdownClock(7200), '02:00:00');
  assert.equal(formatExamCountdownClock(3599), '00:59:59');
  assert.equal(formatExamCountdownClock(0), '00:00:00');
  assert.equal(formatExamCountdownClock(-1), '-00:00:01');
  assert.equal(formatExamCountdownClock(-312), '-00:05:12');
  assert.equal(formatExamCountdownClock(-3661), '-01:01:01');
});
