import { getColomboDateKey, shiftDateKey } from './time';
import type {
  StudySession,
  SubjectId,
  WeeklyPlanBlock,
  WeeklyPlanBlockType,
  WeeklyPlanSubject,
  WeeklyPlanTargets,
} from '../types/lockin';

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export const WEEK_DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const WEEK_DAYS_FULL = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const DEFAULT_WEEKLY_PLAN_TARGETS: WeeklyPlanTargets = {
  bioHours: 10,
  chemHours: 8,
  physHours: 10,
};

/** Timeline default baseline window: 06:00 AM (hour 6) to 11:00 PM (hour 23) */
export const TIMELINE_START_HOUR = 6;
export const TIMELINE_END_HOUR = 23;
export const TIMELINE_START_MINUTES = TIMELINE_START_HOUR * 60;
export const TIMELINE_END_MINUTES = TIMELINE_END_HOUR * 60;
export const TIMELINE_TOTAL_MINUTES = TIMELINE_END_MINUTES - TIMELINE_START_MINUTES;
export const TIMELINE_HOUR_ROWS: readonly number[] = Array.from(
  { length: TIMELINE_END_HOUR - TIMELINE_START_HOUR },
  (_, idx) => TIMELINE_START_HOUR + idx,
);

/** Compact Dashboard timetable baseline: 8 two-hour bands from 06:00 AM to 10:00 PM (960 min) */
export const COMPACT_TIMELINE_START_HOUR = 6;
export const COMPACT_TIMELINE_END_HOUR = 22;
export const COMPACT_TIMELINE_START_MINUTES = COMPACT_TIMELINE_START_HOUR * 60;
export const COMPACT_TIMELINE_END_MINUTES = COMPACT_TIMELINE_END_HOUR * 60;
export const COMPACT_TIMELINE_TOTAL_MINUTES =
  COMPACT_TIMELINE_END_MINUTES - COMPACT_TIMELINE_START_MINUTES;
export const COMPACT_TIMELINE_BANDS: readonly number[] = [6, 8, 10, 12, 14, 16, 18, 20] as const;

export interface DynamicTimetableRange {
  startHour: number;
  endHour: number;
  startMinutes: number;
  endMinutes: number;
  totalMinutes: number;
  rowHours: number[];
}

/**
 * Dynamically computes the visible hour range for a week's timetable:
 * - Default baseline: full = 06:00..23:00 (1h rows), compact = 06:00..22:00 (2h bands).
 * - Expands down to >= 0 and up to <= 24 so NO scheduled block (00:00..24:00) is ever clipped.
 * - In full mode ONLY, expands to include the current Asia/Colombo local hour if a live "now"
 *   line is rendered on the visible week and would otherwise be clipped off-screen.
 * - In compact mode, bases expansion strictly on scheduled blocks and rounds startHour down to
 *   an even hour and endHour up to an even hour for clean 2-hour bands.
 */
export function computeDynamicTimetableRange(params: {
  mode: 'full' | 'compact';
  blocks: readonly WeeklyPlanBlock[];
  nowMinutes?: number;
  hasTodayColumn?: boolean;
}): DynamicTimetableRange {
  const { mode, blocks, nowMinutes, hasTodayColumn = false } = params;
  const isCompact = mode === 'compact';

  let startHour = isCompact ? COMPACT_TIMELINE_START_HOUR : TIMELINE_START_HOUR;
  let endHour = isCompact ? COMPACT_TIMELINE_END_HOUR : TIMELINE_END_HOUR;

  for (const block of blocks) {
    if (block.dayOfWeek < 0 || block.dayOfWeek > 6) continue;
    const startMins = parseStartTimeToMinutes(block.startTime);
    if (startMins === null) continue;
    const endMins = startMins + Math.max(15, block.durationMinutes);
    const blockStartHour = Math.floor(startMins / 60);
    const blockEndHour = Math.ceil(endMins / 60);
    startHour = Math.min(startHour, blockStartHour);
    endHour = Math.max(endHour, blockEndHour);
  }

  // Expand for live Asia/Colombo "now" line in full mode ONLY when today is visible and "now" would clip
  if (!isCompact && hasTodayColumn && typeof nowMinutes === 'number' && Number.isFinite(nowMinutes)) {
    const clampedNow = Math.max(0, Math.min(1439, Math.floor(nowMinutes)));
    if (clampedNow < startHour * 60) {
      startHour = Math.floor(clampedNow / 60);
    }
    if (clampedNow >= endHour * 60) {
      endHour = Math.floor(clampedNow / 60) + 1;
    }
  }

  startHour = Math.max(0, Math.min(23, startHour));
  endHour = Math.max(startHour + 1, Math.min(24, endHour));

  if (isCompact) {
    startHour = Math.max(0, Math.floor(startHour / 2) * 2);
    endHour = Math.min(24, Math.ceil(endHour / 2) * 2);
    if (endHour <= startHour) {
      endHour = Math.min(24, startHour + 2);
    }
  }

  const step = isCompact ? 2 : 1;
  const rowHours: number[] = [];
  for (let h = startHour; h < endHour; h += step) {
    rowHours.push(h);
  }

  const startMinutes = startHour * 60;
  const endMinutes = endHour * 60;
  return {
    startHour,
    endHour,
    startMinutes,
    endMinutes,
    totalMinutes: Math.max(60, endMinutes - startMinutes),
    rowHours,
  };
}

export const DURATION_PRESET_CHIPS: readonly { minutes: number; label: string }[] = [
  { minutes: 30, label: '30m' },
  { minutes: 45, label: '45m' },
  { minutes: 60, label: '1h' },
  { minutes: 90, label: '1h 30m' },
  { minutes: 120, label: '2h' },
  { minutes: 180, label: '3h' },
] as const;

export function generateWeeklyPlanId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const hex = () =>
    Math.floor((1 + Math.random()) * 0x10000)
      .toString(16)
      .slice(1);
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-a${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

/**
 * Returns 0 (Monday) .. 6 (Sunday) for a YYYY-MM-DD date key.
 */
export function getDayOfWeekIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  if ([y, m, d].some(Number.isNaN)) return 0;
  const jsDay = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7; // 0=Mon..6=Sun
}

/**
 * Silently returns the Monday YYYY-MM-DD (`week_start`) for a given date or Asia/Colombo date key.
 */
export function getColomboWeekStart(input: Date | string = new Date()): string {
  const dateKey = typeof input === 'string' ? input : getColomboDateKey(input);
  const dow = getDayOfWeekIndex(dateKey);
  return shiftDateKey(dateKey, -dow);
}

/**
 * Shifts a Monday `week_start` by `deltaWeeks` (each week = 7 days).
 */
export function shiftWeekStart(weekStart: string, deltaWeeks: number): string {
  return shiftDateKey(weekStart, deltaWeeks * 7);
}

/**
 * Returns current time in minutes since midnight (0..1439) in Asia/Colombo (+05:30).
 * No visible timezone label is ever produced.
 */
export function getColomboCurrentTimeMinutes(now: Date = new Date()): number {
  const shifted = new Date(now.getTime() + COLOMBO_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function formatMinutesTo12Hour(totalMinutes: number): string {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

export function formatHourAxisLabel(hour24: number): string {
  const normalized = ((Math.floor(hour24) % 24) + 24) % 24;
  const suffix = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${String(h12).padStart(2, '0')}:00 ${suffix}`;
}

/**
 * Normalizes Postgres `time` strings like "07:30:00" or "7:30" to strict "HH:MM", or null.
 */
export function normalizeStartTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function parseStartTimeToMinutes(startTime: string | null): number | null {
  const normalized = normalizeStartTime(startTime);
  if (!normalized) return null;
  const [h, m] = normalized.split(':').map(Number);
  return h * 60 + m;
}

export function formatBlockTimeRange(startTime: string | null, durationMinutes: number): string {
  const startMins = parseStartTimeToMinutes(startTime);
  if (startMins === null) {
    return formatDurationCompact(durationMinutes);
  }
  const endMins = startMins + Math.max(1, durationMinutes);
  return `${formatMinutesTo12Hour(startMins)} – ${formatMinutesTo12Hour(endMins)}`;
}

export function formatDurationCompact(durationMinutes: number): string {
  const mins = Math.max(1, Math.round(durationMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatHoursCompact(hours: number): string {
  const clamped = Math.max(0, Math.round(hours * 10) / 10);
  return Number.isInteger(clamped) ? `${clamped}h` : `${clamped.toFixed(1)}h`;
}

/**
 * Formats a Monday week_start into a crisp range label, e.g. "Dec 21 – Dec 27, 2026".
 */
export function formatWeekRangeLabel(weekStart: string): string {
  const weekEnd = shiftDateKey(weekStart, 6);
  const [sy, sm, sd] = weekStart.split('-').map(Number);
  const [ey, em, ed] = weekEnd.split('-').map(Number);
  if ([sy, sm, sd, ey, em, ed].some(Number.isNaN)) return weekStart;
  const startMonth = MONTHS_SHORT[sm - 1] ?? '';
  const endMonth = MONTHS_SHORT[em - 1] ?? '';
  if (sy === ey) {
    return `${startMonth} ${sd} – ${endMonth} ${ed}, ${ey}`;
  }
  return `${startMonth} ${sd}, ${sy} – ${endMonth} ${ed}, ${ey}`;
}

export interface WeekDayColumnMeta {
  dayOfWeek: number;
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  dayNumber: number;
  isToday: boolean;
}

export function getWeekDayColumns(
  weekStart: string,
  todayDateKey: string = getColomboDateKey(),
): WeekDayColumnMeta[] {
  return Array.from({ length: 7 }, (_, idx) => {
    const dateKey = shiftDateKey(weekStart, idx);
    const dayNumber = Number(dateKey.split('-')[2]) || idx + 1;
    return {
      dayOfWeek: idx,
      dateKey,
      shortLabel: WEEK_DAYS_SHORT[idx],
      fullLabel: WEEK_DAYS_FULL[idx],
      dayNumber,
      isToday: dateKey === todayDateKey,
    };
  });
}

// ============================================================================
// Subject Mapping & Exact Option 1 Color System (Week Planner ONLY)
// ============================================================================

export function plannerSubjectToAppSubject(subject: WeeklyPlanSubject): SubjectId | null {
  if (subject === 'bio') return 'biology';
  if (subject === 'chem') return 'chemistry';
  if (subject === 'phys') return 'physics';
  return null;
}

export function appSubjectToPlannerSubject(subject: SubjectId): WeeklyPlanSubject {
  if (subject === 'biology') return 'bio';
  if (subject === 'chemistry') return 'chem';
  return 'phys';
}

export function getPlannerSubjectLabel(subject: WeeklyPlanSubject): string {
  switch (subject) {
    case 'bio':
      return 'Biology';
    case 'chem':
      return 'Chemistry';
    case 'phys':
      return 'Physics';
    case 'general':
      return 'General';
  }
}

export interface Option1BlockTheme {
  surfaceClass: string;
  accentColor: string;
  textColor: string;
  tagLabel: string;
  isClassStyle: boolean;
}

/**
 * Resolves the exact Option 1 dark translucent color system class & tag label for a Week Planner block.
 * - Self-study / Paper / Task: solid crisp 3px left accent bar + subtle translucent fill + light pastel text.
 * - Class / Tuition: distinct muted/darker hue + dashed 1px outline border + NO solid left accent bar.
 */
export function getOption1BlockTheme(
  subject: WeeklyPlanSubject,
  blockType: WeeklyPlanBlockType,
): Option1BlockTheme {
  const isClass = blockType === 'class';

  let tagLabel: string;
  if (isClass) {
    tagLabel = subject === 'general' ? 'GENERAL' : 'CLASS';
  } else if (blockType === 'paper') {
    tagLabel = 'PAPER';
  } else if (subject === 'bio') {
    tagLabel = 'BIO';
  } else if (subject === 'chem') {
    tagLabel = 'CHEM';
  } else if (subject === 'phys') {
    tagLabel = 'PHYS';
  } else {
    tagLabel = 'GENERAL';
  }

  if (subject === 'bio') {
    return isClass
      ? {
          surfaceClass: 'wp-block-bio-class',
          accentColor: 'var(--subj-bio-class-text)',
          textColor: 'var(--subj-bio-class-text)',
          tagLabel,
          isClassStyle: true,
        }
      : {
          surfaceClass: 'wp-block-bio-self',
          accentColor: 'var(--subj-bio-accent)',
          textColor: 'var(--subj-bio-text)',
          tagLabel,
          isClassStyle: false,
        };
  }

  if (subject === 'chem') {
    return isClass
      ? {
          surfaceClass: 'wp-block-chem-class',
          accentColor: 'var(--subj-chem-class-text)',
          textColor: 'var(--subj-chem-class-text)',
          tagLabel,
          isClassStyle: true,
        }
      : {
          surfaceClass: 'wp-block-chem-self',
          accentColor: 'var(--subj-chem-accent)',
          textColor: 'var(--subj-chem-text)',
          tagLabel,
          isClassStyle: false,
        };
  }

  if (subject === 'phys') {
    return isClass
      ? {
          surfaceClass: 'wp-block-phys-class',
          accentColor: 'var(--subj-phys-class-text)',
          textColor: 'var(--subj-phys-class-text)',
          tagLabel,
          isClassStyle: true,
        }
      : {
          surfaceClass: 'wp-block-phys-self',
          accentColor: 'var(--subj-phys-accent)',
          textColor: 'var(--subj-phys-text)',
          tagLabel,
          isClassStyle: false,
        };
  }

  return isClass
    ? {
        surfaceClass: 'wp-block-general-class',
        accentColor: 'var(--subj-general-class-text)',
        textColor: 'var(--subj-general-class-text)',
        tagLabel,
        isClassStyle: true,
      }
    : {
        surfaceClass: 'wp-block-general-self',
        accentColor: 'var(--subj-general-accent)',
        textColor: 'var(--subj-general-text)',
        tagLabel,
        isClassStyle: false,
      };
}

// ============================================================================
// Weekly Summary & Progress Calculations
// ============================================================================

export interface WeeklyPlannerSummary {
  /** Sum of durationMinutes/60 for non-class blocks ONLY (study, paper, task) */
  plannedStudyHours: number;
  /** Sum of weekly targets (bio + chem + phys) */
  weeklyGoalHours: number;
  /** Actual logged hours from study_sessions inside [weekStart, weekEnd] */
  actualHours: {
    bio: number;
    chem: number;
    phys: number;
    total: number;
  };
}

export function computeWeeklyPlannerSummary(params: {
  blocks: readonly WeeklyPlanBlock[];
  sessions: readonly StudySession[];
  weekStart: string;
  targets: WeeklyPlanTargets;
}): WeeklyPlannerSummary {
  const { blocks, sessions, weekStart, targets } = params;
  const weekEnd = shiftDateKey(weekStart, 6);

  let plannedMinutes = 0;
  for (const block of blocks) {
    // Strictly exclude class/tuition blocks so they never inflate self-study totals
    if (block.blockType === 'class') continue;
    plannedMinutes += Math.max(0, block.durationMinutes);
  }

  let bioSec = 0;
  let chemSec = 0;
  let physSec = 0;
  for (const session of sessions) {
    if (session.dateKey < weekStart || session.dateKey > weekEnd) continue;
    const secs = Math.max(0, session.durationSeconds);
    if (session.subject === 'biology') bioSec += secs;
    else if (session.subject === 'chemistry') chemSec += secs;
    else if (session.subject === 'physics') physSec += secs;
  }

  const bio = Math.round((bioSec / 3600) * 10) / 10;
  const chem = Math.round((chemSec / 3600) * 10) / 10;
  const phys = Math.round((physSec / 3600) * 10) / 10;

  return {
    plannedStudyHours: Math.round((plannedMinutes / 60) * 10) / 10,
    weeklyGoalHours: Math.round((targets.bioHours + targets.chemHours + targets.physHours) * 10) / 10,
    actualHours: {
      bio,
      chem,
      phys,
      total: Math.round(((bioSec + chemSec + physSec) / 3600) * 10) / 10,
    },
  };
}

// ============================================================================
// Ordering & Timeline Overlap Layout Solver
// ============================================================================

export function sortDayBlocks(blocks: readonly WeeklyPlanBlock[]): WeeklyPlanBlock[] {
  return [...blocks].sort((a, b) => {
    const aTime = parseStartTimeToMinutes(a.startTime);
    const bTime = parseStartTimeToMinutes(b.startTime);
    if (aTime !== null && bTime !== null) {
      if (aTime !== bTime) return aTime - bTime;
    } else if (aTime !== null) {
      return -1; // timed blocks before unscheduled (nulls last)
    } else if (bTime !== null) {
      return 1;
    }
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.title.localeCompare(b.title);
  });
}

export interface PositionedTimelineBlock {
  block: WeeklyPlanBlock;
  /** Top offset as % of total visible timeline height (0..100) */
  topPct: number;
  /** Height as % of total visible timeline height */
  heightPct: number;
  /** Left offset as % of column width (0..100) */
  leftPct: number;
  /** Width as % of column width (0..100) */
  widthPct: number;
  columnIndex: number;
  columnCount: number;
}

/**
 * Computes side-by-side column splits and vertical proportional positions for timed blocks on a single day.
 * Guarantees overlapping blocks never obscure each other.
 */
export function layoutTimedBlocksForDay(
  dayBlocks: readonly WeeklyPlanBlock[],
  rangeStartMinutes: number = TIMELINE_START_MINUTES,
  rangeEndMinutes: number = TIMELINE_END_MINUTES,
): PositionedTimelineBlock[] {
  const rangeTotalMinutes = Math.max(60, rangeEndMinutes - rangeStartMinutes);

  interface IntervalItem {
    block: WeeklyPlanBlock;
    start: number;
    end: number;
  }

  const timed: IntervalItem[] = [];
  for (const block of dayBlocks) {
    const startMins = parseStartTimeToMinutes(block.startTime);
    if (startMins === null) continue;
    const rawDuration = Math.max(15, block.durationMinutes);
    const rawEnd = startMins + rawDuration;
    if (rawEnd <= rangeStartMinutes || startMins >= rangeEndMinutes) {
      continue;
    }
    const clampedStart = Math.max(
      rangeStartMinutes,
      Math.min(rangeEndMinutes - 15, startMins),
    );
    const clampedEnd = Math.min(
      rangeEndMinutes,
      Math.max(clampedStart + 15, rawEnd),
    );
    timed.push({ block, start: clampedStart, end: clampedEnd });
  }

  timed.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    const durDiff = b.end - b.start - (a.end - a.start);
    if (durDiff !== 0) return durDiff;
    return a.block.sortOrder - b.block.sortOrder;
  });

  // Partition into connected overlapping clusters
  const clusters: IntervalItem[][] = [];
  let currentCluster: IntervalItem[] = [];
  let clusterMaxEnd = -1;

  for (const item of timed) {
    if (currentCluster.length === 0 || item.start < clusterMaxEnd) {
      currentCluster.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.end);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterMaxEnd = item.end;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const results: PositionedTimelineBlock[] = [];

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned: { item: IntervalItem; col: number }[] = [];

    for (const item of cluster) {
      let col = colEnds.findIndex((end) => end <= item.start);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.end);
      } else {
        colEnds[col] = item.end;
      }
      assigned.push({ item, col });
    }

    const colCount = Math.max(1, colEnds.length);
    for (const { item, col } of assigned) {
      const topPct = ((item.start - rangeStartMinutes) / rangeTotalMinutes) * 100;
      const heightPct = ((item.end - item.start) / rangeTotalMinutes) * 100;
      results.push({
        block: item.block,
        topPct,
        heightPct,
        leftPct: (col / colCount) * 100,
        widthPct: 100 / colCount,
        columnIndex: col,
        columnCount: colCount,
      });
    }
  }

  return results;
}

// ============================================================================
// Productivity Actions: Copy Last Week & Roll Over Unfinished
// ============================================================================

export type CopyWeekMode = 'recurring_classes' | 'all';

function buildBlockDuplicateKey(block: Pick<WeeklyPlanBlock, 'title' | 'dayOfWeek' | 'startTime'>): string {
  return `${block.title.trim().toLowerCase()}|${block.dayOfWeek}|${normalizeStartTime(block.startTime) ?? 'unscheduled'}`;
}

/**
 * Clones blocks from a source week into `targetWeekStart`, skipping exact
 * (title + day_of_week + start_time) duplicates and resetting `completed = false`.
 */
export function buildCopiedWeekBlocks(params: {
  sourceBlocks: readonly WeeklyPlanBlock[];
  existingTargetBlocks: readonly WeeklyPlanBlock[];
  targetWeekStart: string;
  userId: string;
  mode: CopyWeekMode;
}): WeeklyPlanBlock[] {
  const { sourceBlocks, existingTargetBlocks, targetWeekStart, userId, mode } = params;
  const existingKeys = new Set(existingTargetBlocks.map(buildBlockDuplicateKey));

  const filtered = sourceBlocks.filter((b) =>
    mode === 'recurring_classes' ? b.isRecurring && b.blockType === 'class' : true,
  );

  const cloned: WeeklyPlanBlock[] = [];
  for (const src of filtered) {
    const key = buildBlockDuplicateKey(src);
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    cloned.push({
      ...src,
      id: generateWeeklyPlanId(),
      userId,
      weekStart: targetWeekStart,
      completed: false,
    });
  }

  return cloned;
}

export interface RolloverPlanResult {
  updates: { id: string; weekStart: string; dayOfWeek: number }[];
  destinationLabel: 'today' | 'tomorrow';
  targetWeekStart: string;
  targetDayOfWeek: number;
}

/**
 * Identifies unfinished study/paper/task blocks to roll over:
 * - Primary: incomplete non-class blocks from earlier days in the current week -> move to today.
 * - Fallback (when no earlier-day unfinished blocks exist, or `preferTomorrow` is true):
 *   incomplete non-class blocks from today -> move to tomorrow (rolling to next Monday if Sunday).
 */
export function computeRolloverUpdates(params: {
  blocks: readonly WeeklyPlanBlock[];
  activeWeekStart: string;
  todayDateKey?: string;
  preferTomorrow?: boolean;
}): RolloverPlanResult {
  const todayDateKey = params.todayDateKey ?? getColomboDateKey();
  const currentWeekStart = getColomboWeekStart(todayDateKey);
  const todayDow = getDayOfWeekIndex(todayDateKey);

  // Only roll over inside the active current week
  if (params.activeWeekStart !== currentWeekStart) {
    return {
      updates: [],
      destinationLabel: 'today',
      targetWeekStart: currentWeekStart,
      targetDayOfWeek: todayDow,
    };
  }

  const earlierUnfinished = params.blocks.filter(
    (b) => !b.completed && b.blockType !== 'class' && b.dayOfWeek < todayDow,
  );

  if (earlierUnfinished.length > 0 && !params.preferTomorrow) {
    return {
      updates: earlierUnfinished.map((b) => ({
        id: b.id,
        weekStart: currentWeekStart,
        dayOfWeek: todayDow,
      })),
      destinationLabel: 'today',
      targetWeekStart: currentWeekStart,
      targetDayOfWeek: todayDow,
    };
  }

  const todayUnfinished = params.blocks.filter(
    (b) => !b.completed && b.blockType !== 'class' && b.dayOfWeek === todayDow,
  );
  const tomorrowDateKey = shiftDateKey(todayDateKey, 1);
  const tomorrowWeekStart = getColomboWeekStart(tomorrowDateKey);
  const tomorrowDow = getDayOfWeekIndex(tomorrowDateKey);

  return {
    updates: todayUnfinished.map((b) => ({
      id: b.id,
      weekStart: tomorrowWeekStart,
      dayOfWeek: tomorrowDow,
    })),
    destinationLabel: 'tomorrow',
    targetWeekStart: tomorrowWeekStart,
    targetDayOfWeek: tomorrowDow,
  };
}

export function sanitizeTargetHours(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(80, Math.round(n * 2) / 2); // 0..80h in 0.5h increments
}
