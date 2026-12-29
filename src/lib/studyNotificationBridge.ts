import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { formatTimerClock } from './time';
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
  title: string;
  text: string;
  shortLabel: string;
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
  sessionId?: string;
  openTarget?: string;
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

interface StudyNotificationNativePlugin {
  start(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  pause(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  resume(options: StudyNotificationPayload): Promise<StudyNotificationPostResult>;
  stop(): Promise<{ stopped: boolean }>;
  consumePendingOpenTarget(): Promise<{ openTarget: string | null }>;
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
 * Derives a compact (< 7 chars) status-bar chip label for Android 16 shortCriticalText.
 */
export function deriveStudyShortCriticalLabel(
  subjectName: string,
  phase: 'work' | 'break',
): string {
  if (phase === 'break') return 'BREAK';
  const lower = subjectName.trim().toLowerCase();
  if (lower.startsWith('bio')) return 'BIO';
  if (lower.startsWith('chem')) return 'CHEM';
  if (lower.startsWith('phys')) return 'PHYS';
  const cleaned = subjectName.trim().toUpperCase();
  if (!cleaned) return 'LOCK';
  return cleaned.slice(0, 6).trim() || 'LOCK';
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

  const cleanSubject = input.subjectName.trim().replace(/[\s\-–—]+$/, '') || 'LockIn 27';
  const phaseLabel = formatCompactPhaseLabel(input.presetLabel, input.phase);
  const shortLabel = deriveStudyShortCriticalLabel(cleanSubject, input.phase);

  // Exact epoch ms: startTimeMs is always <= nowMs; targetEndMs = nowMs + remainingMs
  const startTimeMs = Math.min(nowMs, Math.max(0, nowMs - safeElapsedWorkMs));
  const remainingMs = isCountdown
    ? Math.max(0, Math.floor(input.targetDurationMs!) - safePhaseElapsedMs)
    : 0;
  const targetEndMs = nowMs + remainingMs;
  const countdownReachedZero = isCountdown && remainingMs <= 1000;

  let text: string;
  if (countdownReachedZero && (input.completedOnce || input.isRunning)) {
    text = "Time's up";
  } else if (input.isRunning) {
    text = input.phase === 'break' ? 'Break · In progress' : `${phaseLabel} · Locked in`;
  } else if (isCountdown) {
    const targetSec = Math.floor(input.targetDurationMs! / 1000);
    const elapsedSec = Math.floor(safePhaseElapsedMs / 1000);
    const displayRemainingSec = Math.max(0, targetSec - elapsedSec);
    text =
      displayRemainingSec <= 0 && input.completedOnce
        ? "Time's up"
        : `Paused · ${formatTimerClock(displayRemainingSec)}`;
  } else {
    const elapsedSec = Math.floor(safeElapsedWorkMs / 1000);
    text = `Paused · ${formatTimerClock(elapsedSec)}`;
  }

  return {
    sessionId: input.sessionId,
    title: cleanSubject,
    text,
    shortLabel,
    mode,
    isPaused: !input.isRunning || countdownReachedZero,
    startTimeMs,
    targetEndMs,
    startedAtEpochMs: startTimeMs,
    endTimeEpochMs: targetEndMs,
  };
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
