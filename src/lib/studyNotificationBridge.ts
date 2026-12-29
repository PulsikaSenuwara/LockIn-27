import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { formatTimerClock } from './time';
import {
  getStudyPhaseTargetMs,
  MAX_WALL_CLOCK_MS,
  toggleStudyWallClock,
  type ActiveStudyTimerSnapshot,
  type StudyPresetTiming,
} from './wallClockTimer';
import { isCapacitorAndroid } from './widgetBridge';

export type StudyNotificationMode = 'stopwatch' | 'countdown';
export type StudyNotificationActionType =
  | 'pause'
  | 'resume'
  | 'finish'
  | 'dismissed'
  | 'open_study';

export interface StudyNotificationPayload {
  sessionId: string;
  subject?: string;
  title: string;
  text: string;
  /** Running label preserved natively so Lock Screen Resume restores exact running text */
  modeLabel?: string;
  /** Omitted while running so Android 16 / One UI 8 displays the live chronometer; "Paused" or "Done" when not ticking */
  shortLabel?: string;
  mode: StudyNotificationMode;
  isPaused: boolean;
  startTimeMs: number;
  targetEndMs: number;
  /** Back-compat aliases for older APKs */
  startedAtEpochMs: number;
  endTimeEpochMs: number;
}

export interface StudyNotificationPostResult {
  posted: boolean;
  permissionGranted: boolean;
  promotedEligible: boolean;
}

export interface StudyNotificationStatus {
  notificationsEnabled: boolean;
  canPostPromoted: boolean;
  /** Back-compat alias of canPostPromoted */
  canPromote: boolean;
  hasPromotableCharacteristics: boolean;
  isPromotedOngoing: boolean;
  isAndroid16Plus: boolean;
  sdkInt: number;
}

export interface StudyNotificationPromotionSupport {
  supported: boolean;
  canPostPromoted: boolean;
  notificationsEnabled: boolean;
  sdkInt: number;
}

export interface StudyNotificationOpenSettingsResult {
  opened: boolean;
  usedFallback?: boolean;
}

export interface StudyNotificationActionEvent {
  action: StudyNotificationActionType;
  actionAtMs?: number;
  sessionId?: string;
  openTarget?: string;
  isPaused?: boolean;
  isCountdown?: boolean;
  remainingMs?: number;
  elapsedMs?: number;
  targetEndMs?: number;
  startTimeMs?: number;
}

export interface PendingStudyNotificationAction extends StudyNotificationActionEvent {
  actionAtMs: number;
}

export interface LiveStudyNotificationRowState {
  statusLabel: string;
  actionLabel: 'Enable' | 'Allow Live Updates' | null;
  action: 'openNotificationSettings' | 'openPromotionSettings' | null;
  isActive: boolean;
}

export interface LiveStudyNotificationBannerState {
  visible: boolean;
  title: string;
  subtext: string;
  action: 'openNotificationSettings' | 'openPromotionSettings' | null;
}

interface StudyNotificationPendingActionResponse {
  hasPending?: boolean;
  action?: string;
  actionAtMs?: number;
  sessionId?: string;
  isPaused?: boolean;
  isCountdown?: boolean;
  remainingMs?: number;
  elapsedMs?: number;
  targetEndMs?: number;
  startTimeMs?: number;
}

interface StudyNotificationNativePlugin {
  start(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  pause(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  resume(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  stop(): Promise<{ stopped: boolean }>;
  consumePendingOpenTarget(): Promise<{ openTarget: string | null }>;
  consumePendingAction(): Promise<StudyNotificationPendingActionResponse>;
  getStatus(): Promise<Partial<StudyNotificationStatus>>;
  checkPromotionSupport(): Promise<StudyNotificationPromotionSupport>;
  openNotificationSettings(): Promise<StudyNotificationOpenSettingsResult>;
  openPromotionSettings(): Promise<StudyNotificationOpenSettingsResult>;
  addListener(
    eventName: 'studyNotificationAction',
    listenerFunc: (event: StudyNotificationActionEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const StudyNotificationNative = registerPlugin<StudyNotificationNativePlugin>('StudyNotification');

const NOOP_POST_RESULT: StudyNotificationPostResult = {
  posted: false,
  permissionGranted: false,
  promotedEligible: false,
};

const NOOP_STATUS: StudyNotificationStatus = {
  notificationsEnabled: false,
  canPostPromoted: false,
  canPromote: false,
  hasPromotableCharacteristics: false,
  isPromotedOngoing: false,
  isAndroid16Plus: false,
  sdkInt: 0,
};

const NOOP_PROMOTION_SUPPORT: StudyNotificationPromotionSupport = {
  supported: false,
  canPostPromoted: false,
  notificationsEnabled: false,
  sdkInt: 0,
};

/**
 * Pure helper mapping native Android notification + Live Update diagnostics into
 * the Settings modal "Live Study Notification" row state.
 */
export function resolveLiveStudyNotificationRowState(
  status: StudyNotificationStatus,
): LiveStudyNotificationRowState {
  if (!status.notificationsEnabled) {
    return {
      statusLabel: 'Off',
      actionLabel: 'Enable',
      action: 'openNotificationSettings',
      isActive: false,
    };
  }
  const canPromote = Boolean(status.canPostPromoted || status.canPromote);
  if (status.isAndroid16Plus) {
    if (!canPromote) {
      return {
        statusLabel: 'Live updates blocked in system settings',
        actionLabel: 'Allow Live Updates',
        action: 'openPromotionSettings',
        isActive: false,
      };
    }
    if (status.isPromotedOngoing) {
      return {
        statusLabel: 'Promoted: Active',
        actionLabel: null,
        action: null,
        isActive: true,
      };
    }
    if (status.hasPromotableCharacteristics) {
      return {
        statusLabel: 'Promoted: Ready',
        actionLabel: null,
        action: null,
        isActive: true,
      };
    }
    return {
      statusLabel: 'Standard',
      actionLabel: 'Allow Live Updates',
      action: 'openPromotionSettings',
      isActive: false,
    };
  }
  return {
    statusLabel: 'On',
    actionLabel: null,
    action: null,
    isActive: true,
  };
}

/**
 * Pure helper controlling the native Android APK-only dashboard banner for
 * enabling live study notifications / Android 16 Live Updates promotion.
 */
export function resolveLiveStudyNotificationBanner(input: {
  isAndroidApk: boolean;
  isDemoMode: boolean;
  dismissed: boolean;
  status: StudyNotificationStatus | null;
}): LiveStudyNotificationBannerState {
  if (!input.isAndroidApk || input.isDemoMode || input.dismissed || !input.status) {
    return { visible: false, title: '', subtext: '', action: null };
  }

  if (!input.status.notificationsEnabled) {
    return {
      visible: true,
      title: 'Enable live study timer',
      subtext: 'Show your active session on the lock screen & Now Bar',
      action: 'openNotificationSettings',
    };
  }

  const canPromote = Boolean(input.status.canPostPromoted || input.status.canPromote);
  if (input.status.isAndroid16Plus && !canPromote) {
    return {
      visible: true,
      title: 'Allow Live Updates',
      subtext: 'Pin your running study timer to the status bar & Now Bar',
      action: 'openPromotionSettings',
    };
  }

  return { visible: false, title: '', subtext: '', action: null };
}

export interface BuildStudyNotificationPayloadInput {
  sessionId: string;
  subject?: string;
  subjectName: string;
  presetLabel: string;
  phase: 'work' | 'break';
  isRunning: boolean;
  elapsedWorkMs: number;
  phaseElapsedMs: number;
  targetDurationMs: number | null;
  completedOnce?: boolean;
  nowMs?: number;
}

function formatCompactPhaseLabel(presetLabel: string, phase: 'work' | 'break'): string {
  if (phase === 'break') return 'Break';
  const compact = presetLabel.replace(/\s*\/\s*/g, '/').trim();
  if (compact === '25/5' || compact === '50/10') {
    return `${compact} Focus`;
  }
  return compact || 'Focus';
}

/**
 * Pure helper that converts LockIn 27's Date.now()-backed timer state into a concise,
 * Android 16 Live Updates-compatible notification payload using exact epoch milliseconds.
 */
export function buildStudyNotificationPayload(
  input: BuildStudyNotificationPayloadInput,
): StudyNotificationPayload {
  const nowMs = Math.round(input.nowMs ?? Date.now());
  const safeElapsedWorkMs = Math.max(0, Math.floor(input.elapsedWorkMs));
  const safePhaseElapsedMs = Math.max(0, Math.floor(input.phaseElapsedMs));
  const isCountdown = input.targetDurationMs !== null && input.targetDurationMs > 0;
  const mode: StudyNotificationMode = isCountdown ? 'countdown' : 'stopwatch';

  const cleanSubject = input.subjectName.trim().replace(/[\s\-–—·]+$/, '') || 'LockIn 27';
  const phaseLabel = formatCompactPhaseLabel(input.presetLabel, input.phase);
  const modeLabel =
    input.phase === 'break' ? 'Break · In progress' : `${phaseLabel} · Locked in`;

  // Exact epoch ms: startTimeMs is always <= nowMs; targetEndMs = nowMs + remainingMs
  const startTimeMs = Math.min(nowMs, Math.max(0, nowMs - safeElapsedWorkMs));
  const remainingMs = isCountdown
    ? Math.max(0, Math.floor(input.targetDurationMs!) - safePhaseElapsedMs)
    : 0;
  const targetEndMs = nowMs + remainingMs;
  const countdownReachedZero = isCountdown && remainingMs <= 1000;

  let text: string;
  let isTimeUp = false;
  if (countdownReachedZero && (input.completedOnce || input.isRunning)) {
    text = "Time's up";
    isTimeUp = true;
  } else if (input.isRunning) {
    text = modeLabel;
  } else if (isCountdown) {
    const targetSec = Math.floor(input.targetDurationMs! / 1000);
    const elapsedSec = Math.floor(safePhaseElapsedMs / 1000);
    const displayRemainingSec = Math.max(0, targetSec - elapsedSec);
    if (displayRemainingSec <= 0 && input.completedOnce) {
      text = "Time's up";
      isTimeUp = true;
    } else {
      text = `Paused · ${formatTimerClock(displayRemainingSec)}`;
    }
  } else {
    const elapsedSec = Math.floor(safeElapsedWorkMs / 1000);
    text = `Paused · ${formatTimerClock(elapsedSec)}`;
  }

  const isPaused = !input.isRunning || countdownReachedZero;
  // Omit shortLabel while ticking so Android 16 / One UI 8 displays the live chronometer in the pill
  const shortLabel = isPaused ? (isTimeUp ? 'Done' : 'Paused') : undefined;

  const payload: StudyNotificationPayload = {
    sessionId: input.sessionId,
    subject: input.subject,
    title: cleanSubject,
    text,
    modeLabel,
    mode,
    isPaused,
    startTimeMs,
    targetEndMs,
    startedAtEpochMs: startTimeMs,
    endTimeEpochMs: targetEndMs,
  };
  if (shortLabel !== undefined) {
    payload.shortLabel = shortLabel;
  }
  return payload;
}

const VALID_NOTIFICATION_ACTIONS = new Set<StudyNotificationActionType>([
  'pause',
  'resume',
  'finish',
  'dismissed',
  'open_study',
]);

function isFiniteNonNegative(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isFinitePositive(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

/**
 * Pure reconciler that aligns LockIn 27's wall-clock ActiveStudyTimerSnapshot with
 * native-first Pause / Resume / Finish timestamps executed by StudyNotificationActionReceiver
 * while the Android WebView was backgrounded or frozen.
 *
 * Never credits paused background minutes, never drifts from the native chronometer,
 * and safely ignores stale events belonging to a different sessionId.
 */
export function reconcileStudySnapshotFromNativeAction(
  snapshot: ActiveStudyTimerSnapshot,
  presetCfg: StudyPresetTiming,
  event: StudyNotificationActionEvent,
  nowMs: number = Date.now(),
): ActiveStudyTimerSnapshot {
  if (
    event.sessionId &&
    event.sessionId.trim().length > 0 &&
    event.sessionId !== snapshot.sessionStartedAtIso
  ) {
    return snapshot;
  }

  if (event.action !== 'pause' && event.action !== 'resume' && event.action !== 'finish') {
    return snapshot;
  }

  const eventTime = isFinitePositive(event.actionAtMs)
    ? Math.round(event.actionAtMs)
    : Math.round(nowMs);
  const targetMs = snapshot.targetDurationMs ?? getStudyPhaseTargetMs(snapshot.phase, presetCfg);
  const isCountdownSnapshot = targetMs !== null && targetMs > 0;

  if (event.action === 'pause' || event.action === 'finish') {
    if (isCountdownSnapshot && event.isCountdown === true && isFiniteNonNegative(event.remainingMs)) {
      const clampedRemaining = Math.min(targetMs, Math.max(0, Math.round(event.remainingMs)));
      const nextPhaseElapsedMs = Math.min(
        MAX_WALL_CLOCK_MS,
        Math.max(0, targetMs - clampedRemaining),
      );
      const phaseWorkDelta = Math.max(0, nextPhaseElapsedMs - snapshot.accumulatedMs);
      const nextAccumulatedWorkMs =
        snapshot.phase === 'work'
          ? Math.min(MAX_WALL_CLOCK_MS, snapshot.accumulatedWorkMs + phaseWorkDelta)
          : snapshot.accumulatedWorkMs;
      const reachedZero = clampedRemaining <= 0 && presetCfg.breakSeconds === 0;

      return {
        ...snapshot,
        startedAt: null,
        accumulatedMs: nextPhaseElapsedMs,
        accumulatedWorkMs: nextAccumulatedWorkMs,
        targetDurationMs: targetMs,
        isRunning: false,
        completedOnce: snapshot.completedOnce || reachedZero,
        updatedAt: eventTime,
      };
    }

    if (!isCountdownSnapshot && event.isCountdown === false && isFiniteNonNegative(event.elapsedMs)) {
      const nextElapsedMs = Math.min(MAX_WALL_CLOCK_MS, Math.max(0, Math.round(event.elapsedMs)));
      const nextAccumulatedWorkMs =
        snapshot.phase === 'work'
          ? Math.max(snapshot.accumulatedWorkMs, nextElapsedMs)
          : snapshot.accumulatedWorkMs;

      return {
        ...snapshot,
        startedAt: null,
        accumulatedMs: nextElapsedMs,
        accumulatedWorkMs: nextAccumulatedWorkMs,
        targetDurationMs: null,
        isRunning: false,
        updatedAt: eventTime,
      };
    }

    // Fallback when native numeric fields are unavailable
    if (snapshot.isRunning) {
      return toggleStudyWallClock(snapshot, presetCfg, eventTime);
    }
    return snapshot;
  }

  // event.action === 'resume'
  if (
    isCountdownSnapshot &&
    event.isCountdown === true &&
    (isFinitePositive(event.targetEndMs) || isFiniteNonNegative(event.remainingMs))
  ) {
    const remainingAtAction = isFinitePositive(event.targetEndMs)
      ? Math.max(0, Math.round(event.targetEndMs) - eventTime)
      : Math.max(0, Math.round(event.remainingMs!));
    const clampedRemaining = Math.min(targetMs, remainingAtAction);
    const phaseElapsedAtAction = Math.min(
      MAX_WALL_CLOCK_MS,
      Math.max(0, targetMs - clampedRemaining),
    );
    const phaseWorkDelta = Math.max(0, phaseElapsedAtAction - snapshot.accumulatedMs);
    const nextAccumulatedWorkMs =
      snapshot.phase === 'work'
        ? Math.min(MAX_WALL_CLOCK_MS, snapshot.accumulatedWorkMs + phaseWorkDelta)
        : snapshot.accumulatedWorkMs;
    const isEffectivelyPaused = event.isPaused === true || clampedRemaining <= 0;

    return {
      ...snapshot,
      startedAt: isEffectivelyPaused ? null : eventTime,
      accumulatedMs: phaseElapsedAtAction,
      accumulatedWorkMs: nextAccumulatedWorkMs,
      targetDurationMs: targetMs,
      isRunning: !isEffectivelyPaused,
      completedOnce: isEffectivelyPaused
        ? snapshot.completedOnce || (clampedRemaining <= 0 && presetCfg.breakSeconds === 0)
        : false,
      updatedAt: eventTime,
    };
  }

  if (
    !isCountdownSnapshot &&
    event.isCountdown === false &&
    (isFinitePositive(event.startTimeMs) || isFiniteNonNegative(event.elapsedMs))
  ) {
    const elapsedAtAction = isFinitePositive(event.startTimeMs)
      ? Math.min(MAX_WALL_CLOCK_MS, Math.max(0, eventTime - Math.round(event.startTimeMs)))
      : Math.min(MAX_WALL_CLOCK_MS, Math.max(0, Math.round(event.elapsedMs!)));
    const nextAccumulatedWorkMs =
      snapshot.phase === 'work'
        ? Math.max(snapshot.accumulatedWorkMs, elapsedAtAction)
        : snapshot.accumulatedWorkMs;
    const isEffectivelyPaused = event.isPaused === true;

    return {
      ...snapshot,
      startedAt: isEffectivelyPaused ? null : eventTime,
      accumulatedMs: elapsedAtAction,
      accumulatedWorkMs: nextAccumulatedWorkMs,
      targetDurationMs: null,
      isRunning: !isEffectivelyPaused,
      updatedAt: eventTime,
    };
  }

  // Fallback when native numeric fields are unavailable
  if (!snapshot.isRunning) {
    return toggleStudyWallClock(snapshot, presetCfg, eventTime);
  }
  return snapshot;
}

/**
 * Native Android Study / Focus notification bridge.
 * Safe no-op on normal web browsers and non-Android platforms.
 */
export const studyNotificationBridge = {
  async start(
    payload: StudyNotificationPayload,
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationPostResult> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_POST_RESULT;
    try {
      return await StudyNotificationNative.start(payload);
    } catch {
      return NOOP_POST_RESULT;
    }
  },

  async pause(
    payload: StudyNotificationPayload,
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationPostResult> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_POST_RESULT;
    try {
      return await StudyNotificationNative.pause(payload);
    } catch {
      return NOOP_POST_RESULT;
    }
  },

  async resume(
    payload: StudyNotificationPayload,
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationPostResult> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_POST_RESULT;
    try {
      return await StudyNotificationNative.resume(payload);
    } catch {
      return NOOP_POST_RESULT;
    }
  },

  async stop(isAndroidOverride?: boolean): Promise<{ stopped: boolean }> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return { stopped: false };
    try {
      return await StudyNotificationNative.stop();
    } catch {
      return { stopped: false };
    }
  },

  async consumePendingOpenTarget(isAndroidOverride?: boolean): Promise<string | null> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return null;
    try {
      const res = await StudyNotificationNative.consumePendingOpenTarget();
      return typeof res?.openTarget === 'string' && res.openTarget.trim().length > 0
        ? res.openTarget.trim()
        : null;
    } catch {
      return null;
    }
  },

  async consumePendingAction(
    isAndroidOverride?: boolean,
  ): Promise<PendingStudyNotificationAction | null> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return null;
    try {
      const res = await StudyNotificationNative.consumePendingAction();
      if (!res?.hasPending || typeof res.action !== 'string') {
        return null;
      }
      const action = res.action as StudyNotificationActionType;
      if (!VALID_NOTIFICATION_ACTIONS.has(action)) {
        return null;
      }
      const actionAtMs = isFinitePositive(res.actionAtMs) ? Math.round(res.actionAtMs) : Date.now();
      return {
        action,
        actionAtMs,
        sessionId: typeof res.sessionId === 'string' ? res.sessionId : undefined,
        isPaused: typeof res.isPaused === 'boolean' ? res.isPaused : undefined,
        isCountdown: typeof res.isCountdown === 'boolean' ? res.isCountdown : undefined,
        remainingMs: isFiniteNonNegative(res.remainingMs) ? Math.round(res.remainingMs) : undefined,
        elapsedMs: isFiniteNonNegative(res.elapsedMs) ? Math.round(res.elapsedMs) : undefined,
        targetEndMs: isFiniteNonNegative(res.targetEndMs) ? Math.round(res.targetEndMs) : undefined,
        startTimeMs: isFiniteNonNegative(res.startTimeMs) ? Math.round(res.startTimeMs) : undefined,
      };
    } catch {
      return null;
    }
  },

  async getStatus(isAndroidOverride?: boolean): Promise<StudyNotificationStatus> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_STATUS;
    try {
      const res = await StudyNotificationNative.getStatus();
      const sdkInt = typeof res.sdkInt === 'number' ? res.sdkInt : 0;
      const canPostPromoted = Boolean(res.canPostPromoted ?? res.canPromote);
      return {
        notificationsEnabled: Boolean(res.notificationsEnabled),
        canPostPromoted,
        canPromote: canPostPromoted,
        hasPromotableCharacteristics: Boolean(res.hasPromotableCharacteristics),
        isPromotedOngoing: Boolean(res.isPromotedOngoing),
        isAndroid16Plus:
          typeof res.isAndroid16Plus === 'boolean' ? res.isAndroid16Plus : sdkInt >= 36,
        sdkInt,
      };
    } catch {
      return NOOP_STATUS;
    }
  },

  async checkPromotionSupport(
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationPromotionSupport> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_PROMOTION_SUPPORT;
    try {
      return await StudyNotificationNative.checkPromotionSupport();
    } catch {
      return NOOP_PROMOTION_SUPPORT;
    }
  },

  async openNotificationSettings(
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationOpenSettingsResult> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) {
      return { opened: false };
    }
    try {
      return await StudyNotificationNative.openNotificationSettings();
    } catch {
      return { opened: false };
    }
  },

  async openPromotionSettings(
    isAndroidOverride?: boolean,
  ): Promise<StudyNotificationOpenSettingsResult> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) {
      return { opened: false, usedFallback: false };
    }
    try {
      return await StudyNotificationNative.openPromotionSettings();
    } catch {
      return { opened: false, usedFallback: false };
    }
  },

  addActionListener(
    listener: (event: StudyNotificationActionEvent) => void,
    isAndroidOverride?: boolean,
  ): () => void {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) {
      return () => {};
    }

    let disposed = false;
    let handle: PluginListenerHandle | null = null;

    void StudyNotificationNative.addListener('studyNotificationAction', (event) => {
      if (!disposed) {
        listener(event);
      }
    })
      .then((resolved) => {
        if (disposed) {
          void resolved.remove().catch(() => {});
        } else {
          handle = resolved;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      if (handle) {
        const toRemove = handle;
        handle = null;
        void toRemove.remove().catch(() => {});
      }
    };
  },
};
