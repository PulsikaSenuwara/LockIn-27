import type { McqOptionNumber, McqSessionMode } from '../types/lockin';
import { sanitizeAnswersMap } from './paperPacks';

export const MCQ_DRAFT_STORAGE_PREFIX = 'lockin27_mcq_draft';
export const MCQ_TIMER_SAVE_INTERVAL_SECONDS = 5;
const MAX_ELAPSED_SECONDS = 24 * 60 * 60;

export interface McqPaperDraft {
  version: 1;
  paperId: string;
  sessionMode?: McqSessionMode;
  overtimeDismissed?: boolean;
  answers: Record<string, McqOptionNumber>;
  flaggedNumbers: number[];
  currentIndex: number;
  elapsedSeconds: number;
  /** Optional wall-clock timer metadata preserved across background kills */
  timerStartedAt?: number | null;
  accumulatedMs?: number;
  targetDurationMs?: number | null;
  timerRunning?: boolean;
  startedAt: string;
  updatedAt: string;
}

export function buildMcqDraftStorageKey(
  userId: string | null | undefined,
  paperId: string,
): string {
  const userScope = typeof userId === 'string' && userId.trim() ? userId.trim() : 'local';
  const cleanPaperId = paperId.trim();
  return `${MCQ_DRAFT_STORAGE_PREFIX}:${userScope}:${cleanPaperId}`;
}

export function hasMcqDraftProgress(draft: {
  answers: Record<string, McqOptionNumber>;
  flaggedNumbers: readonly number[];
  currentIndex: number;
  elapsedSeconds: number;
}): boolean {
  return (
    Object.keys(draft.answers).length > 0 ||
    draft.flaggedNumbers.length > 0 ||
    draft.currentIndex > 0 ||
    draft.elapsedSeconds > 0
  );
}

export function shouldThrottleSaveTimerTick(
  elapsedSeconds: number,
  lastSavedElapsedSeconds: number,
  intervalSeconds: number = MCQ_TIMER_SAVE_INTERVAL_SECONDS,
): boolean {
  if (elapsedSeconds <= 0) return false;
  const safeInterval = Math.max(1, Math.floor(intervalSeconds));
  return Math.abs(elapsedSeconds - lastSavedElapsedSeconds) >= safeInterval;
}

export function sanitizeMcqPaperDraft(
  raw: unknown,
  expectedPaperId: string,
  totalQuestions: number,
): McqPaperDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const paperId = typeof rec.paperId === 'string' ? rec.paperId.trim() : '';
  if (!paperId || paperId !== expectedPaperId.trim()) return null;

  const maxQ = Math.max(1, Math.floor(totalQuestions));
  const answers = sanitizeAnswersMap(rec.answers, maxQ) ?? {};

  const flaggedSet = new Set<number>();
  if (Array.isArray(rec.flaggedNumbers)) {
    for (const item of rec.flaggedNumbers) {
      const n = Number(item);
      if (Number.isInteger(n) && n >= 1 && n <= maxQ) {
        flaggedSet.add(n);
      }
    }
  }
  const flaggedNumbers = Array.from(flaggedSet).sort((a, b) => a - b);

  const rawIndex = Number(rec.currentIndex);
  const currentIndex = Number.isInteger(rawIndex)
    ? Math.max(0, Math.min(maxQ - 1, rawIndex))
    : 0;

  const rawElapsed = Number(rec.elapsedSeconds);
  const elapsedSeconds = Number.isFinite(rawElapsed)
    ? Math.max(0, Math.min(MAX_ELAPSED_SECONDS, Math.floor(rawElapsed)))
    : 0;

  const nowIso = new Date().toISOString();
  const startedAt =
    typeof rec.startedAt === 'string' && !Number.isNaN(Date.parse(rec.startedAt))
      ? rec.startedAt
      : nowIso;
  const updatedAt =
    typeof rec.updatedAt === 'string' && !Number.isNaN(Date.parse(rec.updatedAt))
      ? rec.updatedAt
      : nowIso;

  const sessionMode: McqSessionMode | undefined =
    rec.sessionMode === 'practice' || rec.sessionMode === 'exam' ? rec.sessionMode : undefined;
  const overtimeDismissed = rec.overtimeDismissed === true ? true : undefined;

  const rawAccumulatedMs = Number(rec.accumulatedMs);
  const accumulatedMs =
    rec.accumulatedMs !== undefined && Number.isFinite(rawAccumulatedMs)
      ? Math.max(0, Math.min(MAX_ELAPSED_SECONDS * 1000, Math.floor(rawAccumulatedMs)))
      : undefined;
  const rawTimerStartedAt = rec.timerStartedAt === null ? null : Number(rec.timerStartedAt);
  const timerStartedAt =
    rec.timerStartedAt === null
      ? null
      : rec.timerStartedAt !== undefined &&
          rawTimerStartedAt !== null &&
          Number.isFinite(rawTimerStartedAt) &&
          rawTimerStartedAt > 0
        ? rawTimerStartedAt
        : undefined;
  const rawTargetDurationMs =
    rec.targetDurationMs === null ? null : Number(rec.targetDurationMs);
  const targetDurationMs =
    rec.targetDurationMs === null
      ? null
      : rec.targetDurationMs !== undefined &&
          rawTargetDurationMs !== null &&
          Number.isFinite(rawTargetDurationMs) &&
          rawTargetDurationMs > 0
        ? rawTargetDurationMs
        : undefined;
  const timerRunning = typeof rec.timerRunning === 'boolean' ? rec.timerRunning : undefined;

  const draft: McqPaperDraft = {
    version: 1,
    paperId,
    ...(sessionMode ? { sessionMode } : {}),
    ...(overtimeDismissed ? { overtimeDismissed: true } : {}),
    answers,
    flaggedNumbers,
    currentIndex,
    elapsedSeconds,
    ...(accumulatedMs !== undefined ? { accumulatedMs } : {}),
    ...(timerStartedAt !== undefined ? { timerStartedAt } : {}),
    ...(targetDurationMs !== undefined ? { targetDurationMs } : {}),
    ...(timerRunning !== undefined ? { timerRunning } : {}),
    startedAt,
    updatedAt,
  };

  return hasMcqDraftProgress(draft) ? draft : null;
}

export function loadMcqPaperDraft(
  userId: string | null | undefined,
  paperId: string,
  totalQuestions: number,
  storage?: Pick<Storage, 'getItem'> | null,
): McqPaperDraft | null {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store || !paperId.trim()) return null;
    const raw = store.getItem(buildMcqDraftStorageKey(userId, paperId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return sanitizeMcqPaperDraft(parsed, paperId, totalQuestions);
  } catch {
    return null;
  }
}

export function saveMcqPaperDraft(
  userId: string | null | undefined,
  draft: McqPaperDraft,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store || !draft.paperId.trim()) return;
    const key = buildMcqDraftStorageKey(userId, draft.paperId);
    store.setItem(key, JSON.stringify(draft));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
}

export function clearMcqPaperDraft(
  userId: string | null | undefined,
  paperId: string,
  storage?: Pick<Storage, 'removeItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store || !paperId.trim()) return;
    store.removeItem(buildMcqDraftStorageKey(userId, paperId));
  } catch {
    // Ignore storage removal errors
  }
}
