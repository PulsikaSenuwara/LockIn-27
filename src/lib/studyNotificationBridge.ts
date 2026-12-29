import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { formatTimerClock } from './time';
import { isCapacitorAndroid } from './widgetBridge';

export type StudyNotificationMode = 'stopwatch' | 'countdown';
export type StudyNotificationActionType = 'pause' | 'resume' | 'finish' | 'dismissed';

export interface StudyNotificationPayload {
  sessionId: string;
  title: string;
  text: string;
  mode: StudyNotificationMode;
  isPaused: boolean;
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
  canPromote: boolean;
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
}

export interface LiveStudyNotificationRowState {
  statusLabel: 'Off' | 'Standard' | 'On';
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
  getStatus(): Promise<StudyNotificationStatus>;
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
  canPromote: false,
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
 * Pure helper mapping native Android notification + Live Update status into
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
  if (status.isAndroid16Plus && !status.canPromote) {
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

  if (input.status.isAndroid16Plus && !input.status.canPromote) {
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
  unitCodeLabel?: string | null;
  presetLabel: string;
  phase: 'work' | 'break';
  isRunning: boolean;
  elapsedWorkMs: number;
  phaseElapsedMs: number;
  targetDurationMs: number | null;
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
 * Android 16 Live Updates-compatible notification payload (no custom RemoteViews).
 */
export function buildStudyNotificationPayload(
  input: BuildStudyNotificationPayloadInput,
): StudyNotificationPayload {
  const nowMs = input.nowMs ?? Date.now();
  const safeElapsedWorkMs = Math.max(0, Math.floor(input.elapsedWorkMs));
  const safePhaseElapsedMs = Math.max(0, Math.floor(input.phaseElapsedMs));
  const isCountdown = input.targetDurationMs !== null && input.targetDurationMs > 0;
  const mode: StudyNotificationMode = isCountdown ? 'countdown' : 'stopwatch';

  const unitTag = input.unitCodeLabel?.trim();
  const title = unitTag ? `${input.subjectName} · ${unitTag}` : input.subjectName;
  const phaseLabel = formatCompactPhaseLabel(input.presetLabel, input.phase);

  const startedAtEpochMs = Math.max(0, nowMs - safeElapsedWorkMs);
  const remainingMs = isCountdown
    ? Math.max(0, input.targetDurationMs! - safePhaseElapsedMs)
    : 0;
  const endTimeEpochMs = nowMs + remainingMs;

  let text: string;
  if (input.isRunning) {
    text = input.phase === 'break' ? 'Break · In progress' : `${phaseLabel} · Locked in`;
  } else if (isCountdown) {
    const targetSec = Math.floor(input.targetDurationMs! / 1000);
    const elapsedSec = Math.floor(safePhaseElapsedMs / 1000);
    const displayRemainingSec = Math.max(0, targetSec - elapsedSec);
    text = `${phaseLabel} · Paused · ${formatTimerClock(displayRemainingSec)} left`;
  } else {
    const elapsedSec = Math.floor(safeElapsedWorkMs / 1000);
    text = `${phaseLabel} · Paused · ${formatTimerClock(elapsedSec)}`;
  }

  return {
    sessionId: input.sessionId,
    title,
    text,
    mode,
    isPaused: !input.isRunning,
    startedAtEpochMs,
    endTimeEpochMs,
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

  async getStatus(isAndroidOverride?: boolean): Promise<StudyNotificationStatus> {
    if (!(isAndroidOverride ?? isCapacitorAndroid())) return NOOP_STATUS;
    try {
      const res = await StudyNotificationNative.getStatus();
      const sdkInt = typeof res.sdkInt === 'number' ? res.sdkInt : 0;
      return {
        notificationsEnabled: Boolean(res.notificationsEnabled),
        canPromote: Boolean(res.canPromote),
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
