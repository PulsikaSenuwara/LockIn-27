import { DEFAULT_EXAM_DATE, getColomboDateKey, getDaysUntilExam } from './time';
import type { SubjectId } from '../types/lockin';

export interface WidgetSubjectBreakdown {
  code: 'BIO' | 'CHEM' | 'PHYS';
  minutes: number;
  formatted: string;
  color: '#FFFFFF' | '#A1A1AA' | '#52525B';
}

export interface WidgetSummaryResponse {
  daysLeft: number;
  todayTotalFormatted: string;
  todayTotalMinutes: number;
  subjects: [WidgetSubjectBreakdown, WidgetSubjectBreakdown, WidgetSubjectBreakdown];
  nextTodo: string;
  updatedAt: string;
}

export interface RawSessionForWidget {
  subject: SubjectId | string;
  duration_seconds: number;
  date_key?: string | null;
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

/**
 * Pure aggregator for /api/widget-summary.
 * Always computes today's boundaries in Asia/Colombo (+05:30) with zero geolocation.
 */
export function buildWidgetSummaryPayload(input: {
  examDate?: string | null;
  sessions: readonly RawSessionForWidget[];
  todos: readonly RawTodoForWidget[];
  now?: Date;
}): WidgetSummaryResponse {
  const now = input.now ?? new Date();
  const todayColombo = getColomboDateKey(now);
  const examDate =
    typeof input.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.examDate)
      ? input.examDate
      : DEFAULT_EXAM_DATE;

  const secondsBySubject: Record<SubjectId, number> = {
    biology: 0,
    chemistry: 0,
    physics: 0,
  };

  for (const s of input.sessions) {
    if (s.date_key && s.date_key !== todayColombo) continue;
    const secs = Math.max(0, Number(s.duration_seconds) || 0);
    if (s.subject === 'biology' || s.subject === 'chemistry' || s.subject === 'physics') {
      secondsBySubject[s.subject] += secs;
    }
  }

  const bioMinutes = Math.round(secondsBySubject.biology / 60);
  const chemMinutes = Math.round(secondsBySubject.chemistry / 60);
  const physMinutes = Math.round(secondsBySubject.physics / 60);
  const todayTotalMinutes = bioMinutes + chemMinutes + physMinutes;

  const nextTodoItem = input.todos.find((t) => !t.completed && t.text.trim().length > 0);
  const nextTodo = nextTodoItem ? nextTodoItem.text.trim().slice(0, 120) : 'All clear for today';

  return {
    daysLeft: getDaysUntilExam(examDate, now),
    todayTotalFormatted: formatWidgetHoursMinutes(todayTotalMinutes),
    todayTotalMinutes,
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
