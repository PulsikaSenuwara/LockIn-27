import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_BACK_NAV_SNAPSHOT,
  predictNextBackNavSnapshot,
  registerCapacitorBackButton,
  resolveBackAction,
  shouldArmHistoryGuard,
  type BackNavSnapshot,
  type CapacitorAppPluginLike,
} from './backNavigation';

function snap(patch: Partial<BackNavSnapshot>): BackNavSnapshot {
  return { ...EMPTY_BACK_NAV_SNAPSHOT, ...patch };
}

test('resolveBackAction allows app exit ONLY on idle Dashboard with zero overlays', () => {
  assert.equal(resolveBackAction(EMPTY_BACK_NAV_SNAPSHOT), 'allow-app-exit');
  assert.equal(shouldArmHistoryGuard(EMPTY_BACK_NAV_SNAPSHOT), false);
});

test('Priority 1: nested InstallAppModal closes before SettingsModal', () => {
  const s = snap({
    routeView: 'subject',
    settingsOpen: true,
    installModalOpen: true,
  });
  const first = resolveBackAction(s);
  assert.equal(first, 'close-install-modal');

  const afterFirst = predictNextBackNavSnapshot(s, first);
  assert.equal(shouldArmHistoryGuard(afterFirst), true);
  assert.equal(resolveBackAction(afterFirst), 'close-settings-modal');

  const afterSecond = predictNextBackNavSnapshot(afterFirst, 'close-settings-modal');
  assert.equal(resolveBackAction(afterSecond), 'exit-subject-to-home');
});

test('Priority 1: global modals close before leaving current view', () => {
  assert.equal(
    resolveBackAction(snap({ routeView: 'home', settingsOpen: true })),
    'close-settings-modal',
  );
  assert.equal(
    resolveBackAction(snap({ routeView: 'home', sessionLogOpen: true })),
    'close-session-log-modal',
  );
  assert.equal(
    resolveBackAction(snap({ routeView: 'home', authModalOpen: true })),
    'close-auth-modal',
  );
  assert.equal(
    shouldArmHistoryGuard(snap({ routeView: 'home', settingsOpen: true })),
    true,
  );
});

test('Priority 1 & 2: Mode Picker and MCQ Mode Time Up -> Submit Sheet -> Jump Grid -> Wiwarana -> exit', () => {
  const pickerOpen = snap({ routeView: 'subject', mcqModePickerOpen: true });
  assert.equal(resolveBackAction(pickerOpen), 'close-mcq-mode-picker');
  const afterPicker = predictNextBackNavSnapshot(pickerOpen, 'close-mcq-mode-picker');
  assert.equal(resolveBackAction(afterPicker), 'exit-subject-to-home');

  const s0 = snap({
    routeView: 'mcq-session',
    mcqTimeUpOpen: true,
    mcqSubmitSheetOpen: true,
    mcqJumpGridOpen: true,
    mcqWiwaranaOpen: true,
  });
  assert.equal(resolveBackAction(s0), 'close-mcq-time-up');

  const s0b = predictNextBackNavSnapshot(s0, 'close-mcq-time-up');
  assert.equal(resolveBackAction(s0b), 'close-mcq-submit-sheet');

  const s1 = predictNextBackNavSnapshot(s0b, 'close-mcq-submit-sheet');
  assert.equal(resolveBackAction(s1), 'close-mcq-jump-grid');

  const s2 = predictNextBackNavSnapshot(s1, 'close-mcq-jump-grid');
  assert.equal(resolveBackAction(s2), 'close-mcq-wiwarana');

  const s3 = predictNextBackNavSnapshot(s2, 'close-mcq-wiwarana');
  assert.equal(resolveBackAction(s3), 'exit-mcq');

  const s4 = predictNextBackNavSnapshot(s3, 'exit-mcq');
  assert.equal(shouldArmHistoryGuard(s4), true);
  assert.equal(resolveBackAction(s4), 'exit-subject-to-home');

  const fromPapers = snap({ routeView: 'mcq-session', mcqReturnTo: 'papers' });
  const afterExitFromPapers = predictNextBackNavSnapshot(fromPapers, 'exit-mcq');
  assert.equal(afterExitFromPapers.routeView, 'papers');
  assert.equal(resolveBackAction(afterExitFromPapers), 'exit-papers-to-subject');
});

test('Priority 1 & 3: Study Mode closes popovers first, prompts exit when elapsed > 0, discards when elapsed === 0', () => {
  const withOverlays = snap({
    routeView: 'study',
    studyExitPromptOpen: true,
    studyQuickLogOpen: true,
    studyAudioPopoverOpen: true,
    studyElapsedWorkSeconds: 120,
  });
  assert.equal(resolveBackAction(withOverlays), 'close-study-exit-prompt');

  const afterExitPrompt = predictNextBackNavSnapshot(withOverlays, 'close-study-exit-prompt');
  assert.equal(resolveBackAction(afterExitPrompt), 'close-study-quick-log');

  const afterQuickLog = predictNextBackNavSnapshot(afterExitPrompt, 'close-study-quick-log');
  assert.equal(resolveBackAction(afterQuickLog), 'close-study-audio-popover');

  const cleanRunning = predictNextBackNavSnapshot(afterQuickLog, 'close-study-audio-popover');
  assert.equal(resolveBackAction(cleanRunning), 'prompt-study-exit');
  assert.equal(shouldArmHistoryGuard(predictNextBackNavSnapshot(cleanRunning, 'prompt-study-exit')), true);

  const zeroElapsed = snap({
    routeView: 'study',
    studyElapsedWorkSeconds: 0,
  });
  assert.equal(resolveBackAction(zeroElapsed), 'exit-study-discard');
});

test('Week Planner closes Block modal -> Target popover -> Copy popover before returning to Dashboard', () => {
  const s0 = snap({
    routeView: 'planner',
    plannerBlockModalOpen: true,
    plannerTargetPopoverOpen: true,
    plannerCopyPopoverOpen: true,
  });
  assert.equal(resolveBackAction(s0), 'close-planner-block-modal');

  const s1 = predictNextBackNavSnapshot(s0, 'close-planner-block-modal');
  assert.equal(resolveBackAction(s1), 'close-planner-target-popover');

  const s2 = predictNextBackNavSnapshot(s1, 'close-planner-target-popover');
  assert.equal(resolveBackAction(s2), 'close-planner-copy-popover');

  const s3 = predictNextBackNavSnapshot(s2, 'close-planner-copy-popover');
  assert.equal(resolveBackAction(s3), 'exit-planner-to-home');

  const s4 = predictNextBackNavSnapshot(s3, 'exit-planner-to-home');
  assert.equal(s4.routeView, 'home');
  assert.equal(resolveBackAction(s4), 'allow-app-exit');
});

test('Priority 4 & 5: Past Papers Hub -> Subject -> Dashboard -> allow app exit', () => {
  const onPapers = snap({ routeView: 'papers' });
  assert.equal(resolveBackAction(onPapers), 'exit-papers-to-subject');

  const onSubject = predictNextBackNavSnapshot(onPapers, 'exit-papers-to-subject');
  assert.equal(resolveBackAction(onSubject), 'exit-subject-to-home');
  assert.equal(shouldArmHistoryGuard(onSubject), true);

  const onHome = predictNextBackNavSnapshot(onSubject, 'exit-subject-to-home');
  assert.equal(resolveBackAction(onHome), 'allow-app-exit');
  assert.equal(shouldArmHistoryGuard(onHome), false);
});

test('registerCapacitorBackButton safely no-ops when Capacitor App plugin is absent', () => {
  const res = registerCapacitorBackButton(() => true, {});
  assert.equal(res.registered, false);
  res.cleanup();
});

test('registerCapacitorBackButton invokes native minimizeApp only when back is unhandled', () => {
  const listeners: Array<(event: { canGoBack?: boolean }) => void> = [];
  let minimizeCalls = 0;
  let removeCalls = 0;
  let shouldHandle = true;

  const mockApp: CapacitorAppPluginLike = {
    addListener: (_name, fn) => {
      listeners.push(fn);
      return {
        remove: () => {
          removeCalls += 1;
        },
      };
    },
    minimizeApp: () => {
      minimizeCalls += 1;
    },
  };

  const reg = registerCapacitorBackButton(
    () => shouldHandle,
    {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { App: mockApp },
      },
    },
  );

  assert.equal(reg.registered, true);
  assert.equal(listeners.length, 1);

  // Handled in-app -> must NOT minimize
  listeners[0]({ canGoBack: false });
  assert.equal(minimizeCalls, 0);

  // Unhandled (idle Dashboard) -> calls minimizeApp
  shouldHandle = false;
  listeners[0]({ canGoBack: false });
  assert.equal(minimizeCalls, 1);

  reg.cleanup();
  assert.equal(removeCalls, 1);
});
