import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Coffee,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipForward,
  StickyNote,
  X,
} from 'lucide-react';
import { SlideToConfirm } from './SlideToConfirm';
import { MonochromeTabs } from './MonochromeTabs';
import { RollingNumber } from './RollingNumber';
import { StudyAudioPill } from './StudyAudioPill';
import {
  BACKDROP_VARIANTS,
  MODAL_VARIANTS,
  TRANSITION_PANEL,
} from '../lib/motion';
import { SUBJECT_MAP, getUnitCodeLabel, getUnitTitle, getUnitsBySubject } from '../data/syllabus';
import { ambientAudio } from '../lib/ambientAudio';
import {
  buildStudyNotificationPayload,
  reconcileStudySnapshotFromNativeAction,
  studyNotificationBridge,
  type StudyNotificationActionEvent,
} from '../lib/studyNotificationBridge';
import { formatTimerClock, getColomboDateKey } from '../lib/time';
import {
  changeStudyPresetWallClock,
  clearActiveStudyTimerSnapshot,
  evaluateStudyWallClock,
  getStudyPhaseTargetMs,
  loadActiveStudyTimerSnapshot,
  saveActiveStudyTimerSnapshot,
  subscribeToAppResume,
  switchStudyPhaseWallClock,
  toggleStudyWallClock,
  WALL_CLOCK_UI_PULSE_MS,
  type ActiveStudyTimerSnapshot,
} from '../lib/wallClockTimer';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  AmbientPresetId,
  AudioSourceMode,
  PinnedPlaylist,
  SpotifyTier,
  StudyPresetId,
  StudySession,
  SubjectId,
  TopicMedium,
} from '../types/lockin';

export interface StudyBackOverlayState {
  exitPromptOpen: boolean;
  quickLogOpen: boolean;
  audioPopoverOpen: boolean;
  elapsedWorkSeconds: number;
  timerActive?: boolean;
}

export type StudyBackCommand =
  | 'close-study-exit-prompt'
  | 'close-study-quick-log'
  | 'close-study-audio-popover'
  | 'prompt-study-exit'
  | 'exit-study-discard';

interface StudyModeProps {
  subject: SubjectId;
  initialUnitId: string | null;
  topicMedium: TopicMedium;
  audioSource: AudioSourceMode;
  onChangeAudioSource: (source: AudioSourceMode) => void;
  ambientPreset: AmbientPresetId;
  ambientVolume: number;
  onUpdateAmbient: (preset: AmbientPresetId, volume: number) => void;
  spotifyTier: SpotifyTier;
  spotifyAutoSync: boolean;
  spotifyMonochromeArt: boolean;
  pinnedPlaylists: PinnedPlaylist[];
  onQuickNote: (noteText: string, unitId: string | null) => void;
  onFinishSession: (session: StudySession | null, sourceEl: Element | null) => void;
  onExitDiscard: (sourceEl: Element | null) => void;
  onBackStateChange?: (state: StudyBackOverlayState) => void;
  backActionRef?: MutableRefObject<((cmd: StudyBackCommand) => void) | null>;
  /** Mirror active timer snapshot to localStorage (disabled in isolated Demo Mode) */
  persistSnapshot?: boolean;
}

const PRESET_CONFIG: Record<
  StudyPresetId,
  { label: string; workSeconds: number | null; breakSeconds: number }
> = {
  stopwatch: { label: 'Stopwatch', workSeconds: null, breakSeconds: 0 },
  pomo25: { label: '25 / 5', workSeconds: 25 * 60, breakSeconds: 5 * 60 },
  pomo50: { label: '50 / 10', workSeconds: 50 * 60, breakSeconds: 10 * 60 },
  mcq2h: { label: '2h MCQ', workSeconds: 120 * 60, breakSeconds: 0 },
  essay3h: { label: '3h Essay', workSeconds: 180 * 60, breakSeconds: 0 },
};

function createInitialStudySnapshot(
  subject: SubjectId,
  initialUnitId: string | null,
  persistSnapshot: boolean,
): ActiveStudyTimerSnapshot {
  const now = Date.now();
  if (persistSnapshot) {
    const restored = loadActiveStudyTimerSnapshot(undefined, now);
    if (restored && restored.subject === subject) {
      const evaluated = evaluateStudyWallClock(restored, PRESET_CONFIG[restored.preset], now);
      if (evaluated.stateChanged) {
        saveActiveStudyTimerSnapshot(evaluated.snapshot);
      }
      return evaluated.snapshot;
    }
  }
  const defaultPreset: StudyPresetId = 'pomo50';
  return {
    version: 1,
    mode: 'study',
    subject,
    unitId: initialUnitId,
    preset: defaultPreset,
    intention: '',
    phase: 'work',
    startedAt: null,
    accumulatedMs: 0,
    accumulatedWorkMs: 0,
    targetDurationMs: getStudyPhaseTargetMs('work', PRESET_CONFIG[defaultPreset]),
    isRunning: false,
    sessionStartedAtIso: new Date(now).toISOString(),
    completedOnce: false,
    paperId: null,
    updatedAt: now,
  };
}

export function StudyMode({
  subject,
  initialUnitId,
  topicMedium,
  audioSource,
  onChangeAudioSource,
  ambientPreset,
  ambientVolume,
  onUpdateAmbient,
  spotifyTier,
  spotifyAutoSync,
  spotifyMonochromeArt,
  pinnedPlaylists,
  onQuickNote,
  onFinishSession,
  onExitDiscard,
  onBackStateChange,
  backActionRef,
  persistSnapshot = true,
}: StudyModeProps) {
  const [timerSnapshot, setTimerSnapshot] = useState<ActiveStudyTimerSnapshot>(() =>
    createInitialStudySnapshot(subject, initialUnitId, persistSnapshot),
  );
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());
  const [editingIntention, setEditingIntention] = useState(false);

  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [idleFaded, setIdleFaded] = useState(false);
  const [audioPopoverOpen, setAudioPopoverOpen] = useState(false);
  const [closeAudioPopoverSignal, setCloseAudioPopoverSignal] = useState(0);
  const [sessionEndingSignal, setSessionEndingSignal] = useState(0);

  const [showQuickLog, setShowQuickLog] = useState(false);
  const [quickNoteDraft, setQuickNoteDraft] = useState('');
  const [quickNoteSaved, setQuickNoteSaved] = useState(false);
  const [showExitPrompt, setShowExitPrompt] = useState(false);

  const [nativeSyncReady, setNativeSyncReady] = useState(false);

  const timerSnapshotRef = useRef<ActiveStudyTimerSnapshot>(timerSnapshot);
  timerSnapshotRef.current = timerSnapshot;
  const lastRenderedKeyRef = useRef<string>('');
  const snapshotClearedRef = useRef<boolean>(false);
  const notificationStartedRef = useRef<boolean>(false);
  const notificationDismissedRef = useRef<boolean>(false);
  const lastNotificationSessionIdRef = useRef<string>(timerSnapshot.sessionStartedAtIso);
  const lastProcessedActionAtMsRef = useRef<number>(0);
  const suppressNextNotificationSyncRef = useRef<boolean>(false);

  const intentionInputRef = useRef<HTMLInputElement | null>(null);
  const quickNoteInputRef = useRef<HTMLInputElement | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const finishAnchorRef = useRef<HTMLDivElement | null>(null);
  const idleFadedRef = useRef(false);
  const lastIdleResetAtRef = useRef(0);
  const pendingTimersRef = useRef<Set<number>>(new Set());

  const unitId = timerSnapshot.unitId;
  const preset = timerSnapshot.preset;
  const intention = timerSnapshot.intention;
  const isRunning = timerSnapshot.isRunning;
  const phase = timerSnapshot.phase;

  const scheduleCleanupTimeout = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      pendingTimersRef.current.delete(id);
      fn();
    }, ms);
    pendingTimersRef.current.add(id);
    return id;
  }, []);

  useEffect(() => {
    const timers = pendingTimersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const meta = SUBJECT_MAP[subject];
  const subjColors = getSubjectColorClasses(subject);
  const units = useMemo(() => getUnitsBySubject(subject), [subject]);
  const selectedUnit = useMemo(
    () => units.find((u) => u.id === unitId) ?? null,
    [units, unitId],
  );
  const cfg = PRESET_CONFIG[preset];

  // Derive live elapsed/remaining seconds strictly from Date.now() wall-clock math
  const evaluatedClock = useMemo(
    () => evaluateStudyWallClock(timerSnapshot, cfg, clockNowMs),
    [cfg, clockNowMs, timerSnapshot],
  );
  const elapsedWorkSeconds = Math.floor(evaluatedClock.elapsedWorkMs / 1000);
  const phaseSeconds = Math.floor(evaluatedClock.phaseElapsedMs / 1000);

  // Progress fraction (0..1) for subtle subject-accented Focus Timer progress ring/stroke
  const timerProgressFraction = useMemo(() => {
    if (phase === 'break' && cfg.breakSeconds > 0) {
      return Math.min(1, Math.max(0, phaseSeconds / cfg.breakSeconds));
    }
    if (cfg.workSeconds !== null && cfg.workSeconds > 0) {
      return Math.min(1, Math.max(0, phaseSeconds / cfg.workSeconds));
    }
    // Stopwatch: calm 60-minute cycle progress
    return Math.min(1, (elapsedWorkSeconds % 3600) / 3600);
  }, [cfg.breakSeconds, cfg.workSeconds, elapsedWorkSeconds, phase, phaseSeconds]);

  // Display seconds: count-up for stopwatch, countdown for timed presets
  const displaySeconds = useMemo(() => {
    if (phase === 'break') {
      return Math.max(0, cfg.breakSeconds - phaseSeconds);
    }
    if (cfg.workSeconds === null) {
      return elapsedWorkSeconds;
    }
    return Math.max(0, cfg.workSeconds - phaseSeconds);
  }, [phase, cfg, phaseSeconds, elapsedWorkSeconds]);

  const flushStudySnapshot = useCallback(
    (snap: ActiveStudyTimerSnapshot) => {
      if (!persistSnapshot || snapshotClearedRef.current) return;
      if (snap.isRunning || snap.accumulatedMs > 0 || snap.accumulatedWorkMs > 0) {
        saveActiveStudyTimerSnapshot(snap);
      }
    },
    [persistSnapshot],
  );

  // Mirror snapshot to localStorage whenever timer metadata changes
  useEffect(() => {
    flushStudySnapshot(timerSnapshot);
  }, [flushStudySnapshot, timerSnapshot]);

  // Wall-clock resync helper (used by both UI pulse interval and app-resume events)
  const resyncWallClock = useCallback(() => {
    const now = Date.now();
    const current = timerSnapshotRef.current;
    const currentCfg = PRESET_CONFIG[current.preset];
    const nextEval = evaluateStudyWallClock(current, currentCfg, now);

    if (nextEval.stateChanged) {
      timerSnapshotRef.current = nextEval.snapshot;
      setTimerSnapshot(nextEval.snapshot);
      flushStudySnapshot(nextEval.snapshot);
      lastRenderedKeyRef.current = `${nextEval.snapshot.phase}:${Math.floor(nextEval.phaseElapsedMs / 1000)}:${Math.floor(nextEval.elapsedWorkMs / 1000)}:${nextEval.snapshot.isRunning}`;
      setClockNowMs(now);
      return;
    }

    const renderKey = `${current.phase}:${Math.floor(nextEval.phaseElapsedMs / 1000)}:${Math.floor(nextEval.elapsedWorkMs / 1000)}:${current.isRunning}`;
    if (renderKey !== lastRenderedKeyRef.current) {
      lastRenderedKeyRef.current = renderKey;
      setClockNowMs(now);
    }
  }, [flushStudySnapshot]);

  // Pure UI re-render pulse (250ms) — NEVER the source of truth for elapsed time
  useEffect(() => {
    if (!isRunning) return;
    resyncWallClock();
    const id = window.setInterval(resyncWallClock, WALL_CLOCK_UI_PULSE_MS);
    return () => window.clearInterval(id);
  }, [isRunning, resyncWallClock]);

  // Instant resync on visibilitychange, window focus, pageshow, and Capacitor appStateChange
  useEffect(() => {
    const unsubscribeResume = subscribeToAppResume(resyncWallClock);
    const handlePageHide = () => {
      flushStudySnapshot(timerSnapshotRef.current);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      unsubscribeResume();
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [flushStudySnapshot, resyncWallClock]);

  // Screen Wake Lock API (gracefully optional if unsupported)
  useEffect(() => {
    let active = true;
    const acquire = async () => {
      if (!isRunning) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && active) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
        }
      } catch {
        // Optional API — fail silently if unsupported or blocked
      }
    };
    const release = async () => {
      try {
        await wakeLockRef.current?.release();
      } catch {}
      wakeLockRef.current = null;
    };

    if (isRunning) {
      void acquire();
    } else {
      void release();
    }
    return () => {
      active = false;
      void release();
    };
  }, [isRunning]);

  // Offline Web Audio ambient sync (pauses cleanly when switched to Spotify source)
  useEffect(() => {
    ambientAudio.setVolume(ambientVolume);
    ambientAudio.setMuted(isMuted || audioSource !== 'ambient');
    ambientAudio.setPreset(audioSource === 'ambient' ? ambientPreset : 'off');
  }, [ambientPreset, ambientVolume, audioSource, isMuted]);

  useEffect(() => {
    return () => {
      ambientAudio.stopAll();
    };
  }, []);

  // 5-second idle auto-fade for secondary controls while running
  // Guarded with refs + 250ms throttle so mousemove never triggers setState or timer churn per pixel
  const resetIdleFade = useCallback(() => {
    const now = performance.now();
    if (idleFadedRef.current) {
      idleFadedRef.current = false;
      setIdleFaded(false);
    }
    if (now - lastIdleResetAtRef.current < 250 && idleTimerRef.current !== null) {
      return;
    }
    lastIdleResetAtRef.current = now;
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (
      isRunning &&
      !editingIntention &&
      !showQuickLog &&
      !showExitPrompt &&
      !audioPopoverOpen
    ) {
      idleTimerRef.current = window.setTimeout(() => {
        idleTimerRef.current = null;
        idleFadedRef.current = true;
        setIdleFaded(true);
      }, 5000);
    }
  }, [audioPopoverOpen, editingIntention, isRunning, showExitPrompt, showQuickLog]);

  useEffect(() => {
    resetIdleFade();
    const events = ['mousemove', 'pointerdown', 'keydown', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, resetIdleFade, { passive: true }));
    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleFade));
    };
  }, [resetIdleFade]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const handleToggleRunning = useCallback(() => {
    const now = Date.now();
    const current = timerSnapshotRef.current;
    const next = toggleStudyWallClock(current, PRESET_CONFIG[current.preset], now);
    snapshotClearedRef.current = false;
    timerSnapshotRef.current = next;
    setTimerSnapshot(next);
    setClockNowMs(now);
    flushStudySnapshot(next);
  }, [flushStudySnapshot]);

  const handleSkipBreak = useCallback(() => {
    const now = Date.now();
    const current = timerSnapshotRef.current;
    const next = switchStudyPhaseWallClock(current, PRESET_CONFIG[current.preset], now);
    timerSnapshotRef.current = next;
    setTimerSnapshot(next);
    setClockNowMs(now);
    flushStudySnapshot(next);
  }, [flushStudySnapshot]);

  const handleDiscardAndExit = useCallback(
    (sourceEl: Element | null) => {
      ambientAudio.stopAll();
      snapshotClearedRef.current = true;
      notificationStartedRef.current = false;
      notificationDismissedRef.current = false;
      void studyNotificationBridge.stop();
      if (persistSnapshot) {
        clearActiveStudyTimerSnapshot();
      }
      onExitDiscard(sourceEl);
    },
    [onExitDiscard, persistSnapshot],
  );

  const handleCommitSession = useCallback(
    (sourceEl: Element | null) => {
      ambientAudio.stopAll();
      setSessionEndingSignal((n) => n + 1);
      const now = Date.now();
      const current = timerSnapshotRef.current;
      const finalEval = evaluateStudyWallClock(current, PRESET_CONFIG[current.preset], now);
      const finalElapsedWorkSeconds = Math.floor(finalEval.elapsedWorkMs / 1000);

      snapshotClearedRef.current = true;
      notificationStartedRef.current = false;
      notificationDismissedRef.current = false;
      void studyNotificationBridge.stop();
      if (persistSnapshot) {
        clearActiveStudyTimerSnapshot();
      }
      const stoppedSnapshot: ActiveStudyTimerSnapshot = {
        ...finalEval.snapshot,
        startedAt: null,
        isRunning: false,
        updatedAt: now,
      };
      timerSnapshotRef.current = stoppedSnapshot;
      setTimerSnapshot(stoppedSnapshot);
      setClockNowMs(now);

      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      }
      // Log exact studied duration (minimum 60s credit if user completes a short real test session >= 1s, or exact seconds)
      const recordedSeconds =
        finalElapsedWorkSeconds > 0 ? Math.max(finalElapsedWorkSeconds, 60) : 0;
      if (recordedSeconds <= 0) {
        onFinishSession(null, sourceEl);
        return;
      }
      const nowDate = new Date(now);
      const session: StudySession = {
        id: `sess-${now}-${Math.random().toString(36).slice(2, 6)}`,
        subject,
        unitId: current.unitId,
        preset: current.preset,
        intention: current.intention.trim(),
        durationSeconds: recordedSeconds,
        startedAt: current.sessionStartedAtIso,
        endedAt: nowDate.toISOString(),
        dateKey: getColomboDateKey(nowDate),
        source: 'study',
      };
      onFinishSession(session, sourceEl);
    },
    [onFinishSession, persistSnapshot, subject],
  );

  // Sync silent native Android Study / Focus Live Update notification on structural timer transitions
  useEffect(() => {
    if (!nativeSyncReady || snapshotClearedRef.current) return;
    if (suppressNextNotificationSyncRef.current) {
      suppressNextNotificationSyncRef.current = false;
      return;
    }
    const snap = timerSnapshotRef.current;
    if (snap.sessionStartedAtIso !== lastNotificationSessionIdRef.current) {
      lastNotificationSessionIdRef.current = snap.sessionStartedAtIso;
      notificationStartedRef.current = false;
      notificationDismissedRef.current = false;
    }

    const hasSessionActivity =
      snap.isRunning || snap.accumulatedMs > 0 || snap.accumulatedWorkMs > 0;
    if (!hasSessionActivity || notificationDismissedRef.current) {
      return;
    }

    const now = Date.now();
    const currentCfg = PRESET_CONFIG[snap.preset];
    const evalClock = evaluateStudyWallClock(snap, currentCfg, now);
    const payload = buildStudyNotificationPayload({
      sessionId: snap.sessionStartedAtIso,
      subject,
      subjectName: meta.name,
      presetLabel: currentCfg.label,
      phase: snap.phase,
      isRunning: snap.isRunning,
      elapsedWorkMs: evalClock.elapsedWorkMs,
      phaseElapsedMs: evalClock.phaseElapsedMs,
      targetDurationMs: snap.targetDurationMs,
      completedOnce: snap.completedOnce,
      nowMs: now,
    });

    if (!notificationStartedRef.current) {
      if (snap.isRunning) {
        notificationStartedRef.current = true;
        void studyNotificationBridge.start(payload);
      }
      return;
    }

    if (snap.isRunning) {
      void studyNotificationBridge.resume(payload);
    } else {
      void studyNotificationBridge.pause(payload);
    }
  }, [
    meta.name,
    nativeSyncReady,
    subject,
    timerSnapshot.accumulatedMs,
    timerSnapshot.accumulatedWorkMs,
    timerSnapshot.completedOnce,
    timerSnapshot.isRunning,
    timerSnapshot.phase,
    timerSnapshot.preset,
    timerSnapshot.sessionStartedAtIso,
    timerSnapshot.startedAt,
    timerSnapshot.targetDurationMs,
  ]);

  // Reconcile native notification actions (both live events and queued SharedPreferences actions)
  const applyNativeNotificationAction = useCallback(
    (event: StudyNotificationActionEvent) => {
      if (
        typeof event.actionAtMs === 'number' &&
        Number.isFinite(event.actionAtMs) &&
        event.actionAtMs > 0
      ) {
        if (event.actionAtMs <= lastProcessedActionAtMsRef.current) {
          return;
        }
        lastProcessedActionAtMsRef.current = event.actionAtMs;
      }

      if (event.action === 'dismissed') {
        notificationDismissedRef.current = true;
        return;
      }

      const current = timerSnapshotRef.current;
      const currentCfg = PRESET_CONFIG[current.preset];
      const now = Date.now();

      if (event.action === 'pause' || event.action === 'resume') {
        const reconciled = reconcileStudySnapshotFromNativeAction(
          current,
          currentCfg,
          event,
          now,
        );
        notificationStartedRef.current = true;
        notificationDismissedRef.current = false;
        snapshotClearedRef.current = false;
        if (reconciled !== current) {
          suppressNextNotificationSyncRef.current = true;
          timerSnapshotRef.current = reconciled;
          setTimerSnapshot(reconciled);
          setClockNowMs(now);
          flushStudySnapshot(reconciled);
        }
        return;
      }

      if (event.action === 'finish') {
        const reconciled = reconcileStudySnapshotFromNativeAction(
          current,
          currentCfg,
          event,
          now,
        );
        if (reconciled !== current) {
          timerSnapshotRef.current = reconciled;
          flushStudySnapshot(reconciled);
        }
        handleCommitSession(null);
      }
    },
    [flushStudySnapshot, handleCommitSession],
  );

  // Listen for live Pause / Resume / Finish / Dismiss actions AND reconcile any queued actions
  // captured natively while the Android WebView was backgrounded, locked, or killed.
  useEffect(() => {
    let active = true;

    const syncPendingNativeAction = async () => {
      const pending = await studyNotificationBridge.consumePendingAction();
      if (!active) return;
      if (pending) {
        applyNativeNotificationAction(pending);
      }
    };

    void syncPendingNativeAction().finally(() => {
      if (active) {
        setNativeSyncReady(true);
      }
    });

    const unsubscribeAction = studyNotificationBridge.addActionListener((event) => {
      if (!active) return;
      applyNativeNotificationAction(event);
      if (event.actionAtMs) {
        void studyNotificationBridge.consumePendingAction();
      }
    });

    const unsubscribeResume = subscribeToAppResume(() => {
      void syncPendingNativeAction();
    });

    return () => {
      active = false;
      unsubscribeAction();
      unsubscribeResume();
    };
  }, [applyNativeNotificationAction]);

  // Keyboard shortcuts: Space, M, F, S, L, N, Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        e.preventDefault();
        if (showQuickLog) {
          setShowQuickLog(false);
          return;
        }
        if (editingIntention) {
          setEditingIntention(false);
          return;
        }
        setShowExitPrompt((v) => !v);
        return;
      }

      if (isTyping || showExitPrompt) return;

      const key = e.key.toLowerCase();
      if (e.code === 'Space') {
        e.preventDefault();
        handleToggleRunning();
      } else if (key === 'm') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (key === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 's') {
        e.preventDefault();
        handleSkipBreak();
      } else if (key === 'l') {
        e.preventDefault();
        setShowQuickLog((v) => {
          const next = !v;
          if (next) scheduleCleanupTimeout(() => quickNoteInputRef.current?.focus(), 20);
          return next;
        });
      } else if (key === 'n') {
        e.preventDefault();
        setEditingIntention((v) => {
          const next = !v;
          if (next) scheduleCleanupTimeout(() => intentionInputRef.current?.focus(), 20);
          return next;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editingIntention,
    handleSkipBreak,
    handleToggleRunning,
    scheduleCleanupTimeout,
    showExitPrompt,
    showQuickLog,
    toggleFullscreen,
  ]);

  const handlePresetChange = (nextPreset: StudyPresetId) => {
    const now = Date.now();
    const current = timerSnapshotRef.current;
    const next = changeStudyPresetWallClock(
      current,
      nextPreset,
      PRESET_CONFIG[nextPreset],
      PRESET_CONFIG[current.preset],
      now,
    );
    timerSnapshotRef.current = next;
    setTimerSnapshot(next);
    setClockNowMs(now);
    flushStudySnapshot(next);
  };

  const handleQuickNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = quickNoteDraft.trim();
    if (!cleaned) return;
    onQuickNote(cleaned, unitId);
    setQuickNoteDraft('');
    setQuickNoteSaved(true);
    scheduleCleanupTimeout(() => {
      setQuickNoteSaved(false);
      setShowQuickLog(false);
    }, 800);
  };

  // Sync Study Mode overlay + elapsed state to centralized Android/browser back handler
  useEffect(() => {
    onBackStateChange?.({
      exitPromptOpen: showExitPrompt,
      quickLogOpen: showQuickLog,
      audioPopoverOpen,
      elapsedWorkSeconds,
      timerActive: isRunning || elapsedWorkSeconds > 0,
    });
  }, [
    audioPopoverOpen,
    elapsedWorkSeconds,
    isRunning,
    onBackStateChange,
    showExitPrompt,
    showQuickLog,
  ]);

  useEffect(() => {
    return () => {
      onBackStateChange?.({
        exitPromptOpen: false,
        quickLogOpen: false,
        audioPopoverOpen: false,
        elapsedWorkSeconds: 0,
        timerActive: false,
      });
    };
  }, [onBackStateChange]);

  useEffect(() => {
    if (!backActionRef) return;
    backActionRef.current = (cmd: StudyBackCommand) => {
      switch (cmd) {
        case 'close-study-exit-prompt':
          setShowExitPrompt(false);
          break;
        case 'close-study-quick-log':
          setShowQuickLog(false);
          break;
        case 'close-study-audio-popover':
          setAudioPopoverOpen(false);
          setCloseAudioPopoverSignal((n) => n + 1);
          break;
        case 'prompt-study-exit':
          setShowExitPrompt(true);
          break;
        case 'exit-study-discard':
          handleDiscardAndExit(null);
          break;
      }
    };
    return () => {
      backActionRef.current = null;
    };
  }, [backActionRef, handleDiscardAndExit]);

  const secondaryOpacity = idleFaded ? 'opacity-15 hover:opacity-100' : 'opacity-100';

  return (
    <div
      data-testid="study-mode-surface"
      className="safe-study-shell relative z-20 flex min-h-dvh w-full flex-col justify-between bg-[#050507]/95"
    >
      {/* Top minimal chrome — auto-fades after 5s idle while running */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 transition-opacity duration-[280ms] ${secondaryOpacity}`}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            data-testid="study-subject-badge"
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold tracking-wide ${subjColors.pill}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`} aria-hidden="true" />
            <span>{meta.name}</span>
          </span>

          <label htmlFor="study-unit-select" className="sr-only">
            Focus syllabus unit
          </label>
          <select
            id="study-unit-select"
            value={unitId ?? ''}
            onChange={(e) => {
              const nextUnitId = e.target.value || null;
              setTimerSnapshot((prev) => ({
                ...prev,
                unitId: nextUnitId,
                updatedAt: Date.now(),
              }));
            }}
            className={`h-8 max-w-[240px] truncate rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs text-[#A1A1AA] focus:border-white/25 focus:text-white focus:outline-none ${
              topicMedium === 'si' ? 'font-sinhala' : ''
            }`}
          >
            <option value="">General {meta.name}</option>
            {units.map((u) => (
              <option key={u.id} value={u.id} className="bg-[#0A0A0C] text-white">
                {getUnitCodeLabel(u)}. {getUnitTitle(u, topicMedium)}
              </option>
            ))}
          </select>

          {phase === 'break' && (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/25 bg-white/12 px-3 text-xs font-medium text-white">
              <Coffee className="h-3.5 w-3.5" />
              <span>Break</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowQuickLog((v) => !v);
              scheduleCleanupTimeout(() => quickNoteInputRef.current?.focus(), 20);
            }}
            aria-label="Quick log note (L)"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-xs font-medium text-[#A1A1AA] hover:border-white/25 hover:text-white"
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Quick Note</span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA] hover:border-white/25 hover:text-white"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setShowExitPrompt(true)}
            aria-label="Exit Study Mode (Esc)"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA] hover:border-white/25 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center focal anchor: 1-line editable intention + giant rolling odometer timer */}
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center justify-center py-8 text-center">
        {/* 1-line editable study intention */}
        <div className="w-full max-w-md">
          {editingIntention ? (
            <input
              ref={intentionInputRef}
              type="text"
              value={intention}
              onChange={(e) => {
                const nextIntention = e.target.value;
                setTimerSnapshot((prev) => ({
                  ...prev,
                  intention: nextIntention,
                  updatedAt: Date.now(),
                }));
              }}
              onBlur={() => setEditingIntention(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setEditingIntention(false);
              }}
              placeholder="Write a single focus intention for this block..."
              aria-label="Study intention"
              className="w-full border-b border-white/30 bg-transparent py-1 text-center text-sm text-white placeholder:text-[#52525B] focus:outline-none sm:text-base"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingIntention(true);
                scheduleCleanupTimeout(() => intentionInputRef.current?.focus(), 20);
              }}
              className="mx-auto block max-w-full truncate rounded-lg px-3 py-1 text-sm text-[#A1A1AA] transition-colors hover:text-white sm:text-base"
            >
              {intention.trim() ||
                (selectedUnit
                  ? `Focus: ${getUnitTitle(selectedUnit, topicMedium)}`
                  : 'Click or press N to set a 1-line study intention')}
            </button>
          )}
        </div>

        {/* Giant Rolling Tabular Timer + Subtle Subject-Accented Progress Stroke */}
        <div className="mt-6 flex flex-col items-center">
          <RollingNumber
            value={formatTimerClock(displaySeconds)}
            ariaLabel={`Study timer ${formatTimerClock(displaySeconds)}`}
            className="text-[clamp(4.25rem,15vw,9.5rem)] font-extrabold leading-none tracking-[-0.05em] text-white"
          />

          <svg
            viewBox="0 0 280 6"
            className="mt-5 h-1.5 w-52 overflow-visible sm:w-64"
            aria-hidden="true"
            data-testid="study-timer-progress-stroke"
          >
            <line
              x1="3"
              y1="3"
              x2="277"
              y2="3"
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <line
              x1="3"
              y1="3"
              x2={3 + 274 * Math.max(0.025, timerProgressFraction)}
              y2="3"
              className={`${subjColors.stroke} transition-all duration-500`}
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity={isRunning || elapsedWorkSeconds > 0 ? 0.92 : 0.45}
            />
          </svg>
        </div>

        <p className="mt-3 text-xs text-[#52525B]">
          {phase === 'break' ? 'On break' : isRunning ? 'Locked in' : 'Paused'}
        </p>

        {/* Primary Play/Pause + Break Skip Controls */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleToggleRunning}
            className="inline-flex h-12 min-w-[152px] items-center justify-center gap-2 rounded-full bg-white px-7 text-sm font-semibold text-[#0A0A0C] transition-transform hover:bg-[#E4E4E7] active:scale-[0.98]"
          >
            {isRunning ? (
              <>
                <Pause className="h-4 w-4 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>{elapsedWorkSeconds > 0 ? 'Resume' : 'Start Focus'}</span>
              </>
            )}
          </button>

          {cfg.breakSeconds > 0 && (
            <button
              type="button"
              onClick={handleSkipBreak}
              className={`inline-flex h-12 items-center gap-2 rounded-full border border-white/12 bg-white/[0.04] px-5 text-xs font-medium text-[#A1A1AA] transition-[opacity,border-color,color] duration-[180ms] hover:border-white/25 hover:text-white ${secondaryOpacity}`}
            >
              {phase === 'break' ? (
                <>
                  <SkipForward className="h-4 w-4" />
                  <span>Skip Break</span>
                </>
              ) : (
                <>
                  <Coffee className="h-4 w-4" />
                  <span>Take Break</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Preset Selector */}
        <div className={`mt-7 transition-opacity duration-[280ms] ${secondaryOpacity}`}>
          <MonochromeTabs
            aria-label="Study timer presets"
            value={preset}
            onValueChange={(v) => handlePresetChange(v as StudyPresetId)}
            size="sm"
            options={(Object.keys(PRESET_CONFIG) as StudyPresetId[]).map((key) => ({
              value: key,
              label: PRESET_CONFIG[key].label,
            }))}
          />
        </div>

        {/* Quick Log Note inline bar (shortcut L) */}
        {showQuickLog && (
          <form
            onSubmit={handleQuickNoteSubmit}
            className="mt-6 flex w-full max-w-md items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.05] p-2"
          >
            <input
              ref={quickNoteInputRef}
              type="text"
              value={quickNoteDraft}
              onChange={(e) => setQuickNoteDraft(e.target.value)}
              placeholder="Quick note or mistake to save under this subject..."
              aria-label="Quick study note"
              className="h-9 min-w-0 flex-1 bg-transparent px-2.5 text-sm text-white placeholder:text-[#52525B] focus:outline-none"
            />
            <button
              type="submit"
              className="h-9 shrink-0 rounded-xl bg-white px-3.5 text-xs font-semibold text-[#0A0A0C]"
            >
              {quickNoteSaved ? 'Saved' : 'Save'}
            </button>
          </form>
        )}
      </div>

      {/* Bottom bar: Compact Single-Row Monochrome Audio Pill + SlideToConfirm Finish Session */}
      <div
        className={`mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 transition-opacity duration-[280ms] lg:flex-row ${secondaryOpacity}`}
      >
        <div className="w-full max-w-full lg:w-auto">
          <StudyAudioPill
            audioSource={audioSource}
            onChangeAudioSource={onChangeAudioSource}
            ambientPreset={ambientPreset}
            ambientVolume={ambientVolume}
            onUpdateAmbient={onUpdateAmbient}
            isMuted={isMuted}
            onToggleMute={() => setIsMuted((m) => !m)}
            onUnmute={() => setIsMuted(false)}
            spotifyTier={spotifyTier}
            spotifyAutoSync={spotifyAutoSync}
            spotifyMonochromeArt={spotifyMonochromeArt}
            pinnedPlaylists={pinnedPlaylists}
            isTimerRunning={isRunning && phase === 'work'}
            sessionEndingSignal={sessionEndingSignal}
            onPopoverOpenChange={setAudioPopoverOpen}
            closePopoverSignal={closeAudioPopoverSignal}
          />
        </div>

        {/* Lightweight monochrome SlideToConfirm for Finish Session */}
        <div ref={finishAnchorRef} className="w-full max-w-[280px] shrink-0">
          <SlideToConfirm
            successLabel="Session Logged"
            aria-label="Slide to finish and log study session"
            onConfirm={() => {
              handleCommitSession(finishAnchorRef.current);
            }}
          >
            Slide to Finish Session
          </SlideToConfirm>
        </div>
      </div>

      {/* Subtle keyboard legend on desktop */}
      <p
        className={`mt-4 hidden text-center text-[11px] text-[#52525B] transition-opacity duration-[280ms] sm:block ${secondaryOpacity}`}
      >
        Space Play/Pause · M Mute · F Fullscreen · S Break · L Quick Note · N Intention · Esc Exit
      </p>

      {/* Exit Confirmation Dialog */}
      <AnimatePresence>
        {showExitPrompt && (
          <motion.div
            key="study-exit-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="study-exit-title"
            variants={BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={TRANSITION_PANEL}
            className="safe-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/84"
          >
            <motion.div
              key="study-exit-panel"
              variants={MODAL_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              transition={TRANSITION_PANEL}
              className="obsidian-glass w-full max-w-sm rounded-[24px] p-6 will-change-transform"
            >
              <h2 id="study-exit-title" className="text-lg font-bold text-white">
                Leave Study Mode?
              </h2>
              <p className="mt-2 text-sm text-[#A1A1AA] tabular-nums">
                {elapsedWorkSeconds > 0
                  ? `You have ${formatTimerClock(elapsedWorkSeconds)} studied in this session.`
                  : 'No study time has been recorded yet.'}
              </p>
              <div className="mt-6 flex flex-col gap-2.5">
                {elapsedWorkSeconds > 0 && (
                  <button
                    type="button"
                    onClick={(e) => handleCommitSession(e.currentTarget)}
                    className="h-11 w-full rounded-xl bg-white text-sm font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                  >
                    Save Session &amp; Exit
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => handleDiscardAndExit(e.currentTarget)}
                  className="h-11 w-full rounded-xl border border-white/15 bg-white/[0.06] text-sm font-medium text-white transition-colors duration-[180ms] hover:bg-white/12"
                >
                  Exit Without Saving
                </button>
                <button
                  type="button"
                  onClick={() => setShowExitPrompt(false)}
                  className="h-10 w-full rounded-xl text-xs font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
                >
                  Return to Session
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
