import type { StudySession, SubjectId } from '../types/lockin';
import { getSessionColomboDateKey } from './studySessionsLog';
import { formatMinutesHuman, formatShortDateLabel, getColomboDateKey } from './time';

export interface YearMonth {
  year: number;
  month: number; // 1..12
}

export type MonthlyIntensityLevel = 0 | 1 | 2 | 3 | 4;

export interface MonthlyDayDatum {
  dateKey: string; // YYYY-MM-DD
  day: number; // 1..31
  shortLabel: string; // e.g. "Dec 25"
  totalMinutes: number;
  totalHours: number;
  bySubject: Record<SubjectId, number>;
  level: MonthlyIntensityLevel;
  isToday: boolean;
  isFuture: boolean;
}

export type MonthlyCalendarSlot =
  | { kind: 'empty'; key: string }
  | { kind: 'day'; key: string; datum: MonthlyDayDatum };

export interface MonthlyAnalyticsSummary {
  year: number;
  month: number;
  monthLabel: string;
  daysInMonth: number;
  days: MonthlyDayDatum[];
  calendarSlots: MonthlyCalendarSlot[];
  totalMinutes: number;
  activeDays: number;
  peakHours: number;
  yAxisMaxHours: number;
  yAxisTicksHours: number[];
  xAxisTickDays: number[];
}

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const FULL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * Returns the current { year, month } (1..12) evaluated silently in Asia/Colombo.
 */
export function getColomboCurrentYearMonth(now: Date = new Date()): YearMonth {
  const todayKey = getColomboDateKey(now);
  const [y, m] = todayKey.split('-').map(Number);
  return { year: y, month: m };
}

/**
 * Shifts a { year, month } value by deltaMonths (positive or negative),
 * crossing year boundaries accurately.
 */
export function shiftYearMonth(ym: YearMonth, deltaMonths: number): YearMonth {
  const zeroBased = ym.year * 12 + (ym.month - 1) + deltaMonths;
  const year = Math.floor(zeroBased / 12);
  const month = ((zeroBased % 12) + 12) % 12 + 1;
  return { year, month };
}

export function compareYearMonth(a: YearMonth, b: YearMonth): -1 | 0 | 1 {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  return 0;
}

/**
 * Navigation ">" is enabled strictly before the current Asia/Colombo month
 * and disabled on or after the current month.
 */
export function canNavigateNextMonth(selected: YearMonth, current: YearMonth): boolean {
  return compareYearMonth(selected, current) < 0;
}

export function formatMonthYearLabel(ym: YearMonth): string {
  const name = FULL_MONTH_NAMES[Math.max(0, Math.min(11, ym.month - 1))];
  return `${name} ${ym.year}`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Returns 0 for Monday, 1 for Tuesday, ..., 6 for Sunday.
 */
export function getMondayFirstWeekdayIndex(year: number, month: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
  return (utcDay + 6) % 7;
}

export function getMonthlyIntensityLevel(minutes: number): MonthlyIntensityLevel {
  if (minutes <= 0) return 0;
  if (minutes < 45) return 1;
  if (minutes < 120) return 2;
  if (minutes < 240) return 3;
  return 4;
}

export function computeMonthlyYAxisScale(peakHours: number): {
  maxHours: number;
  ticksHours: number[];
} {
  if (peakHours <= 0) {
    return { maxHours: 2, ticksHours: [0, 1, 2] };
  }
  const padded = peakHours * 1.15;
  if (padded <= 2) return { maxHours: 2, ticksHours: [0, 1, 2] };
  if (padded <= 4) return { maxHours: 4, ticksHours: [0, 2, 4] };
  if (padded <= 6) return { maxHours: 6, ticksHours: [0, 3, 6] };
  if (padded <= 8) return { maxHours: 8, ticksHours: [0, 4, 8] };
  if (padded <= 10) return { maxHours: 10, ticksHours: [0, 5, 10] };
  if (padded <= 12) return { maxHours: 12, ticksHours: [0, 6, 12] };

  const maxHours = Math.ceil(padded / 4) * 4;
  return { maxHours, ticksHours: [0, maxHours / 2, maxHours] };
}

export function getMonthlyXAxisTickDays(daysInMonth: number): number[] {
  const base = [1, 5, 10, 15, 20, 25];
  const ticks = base.filter((d) => d < daysInMonth);
  if (ticks[ticks.length - 1] !== daysInMonth) {
    ticks.push(daysInMonth);
  }
  return ticks;
}

export interface DailyStudyBreakdown {
  dateKey: string;
  totalMinutes: number;
  bySubject: Record<SubjectId, number>;
}

const SHORT_WEEKDAYS_SUN_FIRST = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Formats a YYYY-MM-DD key as "Tue, Dec 29" using UTC noon so it never drifts
 * across client timezones and never renders any timezone label.
 */
export function formatWeekdayShortDateLabel(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  const weekday = SHORT_WEEKDAYS_SUN_FIRST[dt.getUTCDay()];
  return `${weekday}, ${formatShortDateLabel(dateKey)}`;
}

/**
 * Formats tooltip durations cleanly (e.g. "0m", "20m", "1h 00m", "1h 45m").
 */
export function formatTooltipDuration(totalMinutes: number): string {
  const rounded = Math.round(Math.max(0, totalMinutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

/**
 * Sums all study_sessions matching an exact Asia/Colombo local dateKey (YYYY-MM-DD),
 * returning combined total minutes and per-subject minutes (Biology, Chemistry, Physics).
 */
export function computeDailyStudyBreakdown(
  sessions: readonly StudySession[],
  targetDateKey: string = getColomboDateKey(),
): DailyStudyBreakdown {
  const bySubject: Record<SubjectId, number> = {
    biology: 0,
    chemistry: 0,
    physics: 0,
  };
  let totalMinutes = 0;

  for (const session of sessions) {
    if (!session || session.durationSeconds <= 0) continue;
    const key = getSessionColomboDateKey(session);
    if (key !== targetDateKey) continue;
    const mins = session.durationSeconds / 60;
    totalMinutes += mins;
    if (
      session.subject === 'biology' ||
      session.subject === 'chemistry' ||
      session.subject === 'physics'
    ) {
      bySubject[session.subject] += mins;
    }
  }

  return {
    dateKey: targetDateKey,
    totalMinutes: Math.round(totalMinutes * 10) / 10,
    bySubject: {
      biology: Math.round(bySubject.biology * 10) / 10,
      chemistry: Math.round(bySubject.chemistry * 10) / 10,
      physics: Math.round(bySubject.physics * 10) / 10,
    },
  };
}

export interface TooltipPlacement {
  horizontalAlign: 'left' | 'center' | 'right';
  leftPercent: number | null;
  verticalPosition: 'top' | 'bottom';
}

/**
 * Smartly clamps a scatter plot tooltip so it never clips off the left/right edges
 * of the Worked Hours card and avoids obscuring high peak points.
 */
export function computeWorkedHoursTooltipPlacement(
  xRatio: number,
  yRatio: number,
): TooltipPlacement {
  const clampedX = Math.min(1, Math.max(0, xRatio));
  const clampedY = Math.min(1, Math.max(0, yRatio));

  let horizontalAlign: 'left' | 'center' | 'right' = 'center';
  let leftPercent: number | null = clampedX * 100;
  if (clampedX < 0.28) {
    horizontalAlign = 'left';
    leftPercent = null;
  } else if (clampedX > 0.72) {
    horizontalAlign = 'right';
    leftPercent = null;
  }

  const verticalPosition: 'top' | 'bottom' = clampedY < 0.45 ? 'bottom' : 'top';
  return { horizontalAlign, leftPercent, verticalPosition };
}

/**
 * Formats total minutes as a compact monthly hours readout (e.g. "0.0h", "42.5h").
 */
export function formatMonthlyHoursValue(totalMinutes: number): string {
  const hrs = Math.max(0, totalMinutes) / 60;
  return hrs.toFixed(1);
}

/**
 * Formats the compact monochrome readout for a single hovered/selected calendar day.
 */
export function formatMonthlyDayReadout(datum: MonthlyDayDatum): string {
  if (datum.totalMinutes <= 0) {
    return `${datum.shortLabel} · No sessions logged`;
  }
  return `${datum.shortLabel} · ${formatMinutesHuman(datum.totalMinutes)}`;
}

/**
 * Builds both the 7-column Monday-first calendar month grid and the daily
 * connected scatter plot series for any selected { year, month } using
 * Asia/Colombo date keys across all study_sessions (Study Mode, MCQ Mode, manual).
 */
export function buildMonthlyAnalytics(
  sessions: readonly StudySession[],
  ym: YearMonth,
  todayKey: string = getColomboDateKey(),
): MonthlyAnalyticsSummary {
  const daysInMonth = getDaysInMonth(ym.year, ym.month);
  const monthPrefix = `${ym.year}-${String(ym.month).padStart(2, '0')}`;

  const totalsByDate = new Map<
    string,
    { totalMinutes: number; bySubject: Record<SubjectId, number> }
  >();

  for (const session of sessions) {
    if (!session || session.durationSeconds <= 0) continue;
    const key = getSessionColomboDateKey(session);
    if (!key.startsWith(`${monthPrefix}-`)) continue;

    const mins = session.durationSeconds / 60;
    const existing = totalsByDate.get(key) ?? {
      totalMinutes: 0,
      bySubject: { biology: 0, chemistry: 0, physics: 0 },
    };
    existing.totalMinutes += mins;
    if (session.subject === 'biology' || session.subject === 'chemistry' || session.subject === 'physics') {
      existing.bySubject[session.subject] += mins;
    }
    totalsByDate.set(key, existing);
  }

  let totalMinutes = 0;
  let activeDays = 0;
  let peakHours = 0;

  const days: MonthlyDayDatum[] = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    const dateKey = `${monthPrefix}-${String(day).padStart(2, '0')}`;
    const bucket = totalsByDate.get(dateKey);
    const rawMins = bucket ? bucket.totalMinutes : 0;
    const roundedMins = Math.round(rawMins * 10) / 10;
    const hours = roundedMins / 60;

    if (roundedMins > 0) {
      activeDays += 1;
      totalMinutes += roundedMins;
      if (hours > peakHours) peakHours = hours;
    }

    return {
      dateKey,
      day,
      shortLabel: formatShortDateLabel(dateKey),
      totalMinutes: roundedMins,
      totalHours: hours,
      bySubject: {
        biology: Math.round((bucket?.bySubject.biology ?? 0) * 10) / 10,
        chemistry: Math.round((bucket?.bySubject.chemistry ?? 0) * 10) / 10,
        physics: Math.round((bucket?.bySubject.physics ?? 0) * 10) / 10,
      },
      level: getMonthlyIntensityLevel(roundedMins),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    };
  });

  // Build Monday-first 7-column calendar grid with empty placeholder cells before day 1 and after last day
  const leadingEmptyCount = getMondayFirstWeekdayIndex(ym.year, ym.month, 1);
  const totalCellsBeforeTrailing = leadingEmptyCount + daysInMonth;
  const trailingEmptyCount = (7 - (totalCellsBeforeTrailing % 7)) % 7;

  const calendarSlots: MonthlyCalendarSlot[] = [];
  for (let i = 0; i < leadingEmptyCount; i += 1) {
    calendarSlots.push({ kind: 'empty', key: `${monthPrefix}-lead-${i}` });
  }
  for (const datum of days) {
    calendarSlots.push({ kind: 'day', key: datum.dateKey, datum });
  }
  for (let i = 0; i < trailingEmptyCount; i += 1) {
    calendarSlots.push({ kind: 'empty', key: `${monthPrefix}-trail-${i}` });
  }

  const { maxHours: yAxisMaxHours, ticksHours: yAxisTicksHours } =
    computeMonthlyYAxisScale(peakHours);

  return {
    year: ym.year,
    month: ym.month,
    monthLabel: formatMonthYearLabel(ym),
    daysInMonth,
    days,
    calendarSlots,
    totalMinutes: Math.round(totalMinutes * 10) / 10,
    activeDays,
    peakHours,
    yAxisMaxHours,
    yAxisTicksHours,
    xAxisTickDays: getMonthlyXAxisTickDays(daysInMonth),
  };
}
