import { Capacitor } from '@capacitor/core';
import type { McqSessionMode, StudyPresetId, SubjectId } from '../types/lockin';

export const ACTIVE_STUDY_TIMER_STORAGE_KEY = 'lockin27_active_study_timer_v1';
export const ACTIVE_MCQ_TIMER_STORAGE_KEY = 'lockin27_active_mcq_timer_v1';
export const WALL_CLOCK_UI_PULSE_MS = 250;
/** Safeguard cap (24h) against extreme bogus device clock jumps */
export const MAX_WALL_CLOCK_MS = 24 * 60 * 60 * 1000;

export interface WallClockState {
  /** Epoch ms when the timer was most recently started/resumed, or null when paused/stopped */
  startedAt: number | null;
  /** Elapsed milliseconds accumulated prior to the current active run */
  accumulatedMs: number;
  /** Target duration in ms (null for count-up stopwatch / open-ended Practice Mode) */
  targetDurationMs: number | null;
  isRunning: boolean;
}

export interface StudyPresetTiming {
  workSeconds: number | null;
  breakSeconds: number;
}

export interface ActiveStudyTimerSnapshot {
  version: 1;
  mode: 'study';
  subject: SubjectId;
  unitId: string | null;
  preset: StudyPresetId;
  intention: string;
  phase: 'work' | 'break';
  /** Wall-clock epoch ms when the current running phase began/resumed, or null when paused */
  startedAt: number | null;
  /** Elapsed ms accumulated in the current phase prior to `startedAt` */
  accumulatedMs: number;
  /** Total work ms accumulated across completed/paused work segments prior to the current work run */
  accumulatedWorkMs: number;
  /** Target duration ms for the current phase (null for stopwatch) */
  targetDurationMs: number | null;
  isRunning: boolean;
  /** ISO string of when the overall study session first started */
  sessionStartedAtIso: string;
  /** True once a single-phase countdown reached 00:00 so completion triggers once, never repeatedly */
  completedOnce: boolean;
  paperId: null;
  updatedAt: number;
}

export interface ActiveMcqTimerSnapshot {
  version: 1;
  mode: 'mcq-exam' | 'mcq-practice';
  sessionMode: McqSessionMode;
  subject: SubjectId;
  paperId: string;
  userId: string | null;
  startedAt: number | null;
  accumulatedMs: number;
  targetDurationMs: number | null;
  isRunning: boolean;
  overtimeDismissed: boolean;
  updatedAt: number;
}

export interface StudyClockEvaluation {
  snapshot: ActiveStudyTimerSnapshot;
  /** Live elapsed milliseconds in the current phase */
  phaseElapsedMs: number;
  /** Live total elapsed work milliseconds across the entire session */
  elapsedWorkMs: number;
  /** Live remaining milliseconds for countdown phases (null for stopwatch) */
  remainingMs: number | null;
  /** True ONLY on the transition where a single-phase countdown hits 00:00 for the first time */
  justCompleted: boolean;
  /** True if phase/running state mutated during advancement (e.g. work -> break or countdown completed) */
  stateChanged: boolean;
}

/**
 * Pure wall-clock elapsed ms calculation.
 * Clamps backward device clock adjustments cleanly so elapsed time never moves backward.
 */
export function getWallClockElapsedMs(
  timer: Pick<WallClockState, 'startedAt' | 'accumulatedMs' | 'isRunning'>,
  now: number = Date.now(),
): number {
  const base = Number.isFinite(timer.accumulatedMs) ? Math.max(0, timer.accumulatedMs) : 0;
  if (!timer.isRunning || timer.startedAt === null || !Number.isFinite(timer.startedAt)) {
    return Math.min(MAX_WALL_CLOCK_MS, base);
  }
  const delta = Math.max(0, now - timer.startedAt);
  return Math.min(MAX_WALL_CLOCK_MS, base + delta);
}

/**
 * Pure wall-clock remaining ms calculation for countdown timers.
 * Allows negative values cleanly (used by MCQ Exam Mode negative overtime).
 * Returns null for open-ended count-up timers (stopwatch / Practice Mode).
 */
export function getWallClockRemainingMs(
  timer: Pick<WallClockState, 'startedAt' | 'accumulatedMs' | 'targetDurationMs' | 'isRunning'>,
  now: number = Date.now(),
): number | null {
  if (timer.targetDurationMs === null || !Number.isFinite(timer.targetDurationMs)) {
    return null;
  }
  return timer.targetDurationMs - getWallClockElapsedMs(timer, now);
}

export function startOrResumeWallClock(
  timer: WallClockState,
  now: number = Date.now(),
): WallClockState {
  if (timer.isRunning && timer.startedAt !== null) {
    return timer;
  }
  return {
    ...timer,
    startedAt: now,
    isRunning: true,
  };
}

export function pauseWallClock(
  timer: WallClockState,
  now: number = Date.now(),
): WallClockState {
  if (!timer.isRunning && timer.startedAt === null) {
    return timer;
  }
  return {
    ...timer,
    accumulatedMs: getWallClockElapsedMs(timer, now),
    startedAt: null,
    isRunning: false,
  };
}

export function resetWallClock(targetDurationMs: number | null = null): WallClockState {
  return {
    startedAt: null,
    accumulatedMs: 0,
    targetDurationMs,
    isRunning: false,
  };
}

export function getStudyPhaseTargetMs(
  phase: 'work' | 'break',
  presetCfg: StudyPresetTiming,
): number | null {
  if (phase === 'break') {
    return presetCfg.breakSeconds > 0 ? presetCfg.breakSeconds * 1000 : null;
  }
  return presetCfg.workSeconds !== null ? presetCfg.workSeconds * 1000 : null;
}

/**
 * Evaluates and advances a Study / Focus Mode timer purely from wall-clock `Date.now()` timestamps.
 * - Stopwatch: counts up continuously without losing time in background.
 * - Pomodoro (25/5, 50/10): seamlessly transitions across work <-> break boundaries even if
 *   multiple minutes/phases elapsed while the screen was locked or app was backgrounded,
 *   crediting exact work milliseconds without inflating work time during breaks.
 * - Single-phase countdowns (2h MCQ, 3h Essay): caps work time at the target duration,
 *   stops running, and signals `justCompleted: true` ONCE (never repeatedly).
 */
export function evaluateStudyWallClock(
  snapshot: ActiveStudyTimerSnapshot,
  presetCfg: StudyPresetTiming,
  now: number = Date.now(),
): StudyClockEvaluation {
  const workDurationMs =
    presetCfg.workSeconds !== null ? Math.max(0, presetCfg.workSeconds * 1000) : null;
  const breakDurationMs = Math.max(0, presetCfg.breakSeconds * 1000);

  let phase = snapshot.phase;
  let startedAt = snapshot.startedAt;
  let accumulatedMs = Math.max(0, snapshot.accumulatedMs);
  let accumulatedWorkMs = Math.max(0, snapshot.accumulatedWorkMs);
  let isRunning = snapshot.isRunning;
  let completedOnce = snapshot.completedOnce;
  let justCompleted = false;
  let stateChanged = false;

  if (isRunning && startedAt !== null) {
    let remainingDeltaMs = Math.min(MAX_WALL_CLOCK_MS, Math.max(0, now - startedAt));
    // Guard iterations for Pomodoro cycles across long background sleeps
    let guard = 0;

    while (remainingDeltaMs > 0 && guard < 200) {
      guard += 1;
      const currentTargetMs = phase === 'break' ? breakDurationMs : workDurationMs;

      if (currentTargetMs === null || currentTargetMs <= 0) {
        // Stopwatch (no phase ceiling) — keep running with original startedAt
        break;
      }

      const msLeftInPhase = Math.max(0, currentTargetMs - accumulatedMs);

      if (remainingDeltaMs < msLeftInPhase) {
        // Still within the current phase
        break;
      }

      // Phase finished during elapsed wall-clock delta
      if (phase === 'work') {
        accumulatedWorkMs = Math.min(MAX_WALL_CLOCK_MS, accumulatedWorkMs + msLeftInPhase);
        remainingDeltaMs -= msLeftInPhase;

        if (breakDurationMs > 0) {
          // Pomodoro: automatically enter Break phase at the exact wall-clock boundary
          phase = 'break';
          accumulatedMs = 0;
          startedAt = now - remainingDeltaMs;
          stateChanged = true;
          continue;
        }

        // Single-phase countdown (2h MCQ / 3h Essay): complete cleanly ONCE
        accumulatedMs = currentTargetMs;
        startedAt = null;
        isRunning = false;
        if (!completedOnce) {
          completedOnce = true;
          justCompleted = true;
        }
        stateChanged = true;
        remainingDeltaMs = 0;
        break;
      } else {
        // Break phase finished -> automatically return to Work phase
        remainingDeltaMs -= msLeftInPhase;
        phase = 'work';
        accumulatedMs = 0;
        startedAt = now - remainingDeltaMs;
        stateChanged = true;
      }
    }
  }

  const targetDurationMs = getStudyPhaseTargetMs(phase, presetCfg);
  const liveRunDeltaMs = isRunning && startedAt !== null ? Math.max(0, now - startedAt) : 0;
  const phaseElapsedMs = Math.min(
    MAX_WALL_CLOCK_MS,
    accumulatedMs + liveRunDeltaMs,
  );
  const elapsedWorkMs = Math.min(
    MAX_WALL_CLOCK_MS,
    accumulatedWorkMs + (phase === 'work' ? liveRunDeltaMs : 0),
  );
  const remainingMs =
    targetDurationMs !== null ? Math.max(0, targetDurationMs - phaseElapsedMs) : null;

  const nextSnapshot: ActiveStudyTimerSnapshot = stateChanged
    ? {
        ...snapshot,
        phase,
        startedAt,
        accumulatedMs,
        accumulatedWorkMs,
        targetDurationMs,
        isRunning,
        completedOnce,
        updatedAt: now,
      }
    : snapshot;

  return {
    snapshot: nextSnapshot,
    phaseElapsedMs,
    elapsedWorkMs,
    remainingMs,
    justCompleted,
    stateChanged,
  };
}

export function toggleStudyWallClock(
  snapshot: ActiveStudyTimerSnapshot,
  presetCfg: StudyPresetTiming,
  now: number = Date.now(),
): ActiveStudyTimerSnapshot {
  const evaluated = evaluateStudyWallClock(snapshot, presetCfg, now);
  const current = evaluated.snapshot;

  if (current.isRunning) {
    // Pause: commit exact elapsed ms into accumulatedMs & accumulatedWorkMs
    const runDelta = current.startedAt !== null ? Math.max(0, now - current.startedAt) : 0;
    return {
      ...current,
      startedAt: null,
      accumulatedMs: Math.min(MAX_WALL_CLOCK_MS, current.accumulatedMs + runDelta),
      accumulatedWorkMs:
        current.phase === 'work'
          ? Math.min(MAX_WALL_CLOCK_MS, current.accumulatedWorkMs + runDelta)
          : current.accumulatedWorkMs,
      isRunning: false,
      updatedAt: now,
    };
  }

  // Resume / Start: if a single-phase countdown previously completed, start a fresh block cleanly
  const targetDurationMs = getStudyPhaseTargetMs(current.phase, presetCfg);
  const shouldRestartCompletedPhase =
    targetDurationMs !== null && current.accumulatedMs >= targetDurationMs;

  return {
    ...current,
    startedAt: now,
    accumulatedMs: shouldRestartCompletedPhase ? 0 : current.accumulatedMs,
    targetDurationMs,
    isRunning: true,
    completedOnce: shouldRestartCompletedPhase ? false : current.completedOnce,
    updatedAt: now,
  };
}

export function switchStudyPhaseWallClock(
  snapshot: ActiveStudyTimerSnapshot,
  presetCfg: StudyPresetTiming,
  now: number = Date.now(),
): ActiveStudyTimerSnapshot {
  const evaluated = evaluateStudyWallClock(snapshot, presetCfg, now);
  const current = evaluated.snapshot;
  const runDelta =
    current.isRunning && current.startedAt !== null ? Math.max(0, now - current.startedAt) : 0;
  const committedWorkMs =
    current.phase === 'work'
      ? Math.min(MAX_WALL_CLOCK_MS, current.accumulatedWorkMs + runDelta)
      : current.accumulatedWorkMs;

  let nextPhase: 'work' | 'break' = current.phase;
  if (current.phase === 'break') {
    nextPhase = 'work';
  } else if (presetCfg.breakSeconds > 0) {
    nextPhase = 'break';
  } else {
    return current;
  }

  return {
    ...current,
    phase: nextPhase,
    accumulatedMs: 0,
    accumulatedWorkMs: committedWorkMs,
    targetDurationMs: getStudyPhaseTargetMs(nextPhase, presetCfg),
    startedAt: current.isRunning ? now : null,
    completedOnce: false,
    updatedAt: now,
  };
}

export function changeStudyPresetWallClock(
  snapshot: ActiveStudyTimerSnapshot,
  nextPreset: StudyPresetId,
  nextPresetCfg: StudyPresetTiming,
  currentPresetCfg: StudyPresetTiming,
  now: number = Date.now(),
): ActiveStudyTimerSnapshot {
  const evaluated = evaluateStudyWallClock(snapshot, currentPresetCfg, now);
  const current = evaluated.snapshot;
  const runDelta =
    current.isRunning && current.startedAt !== null ? Math.max(0, now - current.startedAt) : 0;
  const committedWorkMs =
    current.phase === 'work'
      ? Math.min(MAX_WALL_CLOCK_MS, current.accumulatedWorkMs + runDelta)
      : current.accumulatedWorkMs;

  return {
    ...current,
    preset: nextPreset,
    phase: 'work',
    accumulatedMs: 0,
    accumulatedWorkMs: committedWorkMs,
    targetDurationMs: getStudyPhaseTargetMs('work', nextPresetCfg),
    startedAt: current.isRunning ? now : null,
    completedOnce: false,
    updatedAt: now,
  };
}

// ============================================================================
// localStorage Snapshot Safeguards (Survives Android WebView Background Kills)
// ============================================================================

const VALID_SUBJECTS: readonly SubjectId[] = ['biology', 'chemistry', 'physics'];
const VALID_PRESETS: readonly StudyPresetId[] = [
  'stopwatch',
  'pomo25',
  'pomo50',
  'mcq2h',
  'essay3h',
];

function isValidSubject(val: unknown): val is SubjectId {
  return typeof val === 'string' && (VALID_SUBJECTS as readonly string[]).includes(val);
}

function isValidPreset(val: unknown): val is StudyPresetId {
  return typeof val === 'string' && (VALID_PRESETS as readonly string[]).includes(val);
}

export function sanitizeActiveStudyTimerSnapshot(
  raw: unknown,
  now: number = Date.now(),
): ActiveStudyTimerSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.mode !== 'study' || !isValidSubject(rec.subject) || !isValidPreset(rec.preset)) {
    return null;
  }

  const updatedAt = Number(rec.updatedAt);
  // Drop snapshots older than 24h so abandoned sessions never hijack the app days later
  if (!Number.isFinite(updatedAt) || Math.abs(now - updatedAt) > MAX_WALL_CLOCK_MS) {
    return null;
  }

  const isRunning = rec.isRunning === true;
  const rawStartedAt = rec.startedAt === null ? null : Number(rec.startedAt);
  const startedAt =
    isRunning && rawStartedAt !== null && Number.isFinite(rawStartedAt) && rawStartedAt > 0
      ? rawStartedAt
      : null;

  const accumulatedMs = Number.isFinite(Number(rec.accumulatedMs))
    ? Math.max(0, Math.min(MAX_WALL_CLOCK_MS, Number(rec.accumulatedMs)))
    : 0;
  const accumulatedWorkMs = Number.isFinite(Number(rec.accumulatedWorkMs))
    ? Math.max(0, Math.min(MAX_WALL_CLOCK_MS, Number(rec.accumulatedWorkMs)))
    : 0;

  const rawTarget = rec.targetDurationMs === null ? null : Number(rec.targetDurationMs);
  const targetDurationMs =
    rawTarget !== null && Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : null;

  // Must actually have active or recorded progress to restore
  if (!isRunning && accumulatedMs <= 0 && accumulatedWorkMs <= 0) {
    return null;
  }

  const phase: 'work' | 'break' = rec.phase === 'break' ? 'break' : 'work';
  const sessionStartedAtIso =
    typeof rec.sessionStartedAtIso === 'string' && !Number.isNaN(Date.parse(rec.sessionStartedAtIso))
      ? rec.sessionStartedAtIso
      : new Date(startedAt ?? updatedAt).toISOString();

  return {
    version: 1,
    mode: 'study',
    subject: rec.subject,
    unitId: typeof rec.unitId === 'string' && rec.unitId.trim() ? rec.unitId : null,
    preset: rec.preset,
    intention: typeof rec.intention === 'string' ? rec.intention : '',
    phase,
    startedAt,
    accumulatedMs,
    accumulatedWorkMs,
    targetDurationMs,
    isRunning: isRunning && startedAt !== null,
    sessionStartedAtIso,
    completedOnce: rec.completedOnce === true,
    paperId: null,
    updatedAt,
  };
}

export function saveActiveStudyTimerSnapshot(
  snapshot: ActiveStudyTimerSnapshot,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.setItem(ACTIVE_STUDY_TIMER_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadActiveStudyTimerSnapshot(
  storage?: Pick<Storage, 'getItem'> | null,
  now: number = Date.now(),
): ActiveStudyTimerSnapshot | null {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return null;
    const raw = store.getItem(ACTIVE_STUDY_TIMER_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeActiveStudyTimerSnapshot(JSON.parse(raw), now);
  } catch {
    return null;
  }
}

export function clearActiveStudyTimerSnapshot(
  storage?: Pick<Storage, 'removeItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.removeItem(ACTIVE_STUDY_TIMER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface StudyResumeTarget {
  subject: SubjectId;
  unitId: string | null;
}

/**
 * Returns true strictly when a persisted study snapshot represents an active
 * (running or paused, not completed/empty) session eligible for auto-resume.
 */
export function isResumableStudyTimerSnapshot(
  snapshot: ActiveStudyTimerSnapshot | null,
): snapshot is ActiveStudyTimerSnapshot {
  if (!snapshot) return false;
  if (snapshot.completedOnce) return false;
  return (
    snapshot.isRunning ||
    snapshot.accumulatedMs > 0 ||
    snapshot.accumulatedWorkMs > 0
  );
}

/**
 * Pure startup auto-resume decision helper.
 * Ensures auto-resume triggers at most once per app launch, only after auth
 * resolves to an authenticated non-demo session, and never after a manual exit.
 */
export function resolveStartupStudyResumeTarget(input: {
  authLoading: boolean;
  isAuthenticated: boolean;
  isDemoMode: boolean;
  hasAutoResumed: boolean;
  userManuallyLeftStudy: boolean;
  snapshot: ActiveStudyTimerSnapshot | null;
}): StudyResumeTarget | null {
  if (
    input.authLoading ||
    !input.isAuthenticated ||
    input.isDemoMode ||
    input.hasAutoResumed ||
    input.userManuallyLeftStudy
  ) {
    return null;
  }
  if (!isResumableStudyTimerSnapshot(input.snapshot)) {
    return null;
  }
  return {
    subject: input.snapshot.subject,
    unitId: input.snapshot.unitId,
  };
}

export function saveActiveMcqTimerSnapshot(
  snapshot: ActiveMcqTimerSnapshot,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.setItem(ACTIVE_MCQ_TIMER_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage errors
  }
}

export function loadActiveMcqTimerSnapshot(
  paperId: string,
  userId: string | null | undefined,
  storage?: Pick<Storage, 'getItem'> | null,
  now: number = Date.now(),
): ActiveMcqTimerSnapshot | null {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store || !paperId.trim()) return null;
    const raw = store.getItem(ACTIVE_MCQ_TIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.paperId !== paperId.trim()) return null;
    const normalizedUser = userId ?? null;
    const storedUser = typeof parsed.userId === 'string' ? parsed.userId : null;
    if (storedUser !== normalizedUser) return null;
    if (!isValidSubject(parsed.subject)) return null;
    const updatedAt = Number(parsed.updatedAt);
    if (!Number.isFinite(updatedAt) || Math.abs(now - updatedAt) > MAX_WALL_CLOCK_MS) {
      return null;
    }
    const sessionMode: McqSessionMode =
      parsed.sessionMode === 'practice' ? 'practice' : 'exam';
    const isRunning = parsed.isRunning === true;
    const rawStartedAt = parsed.startedAt === null ? null : Number(parsed.startedAt);
    const startedAt =
      isRunning && rawStartedAt !== null && Number.isFinite(rawStartedAt) && rawStartedAt > 0
        ? rawStartedAt
        : null;
    const accumulatedMs = Number.isFinite(Number(parsed.accumulatedMs))
      ? Math.max(0, Math.min(MAX_WALL_CLOCK_MS, Number(parsed.accumulatedMs)))
      : 0;
    const rawTarget = parsed.targetDurationMs === null ? null : Number(parsed.targetDurationMs);
    const targetDurationMs =
      rawTarget !== null && Number.isFinite(rawTarget) && rawTarget > 0 ? rawTarget : null;

    return {
      version: 1,
      mode: sessionMode === 'practice' ? 'mcq-practice' : 'mcq-exam',
      sessionMode,
      subject: parsed.subject,
      paperId: paperId.trim(),
      userId: normalizedUser,
      startedAt,
      accumulatedMs,
      targetDurationMs,
      isRunning: isRunning && startedAt !== null,
      overtimeDismissed: parsed.overtimeDismissed === true,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function clearActiveMcqTimerSnapshot(
  storage?: Pick<Storage, 'removeItem'> | null,
): void {
  try {
    const store =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    if (!store) return;
    store.removeItem(ACTIVE_MCQ_TIMER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

// ============================================================================
// Instant Resync on App Resume (Visibility, Focus, PageShow, Capacitor App)
// ============================================================================

interface CapacitorListenerHandle {
  remove: () => void | Promise<void>;
}

interface CapacitorAppStatePluginLike {
  addListener?: (
    eventName: 'appStateChange',
    listenerFunc: (state: { isActive: boolean }) => void,
  ) => CapacitorListenerHandle | Promise<CapacitorListenerHandle>;
}

interface CapacitorResumeWindowLike {
  addEventListener: Window['addEventListener'];
  removeEventListener: Window['removeEventListener'];
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      App?: CapacitorAppStatePluginLike;
    };
  };
}

/**
 * Fires `onResume()` immediately whenever the app returns to foreground across:
 * - `document.visibilitychange` (`document.visibilityState === 'visible'`)
 * - `window` `focus` and `pageshow`
 * - Capacitor native `App.addListener('appStateChange', ({ isActive }) => ...)` when available
 *
 * Cleans up all web and native listeners reliably on unmount.
 */
export function subscribeToAppResume(
  onResume: () => void,
  hostWindow: CapacitorResumeWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as CapacitorResumeWindowLike)
    : undefined,
  hostDocument: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | undefined =
    typeof document !== 'undefined' ? document : undefined,
): () => void {
  const handleVisibility = () => {
    if (!hostDocument || hostDocument.visibilityState === 'visible') {
      onResume();
    }
  };
  const handleFocus = () => onResume();
  const handlePageShow = () => onResume();

  hostDocument?.addEventListener('visibilitychange', handleVisibility);
  hostWindow?.addEventListener('focus', handleFocus);
  hostWindow?.addEventListener('pageshow', handlePageShow);

  let disposed = false;
  let capacitorHandle: CapacitorListenerHandle | null = null;

  const cap = hostWindow?.Capacitor;
  const isNative =
    typeof cap?.isNativePlatform === 'function'
      ? cap.isNativePlatform()
      : (() => {
          try {
            return Capacitor.isNativePlatform();
          } catch {
            return false;
          }
        })();

  const appPlugin = cap?.Plugins?.App;
  if (isNative && typeof appPlugin?.addListener === 'function') {
    try {
      const maybePromise = appPlugin.addListener('appStateChange', (state) => {
        if (state?.isActive) {
          onResume();
        }
      });
      if (
        maybePromise &&
        typeof (maybePromise as Promise<CapacitorListenerHandle>).then === 'function'
      ) {
        void (maybePromise as Promise<CapacitorListenerHandle>).then((handle) => {
          if (disposed) {
            void handle?.remove?.();
          } else {
            capacitorHandle = handle;
          }
        });
      } else {
        capacitorHandle = maybePromise as CapacitorListenerHandle;
      }
    } catch {
      // Gracefully ignore when Capacitor App plugin is absent
    }
  }

  return () => {
    disposed = true;
    hostDocument?.removeEventListener('visibilitychange', handleVisibility);
    hostWindow?.removeEventListener('focus', handleFocus);
    hostWindow?.removeEventListener('pageshow', handlePageShow);
    if (capacitorHandle) {
      try {
        void capacitorHandle.remove();
      } catch {
        // Ignore cleanup errors
      }
      capacitorHandle = null;
    }
  };
}
