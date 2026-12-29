import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudyNotificationPayload,
  deriveStudyShortCriticalLabel,
  resolveLiveStudyNotificationBanner,
  resolveLiveStudyNotificationRowState,
  studyNotificationBridge,
} from './studyNotificationBridge';

describe('deriveStudyShortCriticalLabel', () => {
  it('always returns concise labels under 7 characters for status bar chips', () => {
    assert.equal(deriveStudyShortCriticalLabel('Biology', 'work'), 'BIO');
    assert.equal(deriveStudyShortCriticalLabel('Chemistry', 'work'), 'CHEM');
    assert.equal(deriveStudyShortCriticalLabel('Physics', 'work'), 'PHYS');
    assert.equal(deriveStudyShortCriticalLabel('Chemistry', 'break'), 'BREAK');
    const custom = deriveStudyShortCriticalLabel('Mathematics', 'work');
    assert.ok(custom.length > 0 && custom.length < 7);
  });
});

describe('buildStudyNotificationPayload', () => {
  it('builds a running stopwatch payload with exact startTimeMs <= nowMs and clean subject title', () => {
    const now = 1_750_000_000_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-1',
      subjectName: 'Physics -',
      presetLabel: 'Stopwatch',
      phase: 'work',
      isRunning: true,
      elapsedWorkMs: 12 * 60 * 1000 + 34_000,
      phaseElapsedMs: 12 * 60 * 1000 + 34_000,
      targetDurationMs: null,
      nowMs: now,
    });

    assert.equal(payload.sessionId, 'sess-1');
    assert.equal(payload.title, 'Physics');
    assert.equal(payload.text, 'Stopwatch · Locked in');
    assert.equal(payload.shortLabel, 'PHYS');
    assert.equal(payload.mode, 'stopwatch');
    assert.equal(payload.isPaused, false);
    assert.equal(payload.startTimeMs, now - (12 * 60 * 1000 + 34_000));
    assert.ok(payload.startTimeMs <= now);
    assert.equal(payload.startedAtEpochMs, payload.startTimeMs);
  });

  it('builds a running 50/10 countdown payload with exact targetEndMs epoch milliseconds', () => {
    const now = 1_750_000_000_000;
    const targetMs = 50 * 60 * 1000;
    const phaseElapsedMs = 11 * 60 * 1000 + 45_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-2',
      subjectName: 'Chemistry',
      presetLabel: '50 / 10',
      phase: 'work',
      isRunning: true,
      elapsedWorkMs: phaseElapsedMs,
      phaseElapsedMs,
      targetDurationMs: targetMs,
      nowMs: now,
    });

    assert.equal(payload.title, 'Chemistry');
    assert.equal(payload.text, '50/10 Focus · Locked in');
    assert.equal(payload.shortLabel, 'CHEM');
    assert.equal(payload.mode, 'countdown');
    assert.equal(payload.isPaused, false);
    assert.equal(payload.targetEndMs, now + (targetMs - phaseElapsedMs));
    assert.equal(payload.endTimeEpochMs, payload.targetEndMs);
  });

  it('shows Time\'s up and disables chronometer when countdown has <= 1000ms remaining (never negative)', () => {
    const now = 1_750_000_000_000;
    const targetMs = 25 * 60 * 1000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-ended',
      subjectName: 'Biology',
      presetLabel: '25 / 5',
      phase: 'work',
      isRunning: true,
      elapsedWorkMs: targetMs,
      phaseElapsedMs: targetMs + 7_000,
      targetDurationMs: targetMs,
      completedOnce: true,
      nowMs: now,
    });

    assert.equal(payload.title, 'Biology');
    assert.equal(payload.text, "Time's up");
    assert.equal(payload.isPaused, true);
    assert.equal(payload.targetEndMs, now);
  });

  it('builds a paused countdown payload showing Paused · MM:SS', () => {
    const now = 1_750_000_000_000;
    const targetMs = 50 * 60 * 1000;
    const phaseElapsedMs = 11 * 60 * 1000 + 45_000; // 38:15 remaining
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-3',
      subjectName: 'Biology',
      presetLabel: '50 / 10',
      phase: 'work',
      isRunning: false,
      elapsedWorkMs: phaseElapsedMs,
      phaseElapsedMs,
      targetDurationMs: targetMs,
      nowMs: now,
    });

    assert.equal(payload.title, 'Biology');
    assert.equal(payload.text, 'Paused · 38:15');
    assert.equal(payload.mode, 'countdown');
    assert.equal(payload.isPaused, true);
  });

  it('builds a paused stopwatch payload showing Paused · MM:SS', () => {
    const now = 1_750_000_000_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-4',
      subjectName: 'Physics',
      presetLabel: 'Stopwatch',
      phase: 'work',
      isRunning: false,
      elapsedWorkMs: 14 * 60 * 1000 + 22_000,
      phaseElapsedMs: 14 * 60 * 1000 + 22_000,
      targetDurationMs: null,
      nowMs: now,
    });

    assert.equal(payload.text, 'Paused · 14:22');
    assert.equal(payload.mode, 'stopwatch');
    assert.equal(payload.isPaused, true);
  });

  it('builds a running and paused break countdown payload', () => {
    const now = 1_750_000_000_000;
    const breakTargetMs = 10 * 60 * 1000;

    const runningBreak = buildStudyNotificationPayload({
      sessionId: 'sess-5',
      subjectName: 'Chemistry',
      presetLabel: '50 / 10',
      phase: 'break',
      isRunning: true,
      elapsedWorkMs: 50 * 60 * 1000,
      phaseElapsedMs: 2 * 60 * 1000,
      targetDurationMs: breakTargetMs,
      nowMs: now,
    });
    assert.equal(runningBreak.text, 'Break · In progress');
    assert.equal(runningBreak.shortLabel, 'BREAK');
    assert.equal(runningBreak.mode, 'countdown');
    assert.equal(runningBreak.targetEndMs, now + 8 * 60 * 1000);

    const pausedBreak = buildStudyNotificationPayload({
      sessionId: 'sess-5',
      subjectName: 'Chemistry',
      presetLabel: '50 / 10',
      phase: 'break',
      isRunning: false,
      elapsedWorkMs: 50 * 60 * 1000,
      phaseElapsedMs: 2 * 60 * 1000,
      targetDurationMs: breakTargetMs,
      nowMs: now,
    });
    assert.equal(pausedBreak.text, 'Paused · 08:00');
    assert.equal(pausedBreak.isPaused, true);
  });
});

describe('resolveLiveStudyNotificationRowState', () => {
  it('shows Off with Enable button when notifications are disabled', () => {
    assert.deepEqual(
      resolveLiveStudyNotificationRowState({
        notificationsEnabled: false,
        canPostPromoted: false,
        canPromote: false,
        hasPromotableCharacteristics: false,
        isPromotedOngoing: false,
        isAndroid16Plus: true,
        sdkInt: 36,
      }),
      {
        statusLabel: 'Off',
        actionLabel: 'Enable',
        action: 'openNotificationSettings',
        isActive: false,
      },
    );
  });

  it('shows blocked diagnostic with Allow Live Updates button on Android 16+ when promotion is off', () => {
    assert.deepEqual(
      resolveLiveStudyNotificationRowState({
        notificationsEnabled: true,
        canPostPromoted: false,
        canPromote: false,
        hasPromotableCharacteristics: true,
        isPromotedOngoing: false,
        isAndroid16Plus: true,
        sdkInt: 36,
      }),
      {
        statusLabel: 'Live updates blocked in system settings',
        actionLabel: 'Allow Live Updates',
        action: 'openPromotionSettings',
        isActive: false,
      },
    );
  });

  it('shows Promoted: Ready or Promoted: Active on Android 16+ and On on older Android', () => {
    assert.deepEqual(
      resolveLiveStudyNotificationRowState({
        notificationsEnabled: true,
        canPostPromoted: true,
        canPromote: true,
        hasPromotableCharacteristics: true,
        isPromotedOngoing: false,
        isAndroid16Plus: true,
        sdkInt: 36,
      }),
      {
        statusLabel: 'Promoted: Ready',
        actionLabel: null,
        action: null,
        isActive: true,
      },
    );

    assert.deepEqual(
      resolveLiveStudyNotificationRowState({
        notificationsEnabled: true,
        canPostPromoted: true,
        canPromote: true,
        hasPromotableCharacteristics: true,
        isPromotedOngoing: true,
        isAndroid16Plus: true,
        sdkInt: 36,
      }),
      {
        statusLabel: 'Promoted: Active',
        actionLabel: null,
        action: null,
        isActive: true,
      },
    );

    assert.deepEqual(
      resolveLiveStudyNotificationRowState({
        notificationsEnabled: true,
        canPostPromoted: false,
        canPromote: false,
        hasPromotableCharacteristics: false,
        isPromotedOngoing: false,
        isAndroid16Plus: false,
        sdkInt: 35,
      }),
      {
        statusLabel: 'On',
        actionLabel: null,
        action: null,
        isActive: true,
      },
    );
  });
});

describe('resolveLiveStudyNotificationBanner', () => {
  it('hides banner on web/PWA/desktop, Demo Mode, dismissed state, or missing status', () => {
    const disabledStatus = {
      notificationsEnabled: false,
      canPostPromoted: false,
      canPromote: false,
      hasPromotableCharacteristics: false,
      isPromotedOngoing: false,
      isAndroid16Plus: true,
      sdkInt: 36,
    };

    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: false,
        isDemoMode: false,
        dismissed: false,
        status: disabledStatus,
      }).visible,
      false,
    );
    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: true,
        dismissed: false,
        status: disabledStatus,
      }).visible,
      false,
    );
    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: true,
        status: disabledStatus,
      }).visible,
      false,
    );
    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: false,
        status: null,
      }).visible,
      false,
    );
  });

  it('shows Enable live study timer banner when notifications are off in Android APK', () => {
    assert.deepEqual(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: false,
        status: {
          notificationsEnabled: false,
          canPostPromoted: false,
          canPromote: false,
          hasPromotableCharacteristics: false,
          isPromotedOngoing: false,
          isAndroid16Plus: false,
          sdkInt: 35,
        },
      }),
      {
        visible: true,
        title: 'Enable live study timer',
        subtext: 'Show your active session on the lock screen & Now Bar',
        action: 'openNotificationSettings',
      },
    );
  });

  it('shows Allow Live Updates banner on Android 16+ when notifications are on but promotion is off', () => {
    assert.deepEqual(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: false,
        status: {
          notificationsEnabled: true,
          canPostPromoted: false,
          canPromote: false,
          hasPromotableCharacteristics: true,
          isPromotedOngoing: false,
          isAndroid16Plus: true,
          sdkInt: 36,
        },
      }),
      {
        visible: true,
        title: 'Allow Live Updates',
        subtext: 'Pin your running study timer to the status bar & Now Bar',
        action: 'openPromotionSettings',
      },
    );
  });

  it('hides banner once enabled (promoted on Android 16+ or enabled on older Android)', () => {
    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: false,
        status: {
          notificationsEnabled: true,
          canPostPromoted: true,
          canPromote: true,
          hasPromotableCharacteristics: true,
          isPromotedOngoing: false,
          isAndroid16Plus: true,
          sdkInt: 36,
        },
      }).visible,
      false,
    );
    assert.equal(
      resolveLiveStudyNotificationBanner({
        isAndroidApk: true,
        isDemoMode: false,
        dismissed: false,
        status: {
          notificationsEnabled: true,
          canPostPromoted: false,
          canPromote: false,
          hasPromotableCharacteristics: false,
          isPromotedOngoing: false,
          isAndroid16Plus: false,
          sdkInt: 35,
        },
      }).visible,
      false,
    );
  });
});

describe('studyNotificationBridge web no-op safety', () => {
  it('gracefully no-ops all methods outside Capacitor Android', async () => {
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-web',
      subjectName: 'Biology',
      presetLabel: '25 / 5',
      phase: 'work',
      isRunning: true,
      elapsedWorkMs: 0,
      phaseElapsedMs: 0,
      targetDurationMs: 25 * 60 * 1000,
      nowMs: 1_750_000_000_000,
    });

    const started = await studyNotificationBridge.start(payload, false);
    assert.deepEqual(started, {
      posted: false,
      permissionGranted: false,
      promotedEligible: false,
    });

    const paused = await studyNotificationBridge.pause(payload, false);
    assert.equal(paused.posted, false);

    const resumed = await studyNotificationBridge.resume(payload, false);
    assert.equal(resumed.posted, false);

    const stopped = await studyNotificationBridge.stop(false);
    assert.deepEqual(stopped, { stopped: false });

    const pendingTarget = await studyNotificationBridge.consumePendingOpenTarget(false);
    assert.equal(pendingTarget, null);

    const status = await studyNotificationBridge.getStatus(false);
    assert.deepEqual(status, {
      notificationsEnabled: false,
      canPostPromoted: false,
      canPromote: false,
      hasPromotableCharacteristics: false,
      isPromotedOngoing: false,
      isAndroid16Plus: false,
      sdkInt: 0,
    });

    const support = await studyNotificationBridge.checkPromotionSupport(false);
    assert.deepEqual(support, {
      supported: false,
      canPostPromoted: false,
      notificationsEnabled: false,
      sdkInt: 0,
    });

    const openedNotif = await studyNotificationBridge.openNotificationSettings(false);
    assert.deepEqual(openedNotif, { opened: false });

    const openedPromo = await studyNotificationBridge.openPromotionSettings(false);
    assert.deepEqual(openedPromo, { opened: false, usedFallback: false });

    const unsubscribe = studyNotificationBridge.addActionListener(() => {}, false);
    assert.equal(typeof unsubscribe, 'function');
    unsubscribe();
  });
});
