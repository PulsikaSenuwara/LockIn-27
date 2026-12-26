import type { StudySession, SubjectId } from '../types/lockin';

export const COLOMBO_TZ = 'Asia/Colombo';
export const PERMANENT_EXAM_DATE = '2027-08-03';
export const PERMANENT_EXAM_DATE_LABEL = 'August 3, 2027';
export const DEFAULT_EXAM_DATE = PERMANENT_EXAM_DATE;

const COLOMBO_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Returns YYYY-MM-DD in hardcoded Asia/Colombo (+05:30), without relying on
 * browser geolocation or system timezone drift.
 */
export function getColomboDateKey(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + COLOMBO_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getColomboDisplayStamp(now: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: COLOMBO_TZ,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return formatter.format(now);
  } catch {
    return getColomboDateKey(now);
  }
}

export function formatShortDateLabel(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d) + deltaDays * DAY_MS;
  const shifted = new Date(utc);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(
    shifted.getUTCDate(),
  ).padStart(2, '0')}`;
}

/**
 * Days remaining from today (Asia/Colombo) until the target YYYY-MM-DD exam date.
 * Clamped at 0 for past dates.
 */
export function getDaysUntilExam(examDateKey: string, now: Date = new Date()): number {
  const todayKey = getColomboDateKey(now);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [ey, em, ed] = examDateKey.split('-').map(Number);
  if ([ey, em, ed].some(Number.isNaN)) return 0;
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const examUtc = Date.UTC(ey, em - 1, ed);
  const diff = Math.round((examUtc - todayUtc) / DAY_MS);
  return Math.max(0, diff);
}

export interface DailyWorkedBucket {
  dateKey: string;
  label: string;
  totalMinutes: number;
  bySubject: Record<SubjectId, number>;
}

/**
 * Aggregates study sessions into consecutive daily buckets ending today (Asia/Colombo).
 */
export function buildDailyWorkedSeries(
  sessions: readonly StudySession[],
  windowDays: 7 | 14 | 30,
  now: Date = new Date(),
): DailyWorkedBucket[] {
  const todayKey = getColomboDateKey(now);
  const map = new Map<string, DailyWorkedBucket>();
  const orderedKeys: string[] = [];

  for (let i = windowDays - 1; i >= 0; i -= 1) {
    const key = shiftDateKey(todayKey, -i);
    orderedKeys.push(key);
    map.set(key, {
      dateKey: key,
      label: formatShortDateLabel(key),
      totalMinutes: 0,
      bySubject: { biology: 0, chemistry: 0, physics: 0 },
    });
  }

  for (const session of sessions) {
    const bucket = map.get(session.dateKey);
    if (!bucket) continue;
    const mins = Math.max(0, session.durationSeconds) / 60;
    bucket.totalMinutes += mins;
    bucket.bySubject[session.subject] += mins;
  }

  return orderedKeys.map((key) => {
    const b = map.get(key)!;
    return {
      ...b,
      totalMinutes: Math.round(b.totalMinutes * 10) / 10,
      bySubject: {
        biology: Math.round(b.bySubject.biology * 10) / 10,
        chemistry: Math.round(b.bySubject.chemistry * 10) / 10,
        physics: Math.round(b.bySubject.physics * 10) / 10,
      },
    };
  });
}

export function formatMinutesHuman(totalMinutes: number): string {
  const rounded = Math.round(Math.max(0, totalMinutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatHoursDecimal(totalMinutes: number): string {
  const hrs = Math.max(0, totalMinutes) / 60;
  return hrs < 10 ? hrs.toFixed(1) : Math.round(hrs).toString();
}

export function formatTimerClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Formats an Exam Mode countdown clock in `HH:MM:SS` (e.g. `02:00:00`, `00:59:59`, `00:00:00`)
 * and negative overtime as `-HH:MM:SS` (e.g. `-00:00:01`, `-00:05:12`).
 */
export function formatExamCountdownClock(remainingSeconds: number): string {
  const truncated = Math.trunc(remainingSeconds);
  const isNegative = truncated < 0;
  const abs = Math.abs(truncated);
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const formatted = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return isNegative ? `-${formatted}` : formatted;
}
