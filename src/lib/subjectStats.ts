import { ERROR_TAGS, getLatestAttemptMap } from './mcq';
import { getColomboDateKey, shiftDateKey } from './time';
import type {
  ErrorTag,
  McqAttempt,
  MistakeEntry,
  PastPaperLog,
  StudySession,
  SubjectId,
  SyllabusUnit,
} from '../types/lockin';

export interface UnitStudyBar {
  unitId: string;
  order: number;
  labelEn: string;
  labelSi: string;
  minutes: number;
}

export interface WeekStudyBar {
  weekStart: string;
  label: string;
  minutes: number;
}

export interface HeatmapCell {
  dateKey: string;
  minutes: number;
  level: 0 | 1 | 2 | 3;
}

export interface PaperTrendPoint {
  id: string;
  label: string;
  dateKey: string;
  year: number;
  paperType: 'Paper I' | 'Paper II';
  percent: number;
  score: number;
  maxScore: number;
}

export interface ErrorBreakdownRow {
  tag: ErrorTag;
  count: number;
}

export function buildStudyTimeByUnit(
  sessions: readonly StudySession[],
  subject: SubjectId,
  units: readonly SyllabusUnit[],
): UnitStudyBar[] {
  const byUnit = new Map<string, number>();
  let unassignedMinutes = 0;

  for (const s of sessions) {
    if (s.subject !== subject) continue;
    const mins = s.durationSeconds / 60;
    if (s.unitId) {
      byUnit.set(s.unitId, (byUnit.get(s.unitId) ?? 0) + mins);
    } else {
      unassignedMinutes += mins;
    }
  }

  const rows: UnitStudyBar[] = units.map((u) => ({
    unitId: u.id,
    order: u.order,
    labelEn: u.title_en,
    labelSi: u.title_si,
    minutes: Math.round(byUnit.get(u.id) ?? 0),
  }));

  if (unassignedMinutes > 0) {
    rows.push({
      unitId: 'general',
      order: 99,
      labelEn: 'General / Mixed',
      labelSi: 'පොදු / මිශ්‍ර',
      minutes: Math.round(unassignedMinutes),
    });
  }

  return rows;
}

export function buildStudyTimeByWeek(
  sessions: readonly StudySession[],
  subject: SubjectId,
  weeksCount = 6,
  todayKey = getColomboDateKey(),
): WeekStudyBar[] {
  const subjectSessions = sessions.filter((s) => s.subject === subject);
  const buckets: WeekStudyBar[] = [];

  for (let w = weeksCount - 1; w >= 0; w -= 1) {
    const endKey = shiftDateKey(todayKey, -w * 7);
    const startKey = shiftDateKey(endKey, -6);
    let minutes = 0;
    for (const s of subjectSessions) {
      if (s.dateKey >= startKey && s.dateKey <= endKey) {
        minutes += s.durationSeconds / 60;
      }
    }
    const label = w === 0 ? 'This Wk' : `W-${w}`;
    buckets.push({
      weekStart: startKey,
      label,
      minutes: Math.round(minutes),
    });
  }

  return buckets;
}

export function buildSubjectHeatmap(
  sessions: readonly StudySession[],
  subject: SubjectId,
  days = 35,
  todayKey = getColomboDateKey(),
): HeatmapCell[] {
  const map = new Map<string, number>();
  for (const s of sessions) {
    if (s.subject !== subject) continue;
    map.set(s.dateKey, (map.get(s.dateKey) ?? 0) + s.durationSeconds / 60);
  }

  return Array.from({ length: days }, (_, idx) => {
    const dateKey = shiftDateKey(todayKey, -(days - 1 - idx));
    const minutes = Math.round(map.get(dateKey) ?? 0);
    const level: 0 | 1 | 2 | 3 =
      minutes === 0 ? 0 : minutes < 30 ? 1 : minutes < 90 ? 2 : 3;
    return { dateKey, minutes, level };
  });
}

export interface AllSubjectsHeatmapCell {
  dateKey: string;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface AllSubjectsHeatmapSummary {
  cells: AllSubjectsHeatmapCell[];
  activeDays: number;
  currentStreak: number;
  totalMinutes: number;
}

/**
 * Builds an all-subjects GitHub-style monochrome consistency heatmap (default 84 days = 12 weeks)
 * in Asia/Colombo (+05:30) date boundaries.
 */
export function buildAllSubjectsHeatmap(
  sessions: readonly StudySession[],
  days = 84,
  todayKey = getColomboDateKey(),
): AllSubjectsHeatmapSummary {
  const byDay = new Map<string, number>();
  for (const s of sessions) {
    if (!s.dateKey || s.durationSeconds <= 0) continue;
    byDay.set(s.dateKey, (byDay.get(s.dateKey) ?? 0) + s.durationSeconds / 60);
  }

  let activeDays = 0;
  let totalMinutes = 0;
  const cells: AllSubjectsHeatmapCell[] = Array.from({ length: days }, (_, idx) => {
    const dateKey = shiftDateKey(todayKey, -(days - 1 - idx));
    const minutes = Math.round(byDay.get(dateKey) ?? 0);
    if (minutes > 0) {
      activeDays += 1;
      totalMinutes += minutes;
    }
    const level: 0 | 1 | 2 | 3 | 4 =
      minutes === 0
        ? 0
        : minutes < 30
          ? 1
          : minutes < 90
            ? 2
            : minutes < 180
              ? 3
              : 4;
    return { dateKey, minutes, level };
  });

  // Compute current consecutive active-day streak ending today (or yesterday if today is not yet logged)
  let currentStreak = 0;
  const startIdx = cells.length - 1;
  if (startIdx >= 0) {
    let cursor = cells[startIdx].minutes > 0 ? startIdx : startIdx - 1;
    while (cursor >= 0 && cells[cursor].minutes > 0) {
      currentStreak += 1;
      cursor -= 1;
    }
  }

  return { cells, activeDays, currentStreak, totalMinutes };
}

export function buildPaperTrendSeries(
  logs: readonly PastPaperLog[],
  subject: SubjectId,
): { paper1: PaperTrendPoint[]; paper2: PaperTrendPoint[]; allChrono: PaperTrendPoint[] } {
  const subjectLogs = logs
    .filter((l) => l.subject === subject && l.maxScore > 0)
    .slice()
    .sort(
      (a, b) =>
        (a.dateKey ?? '').localeCompare(b.dateKey ?? '') ||
        (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
    );

  const allChrono: PaperTrendPoint[] = subjectLogs.map((l) => ({
    id: l.id,
    label: l.paperLabel?.trim() || `${l.year}`,
    dateKey: l.dateKey || (l.createdAt ? l.createdAt.slice(0, 10) : getColomboDateKey()),
    year: l.year,
    paperType: l.paperType === 'Paper I (MCQ)' ? 'Paper I' : 'Paper II',
    percent: Math.round((l.score / l.maxScore) * 100),
    score: l.score,
    maxScore: l.maxScore,
  }));

  return {
    paper1: allChrono.filter((p) => p.paperType === 'Paper I'),
    paper2: allChrono.filter((p) => p.paperType === 'Paper II'),
    allChrono,
  };
}

/**
 * Counts error types across both mistakes bank entries and latest MCQ attempts
 * without double-counting MCQ questions that auto-created a linked MistakeEntry.
 */
export function buildErrorTypeBreakdown(
  attempts: readonly McqAttempt[],
  mistakes: readonly MistakeEntry[],
  subject: SubjectId,
): ErrorBreakdownRow[] {
  const counts = new Map<ErrorTag, number>(ERROR_TAGS.map((t) => [t, 0]));
  const countedQuestionIds = new Set<string>();

  for (const m of mistakes) {
    if (m.subject !== subject || !m.errorTag) continue;
    counts.set(m.errorTag, (counts.get(m.errorTag) ?? 0) + 1);
    if (m.sourceQuestionId) {
      countedQuestionIds.add(m.sourceQuestionId);
    }
  }

  const latest = getLatestAttemptMap(attempts);
  for (const att of latest.values()) {
    if (att.subject !== subject || !att.errorTag) continue;
    if (countedQuestionIds.has(att.questionId)) continue;
    counts.set(att.errorTag, (counts.get(att.errorTag) ?? 0) + 1);
  }

  return ERROR_TAGS.map((tag) => ({
    tag,
    count: counts.get(tag) ?? 0,
  }));
}
