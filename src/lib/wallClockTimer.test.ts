import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_MCQ_TIMER_STORAGE_KEY,
  ACTIVE_STUDY_TIMER_STORAGE_KEY,
  changeStudyPresetWallClock,
  clearActiveMcqTimerSnapshot,
  clearActiveStudyTimerSnapshot,
  evaluateStudyWallClock,
  getWallClockElapsedMs,
  getWallClockRemainingMs,
  isResumableStudyTimerSnapshot,
  loadActiveMcqTimerSnapshot,
  loadActiveStudyTimerSnapshot,
  pauseWallClock,
  resetWallClock,
  resolveStartupStudyResumeTarget,
  saveActiveMcqTimerSnapshot,
  saveActiveStudyTimerSnapshot,
  startOrResumeWallClock,
  subscribeToAppResume,
  switchStudyPhaseWallClock,
  toggleStudyWallClock,
  type ActiveStudyTimerSnapshot,
  type WallClockState,
} from './wallClockTimer';
import { loadMcqPaperDraft, saveMcqPaperDraft } from './mcqDraft';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('wall-clock timer computes exact elapsed and negative overtime remaining ms across pause/resume and background gaps', () => {
  const t0 = 1_750_000_000_000;
  const twoHoursMs = 2 * 60 * 60 * 1000;

  let timer: WallClockState = startOrResumeWallClock(resetWallClock(twoHoursMs), t0);
  // App backgrounded for 45 minutes — zero interval ticks needed
  const t1 = t0 + 45 * 60 * 1000;
  assert.equal(getWallClockElapsedMs(timer, t1), 45 * 60 * 1000);
  assert.equal(getWallClockRemainingMs(timer, t1), 75 * 60 * 1000);

  // User pauses for 10 minutes
  timer = pauseWallClock(timer, t1);
  assert.equal(timer.isRunning, false);
  assert.equal(timer.startedAt, null);
  assert.equal(timer.accumulatedMs, 45 * 60 * 1000);

  const t2 = t1 + 10 * 60 * 1000;
  assert.equal(getWallClockElapsedMs(timer, t2), 45 * 60 * 1000);

  // Resume and leave backgrounded for 80 minutes (crosses 2h into -5:00 overtime)
  timer = startOrResumeWallClock(timer, t2);
  const t3 = t2 + 80 * 60 * 1000;
  assert.equal(getWallClockElapsedMs(timer, t3), 125 * 60 * 1000);
  assert.equal(getWallClockRemainingMs(timer, t3), -5 * 60 * 1000);

  // Backward device clock adjustment never makes elapsed go backward
  assert.equal(getWallClockElapsedMs(timer, t2 - 5000), 45 * 60 * 1000);
});

test('Study Mode Pomodoro wall-clock advances cleanly across work -> break -> work boundaries during background sleep', () => {
  const t0 = 1_750_000_000_000;
  const pomo50 = { workSeconds: 50 * 60, breakSeconds: 10 * 60 };
  const initial: ActiveStudyTimerSnapshot = {
    version: 1,
    mode: 'study',
    subject: 'physics',
    unitId: 'phy-u1',
    preset: 'pomo50',
    intention: 'Rotational motion',
    phase: 'work',
    startedAt: t0,
    accumulatedMs: 0,
    accumulatedWorkMs: 0,
    targetDurationMs: 50 * 60 * 1000,
    isRunning: true,
    sessionStartedAtIso: new Date(t0).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: t0,
  };

  // User switches away for 52 minutes: 50m work finished + 2m into 10m break
  const at52m = evaluateStudyWallClock(initial, pomo50, t0 + 52 * 60 * 1000);
  assert.equal(at52m.stateChanged, true);
  assert.equal(at52m.snapshot.phase, 'break');
  assert.equal(at52m.snapshot.isRunning, true);
  assert.equal(at52m.elapsedWorkMs, 50 * 60 * 1000);
  assert.equal(at52m.phaseElapsedMs, 2 * 60 * 1000);
  assert.equal(at52m.remainingMs, 8 * 60 * 1000);

  // Another 13 minutes pass (65m total): break finished + 5m into second work block (55m total work)
  const at65m = evaluateStudyWallClock(at52m.snapshot, pomo50, t0 + 65 * 60 * 1000);
  assert.equal(at65m.snapshot.phase, 'work');
  assert.equal(at65m.elapsedWorkMs, 55 * 60 * 1000);
  assert.equal(at65m.phaseElapsedMs, 5 * 60 * 1000);
  assert.equal(at65m.remainingMs, 45 * 60 * 1000);
});

test('Study Mode single-phase countdown completes cleanly ONCE if expired in background without over-crediting work time', () => {
  const t0 = 1_750_000_000_000;
  const mcq2h = { workSeconds: 120 * 60, breakSeconds: 0 };
  const initial: ActiveStudyTimerSnapshot = {
    version: 1,
    mode: 'study',
    subject: 'chemistry',
    unitId: null,
    preset: 'mcq2h',
    intention: '2023 Paper I',
    phase: 'work',
    startedAt: t0,
    accumulatedMs: 0,
    accumulatedWorkMs: 0,
    targetDurationMs: 120 * 60 * 1000,
    isRunning: true,
    sessionStartedAtIso: new Date(t0).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: t0,
  };

  // App backgrounded for 3 hours on a 2-hour countdown
  const firstResume = evaluateStudyWallClock(initial, mcq2h, t0 + 180 * 60 * 1000);
  assert.equal(firstResume.justCompleted, true);
  assert.equal(firstResume.stateChanged, true);
  assert.equal(firstResume.snapshot.isRunning, false);
  assert.equal(firstResume.snapshot.startedAt, null);
  assert.equal(firstResume.snapshot.completedOnce, true);
  assert.equal(firstResume.elapsedWorkMs, 120 * 60 * 1000);
  assert.equal(firstResume.remainingMs, 0);

  // Subsequent resume evaluations NEVER re-trigger completion
  const secondResume = evaluateStudyWallClock(firstResume.snapshot, mcq2h, t0 + 185 * 60 * 1000);
  assert.equal(secondResume.justCompleted, false);
  assert.equal(secondResume.stateChanged, false);
  assert.equal(secondResume.elapsedWorkMs, 120 * 60 * 1000);

  // Toggling Play after completion starts a fresh 2h block while preserving logged work ms
  const restarted = toggleStudyWallClock(firstResume.snapshot, mcq2h, t0 + 186 * 60 * 1000);
  assert.equal(restarted.isRunning, true);
  assert.equal(restarted.accumulatedMs, 0);
  assert.equal(restarted.accumulatedWorkMs, 120 * 60 * 1000);
  assert.equal(restarted.completedOnce, false);
});

test('Study Mode toggle, skip break, and preset switch preserve exact committed work ms', () => {
  const t0 = 1_750_000_000_000;
  const pomo25 = { workSeconds: 25 * 60, breakSeconds: 5 * 60 };
  const stopwatch = { workSeconds: null, breakSeconds: 0 };

  let snap: ActiveStudyTimerSnapshot = {
    version: 1,
    mode: 'study',
    subject: 'biology',
    unitId: null,
    preset: 'pomo25',
    intention: '',
    phase: 'work',
    startedAt: null,
    accumulatedMs: 0,
    accumulatedWorkMs: 0,
    targetDurationMs: 25 * 60 * 1000,
    isRunning: false,
    sessionStartedAtIso: new Date(t0).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: t0,
  };

  snap = toggleStudyWallClock(snap, pomo25, t0);
  // 10m work -> take break
  snap = switchStudyPhaseWallClock(snap, pomo25, t0 + 10 * 60 * 1000);
  assert.equal(snap.phase, 'break');
  assert.equal(snap.accumulatedWorkMs, 10 * 60 * 1000);
  assert.equal(snap.accumulatedMs, 0);
  assert.equal(snap.isRunning, true);

  // 3m break -> switch to stopwatch (break time must NOT be added to work time)
  snap = changeStudyPresetWallClock(snap, 'stopwatch', stopwatch, pomo25, t0 + 13 * 60 * 1000);
  assert.equal(snap.preset, 'stopwatch');
  assert.equal(snap.phase, 'work');
  assert.equal(snap.targetDurationMs, null);
  assert.equal(snap.accumulatedWorkMs, 10 * 60 * 1000);
  assert.equal(snap.startedAt, t0 + 13 * 60 * 1000);

  // 7m more stopwatch work -> total 17m work
  const evalEnd = evaluateStudyWallClock(snap, stopwatch, t0 + 20 * 60 * 1000);
  assert.equal(evalEnd.elapsedWorkMs, 17 * 60 * 1000);
  assert.equal(evalEnd.remainingMs, null);
});

test('localStorage active timer snapshots survive reload, reject stale (>24h) snapshots, and clear cleanly', () => {
  const storage = createMemoryStorage();
  const t0 = 1_750_000_000_000;

  const studySnap: ActiveStudyTimerSnapshot = {
    version: 1,
    mode: 'study',
    subject: 'physics',
    unitId: 'phy-u2',
    preset: 'pomo50',
    intention: 'Waves',
    phase: 'work',
    startedAt: t0,
    accumulatedMs: 30_000,
    accumulatedWorkMs: 30_000,
    targetDurationMs: 50 * 60 * 1000,
    isRunning: true,
    sessionStartedAtIso: new Date(t0).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: t0,
  };

  saveActiveStudyTimerSnapshot(studySnap, storage);
  assert.ok(storage.getItem(ACTIVE_STUDY_TIMER_STORAGE_KEY));

  // Restoring 12 minutes later yields exact wall-clock elapsed time (12m 30s)
  const loadedStudy = loadActiveStudyTimerSnapshot(storage, t0 + 12 * 60 * 1000);
  assert.ok(loadedStudy);
  assert.equal(loadedStudy.subject, 'physics');
  const afterKill = evaluateStudyWallClock(
    loadedStudy,
    { workSeconds: 50 * 60, breakSeconds: 10 * 60 },
    t0 + 12 * 60 * 1000,
  );
  assert.equal(afterKill.elapsedWorkMs, 12 * 60 * 1000 + 30_000);

  // Stale snapshot (>24h old) is dropped automatically
  assert.equal(loadActiveStudyTimerSnapshot(storage, t0 + 25 * 60 * 60 * 1000), null);

  clearActiveStudyTimerSnapshot(storage);
  assert.equal(loadActiveStudyTimerSnapshot(storage, t0 + 1000), null);

  // MCQ active snapshot + draft wall-clock metadata round-trip
  saveActiveMcqTimerSnapshot(
    {
      version: 1,
      mode: 'mcq-exam',
      sessionMode: 'exam',
      subject: 'biology',
      paperId: 'bio-2023',
      userId: 'user-1',
      startedAt: t0,
      accumulatedMs: 120_000,
      targetDurationMs: 7_200_000,
      isRunning: true,
      overtimeDismissed: false,
      updatedAt: t0,
    },
    storage,
  );
  assert.ok(storage.getItem(ACTIVE_MCQ_TIMER_STORAGE_KEY));

  const loadedMcq = loadActiveMcqTimerSnapshot('bio-2023', 'user-1', storage, t0 + 10 * 60 * 1000);
  assert.ok(loadedMcq);
  assert.equal(getWallClockElapsedMs(loadedMcq, t0 + 10 * 60 * 1000), 12 * 60 * 1000);
  assert.equal(loadActiveMcqTimerSnapshot('bio-2023', 'other-user', storage, t0 + 1000), null);

  clearActiveMcqTimerSnapshot(storage);
  assert.equal(loadActiveMcqTimerSnapshot('bio-2023', 'user-1', storage, t0 + 1000), null);

  // McqPaperDraft preserves optional wall-clock fields safely
  saveMcqPaperDraft(
    'user-1',
    {
      version: 1,
      paperId: 'bio-2023',
      sessionMode: 'practice',
      answers: { '1': 3 },
      flaggedNumbers: [],
      currentIndex: 1,
      elapsedSeconds: 45,
      timerStartedAt: t0,
      accumulatedMs: 45_000,
      targetDurationMs: null,
      timerRunning: true,
      startedAt: new Date(t0).toISOString(),
      updatedAt: new Date(t0).toISOString(),
    },
    storage,
  );
  const loadedDraft = loadMcqPaperDraft('user-1', 'bio-2023', 50, storage);
  assert.ok(loadedDraft);
  assert.equal(loadedDraft.timerStartedAt, t0);
  assert.equal(loadedDraft.accumulatedMs, 45_000);
  assert.equal(loadedDraft.targetDurationMs, null);
  assert.equal(loadedDraft.timerRunning, true);
});

test('subscribeToAppResume resyncs immediately on visibilitychange(visible), focus, pageshow, and Capacitor appStateChange, and cleans up all listeners', async () => {
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  let visibilityState: DocumentVisibilityState = 'visible';
  let capCallback: ((state: { isActive: boolean }) => void) | null = null;
  let capRemoved = false;

  const mockDoc = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(event: string, fn: () => void) {
      if (!docListeners.has(event)) docListeners.set(event, new Set());
      docListeners.get(event)!.add(fn);
    },
    removeEventListener(event: string, fn: () => void) {
      docListeners.get(event)?.delete(fn);
    },
  };

  const mockWin = {
    addEventListener(event: string, fn: () => void) {
      if (!winListeners.has(event)) winListeners.set(event, new Set());
      winListeners.get(event)!.add(fn);
    },
    removeEventListener(event: string, fn: () => void) {
      winListeners.get(event)?.delete(fn);
    },
    Capacitor: {
      isNativePlatform: () => true,
      Plugins: {
        App: {
          addListener: async (
            _name: 'appStateChange',
            cb: (state: { isActive: boolean }) => void,
          ) => {
            capCallback = cb;
            return {
              remove: () => {
                capRemoved = true;
                capCallback = null;
              },
            };
          },
        },
      },
    },
  };

  let resumeCount = 0;
  const cleanup = subscribeToAppResume(
    () => {
      resumeCount += 1;
    },
    mockWin as unknown as Parameters<typeof subscribeToAppResume>[1],
    mockDoc as unknown as Parameters<typeof subscribeToAppResume>[2],
  );

  // Flush microtask so async Capacitor handle resolves
  await Promise.resolve();

  // Hidden visibilitychange must NOT trigger resume
  visibilityState = 'hidden';
  docListeners.get('visibilitychange')?.forEach((fn) => fn());
  assert.equal(resumeCount, 0);

  // Visible visibilitychange triggers resume
  visibilityState = 'visible';
  docListeners.get('visibilitychange')?.forEach((fn) => fn());
  assert.equal(resumeCount, 1);

  // focus & pageshow trigger resume
  winListeners.get('focus')?.forEach((fn) => fn());
  winListeners.get('pageshow')?.forEach((fn) => fn());
  assert.equal(resumeCount, 3);

  // Capacitor appStateChange({ isActive: false }) ignored; isActive: true triggers resume
  assert.ok(capCallback);
  (capCallback as (state: { isActive: boolean }) => void)({ isActive: false });
  assert.equal(resumeCount, 3);
  (capCallback as (state: { isActive: boolean }) => void)({ isActive: true });
  assert.equal(resumeCount, 4);

  // Cleanup removes all listeners including Capacitor handle
  cleanup();
  assert.equal(capRemoved, true);
  assert.equal(docListeners.get('visibilitychange')?.size ?? 0, 0);
  assert.equal(winListeners.get('focus')?.size ?? 0, 0);
  assert.equal(winListeners.get('pageshow')?.size ?? 0, 0);
});

test('startup Study Mode auto-resume restores valid running or paused sessions once after auth, and ignores completed, corrupted, Login, Demo, or manual exits', () => {
  const storage = createMemoryStorage();
  const t0 = 1_750_000_000_000;

  const runningSnap: ActiveStudyTimerSnapshot = {
    version: 1,
    mode: 'study',
    subject: 'chemistry',
    unitId: 'chem-u3',
    preset: 'pomo50',
    intention: 'Organic',
    phase: 'work',
    startedAt: t0,
    accumulatedMs: 0,
    accumulatedWorkMs: 0,
    targetDurationMs: 50 * 60 * 1000,
    isRunning: true,
    sessionStartedAtIso: new Date(t0).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: t0,
  };

  const pausedSnap: ActiveStudyTimerSnapshot = {
    ...runningSnap,
    isRunning: false,
    startedAt: null,
    accumulatedMs: 12 * 60 * 1000,
    accumulatedWorkMs: 12 * 60 * 1000,
  };

  const completedSnap: ActiveStudyTimerSnapshot = {
    ...pausedSnap,
    completedOnce: true,
  };

  assert.equal(isResumableStudyTimerSnapshot(runningSnap), true);
  assert.equal(isResumableStudyTimerSnapshot(pausedSnap), true);
  assert.equal(isResumableStudyTimerSnapshot(completedSnap), false);
  assert.equal(isResumableStudyTimerSnapshot(null), false);

  // Corrupted JSON in storage is safely ignored
  storage.setItem(ACTIVE_STUDY_TIMER_STORAGE_KEY, '{not-valid-json');
  assert.equal(loadActiveStudyTimerSnapshot(storage, t0), null);

  // Waits until auth finishes loading, skips Login and Demo Mode
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: true,
      isAuthenticated: false,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: runningSnap,
    }),
    null,
  );
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: false,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: runningSnap,
    }),
    null,
  );
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: true,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: runningSnap,
    }),
    null,
  );

  // Resumes valid running or paused session when authenticated non-demo on first launch
  assert.deepEqual(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: runningSnap,
    }),
    { subject: 'chemistry', unitId: 'chem-u3' },
  );
  assert.deepEqual(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: pausedSnap,
    }),
    { subject: 'chemistry', unitId: 'chem-u3' },
  );

  // Never re-triggers after once-per-launch ref guard or manual exit to Dashboard
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: false,
      hasAutoResumed: true,
      userManuallyLeftStudy: false,
      snapshot: runningSnap,
    }),
    null,
  );
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: true,
      snapshot: runningSnap,
    }),
    null,
  );
  assert.equal(
    resolveStartupStudyResumeTarget({
      authLoading: false,
      isAuthenticated: true,
      isDemoMode: false,
      hasAutoResumed: false,
      userManuallyLeftStudy: false,
      snapshot: completedSnap,
    }),
    null,
  );
});
