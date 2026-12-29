import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudyNotificationPayload,
  reconcileStudySnapshotFromNativeAction,
  resolveLiveStudyNotificationBanner,
  resolveLiveStudyNotificationRowState,
  studyNotificationBridge,
} from './studyNotificationBridge';
import { evaluateStudyWallClock, type ActiveStudyTimerSnapshot } from './wallClockTimer';

describe('buildStudyNotificationPayload', () => {
  it('builds a running stopwatch payload with exact startTimeMs <= nowMs and omits shortLabel so live chronometer shows', () => {
    const now = 1_750_000_000_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-1',
      subject: 'physics',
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
    assert.equal(payload.subject, 'physics');
    assert.equal(payload.title, 'Physics');
    assert.equal(payload.text, 'Stopwatch · Locked in');
    assert.equal(payload.shortLabel, undefined);
    assert.equal('shortLabel' in payload, false);
    assert.equal(payload.mode, 'stopwatch');
    assert.equal(payload.isPaused, false);
    assert.equal(payload.startTimeMs, now - (12 * 60 * 1000 + 34_000));
    assert.ok(payload.startTimeMs <= now);
    assert.equal(payload.startedAtEpochMs, payload.startTimeMs);
  });

  it('builds a running 50/10 countdown payload with exact targetEndMs and omits shortLabel', () => {
    const now = 1_750_000_000_000;
    const targetMs = 50 * 60 * 1000;
    const phaseElapsedMs = 11 * 60 * 1000 + 45_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-2',
      subject: 'chemistry',
      subjectName: 'Chemistry',
      presetLabel: '50 / 10',
      phase: 'work',
      isRunning: true,
      elapsedWorkMs: phaseElapsedMs,
      phaseElapsedMs,
      targetDurationMs: targetMs,
      nowMs: now,
    });

    assert.equal(payload.subject, 'chemistry');
    assert.equal(payload.title, 'Chemistry');
    assert.equal(payload.text, '50/10 Focus · Locked in');
    assert.equal(payload.shortLabel, undefined);
    assert.equal(payload.mode, 'countdown');
    assert.equal(payload.isPaused, false);
    assert.equal(payload.targetEndMs, now + (targetMs - phaseElapsedMs));
    assert.equal(payload.endTimeEpochMs, payload.targetEndMs);
  });

  it('shows Time\'s up with Done shortLabel and disables chronometer when countdown has <= 1000ms remaining', () => {
    const now = 1_750_000_000_000;
    const targetMs = 25 * 60 * 1000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-ended',
      subject: 'biology',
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
    assert.equal(payload.shortLabel, 'Done');
    assert.equal(payload.isPaused, true);
    assert.equal(payload.targetEndMs, now);
  });

  it('builds a paused countdown payload showing Paused · MM:SS and Paused shortLabel', () => {
    const now = 1_750_000_000_000;
    const targetMs = 50 * 60 * 1000;
    const phaseElapsedMs = 11 * 60 * 1000 + 45_000; // 38:15 remaining
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-3',
      subject: 'biology',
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
    assert.equal(payload.modeLabel, '50/10 Focus · Locked in');
    assert.equal(payload.shortLabel, 'Paused');
    assert.equal(payload.mode, 'countdown');
    assert.equal(payload.isPaused, true);
  });

  it('builds a paused stopwatch payload showing Paused · MM:SS and Paused shortLabel', () => {
    const now = 1_750_000_000_000;
    const payload = buildStudyNotificationPayload({
      sessionId: 'sess-4',
      subject: 'physics',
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
    assert.equal(payload.shortLabel, 'Paused');
    assert.equal(payload.mode, 'stopwatch');
    assert.equal(payload.isPaused, true);
  });

  it('builds a running and paused break countdown payload', () => {
    const now = 1_750_000_000_000;
    const breakTargetMs = 10 * 60 * 1000;

    const runningBreak = buildStudyNotificationPayload({
      sessionId: 'sess-5',
      subject: 'chemistry',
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
    assert.equal(runningBreak.shortLabel, undefined);
    assert.equal(runningBreak.mode, 'countdown');
    assert.equal(runningBreak.targetEndMs, now + 8 * 60 * 1000);

    const pausedBreak = buildStudyNotificationPayload({
      sessionId: 'sess-5',
      subject: 'chemistry',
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
    assert.equal(pausedBreak.shortLabel, 'Paused');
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

    const pendingAction = await studyNotificationBridge.consumePendingAction(false);
    assert.equal(pendingAction, null);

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

describe('reconcileStudySnapshotFromNativeAction', () => {
  const MIN = 60 * 1000;
  const POMO_50 = { workSeconds: 50 * 60, breakSeconds: 10 * 60 };
  const POMO_25 = { workSeconds: 25 * 60, breakSeconds: 5 * 60 };
  const STOPWATCH = { workSeconds: null, breakSeconds: 0 };

  function makeCountdownSnapshot(
    overrides: Partial<ActiveStudyTimerSnapshot> = {},
  ): ActiveStudyTimerSnapshot {
    const start = 1_750_000_000_000;
    return {
      version: 1,
      mode: 'study',
      subject: 'physics',
      unitId: null,
      preset: 'pomo50',
      intention: '',
      phase: 'work',
      startedAt: start,
      accumulatedMs: 0,
      accumulatedWorkMs: 0,
      targetDurationMs: 50 * MIN,
      isRunning: true,
      sessionStartedAtIso: '2026-06-15T10:00:00.000Z',
      completedOnce: false,
      paperId: null,
      updatedAt: start,
      ...overrides,
    };
  }

  it('reconciles a background native Pause at T+5m when app resumes at T+15m without crediting idle time', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({ startedAt: t0, updatedAt: t0 });

    const reconciled = reconcileStudySnapshotFromNativeAction(
      snap,
      POMO_50,
      {
        action: 'pause',
        actionAtMs: t0 + 5 * MIN,
        sessionId: snap.sessionStartedAtIso,
        isPaused: true,
        isCountdown: true,
        remainingMs: 45 * MIN,
        elapsedMs: 5 * MIN,
      },
      t0 + 15 * MIN,
    );

    assert.equal(reconciled.isRunning, false);
    assert.equal(reconciled.startedAt, null);
    assert.equal(reconciled.accumulatedMs, 5 * MIN);
    assert.equal(reconciled.accumulatedWorkMs, 5 * MIN);

    const evaluatedAtResume = evaluateStudyWallClock(reconciled, POMO_50, t0 + 15 * MIN);
    assert.equal(evaluatedAtResume.elapsedWorkMs, 5 * MIN);
    assert.equal(evaluatedAtResume.remainingMs, 45 * MIN);
  });

  it('reconciles Pause (T+5m) -> Resume (T+10m) tapped while WebView was frozen so paused 5m are excluded', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({ startedAt: t0, updatedAt: t0 });

    // User tapped Pause at T+5m (45m remaining), then Resume at T+10m (targetEndMs = T+55m).
    // WebView only wakes at T+15m and consumes the latest pending action (resume at T+10m).
    const reconciled = reconcileStudySnapshotFromNativeAction(
      snap,
      POMO_50,
      {
        action: 'resume',
        actionAtMs: t0 + 10 * MIN,
        sessionId: snap.sessionStartedAtIso,
        isPaused: false,
        isCountdown: true,
        remainingMs: 45 * MIN,
        targetEndMs: t0 + 55 * MIN,
      },
      t0 + 15 * MIN,
    );

    assert.equal(reconciled.isRunning, true);
    assert.equal(reconciled.startedAt, t0 + 10 * MIN);
    assert.equal(reconciled.accumulatedMs, 5 * MIN);
    assert.equal(reconciled.accumulatedWorkMs, 5 * MIN);

    // At T+15m: 5m before pause + 5m after resume = 10m studied, 40m remaining (matches native targetEndMs)
    const evaluatedAtResume = evaluateStudyWallClock(reconciled, POMO_50, t0 + 15 * MIN);
    assert.equal(evaluatedAtResume.elapsedWorkMs, 10 * MIN);
    assert.equal(evaluatedAtResume.remainingMs, 40 * MIN);
  });

  it('does not falsely flip Pomodoro phase when paused past original 25m deadline and resumed later', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({
      preset: 'pomo25',
      targetDurationMs: 25 * MIN,
      startedAt: t0,
      updatedAt: t0,
    });

    // Paused at T+20m (5m remaining), resumed at T+40m (targetEndMs = T+45m), app opened at T+41m
    const reconciled = reconcileStudySnapshotFromNativeAction(
      snap,
      POMO_25,
      {
        action: 'resume',
        actionAtMs: t0 + 40 * MIN,
        sessionId: snap.sessionStartedAtIso,
        isPaused: false,
        isCountdown: true,
        remainingMs: 5 * MIN,
        targetEndMs: t0 + 45 * MIN,
      },
      t0 + 41 * MIN,
    );

    assert.equal(reconciled.phase, 'work');
    assert.equal(reconciled.isRunning, true);
    assert.equal(reconciled.accumulatedMs, 20 * MIN);
    assert.equal(reconciled.accumulatedWorkMs, 20 * MIN);

    const evaluatedAtOpen = evaluateStudyWallClock(reconciled, POMO_25, t0 + 41 * MIN);
    assert.equal(evaluatedAtOpen.snapshot.phase, 'work');
    assert.equal(evaluatedAtOpen.remainingMs, 4 * MIN);
    assert.equal(evaluatedAtOpen.elapsedWorkMs, 21 * MIN);
  });

  it('reconciles Stopwatch native Pause and Resume accurately with exact startTimeMs', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({
      preset: 'stopwatch',
      targetDurationMs: null,
      startedAt: t0,
      updatedAt: t0,
    });

    // Paused at T+5m, resumed at T+10m (native startTimeMs = T+5m so now - startTimeMs excludes 5m pause)
    const reconciled = reconcileStudySnapshotFromNativeAction(
      snap,
      STOPWATCH,
      {
        action: 'resume',
        actionAtMs: t0 + 10 * MIN,
        sessionId: snap.sessionStartedAtIso,
        isPaused: false,
        isCountdown: false,
        elapsedMs: 5 * MIN,
        startTimeMs: t0 + 5 * MIN,
      },
      t0 + 15 * MIN,
    );

    assert.equal(reconciled.isRunning, true);
    assert.equal(reconciled.startedAt, t0 + 10 * MIN);
    assert.equal(reconciled.accumulatedMs, 5 * MIN);
    assert.equal(reconciled.accumulatedWorkMs, 5 * MIN);

    const evaluated = evaluateStudyWallClock(reconciled, STOPWATCH, t0 + 15 * MIN);
    assert.equal(evaluated.elapsedWorkMs, 10 * MIN);
  });

  it('reconciles background native Finish at T+8m when app opens at T+20m to log exact 8m', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({ startedAt: t0, updatedAt: t0 });

    const reconciled = reconcileStudySnapshotFromNativeAction(
      snap,
      POMO_50,
      {
        action: 'finish',
        actionAtMs: t0 + 8 * MIN,
        sessionId: snap.sessionStartedAtIso,
        isPaused: true,
        isCountdown: true,
        remainingMs: 42 * MIN,
        elapsedMs: 8 * MIN,
      },
      t0 + 20 * MIN,
    );

    assert.equal(reconciled.isRunning, false);
    assert.equal(reconciled.startedAt, null);
    assert.equal(reconciled.accumulatedWorkMs, 8 * MIN);

    const evaluatedAtOpen = evaluateStudyWallClock(reconciled, POMO_50, t0 + 20 * MIN);
    assert.equal(evaluatedAtOpen.elapsedWorkMs, 8 * MIN);
  });

  it('ignores stale native actions belonging to a different sessionId', () => {
    const t0 = 1_750_000_000_000;
    const snap = makeCountdownSnapshot({ startedAt: t0, updatedAt: t0 });

    const result = reconcileStudySnapshotFromNativeAction(
      snap,
      POMO_50,
      {
        action: 'pause',
        actionAtMs: t0 + 5 * MIN,
        sessionId: '2026-06-14T08:00:00.000Z',
        isPaused: true,
        isCountdown: true,
        remainingMs: 45 * MIN,
      },
      t0 + 10 * MIN,
    );

    assert.equal(result, snap);
  });
});
