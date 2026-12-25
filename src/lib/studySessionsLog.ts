import type { StudySession, StudySessionSource, SubjectId } from '../types/lockin';
import { getColomboDateKey, shiftDateKey } from './time';

export type SessionFilterSubject = 'all' | SubjectId;

export interface ManualStudySessionInput {
  subject: SubjectId;
  dateKey: string;
  hours: number | string;
  minutes: number | string;
  note?: string;
}

export type ManualStudySessionResult =
  | { ok: true; session: StudySession }
  | { ok: false; error: string };

export interface StudySessionDayGroup {
  dateKey: string;
  label: string;
  totalMinutes: number;
  sessions: StudySession[];
}

const VALID_SUBJECTS = new Set<SubjectId>(['biology', 'chemistry', 'physics']);
const VALID_SOURCES = new Set<StudySessionSource>(['study', 'mcq', 'manual']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_MANUAL_MINUTES = 24 * 60;
const MIN_ALLOWED_YEAR = 2020;

export function sanitizeStudySessionSource(raw: unknown): StudySessionSource | undefined {
  if (typeof raw === 'string' && VALID_SOURCES.has(raw as StudySessionSource)) {
    return raw as StudySessionSource;
  }
  return undefined;
}

/**
 * Resolves the display source for any study_sessions row, gracefully falling back
 * to 'study' for legacy rows without a stored source column (and inferring 'mcq'
 * for legacy MCQ-mode rows).
 */
export function resolveStudySessionSource(
  session: Pick<StudySession, 'source' | 'id' | 'preset'>,
): StudySessionSource {
  const explicit = sanitizeStudySessionSource(session.source);
  if (explicit) return explicit;
  if (session.id.startsWith('ses-mcq-')) return 'mcq';
  if (session.id.startsWith('ses-manual-')) return 'manual';
  return 'study';
}

export function getStudySessionSourceLabel(source: StudySessionSource): string {
  switch (source) {
    case 'mcq':
      return 'MCQ Mode';
    case 'manual':
      return 'Manual';
    case 'study':
    default:
      return 'Study Mode';
  }
}

/**
 * Validates that a YYYY-MM-DD string represents an actual Gregorian calendar date.
 */
export function isValidCalendarDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < MIN_ALLOWED_YEAR || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Formats a Colombo YYYY-MM-DD date key cleanly for UI headings with ZERO timezone labels.
 */
export function formatSessionDayHeading(dateKey: string, now: Date = new Date()): string {
  const todayKey = getColomboDateKey(now);
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftDateKey(todayKey, -1)) return 'Yesterday';
  return formatSessionCompactDate(dateKey);
}

/**
 * Formats a YYYY-MM-DD date key like "23 Dec 2026" with zero timezone labels.
 */
export function formatSessionCompactDate(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const monthName = MONTHS[m - 1];
  if (!monthName || Number.isNaN(y) || Number.isNaN(d)) return dateKey;
  return `${d} ${monthName} ${y}`;
}

function parseNonNegativeWholeNumber(raw: number | string): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0 || !Number.isInteger(raw)) return null;
    return raw;
  }
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Builds Colombo-aligned UTC ISO timestamps for a manual session so that
 * `getColomboDateKey(new Date(endedAt)) === dateKey` always holds regardless of
 * the browser's local timezone.
 */
export function buildColomboAnchoredTimestamps(
  dateKey: string,
  durationSeconds: number,
  now: Date = new Date(),
): { startedAt: string; endedAt: string } {
  const todayKey = getColomboDateKey(now);
  let endedMs: number;

  if (dateKey === todayKey) {
    endedMs = now.getTime();
  } else {
    // Anchor past-day manual logs to 18:00:00+05:30 (12:30:00 UTC) of that Colombo day.
    const anchor = new Date(`${dateKey}T18:00:00+05:30`);
    endedMs = Number.isNaN(anchor.getTime()) ? now.getTime() : anchor.getTime();
  }

  // Keep startedAt within the same Colombo day when possible, or strictly before endedAt
  const dayStartMs = new Date(`${dateKey}T00:00:00+05:30`).getTime();
  const rawStartMs = endedMs - durationSeconds * 1000;
  const startedMs =
    Number.isFinite(dayStartMs) && rawStartMs < dayStartMs && dateKey !== todayKey
      ? dayStartMs
      : rawStartMs;

  return {
    startedAt: new Date(startedMs).toISOString(),
    endedAt: new Date(endedMs).toISOString(),
  };
}

/**
 * Validates and constructs a manual StudySession entry.
 * Enforces:
 * - Valid subject ('biology' | 'chemistry' | 'physics')
 * - Valid YYYY-MM-DD date key not in the future (Asia/Colombo today)
 * - Hours & minutes are non-negative integers with total > 0 and <= 24h
 * - Optional short note trimmed & capped at 160 characters
 */
export function validateAndBuildManualSession(
  input: ManualStudySessionInput,
  now: Date = new Date(),
): ManualStudySessionResult {
  if (!VALID_SUBJECTS.has(input.subject)) {
    return { ok: false, error: 'Choose Biology, Chemistry, or Physics.' };
  }

  const cleanDate = input.dateKey.trim();
  if (!isValidCalendarDateKey(cleanDate)) {
    return { ok: false, error: 'Enter a valid date.' };
  }

  const todayKey = getColomboDateKey(now);
  if (cleanDate > todayKey) {
    return { ok: false, error: 'Future dates cannot be logged.' };
  }

  const hours = parseNonNegativeWholeNumber(input.hours);
  const minutes = parseNonNegativeWholeNumber(input.minutes);
  if (hours === null || minutes === null) {
    return { ok: false, error: 'Hours and minutes must be whole numbers.' };
  }

  const totalMinutes = hours * 60 + minutes;
  if (totalMinutes <= 0) {
    return { ok: false, error: 'Duration must be greater than 0 minutes.' };
  }
  if (totalMinutes > MAX_MANUAL_MINUTES) {
    return { ok: false, error: 'A single session cannot exceed 24 hours.' };
  }

  const durationSeconds = totalMinutes * 60;
  const { startedAt, endedAt } = buildColomboAnchoredTimestamps(cleanDate, durationSeconds, now);
  const cleanNote = typeof input.note === 'string' ? input.note.trim().slice(0, 160) : '';

  const session: StudySession = {
    id: `ses-manual-${now.getTime()}-${Math.random().toString(36).slice(2, 6)}`,
    subject: input.subject,
    unitId: null,
    preset: 'stopwatch',
    intention: cleanNote,
    durationSeconds,
    startedAt,
    endedAt,
    dateKey: cleanDate,
    source: 'manual',
  };

  return { ok: true, session };
}

/**
 * Resolves the canonical Asia/Colombo YYYY-MM-DD key for a session.
 */
export function getSessionColomboDateKey(session: Pick<StudySession, 'dateKey' | 'endedAt'>): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(session.dateKey)) {
    return session.dateKey;
  }
  const parsed = new Date(session.endedAt);
  if (!Number.isNaN(parsed.getTime())) {
    return getColomboDateKey(parsed);
  }
  return getColomboDateKey();
}

/**
 * Filters sessions by subject and groups them newest-first by Asia/Colombo day.
 */
export function groupSessionsByColomboDay(
  sessions: readonly StudySession[],
  filterSubject: SessionFilterSubject = 'all',
  now: Date = new Date(),
): StudySessionDayGroup[] {
  const filtered =
    filterSubject === 'all'
      ? [...sessions]
      : sessions.filter((s) => s.subject === filterSubject);

  filtered.sort((a, b) => {
    const dayCmp = getSessionColomboDateKey(b).localeCompare(getSessionColomboDateKey(a));
    if (dayCmp !== 0) return dayCmp;
    const endCmp = (b.endedAt ?? '').localeCompare(a.endedAt ?? '');
    if (endCmp !== 0) return endCmp;
    return b.id.localeCompare(a.id);
  });

  const groupMap = new Map<string, StudySession[]>();
  const orderedDays: string[] = [];

  for (const session of filtered) {
    const key = getSessionColomboDateKey(session);
    let list = groupMap.get(key);
    if (!list) {
      list = [];
      groupMap.set(key, list);
      orderedDays.push(key);
    }
    list.push(session);
  }

  return orderedDays.map((dateKey) => {
    const daySessions = groupMap.get(dateKey)!;
    const totalMinutes = daySessions.reduce(
      (sum, s) => sum + Math.max(0, s.durationSeconds) / 60,
      0,
    );
    return {
      dateKey,
      label: formatSessionDayHeading(dateKey, now),
      totalMinutes,
      sessions: daySessions,
    };
  });
}
