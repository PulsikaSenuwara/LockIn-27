import { normalizeUnitStatus } from '../data/syllabus';
import type { SyllabusUnit, UnitProgressRecord, UnitStatus } from '../types/lockin';

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Sanitizes an untrusted subtopic_progress JSON map into a clean Record<string, boolean>
 * containing only `true` entries for safe, allowed subtopic IDs.
 */
export function sanitizeSubtopicProgress(
  raw: unknown,
  allowedIds?: ReadonlySet<string>,
): Record<string, boolean> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || UNSAFE_KEYS.has(key)) continue;
    if (allowedIds && !allowedIds.has(key)) continue;
    if (val === true) {
      out[key] = true;
    }
  }
  return out;
}

export interface UnitSubtopicStats {
  coveredCount: number;
  totalCount: number;
  progressMap: Record<string, boolean>;
}

/**
 * Computes effective subtopic completion for a SyllabusUnit.
 * Gracefully migrates legacy rows marked `Covered` before subtopics existed by
 * treating all subtopics as covered when `subtopicProgress` is undefined.
 */
export function getUnitSubtopicStats(
  unit: SyllabusUnit,
  record: UnitProgressRecord | undefined,
): UnitSubtopicStats {
  const totalCount = unit.subtopics.length;
  if (totalCount === 0) {
    return { coveredCount: 0, totalCount: 0, progressMap: {} };
  }

  const allowedIds = new Set(unit.subtopics.map((s) => s.id));
  const status = normalizeUnitStatus(record?.status ?? unit.defaultStatus);

  let progressMap: Record<string, boolean>;
  if (record?.subtopicProgress !== undefined) {
    progressMap = sanitizeSubtopicProgress(record.subtopicProgress, allowedIds);
  } else if (status === 'Covered') {
    progressMap = {};
    for (const s of unit.subtopics) {
      progressMap[s.id] = true;
    }
  } else {
    progressMap = {};
  }

  let coveredCount = 0;
  for (const s of unit.subtopics) {
    if (progressMap[s.id]) coveredCount += 1;
  }

  return { coveredCount, totalCount, progressMap };
}

/**
 * Toggles a single subtopic inside a unit and auto-syncs the parent unit status:
 * - All subtopics checked -> 'Covered'
 * - Some (not all) checked -> 'Revising'
 * - None checked -> 'Not Started'
 */
export function computeSubtopicTogglePatch(
  unit: SyllabusUnit,
  currentRecord: UnitProgressRecord | undefined,
  subtopicId: string,
): { status: UnitStatus; subtopicProgress: Record<string, boolean> } {
  const { progressMap, totalCount } = getUnitSubtopicStats(unit, currentRecord);
  const allowedIds = new Set(unit.subtopics.map((s) => s.id));

  if (totalCount === 0 || !allowedIds.has(subtopicId)) {
    return {
      status: normalizeUnitStatus(currentRecord?.status ?? unit.defaultStatus),
      subtopicProgress: progressMap,
    };
  }

  const nextMap: Record<string, boolean> = { ...progressMap };
  if (nextMap[subtopicId]) {
    delete nextMap[subtopicId];
  } else {
    nextMap[subtopicId] = true;
  }

  let coveredCount = 0;
  for (const s of unit.subtopics) {
    if (nextMap[s.id]) coveredCount += 1;
  }

  let nextStatus: UnitStatus;
  if (coveredCount === totalCount) {
    nextStatus = 'Covered';
  } else if (coveredCount > 0) {
    nextStatus = 'Revising';
  } else {
    nextStatus = 'Not Started';
  }

  return { status: nextStatus, subtopicProgress: nextMap };
}

/**
 * Applies a manual unit-level status change (e.g. clicking the status cycle pill):
 * - Setting a unit directly to 'Covered' checks all of its subtopics.
 * - Setting a unit directly to 'Not Started' unchecks all of its subtopics.
 * - Setting to 'Revising' keeps any partial subtopic checks intact.
 */
export function computeManualUnitStatusPatch(
  unit: SyllabusUnit,
  currentRecord: UnitProgressRecord | undefined,
  nextStatus: UnitStatus,
): { status: UnitStatus; subtopicProgress: Record<string, boolean> } {
  const normalized = normalizeUnitStatus(nextStatus);
  if (unit.subtopics.length === 0) {
    return { status: normalized, subtopicProgress: {} };
  }

  if (normalized === 'Covered') {
    const allChecked: Record<string, boolean> = {};
    for (const s of unit.subtopics) {
      allChecked[s.id] = true;
    }
    return { status: 'Covered', subtopicProgress: allChecked };
  }

  if (normalized === 'Not Started') {
    return { status: 'Not Started', subtopicProgress: {} };
  }

  // 'Revising'
  const { progressMap, coveredCount, totalCount } = getUnitSubtopicStats(unit, currentRecord);
  if (coveredCount === totalCount) {
    return { status: 'Revising', subtopicProgress: {} };
  }
  return { status: 'Revising', subtopicProgress: progressMap };
}

export interface SubjectCoverageSummary {
  coveredUnits: number;
  revisingUnits: number;
  totalUnits: number;
  coveredSubtopics: number;
  totalSubtopics: number;
  /** Smooth 0..100 overall coverage percentage reflecting both unit statuses and subtopic progress */
  percent: number;
}

/**
 * Computes smooth subject coverage across all units:
 * - Each unit with subtopics contributes `coveredSubtopics / totalSubtopics` (0..1).
 * - Units without subtopics (e.g., Biology Unit 01) contribute 1 when Covered, 0.5 when Revising, 0 when Not Started.
 */
export function computeSubjectCoverage(
  units: readonly SyllabusUnit[],
  unitStatuses: Record<string, UnitProgressRecord>,
): SubjectCoverageSummary {
  let coveredUnits = 0;
  let revisingUnits = 0;
  let coveredSubtopics = 0;
  let totalSubtopics = 0;
  let weightedUnitSum = 0;

  for (const unit of units) {
    const record = unitStatuses[unit.id];
    const status = normalizeUnitStatus(record?.status ?? unit.defaultStatus);
    if (status === 'Covered') coveredUnits += 1;
    else if (status === 'Revising') revisingUnits += 1;

    if (unit.subtopics.length > 0) {
      const stats = getUnitSubtopicStats(unit, record);
      coveredSubtopics += stats.coveredCount;
      totalSubtopics += stats.totalCount;
      weightedUnitSum += stats.coveredCount / stats.totalCount;
    } else {
      weightedUnitSum += status === 'Covered' ? 1 : status === 'Revising' ? 0.5 : 0;
    }
  }

  const totalUnits = units.length;
  const percent = totalUnits > 0 ? Math.round((weightedUnitSum / totalUnits) * 100) : 0;

  return {
    coveredUnits,
    revisingUnits,
    totalUnits,
    coveredSubtopics,
    totalSubtopics,
    percent,
  };
}
