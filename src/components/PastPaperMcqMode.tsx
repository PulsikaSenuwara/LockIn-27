import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Flag,
  Grid2x2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import { SlideToConfirm } from './SlideToConfirm';
import { ZoomablePaperImage } from './ZoomablePaperImage';
import { SUBJECT_MAP } from '../data/syllabus';
import { TRANSITION_PANEL } from '../lib/motion';
import {
  clearMcqPaperDraft,
  hasMcqDraftProgress,
  loadMcqPaperDraft,
  MCQ_TIMER_SAVE_INTERVAL_SECONDS,
  saveMcqPaperDraft,
  shouldThrottleSaveTimerTick,
  type McqPaperDraft,
} from '../lib/mcqDraft';
import {
  evaluateMcqAnswer,
  filterReviewQuestionNumbers,
  getPhysicsWiwaranaPath,
  getPreloadQuestionIndex,
  gradePaperAttempt,
  isWiwaranaAllowedForSubject,
  type ReviewFilterMode,
} from '../lib/paperPacks';
import {
  createPaperPackSignedUrl,
  createPaperPackSignedUrls,
} from '../lib/supabase';
import { formatExamCountdownClock, formatMinutesHuman } from '../lib/time';
import {
  clearActiveMcqTimerSnapshot,
  getWallClockElapsedMs,
  getWallClockRemainingMs,
  loadActiveMcqTimerSnapshot,
  pauseWallClock,
  resetWallClock,
  saveActiveMcqTimerSnapshot,
  startOrResumeWallClock,
  subscribeToAppResume,
  WALL_CLOCK_UI_PULSE_MS,
  type WallClockState,
} from '../lib/wallClockTimer';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  McqOptionNumber,
  McqSessionMode,
  PaperAttempt,
  PaperPack,
} from '../types/lockin';

import type { MutableRefObject } from 'react';

export interface McqBackOverlayState {
  timeUpOpen: boolean;
  submitSheetOpen: boolean;
  jumpGridOpen: boolean;
  wiwaranaOpen: boolean;
}

export type McqBackCommand =
  | 'close-mcq-time-up'
  | 'close-mcq-submit-sheet'
  | 'close-mcq-jump-grid'
  | 'close-mcq-wiwarana'
  | 'exit-mcq';

interface PastPaperMcqModeProps {
  pack: PaperPack;
  userId?: string | null;
  /** Session mode chosen via Mode Picker ('practice' or 'exam'); overridden by saved draft mode when resuming */
  sessionMode?: McqSessionMode;
  /** Optional existing attempt to open straight in Post-Submit Review Mode */
  initialReviewAttempt?: PaperAttempt | null;
  invertImages: boolean;
  onToggleInvertImages: () => void;
  onCompleteAttempt: (
    attempt: PaperAttempt,
    startedAtIso: string,
    sessionMode: McqSessionMode,
  ) => void;
  onExit: (sourceEl: Element | null) => void;
  onOverlayChange?: (open: boolean) => void;
  onBackStateChange?: (state: McqBackOverlayState) => void;
  backActionRef?: MutableRefObject<((cmd: McqBackCommand) => void) | null>;
}

const MCQ_TIMER_SECONDS = 2 * 60 * 60; // Standard 2-hour G.C.E. A/L Paper I timer
const MCQ_TIMER_MS = MCQ_TIMER_SECONDS * 1000;
const OPTIONS: readonly McqOptionNumber[] = [1, 2, 3, 4, 5] as const;

export function PastPaperMcqMode({
  pack,
  userId = null,
  sessionMode = 'exam',
  initialReviewAttempt = null,
  invertImages,
  onToggleInvertImages,
  onCompleteAttempt,
  onExit,
  onOverlayChange,
  onBackStateChange,
  backActionRef,
}: PastPaperMcqModeProps) {
  const meta = SUBJECT_MAP[pack.subject];
  /** STRICT PHYSICS-ONLY GATE — never true for Biology or Chemistry */
  const allowWiwarana = isWiwaranaAllowedForSubject(pack.subject);

  // Restore any saved mid-paper draft synchronously on mount so we resume right where the user left off
  const initialDraftRef = useRef<McqPaperDraft | null | undefined>(undefined);
  if (initialDraftRef.current === undefined) {
    initialDraftRef.current = initialReviewAttempt
      ? null
      : loadMcqPaperDraft(userId, pack.id, pack.totalQuestions);
  }
  const resumedDraft = initialDraftRef.current;

  const [activeSessionMode] = useState<McqSessionMode>(
    () => resumedDraft?.sessionMode ?? sessionMode,
  );
  const [mode, setMode] = useState<'taking' | 'review'>(
    initialReviewAttempt ? 'review' : 'taking',
  );
  const [reviewAttempt, setReviewAttempt] = useState<PaperAttempt | null>(
    initialReviewAttempt,
  );
  const [reviewFilter, setReviewFilter] = useState<ReviewFilterMode>('all');

  const isPracticeMode = mode === 'taking' && activeSessionMode === 'practice';
  const isExamMode = mode === 'taking' && activeSessionMode === 'exam';
  /**
   * Wiwarana is strictly Physics-only AND hidden during Exam Mode while taking the paper.
   * Available in Physics Practice Mode and Physics Review Mode.
   */
  const canShowWiwarana = allowWiwarana && (mode === 'review' || isPracticeMode);

  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    resumedDraft ? resumedDraft.currentIndex : 0,
  ); // 0-based index into displayedQuestionNumbers
  const [answers, setAnswers] = useState<Record<string, McqOptionNumber>>(() =>
    resumedDraft ? { ...resumedDraft.answers } : {},
  );
  const [flaggedSet, setFlaggedSet] = useState<Set<number>>(
    () => new Set(resumedDraft ? resumedDraft.flaggedNumbers : []),
  );

  // Exam Mode auto-starts 2h wall-clock timer; Practice Mode silently tracks real wall-clock time
  const initialClockRef = useRef<{
    timer: WallClockState;
    overtimeDismissed: boolean;
  } | null>(null);
  if (initialClockRef.current === null) {
    const now = Date.now();
    const resolvedMode: McqSessionMode = resumedDraft?.sessionMode ?? sessionMode;
    const targetDurationMs = resolvedMode === 'exam' ? MCQ_TIMER_MS : null;

    if (initialReviewAttempt) {
      initialClockRef.current = {
        timer: resetWallClock(null),
        overtimeDismissed: false,
      };
    } else {
      const activeSnap = loadActiveMcqTimerSnapshot(pack.id, userId, undefined, now);
      const draftUpdatedMs = resumedDraft ? Date.parse(resumedDraft.updatedAt) : 0;
      const useActiveSnap =
        activeSnap !== null &&
        (!resumedDraft || activeSnap.updatedAt >= (Number.isFinite(draftUpdatedMs) ? draftUpdatedMs - 2000 : 0));

      if (useActiveSnap && activeSnap) {
        initialClockRef.current = {
          timer: {
            startedAt: activeSnap.isRunning ? activeSnap.startedAt : null,
            accumulatedMs: activeSnap.accumulatedMs,
            targetDurationMs: activeSnap.targetDurationMs,
            isRunning: activeSnap.isRunning,
          },
          overtimeDismissed:
            activeSnap.overtimeDismissed || Boolean(resumedDraft?.overtimeDismissed),
        };
      } else if (resumedDraft) {
        const baseAccumulatedMs =
          resumedDraft.accumulatedMs !== undefined
            ? resumedDraft.accumulatedMs
            : resumedDraft.elapsedSeconds * 1000;
        const wasRunningInBackground =
          resumedDraft.timerRunning === true &&
          typeof resumedDraft.timerStartedAt === 'number' &&
          resumedDraft.timerStartedAt > 0;
        initialClockRef.current = {
          timer: wasRunningInBackground
            ? {
                startedAt: resumedDraft.timerStartedAt ?? now,
                accumulatedMs: baseAccumulatedMs,
                targetDurationMs,
                isRunning: true,
              }
            : {
                startedAt: now,
                accumulatedMs: baseAccumulatedMs,
                targetDurationMs,
                isRunning: true,
              },
          overtimeDismissed: Boolean(resumedDraft.overtimeDismissed),
        };
      } else {
        initialClockRef.current = {
          timer: {
            startedAt: now,
            accumulatedMs: 0,
            targetDurationMs,
            isRunning: true,
          },
          overtimeDismissed: false,
        };
      }
    }
  }

  const [timerState, setTimerState] = useState<WallClockState>(
    () => initialClockRef.current!.timer,
  );
  const [clockNowMs, setClockNowMs] = useState<number>(() => Date.now());
  const [overtimeDismissed, setOvertimeDismissed] = useState<boolean>(
    () => initialClockRef.current!.overtimeDismissed,
  );
  const [timeUpModalOpen, setTimeUpModalOpen] = useState(false);

  const timerStateRef = useRef<WallClockState>(timerState);
  timerStateRef.current = timerState;
  const lastRenderedElapsedSecRef = useRef<number>(-1);
  const timerRunning = timerState.isRunning;

  const liveElapsedMs = getWallClockElapsedMs(timerState, clockNowMs);
  const elapsedSeconds = Math.floor(liveElapsedMs / 1000);

  const sessionStartedAtRef = useRef<string>(
    resumedDraft ? resumedDraft.startedAt : new Date().toISOString(),
  );
  const lastSavedElapsedRef = useRef<number>(elapsedSeconds);
  const draftClearedRef = useRef<boolean>(false);
  const exitedIntentionallyRef = useRef<boolean>(false);
  const submittedRef = useRef<boolean>(Boolean(initialReviewAttempt));

  // Popovers & Physics-only Wiwarana panel
  const [jumpGridOpen, setJumpGridOpen] = useState(false);
  const [confirmRestartOpen, setConfirmRestartOpen] = useState(false);
  const [submitSheetOpen, setSubmitSheetOpen] = useState(false);
  const [wiwaranaOpen, setWiwaranaOpen] = useState(false);

  // Signed URL cache & image loading states
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [questionImgLoading, setQuestionImgLoading] = useState(true);
  const [questionImgError, setQuestionImgError] = useState<string | null>(null);
  const [wiwaranaImgLoading, setWiwaranaImgLoading] = useState(false);
  const [wiwaranaImgError, setWiwaranaImgError] = useState<string | null>(null);

  const stageScrollRef = useRef<HTMLDivElement | null>(null);
  const wiwaranaPanelRef = useRef<HTMLElement | null>(null);

  // Lock background page scroll while fullscreen MCQ Mode is mounted
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  // Notify parent when any drawer/popover overlay is open (both for backdrop pause & back navigation)
  useEffect(() => {
    if (!jumpGridOpen) {
      setConfirmRestartOpen(false);
    }
    onOverlayChange?.(jumpGridOpen || submitSheetOpen || timeUpModalOpen);
    onBackStateChange?.({
      timeUpOpen: timeUpModalOpen && isExamMode,
      submitSheetOpen: submitSheetOpen && mode === 'taking',
      jumpGridOpen,
      wiwaranaOpen: canShowWiwarana && wiwaranaOpen,
    });
    return () => {
      onOverlayChange?.(false);
      onBackStateChange?.({
        timeUpOpen: false,
        submitSheetOpen: false,
        jumpGridOpen: false,
        wiwaranaOpen: false,
      });
    };
  }, [
    canShowWiwarana,
    isExamMode,
    jumpGridOpen,
    mode,
    onBackStateChange,
    onOverlayChange,
    submitSheetOpen,
    timeUpModalOpen,
    wiwaranaOpen,
  ]);

  // Displayed 1-based question numbers (1..N in taking mode, filtered list in review mode)
  const displayedQuestionNumbers = useMemo(() => {
    if (mode === 'review' && reviewAttempt) {
      return filterReviewQuestionNumbers(pack.totalQuestions, reviewAttempt, reviewFilter);
    }
    return Array.from({ length: pack.totalQuestions }, (_, i) => i + 1);
  }, [mode, pack.totalQuestions, reviewAttempt, reviewFilter]);

  // Keep currentIndex within bounds when review filter changes
  useEffect(() => {
    if (currentIndex >= displayedQuestionNumbers.length) {
      setCurrentIndex(0);
    }
  }, [currentIndex, displayedQuestionNumbers.length]);

  const currentQuestionNumber = displayedQuestionNumbers[currentIndex] ?? 1;
  const currentQuestionPath = pack.questionPaths[currentQuestionNumber - 1] ?? null;
  const currentWiwaranaPath = allowWiwarana
    ? getPhysicsWiwaranaPath(pack, currentQuestionNumber)
    : null;

  // Batch-sign all question (and Physics-only Wiwarana) storage paths once on pack mount
  useEffect(() => {
    let cancelled = false;
    const pathsToSign: string[] = [
      ...pack.questionPaths,
      ...(allowWiwarana ? Object.values(pack.wiwaranaPaths) : []),
    ];
    if (pathsToSign.length === 0) return;

    void createPaperPackSignedUrls(pathsToSign, 3600).then((urlMap) => {
      if (cancelled) return;
      setSignedUrls((prev) => ({ ...prev, ...urlMap }));
    });

    return () => {
      cancelled = true;
    };
  }, [allowWiwarana, pack]);

  // Ensure current question URL is signed if missing (e.g. partial batch failure)
  const retrySignPath = useCallback(async (path: string, isWiwarana: boolean) => {
    if (isWiwarana) {
      setWiwaranaImgLoading(true);
      setWiwaranaImgError(null);
    } else {
      setQuestionImgLoading(true);
      setQuestionImgError(null);
    }
    const res = await createPaperPackSignedUrl(path, 3600);
    if ('url' in res) {
      setSignedUrls((prev) => ({ ...prev, [path]: res.url }));
    } else if (isWiwarana) {
      setWiwaranaImgLoading(false);
      setWiwaranaImgError(res.error);
    } else {
      setQuestionImgLoading(false);
      setQuestionImgError(res.error);
    }
  }, []);

  const currentQuestionUrl = currentQuestionPath ? signedUrls[currentQuestionPath] ?? null : null;
  const currentWiwaranaUrl =
    allowWiwarana && currentWiwaranaPath ? signedUrls[currentWiwaranaPath] ?? null : null;

  // Reset image load state & scroll to top on question change
  useEffect(() => {
    setQuestionImgError(null);
    setQuestionImgLoading(Boolean(currentQuestionPath));
    stageScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    if (allowWiwarana) {
      setWiwaranaImgError(null);
      setWiwaranaImgLoading(Boolean(currentWiwaranaPath));
    }
  }, [allowWiwarana, currentQuestionPath, currentWiwaranaPath]);

  // Smoothly scroll the wide below-question Wiwarana panel into view when toggled ON
  useEffect(() => {
    if (!canShowWiwarana || !wiwaranaOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      wiwaranaPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [canShowWiwarana, wiwaranaOpen]);

  // Background preload Q+1 image so switching to next question feels instant
  useEffect(() => {
    const nextIdx = getPreloadQuestionIndex(currentIndex, displayedQuestionNumbers.length);
    if (nextIdx === null) return;
    const nextQNum = displayedQuestionNumbers[nextIdx];
    const nextPath = pack.questionPaths[nextQNum - 1];
    const nextUrl = nextPath ? signedUrls[nextPath] : null;
    if (!nextUrl) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = nextUrl;
  }, [currentIndex, displayedQuestionNumbers, pack.questionPaths, signedUrls]);

  // Keep latest draft + timer snapshot in a ref for throttled saves, app-resume resync, and pagehide flush
  const latestDraftSnapshotRef = useRef<{
    mode: 'taking' | 'review';
    sessionMode: McqSessionMode;
    overtimeDismissed: boolean;
    answers: Record<string, McqOptionNumber>;
    flaggedSet: Set<number>;
    currentIndex: number;
  }>({
    mode,
    sessionMode: activeSessionMode,
    overtimeDismissed,
    answers,
    flaggedSet,
    currentIndex,
  });
  latestDraftSnapshotRef.current = {
    mode,
    sessionMode: activeSessionMode,
    overtimeDismissed,
    answers,
    flaggedSet,
    currentIndex,
  };

  const persistCurrentDraft = useCallback(
    (options?: { pauseForExit?: boolean }) => {
      const snap = latestDraftSnapshotRef.current;
      if (snap.mode !== 'taking' || draftClearedRef.current) return;

      const now = Date.now();
      const rawTimer = timerStateRef.current;
      const effectiveTimer = options?.pauseForExit ? pauseWallClock(rawTimer, now) : rawTimer;
      const liveMs = getWallClockElapsedMs(effectiveTimer, now);
      const liveSeconds = Math.floor(liveMs / 1000);
      const flaggedNumbers = Array.from(snap.flaggedSet).sort((a, b) => a - b);

      // Mirror active timer snapshot while paper is actively open (survives Android WebView kills)
      if (options?.pauseForExit) {
        clearActiveMcqTimerSnapshot();
      } else {
        saveActiveMcqTimerSnapshot({
          version: 1,
          mode: snap.sessionMode === 'practice' ? 'mcq-practice' : 'mcq-exam',
          sessionMode: snap.sessionMode,
          subject: pack.subject,
          paperId: pack.id,
          userId,
          startedAt: effectiveTimer.startedAt,
          accumulatedMs: effectiveTimer.accumulatedMs,
          targetDurationMs: effectiveTimer.targetDurationMs,
          isRunning: effectiveTimer.isRunning,
          overtimeDismissed: snap.overtimeDismissed,
          updatedAt: now,
        });
      }

      if (
        !hasMcqDraftProgress({
          answers: snap.answers,
          flaggedNumbers,
          currentIndex: snap.currentIndex,
          elapsedSeconds: liveSeconds,
        })
      ) {
        return;
      }
      saveMcqPaperDraft(userId, {
        version: 1,
        paperId: pack.id,
        sessionMode: snap.sessionMode,
        ...(snap.overtimeDismissed ? { overtimeDismissed: true } : {}),
        answers: snap.answers,
        flaggedNumbers,
        currentIndex: snap.currentIndex,
        elapsedSeconds: liveSeconds,
        timerStartedAt: effectiveTimer.startedAt,
        accumulatedMs: effectiveTimer.accumulatedMs,
        targetDurationMs: effectiveTimer.targetDurationMs,
        timerRunning: effectiveTimer.isRunning,
        startedAt: sessionStartedAtRef.current,
        updatedAt: new Date(now).toISOString(),
      });
      lastSavedElapsedRef.current = liveSeconds;
    },
    [pack.id, pack.subject, userId],
  );

  // Wall-clock resync helper (called by 250ms UI pulse AND instant app-resume events)
  const resyncMcqClock = useCallback(() => {
    if (latestDraftSnapshotRef.current.mode !== 'taking') return;
    const now = Date.now();
    const liveMs = getWallClockElapsedMs(timerStateRef.current, now);
    const liveSec = Math.floor(liveMs / 1000);
    if (liveSec !== lastRenderedElapsedSecRef.current) {
      lastRenderedElapsedSecRef.current = liveSec;
      setClockNowMs(now);
    }
  }, []);

  // Pure UI re-render pulse (250ms) — NEVER the source of truth for elapsed/remaining time
  useEffect(() => {
    if (mode !== 'taking') return;
    if (!timerState.isRunning) return;
    resyncMcqClock();
    const id = window.setInterval(resyncMcqClock, WALL_CLOCK_UI_PULSE_MS);
    return () => window.clearInterval(id);
  }, [mode, resyncMcqClock, timerState.isRunning]);

  // Instant resync on visibilitychange, window focus, pageshow, and Capacitor appStateChange
  useEffect(() => {
    if (mode !== 'taking') return;
    const unsubscribeResume = subscribeToAppResume(resyncMcqClock);
    return () => {
      unsubscribeResume();
    };
  }, [mode, resyncMcqClock]);

  // Exam Mode: trigger non-auto-submitting Time's Up modal ONCE when reaching 00:00:00
  // (also handles crossing 00:00:00 while the app was backgrounded or locked on Android)
  useEffect(() => {
    if (!isExamMode || overtimeDismissed || timeUpModalOpen) return;
    if (elapsedSeconds >= MCQ_TIMER_SECONDS) {
      const now = Date.now();
      const pausedAtLimit = pauseWallClock(timerStateRef.current, now);
      timerStateRef.current = pausedAtLimit;
      setTimerState(pausedAtLimit);
      setClockNowMs(now);
      setTimeUpModalOpen(true);
    }
  }, [elapsedSeconds, isExamMode, overtimeDismissed, timeUpModalOpen]);

  // Immediate auto-save on every answer, flag, overtime dismiss, timer state change, or navigation
  useEffect(() => {
    if (mode !== 'taking') return;
    draftClearedRef.current = false;
    persistCurrentDraft();
  }, [
    answers,
    currentIndex,
    flaggedSet,
    mode,
    overtimeDismissed,
    persistCurrentDraft,
    timerState,
  ]);

  // Throttled auto-save for the running timer (every 5s)
  useEffect(() => {
    if (mode !== 'taking') return;
    if (
      shouldThrottleSaveTimerTick(
        elapsedSeconds,
        lastSavedElapsedRef.current,
        MCQ_TIMER_SAVE_INTERVAL_SECONDS,
      )
    ) {
      persistCurrentDraft();
    }
  }, [elapsedSeconds, mode, persistCurrentDraft]);

  // Flush running wall-clock snapshot on pagehide / visibility hidden (preserves startedAt across Android kills),
  // and cleanly pause draft if component unmounts via navigation without intentional exit
  useEffect(() => {
    const onPageHide = () => {
      persistCurrentDraft();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentDraft();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (!exitedIntentionallyRef.current && !draftClearedRef.current) {
        persistCurrentDraft({ pauseForExit: true });
      }
    };
  }, [persistCurrentDraft]);

  const handleToggleExamTimer = useCallback(() => {
    const now = Date.now();
    const current = timerStateRef.current;
    const next = current.isRunning
      ? pauseWallClock(current, now)
      : startOrResumeWallClock(current, now);
    timerStateRef.current = next;
    setTimerState(next);
    setClockNowMs(now);
    persistCurrentDraft();
  }, [persistCurrentDraft]);

  const handleExitWithDraft = useCallback(
    (sourceEl: Element | null) => {
      exitedIntentionallyRef.current = true;
      persistCurrentDraft({ pauseForExit: true });
      onExit(sourceEl);
    },
    [onExit, persistCurrentDraft],
  );

  const handleKeepGoingOvertime = useCallback(() => {
    const now = Date.now();
    const resumed = startOrResumeWallClock(timerStateRef.current, now);
    timerStateRef.current = resumed;
    setTimerState(resumed);
    setClockNowMs(now);
    setOvertimeDismissed(true);
    setTimeUpModalOpen(false);
  }, []);

  const handleTimeUpSubmitNow = useCallback(() => {
    setOvertimeDismissed(true);
    setTimeUpModalOpen(false);
    setSubmitSheetOpen(true);
  }, []);

  // Register centralized Android/browser back handler for MCQ Mode overlays & safe draft-preserving exit
  useEffect(() => {
    if (!backActionRef) return;
    backActionRef.current = (cmd: McqBackCommand) => {
      switch (cmd) {
        case 'close-mcq-time-up':
          handleKeepGoingOvertime();
          break;
        case 'close-mcq-submit-sheet':
          setSubmitSheetOpen(false);
          break;
        case 'close-mcq-jump-grid':
          setConfirmRestartOpen(false);
          setJumpGridOpen(false);
          break;
        case 'close-mcq-wiwarana':
          setWiwaranaOpen(false);
          break;
        case 'exit-mcq':
          handleExitWithDraft(null);
          break;
      }
    };
    return () => {
      backActionRef.current = null;
    };
  }, [backActionRef, handleExitWithDraft, handleKeepGoingOvertime]);

  const handleSelectOption = useCallback(
    (option: McqOptionNumber) => {
      if (mode !== 'taking') return;
      setAnswers((prev) => {
        // Practice Mode locks a question once answered so instant feedback accuracy stays real
        if (activeSessionMode === 'practice' && prev[String(currentQuestionNumber)] !== undefined) {
          return prev;
        }
        return {
          ...prev,
          [String(currentQuestionNumber)]: option,
        };
      });
    },
    [activeSessionMode, currentQuestionNumber, mode],
  );

  const handleToggleFlag = useCallback(() => {
    if (mode !== 'taking') return;
    setFlaggedSet((prev) => {
      const next = new Set(prev);
      if (next.has(currentQuestionNumber)) {
        next.delete(currentQuestionNumber);
      } else {
        next.add(currentQuestionNumber);
      }
      return next;
    });
  }, [currentQuestionNumber, mode]);

  const handlePrev = useCallback(() => {
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    setCurrentIndex((prev) =>
      Math.min(Math.max(0, displayedQuestionNumbers.length - 1), prev + 1),
    );
  }, [displayedQuestionNumbers.length]);

  const handleSubmitConfirmed = useCallback(() => {
    if (mode !== 'taking' || submittedRef.current) return;
    submittedRef.current = true;

    const now = Date.now();
    const finalElapsedMs = getWallClockElapsedMs(timerStateRef.current, now);
    const stoppedTimer = resetWallClock(null);
    timerStateRef.current = stoppedTimer;
    setTimerState(stoppedTimer);
    setClockNowMs(now);

    setTimeUpModalOpen(false);
    setSubmitSheetOpen(false);
    // Clear the mid-paper draft & active timer snapshot automatically once submitted
    draftClearedRef.current = true;
    clearMcqPaperDraft(userId, pack.id);
    clearActiveMcqTimerSnapshot();

    // Log full real wall-clock elapsed duration (including silent Practice Mode time and Exam Mode 2h + overtime)
    const wallSeconds = Math.max(
      1,
      Math.round((now - new Date(sessionStartedAtRef.current).getTime()) / 1000),
    );
    const exactElapsedSeconds = Math.floor(finalElapsedMs / 1000);
    const finalDuration = exactElapsedSeconds > 0 ? exactElapsedSeconds : wallSeconds;

    const attempt = gradePaperAttempt({
      pack,
      userAnswers: answers,
      flaggedNumbers: Array.from(flaggedSet),
      durationSeconds: finalDuration,
    });

    onCompleteAttempt(attempt, sessionStartedAtRef.current, activeSessionMode);
    setReviewAttempt(attempt);
    setReviewFilter('all');
    setCurrentIndex(0);
    setMode('review');
  }, [activeSessionMode, answers, flaggedSet, mode, onCompleteAttempt, pack, userId]);

  const handleRestartFresh = useCallback(() => {
    const now = Date.now();
    draftClearedRef.current = true;
    exitedIntentionallyRef.current = false;
    submittedRef.current = false;
    clearMcqPaperDraft(userId, pack.id);
    clearActiveMcqTimerSnapshot();
    sessionStartedAtRef.current = new Date(now).toISOString();
    lastSavedElapsedRef.current = 0;
    lastRenderedElapsedSecRef.current = 0;
    const freshTimer: WallClockState = {
      startedAt: now,
      accumulatedMs: 0,
      targetDurationMs: activeSessionMode === 'exam' ? MCQ_TIMER_MS : null,
      isRunning: true,
    };
    timerStateRef.current = freshTimer;
    setTimerState(freshTimer);
    setClockNowMs(now);
    setAnswers({});
    setFlaggedSet(new Set());
    setOvertimeDismissed(false);
    setTimeUpModalOpen(false);
    setReviewAttempt(null);
    setReviewFilter('all');
    setCurrentIndex(0);
    setWiwaranaOpen(false);
    setConfirmRestartOpen(false);
    setJumpGridOpen(false);
    setSubmitSheetOpen(false);
    setMode('taking');
  }, [activeSessionMode, pack.id, userId]);

  const handleRetake = handleRestartFresh;

  // Keyboard shortcuts: 1-5, ArrowLeft/ArrowRight, F, Esc, and W ONLY when Physics & Wiwarana allowed
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        if (timeUpModalOpen) {
          e.preventDefault();
          handleKeepGoingOvertime();
          return;
        }
        if (submitSheetOpen) {
          e.preventDefault();
          setSubmitSheetOpen(false);
          return;
        }
        if (jumpGridOpen) {
          e.preventDefault();
          setJumpGridOpen(false);
          return;
        }
        if (canShowWiwarana && wiwaranaOpen) {
          e.preventDefault();
          setWiwaranaOpen(false);
          return;
        }
        return;
      }

      if (submitSheetOpen || timeUpModalOpen) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
        return;
      }

      if (mode === 'taking' && ['1', '2', '3', '4', '5'].includes(e.key)) {
        e.preventDefault();
        handleSelectOption(Number(e.key) as McqOptionNumber);
        return;
      }

      if (mode === 'taking' && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        handleToggleFlag();
        return;
      }

      // STRICT PHYSICS-ONLY & NON-EXAM SHORTCUT: `W` is completely ignored for Bio/Chem and during Exam Mode
      if (canShowWiwarana && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        setWiwaranaOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canShowWiwarana,
    handleKeepGoingOvertime,
    handleNext,
    handlePrev,
    handleSelectOption,
    handleToggleFlag,
    jumpGridOpen,
    mode,
    submitSheetOpen,
    timeUpModalOpen,
    wiwaranaOpen,
  ]);

  const answeredCount = Object.keys(answers).length;
  const remainingExamMs = getWallClockRemainingMs(timerState, clockNowMs);
  const remainingExamSeconds =
    remainingExamMs !== null
      ? Math.ceil(remainingExamMs / 1000) || 0
      : MCQ_TIMER_SECONDS - elapsedSeconds;
  const isExamOvertime = isExamMode && remainingExamSeconds < 0;

  const currentChosenOption =
    mode === 'review' && reviewAttempt
      ? reviewAttempt.answers[String(currentQuestionNumber)] ?? null
      : answers[String(currentQuestionNumber)] ?? null;
  const currentAnswerKeyValue =
    pack.hasAnswers && pack.answers
      ? pack.answers[String(currentQuestionNumber)] ?? null
      : null;

  // Color feedback is ONLY active in Review Mode OR Practice Mode after answering (NEVER in Exam Mode while taking)
  const isCurrentLockedInPractice = isPracticeMode && currentChosenOption !== null;
  const showCurrentFeedback =
    mode === 'review' || (isPracticeMode && currentChosenOption !== null);
  const currentEvaluation = showCurrentFeedback
    ? evaluateMcqAnswer(currentChosenOption, currentAnswerKeyValue)
    : 'ungraded';
  const showJumpGridFeedbackColors =
    (mode === 'review' && Boolean(reviewAttempt?.graded)) ||
    (isPracticeMode && pack.hasAnswers);

  const isCurrentFlagged =
    mode === 'review' && reviewAttempt
      ? reviewAttempt.flaggedNumbers.includes(currentQuestionNumber)
      : flaggedSet.has(currentQuestionNumber);

  const reviewSkippedCount =
    mode === 'review' && reviewAttempt
      ? Math.max(0, pack.totalQuestions - Object.keys(reviewAttempt.answers).length)
      : 0;

  const imageFilterStyle = invertImages
    ? { filter: 'invert(1) hue-rotate(180deg)' }
    : undefined;

  const mcqTree = (
    <div
      data-testid="past-paper-mcq-mode"
      data-subject={pack.subject}
      data-mode={mode}
      data-session-mode={activeSessionMode}
      className="mcq-portal-root"
    >
      {/* Row 1 — Top Fullscreen Chrome (flex-shrink: 0, NO Wiwarana button here, safe-area top inset) */}
      <header
        data-testid="mcq-top-bar"
        className="safe-mcq-header flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.12] bg-[#08080B]"
      >
        <div className="flex min-w-0 items-center gap-2 sm:gap-3.5">
          <button
            type="button"
            onClick={(e) => {
              handleExitWithDraft(e.currentTarget);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-3 text-xs font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/25 hover:text-white sm:px-3.5"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Papers</span>
          </button>

          <div className="flex min-w-0 items-center gap-2">
            {(() => {
              const subjColors = getSubjectColorClasses(pack.subject);
              return (
                <span
                  data-testid="mcq-header-subject-pill"
                  className={`hidden shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.08em] uppercase sm:inline-flex ${subjColors.pill}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`}
                    aria-hidden="true"
                  />
                  <span>{subjColors.shortTag}</span>
                </span>
              );
            })()}
            <h1 className="truncate text-sm font-semibold tracking-tight text-white sm:text-base">
              {meta.name} {pack.year}
            </h1>
            <span
              data-testid="mcq-question-counter"
              className="shrink-0 font-mono text-xs font-medium text-[#A1A1AA] tabular-nums"
            >
              Q {String(currentQuestionNumber).padStart(2, '0')} /{' '}
              {String(pack.totalQuestions).padStart(2, '0')}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {/* Exam Mode ONLY: auto-starting 2h countdown + red/rose negative overtime (completely omitted in Practice Mode) */}
          {isExamMode && (
            <button
              type="button"
              data-testid="mcq-exam-timer"
              onClick={handleToggleExamTimer}
              aria-label={timerRunning ? 'Pause exam timer' : 'Resume exam timer'}
              title={
                isExamOvertime
                  ? 'Overtime running (click to pause/resume)'
                  : timerRunning
                    ? 'Pause exam timer'
                    : 'Resume exam timer'
              }
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 font-mono text-xs tabular-nums transition-colors duration-[180ms] sm:px-3 ${
                isExamOvertime
                  ? 'border-rose-400/50 bg-rose-500/15 text-rose-200 hover:border-rose-400/70'
                  : timerRunning
                    ? 'border-white/35 bg-white/12 text-white'
                    : 'border-white/12 bg-white/[0.03] text-[#A1A1AA] hover:border-white/25 hover:text-white'
              }`}
            >
              {timerRunning ? (
                <Pause className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3 fill-current" />
              )}
              <span>{formatExamCountdownClock(remainingExamSeconds)}</span>
            </button>
          )}

          {/* 1-Tap Dark-Mode Invert Toggle */}
          <button
            type="button"
            onClick={onToggleInvertImages}
            aria-pressed={invertImages}
            aria-label="Toggle Dark-Mode Invert on paper images"
            title={invertImages ? 'Dark-Mode Invert: On' : 'Dark-Mode Invert: Off'}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-[180ms] sm:px-3 ${
              invertImages
                ? 'border-white/35 bg-white text-[#0A0A0C]'
                : 'border-white/12 bg-white/[0.03] text-[#A1A1AA] hover:border-white/25 hover:text-white'
            }`}
          >
            <Contrast className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Invert</span>
          </button>

          {/* Compact 1-50 Jump Grid Popover Trigger */}
          <button
            type="button"
            onClick={() => setJumpGridOpen((prev) => !prev)}
            aria-expanded={jumpGridOpen}
            aria-label="Open question jump grid"
            className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors duration-[180ms] sm:px-3 ${
              jumpGridOpen
                ? 'border-white/40 bg-white/14 text-white'
                : 'border-white/12 bg-white/[0.03] text-[#A1A1AA] hover:border-white/25 hover:text-white'
            }`}
          >
            <Grid2x2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {mode === 'taking' ? `${answeredCount}/${pack.totalQuestions}` : 'Grid'}
            </span>
          </button>
        </div>
      </header>

      {/* Post-Submit Review Summary & Filter Strip */}
      {mode === 'review' && reviewAttempt && (
        <div
          data-testid="mcq-review-bar"
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0B0B0F] px-4 py-2.5 sm:px-6"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
            <span className="font-semibold text-white">
              {reviewAttempt.graded &&
              reviewAttempt.score !== null &&
              reviewAttempt.maxScore !== null
                ? `Score: ${reviewAttempt.score} / ${reviewAttempt.maxScore} (${reviewAttempt.accuracyPercent ?? 0}%)`
                : 'Completed · Ungraded'}
            </span>
            {reviewAttempt.graded && (
              <>
                <span className="text-[#52525B]" aria-hidden="true">
                  ·
                </span>
                <span
                  className={
                    reviewAttempt.wrongNumbers.length > 0 ? 'text-rose-300' : 'text-emerald-300'
                  }
                >
                  Wrong: {reviewAttempt.wrongNumbers.length}
                </span>
              </>
            )}
            <span className="text-[#52525B]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#A1A1AA]">Skipped: {reviewSkippedCount}</span>
            <span className="text-[#52525B]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#A1A1AA]">
              Flagged: {reviewAttempt.flaggedNumbers.length}
            </span>
            <span className="text-[#52525B]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#A1A1AA]">
              Time: {formatMinutesHuman(reviewAttempt.durationSeconds / 60)}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all' as ReviewFilterMode, label: `All (${pack.totalQuestions})` },
                ...(reviewAttempt.graded
                  ? [
                      {
                        id: 'wrong' as ReviewFilterMode,
                        label: `Wrong (${reviewAttempt.wrongNumbers.length})`,
                      },
                    ]
                  : []),
                {
                  id: 'flagged' as ReviewFilterMode,
                  label: `Flagged (${reviewAttempt.flaggedNumbers.length})`,
                },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setReviewFilter(tab.id);
                  setCurrentIndex(0);
                }}
                className={`h-8 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors duration-[180ms] ${
                  reviewFilter === tab.id
                    ? 'border-white/50 bg-white text-[#0A0A0C]'
                    : 'border-white/12 bg-white/[0.03] text-[#A1A1AA] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}

            <button
              type="button"
              onClick={handleRetake}
              className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.04] px-3 text-xs font-medium text-white hover:bg-white/10"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Retake</span>
            </button>
          </div>
        </div>
      )}

      {/* Row 2 — Scrollable Stage: Centered Question Image + Below-Question Physics Wiwarana */}
      <main
        ref={stageScrollRef}
        data-testid="mcq-scrollable-stage"
        className="mcq-middle-stage px-4 py-6"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-col items-center gap-4">
            {displayedQuestionNumbers.length === 0 ? (
              <div className="my-16 rounded-2xl border border-white/10 bg-white/[0.02] px-6 py-10 text-center">
                <p className="text-sm font-medium text-white">
                  {reviewFilter === 'wrong'
                    ? 'Zero wrong answers in this paper.'
                    : 'No flagged questions in this paper.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setReviewFilter('all');
                    setCurrentIndex(0);
                  }}
                  className="mt-4 inline-flex h-9 items-center rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C]"
                >
                  Show All Questions
                </button>
              </div>
            ) : (
              <>
                {/* Question Image Frame + Mobile-only Pinch Hint */}
                <div className="w-full">
                  <div
                    data-testid="mcq-question-frame"
                    className={`relative w-full overflow-hidden rounded-[22px] border p-3 sm:p-5 ${
                      invertImages
                        ? 'border-white/12 bg-[#0B0B0E]'
                        : 'border-white/16 bg-[#F8F8FA]'
                    }`}
                  >
                    {questionImgLoading && !questionImgError && (
                      <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 text-xs text-[#71717A]">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
                        <span>Loading Q{String(currentQuestionNumber).padStart(2, '0')}...</span>
                      </div>
                    )}

                    {questionImgError && (
                      <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 px-4 text-center">
                        <p className="text-sm font-medium text-white">
                          Unable to load question image
                        </p>
                        <p className="text-xs text-[#A1A1AA]">{questionImgError}</p>
                        {currentQuestionPath && (
                          <button
                            type="button"
                            onClick={() => void retrySignPath(currentQuestionPath, false)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    )}

                    {currentQuestionUrl && !questionImgError && (
                      <ZoomablePaperImage
                        src={currentQuestionUrl}
                        alt={`${meta.name} ${pack.year} Question ${currentQuestionNumber}`}
                        resetKey={`${pack.id}-q-${currentQuestionNumber}`}
                        imageStyle={imageFilterStyle}
                        imageClassName="max-w-full"
                        hidden={questionImgLoading}
                        onLoad={() => setQuestionImgLoading(false)}
                        onError={() => {
                          setQuestionImgLoading(false);
                          setQuestionImgError('Signed image failed to load. Please retry.');
                        }}
                        testId="mcq-question-zoom-viewport"
                      />
                    )}
                  </div>

                  {currentQuestionUrl && !questionImgLoading && !questionImgError && (
                    <p
                      data-testid="mcq-question-zoom-hint"
                      className="md:hidden text-[11px] text-zinc-500 text-center mt-1.5"
                    >
                      Pinch or double-tap to zoom
                    </p>
                  )}
                </div>

                {/* Instant Practice Mode Feedback OR Post-Submit Review Answer Comparison Strip */}
                {showCurrentFeedback && (
                  <div
                    data-testid="mcq-feedback-strip"
                    className={`flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
                      currentEvaluation === 'correct' || currentEvaluation === 'all'
                        ? 'border-emerald-400/35 bg-emerald-500/[0.08]'
                        : currentEvaluation === 'incorrect' || currentEvaluation === 'unanswered'
                          ? 'border-rose-400/35 bg-rose-500/[0.08]'
                          : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      {currentEvaluation === 'all' ? (
                        <span
                          data-testid="mcq-feedback-badge"
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200"
                        >
                          <Check className="h-3 w-3" strokeWidth={2.8} />
                          <span>Official: ALL (Full credit awarded)</span>
                        </span>
                      ) : currentEvaluation === 'correct' ? (
                        <span
                          data-testid="mcq-feedback-badge"
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200"
                        >
                          <Check className="h-3 w-3" strokeWidth={2.8} />
                          <span>Correct</span>
                        </span>
                      ) : currentEvaluation === 'incorrect' ? (
                        <span
                          data-testid="mcq-feedback-badge"
                          className="inline-flex items-center gap-1 rounded-full border border-rose-400/50 bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200"
                        >
                          <X className="h-3 w-3" strokeWidth={2.8} />
                          <span>Incorrect</span>
                        </span>
                      ) : currentEvaluation === 'unanswered' ? (
                        <span
                          data-testid="mcq-feedback-badge"
                          className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200"
                        >
                          <span>Skipped</span>
                        </span>
                      ) : null}

                      <span className="text-[#A1A1AA]">
                        Your choice:{' '}
                        <strong className="font-mono text-white">
                          {currentChosenOption ? `(${currentChosenOption})` : 'Skipped'}
                        </strong>
                      </span>

                      {currentAnswerKeyValue !== null && currentAnswerKeyValue !== 'ALL' && (
                        <span className="text-[#A1A1AA]">
                          Answer key:{' '}
                          <strong className="font-mono text-emerald-300">
                            ({currentAnswerKeyValue})
                          </strong>
                        </span>
                      )}

                      {currentEvaluation === 'ungraded' && (
                        <span className="text-[#71717A]">Ungraded pack</span>
                      )}
                    </div>

                    {/* STRICT PHYSICS-ONLY Practice Mode instant Wiwarana prompt after answering */}
                    {canShowWiwarana && isPracticeMode && (
                      <button
                        type="button"
                        data-testid="practice-view-wiwarana-button"
                        onClick={() => setWiwaranaOpen((prev) => !prev)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors duration-150 ${
                          wiwaranaOpen
                            ? 'border-white/25 bg-white/12 text-white hover:bg-white/18'
                            : 'border-white bg-white text-[#0A0A0C] hover:bg-[#E4E4E7]'
                        }`}
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>{wiwaranaOpen ? 'Hide Wiwarana' : 'View Wiwarana'}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* STRICT PHYSICS-ONLY WIDE WIWARANA PANEL DIRECTLY BELOW QUESTION (Never mounted for Bio/Chem or Exam Mode taking) */}
                <AnimatePresence initial={false}>
                  {canShowWiwarana && wiwaranaOpen && (
                    <motion.section
                      ref={wiwaranaPanelRef}
                      key="physics-wiwarana-below-panel"
                      data-testid="physics-wiwarana-drawer"
                      aria-label="Physics Wiwarana explanation"
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 12 }}
                      transition={TRANSITION_PANEL}
                      className="w-full overflow-hidden rounded-[22px] border border-white/16 bg-[#0A0A0E]"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-white/[0.12] px-4 py-3 sm:px-5">
                        <div className="flex items-center gap-2">
                          <BookOpen className="h-4 w-4 text-white/80" />
                          <h2 className="text-xs font-semibold tracking-wide text-white uppercase">
                            Physics Wiwarana · Q{String(currentQuestionNumber).padStart(2, '0')}
                          </h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setWiwaranaOpen(false)}
                          aria-label="Close Wiwarana"
                          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/14 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-150 hover:border-white/30 hover:text-white"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="p-3 sm:p-5">
                        {!currentWiwaranaPath ? (
                          <div className="flex min-h-[140px] flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 py-8 text-center">
                            <p className="text-sm font-medium text-[#D4D4D8]">
                              No Wiwarana image for this question
                            </p>
                          </div>
                        ) : (
                          <div
                            className={`overflow-hidden rounded-2xl border p-2.5 sm:p-4 ${
                              invertImages
                                ? 'border-white/12 bg-[#0B0B0E]'
                                : 'border-white/16 bg-[#F8F8FA]'
                            }`}
                          >
                            {wiwaranaImgLoading && !wiwaranaImgError && (
                              <div className="flex min-h-[160px] items-center justify-center gap-2 text-xs text-[#71717A]">
                                <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
                                <span>Loading Wiwarana...</span>
                              </div>
                            )}

                            {wiwaranaImgError && (
                              <div className="flex min-h-[160px] flex-col items-center justify-center gap-3 text-center">
                                <p className="text-xs text-[#A1A1AA]">{wiwaranaImgError}</p>
                                <button
                                  type="button"
                                  onClick={() => void retrySignPath(currentWiwaranaPath, true)}
                                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-[#0A0A0C]"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  <span>Retry</span>
                                </button>
                              </div>
                            )}

                            {currentWiwaranaUrl && !wiwaranaImgError && (
                              <ZoomablePaperImage
                                src={currentWiwaranaUrl}
                                alt={`Physics ${pack.year} Question ${currentQuestionNumber} Wiwarana`}
                                resetKey={`${pack.id}-w-${currentQuestionNumber}`}
                                imageStyle={imageFilterStyle}
                                imageClassName="w-full"
                                hidden={wiwaranaImgLoading}
                                onLoad={() => setWiwaranaImgLoading(false)}
                                onError={() => {
                                  setWiwaranaImgLoading(false);
                                  setWiwaranaImgError('Unable to load Wiwarana image.');
                                }}
                                testId="mcq-wiwarana-zoom-viewport"
                              />
                            )}
                          </div>
                        )}
                        {currentWiwaranaPath &&
                          currentWiwaranaUrl &&
                          !wiwaranaImgLoading &&
                          !wiwaranaImgError && (
                            <p
                              data-testid="mcq-wiwarana-zoom-hint"
                              className="md:hidden text-[11px] text-zinc-500 text-center mt-1.5"
                            >
                              Pinch or double-tap to zoom
                            </p>
                          )}
                      </div>
                    </motion.section>
                  )}
                </AnimatePresence>
              </>
            )}
        </div>
      </main>

      {/* Compact 1–50 Jump Grid Popover */}
      {jumpGridOpen && (
        <div
          data-testid="mcq-jump-grid-popover"
          className="safe-mcq-jump-popover fixed z-30 w-[min(92vw,340px)] rounded-2xl border border-white/16 bg-[#0C0C10] p-4 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.95)]"
        >
            <div className="flex items-center justify-between gap-2 pb-3">
              <span className="text-xs font-semibold text-white">
                Jump to Question (1–{pack.totalQuestions})
              </span>
              <button
                type="button"
                onClick={() => setJumpGridOpen(false)}
                aria-label="Close jump grid"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10 sm:gap-1">
              {Array.from({ length: pack.totalQuestions }, (_, idx) => {
                const qNum = idx + 1;
                const isCurrent = qNum === currentQuestionNumber;
                const qChosen =
                  mode === 'review' && reviewAttempt
                    ? reviewAttempt.answers[String(qNum)] ?? null
                    : answers[String(qNum)] ?? null;
                const isAnswered = qChosen !== null;
                const isFlagged =
                  mode === 'review' && reviewAttempt
                    ? reviewAttempt.flaggedNumbers.includes(qNum)
                    : flaggedSet.has(qNum);

                const qKey =
                  showJumpGridFeedbackColors && pack.hasAnswers && pack.answers
                    ? pack.answers[String(qNum)] ?? null
                    : null;
                const qEval =
                  showJumpGridFeedbackColors && (mode === 'review' || isAnswered)
                    ? evaluateMcqAnswer(qChosen, qKey)
                    : 'ungraded';

                const isTileGreen = qEval === 'correct' || qEval === 'all';
                const isTileRed =
                  qEval === 'incorrect' || (mode === 'review' && qEval === 'unanswered');

                const tileClass = isCurrent
                  ? isTileGreen
                    ? 'border-emerald-300 bg-emerald-400 font-bold text-[#050507] ring-2 ring-emerald-400/40'
                    : isTileRed
                      ? 'border-rose-300 bg-rose-500 font-bold text-white ring-2 ring-rose-400/40'
                      : 'border-white bg-white font-bold text-[#0A0A0C]'
                  : isTileGreen
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200 hover:border-emerald-300'
                    : isTileRed
                      ? 'border-rose-400/50 bg-rose-500/20 text-rose-200 hover:border-rose-300'
                      : isAnswered
                        ? 'border-white/28 bg-white/14 text-white'
                        : 'border-white/10 bg-white/[0.02] text-[#71717A] hover:border-white/25 hover:text-white';

                return (
                  <button
                    key={qNum}
                    type="button"
                    onClick={() => {
                      if (mode === 'review' && reviewFilter !== 'all') {
                        setReviewFilter('all');
                        setCurrentIndex(qNum - 1);
                      } else {
                        const targetIdx = displayedQuestionNumbers.indexOf(qNum);
                        setCurrentIndex(targetIdx >= 0 ? targetIdx : 0);
                      }
                      setJumpGridOpen(false);
                    }}
                    className={`relative flex h-8 items-center justify-center rounded-lg border font-mono text-[11px] tabular-nums transition-colors duration-150 ${tileClass}`}
                  >
                    {qNum}
                    {isFlagged && (
                      <span
                        aria-label="Flagged"
                        className={`absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full ${
                          isCurrent && !isTileRed ? 'bg-[#0A0A0C]' : 'bg-white'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.12] pt-2.5 text-[10px] text-[#71717A]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded bg-white" />
                  Current
                </span>
                {showJumpGridFeedbackColors ? (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded border border-emerald-400/60 bg-emerald-500/30" />
                      Correct
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded border border-rose-400/60 bg-rose-500/30" />
                      Incorrect
                    </span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded border border-white/28 bg-white/14" />
                    Answered
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  Flagged
                </span>
              </div>

              {mode === 'taking' &&
                hasMcqDraftProgress({
                  answers,
                  flaggedNumbers: Array.from(flaggedSet),
                  currentIndex,
                  elapsedSeconds,
                }) && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    {confirmRestartOpen ? (
                      <>
                        <button
                          type="button"
                          data-testid="mcq-restart-confirm-btn"
                          onClick={handleRestartFresh}
                          className="inline-flex h-6 items-center rounded-full bg-white px-2.5 text-[10px] font-semibold text-[#0A0A0C] transition-colors duration-150 hover:bg-[#E4E4E7]"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          data-testid="mcq-restart-cancel-btn"
                          onClick={() => setConfirmRestartOpen(false)}
                          className="inline-flex h-6 items-center rounded-full border border-white/12 px-2 text-[10px] font-medium text-[#A1A1AA] transition-colors duration-150 hover:text-white"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-testid="mcq-restart-draft-btn"
                        onClick={() => setConfirmRestartOpen(true)}
                        className="inline-flex h-6 items-center gap-1 rounded-full border border-white/14 bg-white/[0.04] px-2.5 text-[10px] font-medium text-[#D4D4D8] transition-colors duration-150 hover:border-white/30 hover:text-white"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Restart</span>
                      </button>
                    )}
                  </div>
                )}
            </div>
        </div>
      )}

      {/* Row 3 — ALWAYS-VISIBLE Bottom Monochrome Answer & Control Bar (unconditional, flex-shrink: 0, z-index: 10, safe-area bottom inset) */}
      <div
        role="region"
        aria-label="Answer and navigation controls"
        data-testid="mcq-bottom-bar"
        className="safe-mcq-footer"
      >
        <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* Tactile Monochrome 1–5 Option Pills + Flag */}
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
            <div
              role="radiogroup"
              aria-label={`Select answer for Question ${currentQuestionNumber}`}
              className="flex items-center gap-1.5 sm:gap-2"
            >
              {OPTIONS.map((opt) => {
                const selected = currentChosenOption === opt;
                const optionLocked = mode === 'review' || isCurrentLockedInPractice;
                const hasColorKey = showCurrentFeedback && currentAnswerKeyValue !== null;

                let pillClass: string;
                if (hasColorKey) {
                  if (currentAnswerKeyValue === 'ALL') {
                    pillClass = selected
                      ? 'border-emerald-400 bg-emerald-500 text-[#050507] ring-2 ring-emerald-400/40'
                      : 'border-white/14 bg-white/[0.03] text-[#71717A]';
                  } else if (selected && opt === currentAnswerKeyValue) {
                    pillClass =
                      'border-emerald-400 bg-emerald-500 text-[#050507] ring-2 ring-emerald-400/40';
                  } else if (selected && opt !== currentAnswerKeyValue) {
                    pillClass =
                      'border-rose-400 bg-rose-500 text-white ring-2 ring-rose-400/40';
                  } else if (!selected && opt === currentAnswerKeyValue) {
                    pillClass =
                      'border-emerald-400 bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40';
                  } else {
                    pillClass = 'border-white/14 bg-white/[0.03] text-[#71717A]';
                  }
                } else {
                  pillClass = selected
                    ? 'border-white bg-white text-[#0A0A0C] ring-2 ring-white/35'
                    : 'border-white/22 bg-white/[0.06] text-white hover:border-white/45 hover:bg-white/[0.12] disabled:hover:border-white/22 disabled:hover:bg-white/[0.06]';
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={optionLocked}
                    onClick={() => handleSelectOption(opt)}
                    className={`flex h-10 w-10 items-center justify-center rounded-full border font-mono text-sm font-semibold tabular-nums transition-colors duration-150 sm:h-11 sm:w-11 ${pillClass}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            {mode === 'taking' && (
              <button
                type="button"
                data-testid="mcq-flag-button"
                onClick={handleToggleFlag}
                aria-pressed={isCurrentFlagged}
                aria-label={isCurrentFlagged ? 'Unflag question' : 'Flag question'}
                title="Flag question (F)"
                className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-150 sm:ml-1 sm:h-11 sm:px-3.5 ${
                  isCurrentFlagged
                    ? 'border-white/60 bg-white/18 text-white'
                    : 'border-white/18 bg-white/[0.05] text-[#D4D4D8] hover:border-white/35 hover:text-white'
                }`}
              >
                <Flag className={`h-3.5 w-3.5 ${isCurrentFlagged ? 'fill-current' : ''}`} />
                <span className="hidden md:inline">{isCurrentFlagged ? 'Flagged' : 'Flag'}</span>
              </button>
            )}
          </div>

          {/* Prev / Next + Physics-Only Wiwarana [W] + Finish */}
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                data-testid="mcq-prev-button"
                disabled={currentIndex <= 0}
                onClick={handlePrev}
                aria-label="Previous question"
                className="inline-flex h-10 items-center gap-1 rounded-full border border-white/18 bg-white/[0.05] px-3 text-xs font-medium text-white transition-colors duration-150 hover:border-white/35 hover:bg-white/[0.1] disabled:opacity-35 sm:px-3.5"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Prev</span>
              </button>

              <button
                type="button"
                data-testid="mcq-next-button"
                disabled={currentIndex >= displayedQuestionNumbers.length - 1}
                onClick={handleNext}
                aria-label="Next question"
                className="inline-flex h-10 items-center gap-1 rounded-full border border-white/18 bg-white/[0.05] px-3 text-xs font-medium text-white transition-colors duration-150 hover:border-white/35 hover:bg-white/[0.1] disabled:opacity-35 sm:px-3.5"
              >
                <span>Next</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* STRICT PHYSICS-ONLY WIWARANA TOGGLE (Hidden in Exam Mode taking & never rendered for Bio/Chem) */}
              {canShowWiwarana && (
                <button
                  type="button"
                  data-testid="physics-wiwarana-button"
                  onClick={() => setWiwaranaOpen((prev) => !prev)}
                  aria-expanded={wiwaranaOpen}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-150 sm:px-3.5 ${
                    wiwaranaOpen
                      ? 'border-white bg-white text-[#0A0A0C]'
                      : 'border-white/24 bg-white/[0.08] text-white hover:border-white/45 hover:bg-white/14'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Wiwarana</span>
                  <kbd className="hidden rounded border border-current/25 px-1 font-mono text-[10px] opacity-75 sm:inline">
                    W
                  </kbd>
                </button>
              )}

              {mode === 'taking' && (
                <button
                  type="button"
                  data-testid="mcq-finish-button"
                  onClick={() => setSubmitSheetOpen(true)}
                  className="inline-flex h-10 items-center rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-150 hover:bg-[#E4E4E7]"
                >
                  <span>Finish</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Finish Paper Confirmation Sheet with OG Monochrome Liquid-Silver SlideToConfirm */}
      {submitSheetOpen && mode === 'taking' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Submit Past Paper"
          className="safe-modal-backdrop fixed inset-0 z-40 flex items-center justify-center bg-black/80"
        >
          <div className="obsidian-glass w-full max-w-md rounded-[26px] p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white">
                  Finish {meta.name} {pack.year}
                </h2>
                <p className="mt-1 text-xs text-[#A1A1AA] tabular-nums">
                  {answeredCount} of {pack.totalQuestions} answered
                  {flaggedSet.size > 0 ? ` · ${flaggedSet.size} flagged` : ''}
                  {pack.hasAnswers ? ' · Auto-graded on submit' : ' · Saved as ungraded practice'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubmitSheetOpen(false)}
                aria-label="Cancel submit"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/12 text-[#A1A1AA] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6">
              <SlideToConfirm
                onConfirm={handleSubmitConfirmed}
                successLabel="Paper Submitted"
                aria-label="Slide to submit past paper"
              >
                Slide to Submit Paper
              </SlideToConfirm>
            </div>

            <p className="mt-3 text-center text-[11px] text-[#71717A]">
              Elapsed time will also be logged to your {meta.name} study hours.
            </p>
          </div>
        </div>
      )}

      {/* Exam Mode 2-Hour Time's Up Modal — NEVER auto-submits; lets user Submit Now or Keep Going in negative overtime */}
      {timeUpModalOpen && isExamMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mcq-time-up-title"
          data-testid="mcq-time-up-modal"
          className="safe-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80"
        >
          <div className="w-full max-w-md rounded-[26px] border border-white/14 bg-[#0B0B0E] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.9)]">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/35 bg-rose-500/15 text-rose-200">
                <Timer className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-rose-300">
                  00:00:00 · Time&apos;s Up
                </p>
                <h2
                  id="mcq-time-up-title"
                  className="mt-1 text-lg font-bold tracking-tight text-white"
                >
                  2 Hours Complete
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                  Your 2-hour exam clock has finished ({answeredCount} of {pack.totalQuestions}{' '}
                  answered). Submit now to view your results, or keep going in overtime.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-[11px] text-[#A1A1AA]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#D4D4D8]" />
              <span>Your paper is not auto-submitted. Full elapsed time is logged on finish.</span>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                data-testid="mcq-time-up-submit-btn"
                onClick={handleTimeUpSubmitNow}
                className="inline-flex h-11 items-center justify-center rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors hover:bg-[#E4E4E7]"
              >
                Submit Now
              </button>
              <button
                type="button"
                data-testid="mcq-time-up-keep-going-btn"
                onClick={handleKeepGoingOvertime}
                className="inline-flex h-11 items-center justify-center rounded-full border border-white/16 bg-white/[0.04] px-4 text-xs font-semibold text-white transition-colors hover:border-white/35 hover:bg-white/[0.09]"
              >
                Keep Going
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(mcqTree, document.body) : mcqTree;
}
