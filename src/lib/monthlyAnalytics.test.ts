import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthlyAnalytics,
  canNavigateNextMonth,
  computeDailyStudyBreakdown,
  computeMonthlyYAxisScale,
  computeWorkedHoursTooltipPlacement,
  formatMonthYearLabel,
  formatMonthlyDayReadout,
  formatMonthlyHoursValue,
  formatTooltipDuration,
  formatWeekdayShortDateLabel,
  getColomboCurrentYearMonth,
  getDaysInMonth,
  getMondayFirstWeekdayIndex,
  getMonthlyXAxisTickDays,
  shiftYearMonth,
} from './monthlyAnalytics';
import type { StudySession } from '../types/lockin';

function makeSession(
  id: string,
  dateKey: string,
  durationSeconds: number,
  subject: StudySession['subject'] = 'physics',
  source: StudySession['source'] = 'study',
): StudySession {
  return {
    id,
    subject,
    unitId: null,
    startedAt: `${dateKey}T10:00:00+05:30`,
    endedAt: `${dateKey}T11:00:00+05:30`,
    durationSeconds,
    dateKey,
    preset: 'stopwatch',
    intention: '',
    source,
  };
}

test('getColomboCurrentYearMonth evaluates Asia/Colombo across UTC midnight boundary', () => {
  // 2026-11-30T19:00:00Z is 2026-12-01 00:30 in Asia/Colombo (+05:30)
  const boundary = new Date('2026-11-30T19:00:00.000Z');
  assert.deepEqual(getColomboCurrentYearMonth(boundary), { year: 2026, month: 12 });
});

test('shiftYearMonth and canNavigateNextMonth handle year rollovers and current-month cap', () => {
  assert.deepEqual(shiftYearMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftYearMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.equal(formatMonthYearLabel({ year: 2026, month: 12 }), 'December 2026');

  const current = { year: 2026, month: 12 };
  assert.equal(canNavigateNextMonth({ year: 2026, month: 11 }, current), true);
  assert.equal(canNavigateNextMonth({ year: 2026, month: 12 }, current), false);
  assert.equal(canNavigateNextMonth({ year: 2027, month: 1 }, current), false);
});

test('calendar month alignment handles leap years, non-leap years, and Monday-first offsets', () => {
  // December 1, 2026 is Tuesday (index 1 in Mon..Sun), December has 31 days
  assert.equal(getDaysInMonth(2026, 12), 31);
  assert.equal(getMondayFirstWeekdayIndex(2026, 12, 1), 1);

  // February 2024 is leap year (29 days), February 2026 is 28 days
  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2026, 2), 28);

  const dec2026 = buildMonthlyAnalytics([], { year: 2026, month: 12 }, '2026-12-25');
  // 1 leading empty (Mon) + 31 days + 3 trailing empties (Fri, Sat, Sun) = 35 slots (5 rows of 7)
  assert.equal(dec2026.calendarSlots.length, 35);
  assert.equal(dec2026.calendarSlots[0].kind, 'empty');
  assert.equal(dec2026.calendarSlots[1].kind, 'day');
  if (dec2026.calendarSlots[1].kind === 'day') {
    assert.equal(dec2026.calendarSlots[1].datum.day, 1);
    assert.equal(dec2026.calendarSlots[1].datum.dateKey, '2026-12-01');
  }
  assert.equal(dec2026.calendarSlots[31].kind, 'day');
  assert.equal(dec2026.calendarSlots[32].kind, 'empty');
  assert.equal(dec2026.calendarSlots[34].kind, 'empty');
});

test('buildMonthlyAnalytics combines Study Mode, MCQ Mode, and manual sessions for the selected month only', () => {
  const sessions: StudySession[] = [
    makeSession('s1', '2026-12-25', 3600, 'biology', 'study'), // 60m
    makeSession('s2', '2026-12-25', 2700, 'physics', 'mcq'), // 45m
    makeSession('s3', '2026-12-25', 1800, 'chemistry', 'manual'), // 30m -> Dec 25 total = 135m (2h 15m, level 3)
    makeSession('s4', '2026-12-02', 15000, 'physics', 'study'), // 250m (level 4 Peak)
    makeSession('s5', '2026-12-03', 1800, 'biology', 'manual'), // 30m (level 1 Light)
    makeSession('s6', '2026-11-28', 7200, 'chemistry', 'study'), // Previous month -> excluded from Dec, included in Nov
  ];

  const dec = buildMonthlyAnalytics(sessions, { year: 2026, month: 12 }, '2026-12-25');
  assert.equal(dec.activeDays, 3);
  assert.equal(dec.totalMinutes, 415);
  assert.equal(formatMonthlyHoursValue(dec.totalMinutes), '6.9');

  const dec25 = dec.days[24];
  assert.equal(dec25.day, 25);
  assert.equal(dec25.totalMinutes, 135);
  assert.equal(dec25.isToday, true);
  assert.equal(dec25.isFuture, false);
  assert.equal(dec25.level, 3);
  assert.equal(formatMonthlyDayReadout(dec25), 'Dec 25 · 2h 15m');

  const dec26 = dec.days[25];
  assert.equal(dec26.isFuture, true);
  assert.equal(dec26.level, 0);
  assert.equal(formatMonthlyDayReadout(dec26), 'Dec 26 · No sessions logged');

  assert.equal(dec.days[1].level, 4); // Dec 2 -> 250m Peak
  assert.equal(dec.days[2].level, 1); // Dec 3 -> 30m Light

  // Switching to November 2026 isolates November sessions
  const nov = buildMonthlyAnalytics(sessions, { year: 2026, month: 11 }, '2026-12-25');
  assert.equal(nov.daysInMonth, 30);
  assert.equal(nov.activeDays, 1);
  assert.equal(nov.totalMinutes, 120);
  assert.equal(formatMonthlyHoursValue(nov.totalMinutes), '2.0');
  assert.equal(nov.days.some((d) => d.isToday), false);
});

test('axis helpers generate quiet hour ticks and sparse monthly x-axis labels', () => {
  assert.deepEqual(computeMonthlyYAxisScale(0), { maxHours: 2, ticksHours: [0, 1, 2] });
  assert.deepEqual(computeMonthlyYAxisScale(3.1), { maxHours: 4, ticksHours: [0, 2, 4] });
  assert.deepEqual(computeMonthlyYAxisScale(5.0), { maxHours: 6, ticksHours: [0, 3, 6] });

  assert.deepEqual(getMonthlyXAxisTickDays(31), [1, 5, 10, 15, 20, 25, 31]);
  assert.deepEqual(getMonthlyXAxisTickDays(30), [1, 5, 10, 15, 20, 25, 30]);
  assert.deepEqual(getMonthlyXAxisTickDays(28), [1, 5, 10, 15, 20, 25, 28]);
});

test('computeDailyStudyBreakdown isolates exact Asia/Colombo date across Biology, Chemistry, and Physics and resets to 0m on next day', () => {
  const sessions: StudySession[] = [
    makeSession('d1', '2026-12-29', 20 * 60, 'chemistry', 'study'),
    makeSession('d2', '2026-12-29', 40 * 60, 'physics', 'mcq'),
    makeSession('d3', '2026-12-28', 90 * 60, 'biology', 'study'), // Yesterday — must NOT bleed into today
  ];

  const today = computeDailyStudyBreakdown(sessions, '2026-12-29');
  assert.equal(today.dateKey, '2026-12-29');
  assert.equal(today.totalMinutes, 60);
  assert.equal(today.bySubject.biology, 0);
  assert.equal(today.bySubject.chemistry, 20);
  assert.equal(today.bySubject.physics, 40);

  // Midnight rollover to 2026-12-30 resets all daily counters cleanly to 0
  const nextDay = computeDailyStudyBreakdown(sessions, '2026-12-30');
  assert.equal(nextDay.totalMinutes, 0);
  assert.deepEqual(nextDay.bySubject, { biology: 0, chemistry: 0, physics: 0 });
});

test('tooltip weekday date label, duration formatting, and smart edge clamping behave accurately', () => {
  assert.equal(formatWeekdayShortDateLabel('2026-12-29'), 'Tue, Dec 29');
  assert.equal(formatWeekdayShortDateLabel('2026-12-26'), 'Sat, Dec 26');

  assert.equal(formatTooltipDuration(0), '0m');
  assert.equal(formatTooltipDuration(20), '20m');
  assert.equal(formatTooltipDuration(60), '1h 00m');
  assert.equal(formatTooltipDuration(105), '1h 45m');

  // Left-edge point clamps flush left so tooltip never clips off left side
  assert.deepEqual(computeWorkedHoursTooltipPlacement(0.05, 0.8), {
    horizontalAlign: 'left',
    leftPercent: null,
    verticalPosition: 'top',
  });
  // Right-edge peak point clamps flush right and drops below peak
  assert.deepEqual(computeWorkedHoursTooltipPlacement(0.95, 0.15), {
    horizontalAlign: 'right',
    leftPercent: null,
    verticalPosition: 'bottom',
  });
  // Mid-chart point centers over xRatio
  assert.deepEqual(computeWorkedHoursTooltipPlacement(0.5, 0.7), {
    horizontalAlign: 'center',
    leftPercent: 50,
    verticalPosition: 'top',
  });
});

