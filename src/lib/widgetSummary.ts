import { SYLLABUS_UNITS } from '../data/syllabus';
import { computeSubjectCoverage } from './syllabusProgress';
import { DEFAULT_EXAM_DATE, getColomboDateKey, getDaysUntilExam } from './time';
import type {
  LockInStoreState,
  SubjectId,
  UnitProgressRecord,
} from '../types/lockin';

export interface WidgetSubjectBreakdown {
  code: 'BIO' | 'CHEM' | 'PHYS';
  minutes: number;
  formatted: string;
  color: '#FFFFFF' | '#A1A1AA' | '#52525B';
}

export interface WidgetSummaryResponse {
  daysLeft: number;
  todayDateKey: string;
  todayTotalFormatted: string;
  todayTotalMinutes: number;
  monthTotalFormatted: string;
  monthTotalMinutes: number;
  coveragePercent: number;
  coveredUnits: number;
  totalUnits: number;
  streakDays: number;
  subjects: [WidgetSubjectBreakdown, WidgetSubjectBreakdown, WidgetSubjectBreakdown];
  nextTodo: string;
  updatedAt: string;
}

export interface RawSessionForWidget {
  subject: SubjectId | string;
  duration_seconds: number;
  date_key?: string | null;
  ended_at?: string | null;
  started_at?: string | null;
}

export interface RawTodoForWidget {
  text: string;
  completed: boolean;
}

export function extractWidgetToken(params: {
  queryToken?: string | string[];
  authorizationHeader?: string;
}): string | null {
  const auth = params.authorizationHeader?.trim();
  if (auth && /^bearer\s+/i.test(auth)) {
    const token = auth.replace(/^bearer\s+/i, '').trim();
    if (token.length >= 16) return token;
  }

  const rawQuery = Array.isArray(params.queryToken) ? params.queryToken[0] : params.queryToken;
  const trimmed = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (trimmed.length >= 16) return trimmed;
  return null;
}

export function formatWidgetHoursMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h ${mins}m`;
}

function shiftDateKeyByDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcMs = Date.UTC(y, (m || 1) - 1, d || 1) + deltaDays * 86_400_000;
  const dt = new Date(utcMs);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Computes consecutive active study days in Asia/Colombo ending today
 * (or yesterday if the user has not logged a session yet today).
 */
export function computeStudyStreakDays(
  activeDateKeys: ReadonlySet<string>,
  todayColombo: string,
): number {
  if (activeDateKeys.size === 0) return 0;

  let cursor = activeDateKeys.has(todayColombo)
    ? todayColombo
    : shiftDateKeyByDays(todayColombo, -1);

  if (!activeDateKeys.has(cursor)) return 0;

  let streak = 0;
  while (activeDateKeys.has(cursor) && streak < 3650) {
    streak += 1;
    cursor = shiftDateKeyByDays(cursor, -1);
  }
  return streak;
}

function resolveSessionColomboDateKey(
  session: RawSessionForWidget,
  todayColombo: string,
): string {
  if (session.date_key && /^\d{4}-\d{2}-\d{2}$/.test(session.date_key)) {
    return session.date_key;
  }
  const iso = session.ended_at || session.started_at;
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return getColomboDateKey(parsed);
    }
  }
  return todayColombo;
}

/**
 * Pure aggregator for both direct Android widget pushes and /api/widget-summary.
 * Always computes day/month/streak boundaries silently in Asia/Colombo (+05:30)
 * with permanent exam target 2027-08-03 and zero visible timezone labels.
 */
export function buildWidgetSummaryPayload(input: {
  examDate?: string | null;
  sessions: readonly RawSessionForWidget[];
  todos: readonly RawTodoForWidget[];
  unitStatuses?: Record<string, UnitProgressRecord>;
  now?: Date;
}): WidgetSummaryResponse {
  const now = input.now ?? new Date();
  const todayColombo = getColomboDateKey(now);
  const monthPrefix = todayColombo.slice(0, 7);
  // Exam date is permanently locked to August 3, 2027.
  const examDate = DEFAULT_EXAM_DATE;

  const secondsBySubjectToday: Record<SubjectId, number> = {
    biology: 0,
    chemistry: 0,
    physics: 0,
  };
  let monthTotalSeconds = 0;
  const activeDateKeys = new Set<string>();

  for (const s of input.sessions) {
    const secs = Math.max(0, Number(s.duration_seconds) || 0);
    if (secs <= 0) continue;

    const dateKey = resolveSessionColomboDateKey(s, todayColombo);
    activeDateKeys.add(dateKey);

    if (dateKey.startsWith(monthPrefix)) {
      monthTotalSeconds += secs;
    }

    if (dateKey === todayColombo) {
      if (s.subject === 'biology' || s.subject === 'chemistry' || s.subject === 'physics') {
        secondsBySubjectToday[s.subject] += secs;
      }
    }
  }

  const bioMinutes = Math.round(secondsBySubjectToday.biology / 60);
  const chemMinutes = Math.round(secondsBySubjectToday.chemistry / 60);
  const physMinutes = Math.round(secondsBySubjectToday.physics / 60);
  const todayTotalMinutes = bioMinutes + chemMinutes + physMinutes;
  const monthTotalMinutes = Math.round(monthTotalSeconds / 60);
  const streakDays = computeStudyStreakDays(activeDateKeys, todayColombo);

  const coverage = computeSubjectCoverage(SYLLABUS_UNITS, input.unitStatuses ?? {});

  const nextTodoItem = input.todos.find((t) => !t.completed && t.text.trim().length > 0);
  const nextTodo = nextTodoItem ? nextTodoItem.text.trim().slice(0, 120) : 'All clear for today';

  return {
    daysLeft: getDaysUntilExam(examDate, now),
    todayDateKey: todayColombo,
    todayTotalFormatted: formatWidgetHoursMinutes(todayTotalMinutes),
    todayTotalMinutes,
    monthTotalFormatted: formatWidgetHoursMinutes(monthTotalMinutes),
    monthTotalMinutes,
    coveragePercent: coverage.percent,
    coveredUnits: coverage.coveredUnits,
    totalUnits: coverage.totalUnits,
    streakDays,
    subjects: [
      {
        code: 'BIO',
        minutes: bioMinutes,
        formatted: formatWidgetHoursMinutes(bioMinutes),
        color: '#FFFFFF',
      },
      {
        code: 'CHEM',
        minutes: chemMinutes,
        formatted: formatWidgetHoursMinutes(chemMinutes),
        color: '#A1A1AA',
      },
      {
        code: 'PHYS',
        minutes: physMinutes,
        formatted: formatWidgetHoursMinutes(physMinutes),
        color: '#52525B',
      },
    ],
    nextTodo,
    updatedAt: now.toISOString(),
  };
}

/**
 * Builds the live Android Home Screen Widget payload directly from in-memory app state
 * (including Study Mode, MCQ Mode, manual sessions, syllabus coverage, and to-dos).
 */
export function buildLiveWidgetPayloadFromStore(
  store: Pick<LockInStoreState, 'study_sessions' | 'todos' | 'unit_statuses'>,
  now: Date = new Date(),
): WidgetSummaryResponse {
  return buildWidgetSummaryPayload({
    examDate: DEFAULT_EXAM_DATE,
    sessions: store.study_sessions.map((s) => ({
      subject: s.subject,
      duration_seconds: s.durationSeconds,
      date_key: s.dateKey,
      ended_at: s.endedAt,
      started_at: s.startedAt,
    })),
    todos: store.todos.map((t) => ({
      text: t.text,
      completed: t.completed,
    })),
    unitStatuses: store.unit_statuses,
    now,
  });
}
