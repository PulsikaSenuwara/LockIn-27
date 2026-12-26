import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPACT_TIMELINE_BANDS,
  COMPACT_TIMELINE_END_MINUTES,
  COMPACT_TIMELINE_START_MINUTES,
  DEFAULT_WEEKLY_PLAN_TARGETS,
  buildCopiedWeekBlocks,
  computeDynamicTimetableRange,
  computeRolloverUpdates,
  computeWeeklyPlannerSummary,
  formatHourAxisLabel,
  formatWeekRangeLabel,
  getColomboWeekStart,
  getDayOfWeekIndex,
  getOption1BlockTheme,
  getPlannerSubjectLabel,
  layoutTimedBlocksForDay,
  normalizeStartTime,
  shiftWeekStart,
  sortDayBlocks,
} from './weekPlanner';
import type { StudySession, WeeklyPlanBlock } from '../types/lockin';

function makeBlock(patch: Partial<WeeklyPlanBlock>): WeeklyPlanBlock {
  return {
    id: patch.id ?? 'blk-1',
    userId: patch.userId ?? 'user-1',
    weekStart: patch.weekStart ?? '2026-12-21',
    dayOfWeek: patch.dayOfWeek ?? 0,
    startTime: patch.startTime !== undefined ? patch.startTime : '08:00',
    durationMinutes: patch.durationMinutes ?? 60,
    title: patch.title ?? 'Revision Block',
    blockType: patch.blockType ?? 'study',
    subject: patch.subject ?? 'bio',
    completed: patch.completed ?? false,
    isRecurring: patch.isRecurring ?? false,
    sortOrder: patch.sortOrder ?? 0,
    linkedUnitId: patch.linkedUnitId ?? null,
    linkedPaperId: patch.linkedPaperId ?? null,
    notes: patch.notes ?? '',
  };
}

test('Asia/Colombo week boundaries anchor Monday=0..Sunday=6 and format week ranges cleanly without timezone labels', () => {
  // 2026-12-26 is Saturday -> Monday week_start is 2026-12-21
  assert.equal(getDayOfWeekIndex('2026-12-21'), 0); // Mon
  assert.equal(getDayOfWeekIndex('2026-12-26'), 5); // Sat
  assert.equal(getDayOfWeekIndex('2026-12-27'), 6); // Sun
  assert.equal(getColomboWeekStart('2026-12-26'), '2026-12-21');
  assert.equal(getColomboWeekStart('2026-12-27'), '2026-12-21');
  assert.equal(shiftWeekStart('2026-12-21', 1), '2026-12-28');
  assert.equal(shiftWeekStart('2026-12-21', -1), '2026-12-14');

  const label = formatWeekRangeLabel('2026-12-21');
  assert.equal(label, 'Dec 21 – Dec 27, 2026');
  assert.equal(/GMT|UTC|IST|Colombo/i.test(label), false);

  // Cross-year week range
  assert.equal(formatWeekRangeLabel('2026-12-28'), 'Dec 28, 2026 – Jan 3, 2027');
});

test('computeWeeklyPlannerSummary excludes class/tuition blocks from planned study hours and scopes actual sessions to visible week', () => {
  const blocks: WeeklyPlanBlock[] = [
    makeBlock({ id: 'b1', blockType: 'study', subject: 'bio', durationMinutes: 120 }), // 2h
    makeBlock({ id: 'b2', blockType: 'paper', subject: 'phys', durationMinutes: 120 }), // 2h
    makeBlock({ id: 'b3', blockType: 'task', subject: 'chem', durationMinutes: 90 }), // 1.5h
    makeBlock({ id: 'b4', blockType: 'class', subject: 'phys', durationMinutes: 180 }), // EXCLUDED (3h tuition)
    makeBlock({ id: 'b5', blockType: 'class', subject: 'general', durationMinutes: 360 }), // EXCLUDED (6h school)
  ];

  const sessions: StudySession[] = [
    {
      id: 's1',
      subject: 'biology',
      unitId: null,
      preset: 'pomo50',
      intention: 'Cell Bio',
      durationSeconds: 3600 * 3.5,
      startedAt: '2026-12-22T02:00:00Z',
      endedAt: '2026-12-22T05:30:00Z',
      dateKey: '2026-12-22',
    },
    {
      id: 's2',
      subject: 'physics',
      unitId: null,
      preset: 'mcq2h',
      intention: '2024 Paper',
      durationSeconds: 3600 * 2,
      startedAt: '2026-12-26T02:00:00Z',
      endedAt: '2026-12-26T04:00:00Z',
      dateKey: '2026-12-26',
    },
    // Session from previous week MUST NOT count toward visible week
    {
      id: 's-old',
      subject: 'chemistry',
      unitId: null,
      preset: 'pomo50',
      intention: 'Old Week',
      durationSeconds: 3600 * 5,
      startedAt: '2026-12-19T02:00:00Z',
      endedAt: '2026-12-19T07:00:00Z',
      dateKey: '2026-12-19',
    },
  ];

  const summary = computeWeeklyPlannerSummary({
    blocks,
    sessions,
    weekStart: '2026-12-21',
    targets: DEFAULT_WEEKLY_PLAN_TARGETS,
  });

  assert.equal(summary.plannedStudyHours, 5.5);
  assert.equal(summary.weeklyGoalHours, 28); // 10 + 8 + 10
  assert.equal(summary.actualHours.bio, 3.5);
  assert.equal(summary.actualHours.chem, 0);
  assert.equal(summary.actualHours.phys, 2);
  assert.equal(summary.actualHours.total, 5.5);
});

test('getOption1BlockTheme distinguishes self-study pastel left-bar vs muted dashed class blocks across all 4 subjects', () => {
  assert.equal(getOption1BlockTheme('bio', 'study').surfaceClass, 'wp-block-bio-self');
  assert.equal(getOption1BlockTheme('bio', 'study').tagLabel, 'BIO');
  assert.equal(getOption1BlockTheme('bio', 'class').surfaceClass, 'wp-block-bio-class');
  assert.equal(getOption1BlockTheme('bio', 'class').tagLabel, 'CLASS');

  assert.equal(getOption1BlockTheme('chem', 'paper').surfaceClass, 'wp-block-chem-self');
  assert.equal(getOption1BlockTheme('chem', 'paper').tagLabel, 'PAPER');
  assert.equal(getOption1BlockTheme('chem', 'class').surfaceClass, 'wp-block-chem-class');

  assert.equal(getOption1BlockTheme('phys', 'task').surfaceClass, 'wp-block-phys-self');
  assert.equal(getOption1BlockTheme('phys', 'task').tagLabel, 'PHYS');
  assert.equal(getOption1BlockTheme('phys', 'class').surfaceClass, 'wp-block-phys-class');

  assert.equal(getOption1BlockTheme('general', 'task').surfaceClass, 'wp-block-general-self');
  assert.equal(getOption1BlockTheme('general', 'task').tagLabel, 'GENERAL');
  assert.equal(getOption1BlockTheme('general', 'class').surfaceClass, 'wp-block-general-class');
  assert.equal(getOption1BlockTheme('general', 'class').tagLabel, 'GENERAL');
  assert.equal(getPlannerSubjectLabel('general'), 'General');
});

test('layoutTimedBlocksForDay splits overlapping timed blocks cleanly side-by-side and sortDayBlocks keeps unscheduled last', () => {
  const a = makeBlock({ id: 'a', startTime: '09:00', durationMinutes: 90, title: 'Bio Study' });
  const b = makeBlock({ id: 'b', startTime: '09:30', durationMinutes: 60, title: 'Chem Overlap' });
  const c = makeBlock({ id: 'c', startTime: '14:00', durationMinutes: 60, title: 'Afternoon Physics' });
  const u = makeBlock({ id: 'u', startTime: null, durationMinutes: 45, title: 'Unscheduled Task' });

  const sorted = sortDayBlocks([u, c, b, a]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['a', 'b', 'c', 'u'],
  );

  const layout = layoutTimedBlocksForDay([a, b, c, u]);
  assert.equal(layout.length, 3); // unscheduled excluded from timed grid
  const posA = layout.find((x) => x.block.id === 'a')!;
  const posB = layout.find((x) => x.block.id === 'b')!;
  const posC = layout.find((x) => x.block.id === 'c')!;

  assert.equal(posA.columnCount, 2);
  assert.equal(posB.columnCount, 2);
  assert.equal(posA.leftPct, 0);
  assert.equal(posA.widthPct, 50);
  assert.equal(posB.leftPct, 50);
  assert.equal(posB.widthPct, 50);
  assert.equal(posC.columnCount, 1);
  assert.equal(posC.widthPct, 100);
});

test('buildCopiedWeekBlocks clones recurring classes or all blocks, resets completed, and skips exact duplicates', () => {
  const source: WeeklyPlanBlock[] = [
    makeBlock({
      id: 'old-1',
      weekStart: '2026-12-14',
      dayOfWeek: 1,
      startTime: '15:00',
      title: 'Physics Theory Class',
      blockType: 'class',
      subject: 'phys',
      isRecurring: true,
      completed: false,
    }),
    makeBlock({
      id: 'old-2',
      weekStart: '2026-12-14',
      dayOfWeek: 2,
      startTime: '18:00',
      title: 'Organic Revision',
      blockType: 'study',
      subject: 'chem',
      isRecurring: false,
      completed: true,
    }),
  ];

  const existingTarget: WeeklyPlanBlock[] = [
    makeBlock({
      id: 'dup-1',
      weekStart: '2026-12-21',
      dayOfWeek: 1,
      startTime: '15:00:00',
      title: '  physics theory class ',
      blockType: 'class',
      subject: 'phys',
    }),
  ];

  assert.equal(normalizeStartTime('15:00:00'), '15:00');

  // Recurring classes only -> skipped because exact duplicate already exists
  const recurringSkipped = buildCopiedWeekBlocks({
    sourceBlocks: source,
    existingTargetBlocks: existingTarget,
    targetWeekStart: '2026-12-21',
    userId: 'user-1',
    mode: 'recurring_classes',
  });
  assert.equal(recurringSkipped.length, 0);

  // All blocks -> clones only non-duplicate study block with completed reset to false
  const copiedAll = buildCopiedWeekBlocks({
    sourceBlocks: source,
    existingTargetBlocks: existingTarget,
    targetWeekStart: '2026-12-21',
    userId: 'user-1',
    mode: 'all',
  });
  assert.equal(copiedAll.length, 1);
  assert.equal(copiedAll[0].title, 'Organic Revision');
  assert.equal(copiedAll[0].weekStart, '2026-12-21');
  assert.equal(copiedAll[0].completed, false);
  assert.notEqual(copiedAll[0].id, 'old-2');
});

test('computeRolloverUpdates moves incomplete non-class blocks from earlier days to today and never touches classes or completed items', () => {
  const blocks: WeeklyPlanBlock[] = [
    makeBlock({ id: 'past-study', dayOfWeek: 1, blockType: 'study', completed: false }),
    makeBlock({ id: 'past-paper', dayOfWeek: 2, blockType: 'paper', completed: false }),
    makeBlock({ id: 'past-done', dayOfWeek: 1, blockType: 'study', completed: true }),
    makeBlock({ id: 'past-class', dayOfWeek: 1, blockType: 'class', completed: false }),
    makeBlock({ id: 'today-task', dayOfWeek: 5, blockType: 'task', completed: false }),
  ];

  // Today = Saturday 2026-12-26 (dayOfWeek = 5)
  const rolloverToToday = computeRolloverUpdates({
    blocks,
    activeWeekStart: '2026-12-21',
    todayDateKey: '2026-12-26',
  });
  assert.equal(rolloverToToday.destinationLabel, 'today');
  assert.deepEqual(
    rolloverToToday.updates.map((u) => u.id),
    ['past-study', 'past-paper'],
  );
  assert.ok(rolloverToToday.updates.every((u) => u.dayOfWeek === 5 && u.weekStart === '2026-12-21'));

  // When preferTomorrow is true (e.g. late evening), rolls today's unfinished to Sunday (dayOfWeek = 6)
  const rolloverToTomorrow = computeRolloverUpdates({
    blocks,
    activeWeekStart: '2026-12-21',
    todayDateKey: '2026-12-26',
    preferTomorrow: true,
  });
  assert.equal(rolloverToTomorrow.destinationLabel, 'tomorrow');
  assert.deepEqual(
    rolloverToTomorrow.updates.map((u) => u.id),
    ['today-task'],
  );
  assert.equal(rolloverToTomorrow.updates[0].dayOfWeek, 6);
});

test('compact Dashboard timetable defines 8 two-hour bands (6 AM – 10 PM) and positions blocks within compact bounds', () => {
  assert.deepEqual([...COMPACT_TIMELINE_BANDS], [6, 8, 10, 12, 14, 16, 18, 20]);
  assert.equal(COMPACT_TIMELINE_BANDS.length, 8);
  assert.equal(COMPACT_TIMELINE_START_MINUTES, 360);
  assert.equal(COMPACT_TIMELINE_END_MINUTES, 1320);

  const morning = makeBlock({ id: 'm1', startTime: '06:00', durationMinutes: 120 }); // 0%..12.5%
  const evening = makeBlock({ id: 'e1', startTime: '20:00', durationMinutes: 120 }); // 87.5%..100%
  const late = makeBlock({ id: 'late', startTime: '22:30', durationMinutes: 60 }); // outside compact window

  const compactLayout = layoutTimedBlocksForDay(
    [morning, evening, late],
    COMPACT_TIMELINE_START_MINUTES,
    COMPACT_TIMELINE_END_MINUTES,
  );
  assert.equal(compactLayout.length, 2);
  const mPos = compactLayout.find((x) => x.block.id === 'm1')!;
  const ePos = compactLayout.find((x) => x.block.id === 'e1')!;
  assert.equal(mPos.topPct, 0);
  assert.equal(mPos.heightPct, 12.5);
  assert.equal(ePos.topPct, 87.5);
  assert.equal(ePos.heightPct, 12.5);
});

test('computeDynamicTimetableRange preserves default baselines and auto-expands for early/late blocks without clipping', () => {
  // 1. Default baselines with no blocks (midday nowMinutes = 14:00)
  const fullDefault = computeDynamicTimetableRange({
    mode: 'full',
    blocks: [],
    nowMinutes: 14 * 60,
    hasTodayColumn: true,
  });
  assert.equal(fullDefault.startHour, 6);
  assert.equal(fullDefault.endHour, 23);
  assert.equal(fullDefault.rowHours.length, 17);
  assert.equal(fullDefault.rowHours[0], 6);
  assert.equal(fullDefault.rowHours[fullDefault.rowHours.length - 1], 22);

  const compactDefault = computeDynamicTimetableRange({
    mode: 'compact',
    blocks: [],
    nowMinutes: 23 * 60 + 30, // Compact MUST NOT expand for live now line
    hasTodayColumn: true,
  });
  assert.equal(compactDefault.startHour, 6);
  assert.equal(compactDefault.endHour, 22);
  assert.deepEqual(compactDefault.rowHours, [6, 8, 10, 12, 14, 16, 18, 20]);

  // 2. Early block (04:30) and late block ending at 24:00 (23:00 + 60m) + unscheduled block ignored
  const earlyLateBlocks: WeeklyPlanBlock[] = [
    makeBlock({ id: 'early', startTime: '04:30', durationMinutes: 60 }),
    makeBlock({ id: 'late', startTime: '23:00', durationMinutes: 60 }),
    makeBlock({ id: 'unsched', startTime: null, durationMinutes: 60 }),
  ];

  const fullExpanded = computeDynamicTimetableRange({
    mode: 'full',
    blocks: earlyLateBlocks,
    nowMinutes: 14 * 60,
    hasTodayColumn: true,
  });
  assert.equal(fullExpanded.startHour, 4);
  assert.equal(fullExpanded.endHour, 24);
  assert.equal(fullExpanded.rowHours[0], 4);
  assert.equal(fullExpanded.rowHours[fullExpanded.rowHours.length - 1], 23);

  // Verify neither early nor late block is clipped by layoutTimedBlocksForDay
  const fullLayout = layoutTimedBlocksForDay(
    earlyLateBlocks,
    fullExpanded.startMinutes,
    fullExpanded.endMinutes,
  );
  assert.equal(fullLayout.length, 2);

  // 3. Compact mode rounds odd early/late hours outward to clean even 2-hour bands
  const oddBlocks: WeeklyPlanBlock[] = [
    makeBlock({ id: 'odd-early', startTime: '05:15', durationMinutes: 45 }), // floor 5 -> 4
    makeBlock({ id: 'odd-late', startTime: '22:15', durationMinutes: 30 }), // ceil 22.75 = 23 -> 24
  ];
  const compactExpanded = computeDynamicTimetableRange({
    mode: 'compact',
    blocks: oddBlocks,
  });
  assert.equal(compactExpanded.startHour, 4);
  assert.equal(compactExpanded.endHour, 24);
  assert.deepEqual(compactExpanded.rowHours, [4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
  assert.equal(
    layoutTimedBlocksForDay(oddBlocks, compactExpanded.startMinutes, compactExpanded.endMinutes)
      .length,
    2,
  );

  // 4. Midnight block (00:15) clamps cleanly at 0 and formats as 12:00 AM
  const midnightRange = computeDynamicTimetableRange({
    mode: 'compact',
    blocks: [makeBlock({ id: 'mid', startTime: '00:15', durationMinutes: 45 })],
  });
  assert.equal(midnightRange.startHour, 0);
  assert.equal(midnightRange.rowHours[0], 0);
  assert.equal(formatHourAxisLabel(0), '12:00 AM');

  // 5. Full mode expands for live Asia/Colombo "now" line ONLY when today is visible and now would clip
  const fullEarlyNow = computeDynamicTimetableRange({
    mode: 'full',
    blocks: [],
    nowMinutes: 3 * 60 + 20, // 03:20 AM
    hasTodayColumn: true,
  });
  assert.equal(fullEarlyNow.startHour, 3);
  assert.equal(fullEarlyNow.endHour, 23);

  const fullLateNow = computeDynamicTimetableRange({
    mode: 'full',
    blocks: [],
    nowMinutes: 23 * 60 + 15, // 11:15 PM
    hasTodayColumn: true,
  });
  assert.equal(fullLateNow.startHour, 6);
  assert.equal(fullLateNow.endHour, 24);

  // Non-current week (no today column) does NOT expand for nowMinutes
  const fullOtherWeek = computeDynamicTimetableRange({
    mode: 'full',
    blocks: [],
    nowMinutes: 23 * 60 + 15,
    hasTodayColumn: false,
  });
  assert.equal(fullOtherWeek.startHour, 6);
  assert.equal(fullOtherWeek.endHour, 23);
});


