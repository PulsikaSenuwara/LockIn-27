import { Capacitor } from '@capacitor/core';

export type AppRouteView = 'home' | 'subject' | 'study' | 'papers' | 'mcq-session' | 'planner';

export interface BackNavSnapshot {
  routeView: AppRouteView;
  mcqReturnTo?: 'subject' | 'papers';
  installModalOpen: boolean;
  settingsOpen: boolean;
  sessionLogOpen: boolean;
  authModalOpen: boolean;
  demoPaperGateOpen?: boolean;
  mcqModePickerOpen?: boolean;
  mcqTimeUpOpen?: boolean;
  mcqSubmitSheetOpen: boolean;
  mcqJumpGridOpen: boolean;
  mcqWiwaranaOpen: boolean;
  studyExitPromptOpen: boolean;
  studyQuickLogOpen: boolean;
  studyAudioPopoverOpen: boolean;
  studyElapsedWorkSeconds: number;
  plannerBlockModalOpen?: boolean;
  plannerTargetPopoverOpen?: boolean;
  plannerCopyPopoverOpen?: boolean;
}

export type BackAction =
  | 'close-install-modal'
  | 'close-settings-modal'
  | 'close-session-log-modal'
  | 'close-auth-modal'
  | 'close-demo-paper-gate'
  | 'close-mcq-mode-picker'
  | 'close-mcq-time-up'
  | 'close-mcq-submit-sheet'
  | 'close-mcq-jump-grid'
  | 'close-mcq-wiwarana'
  | 'close-study-exit-prompt'
  | 'close-study-quick-log'
  | 'close-study-audio-popover'
  | 'close-planner-block-modal'
  | 'close-planner-target-popover'
  | 'close-planner-copy-popover'
  | 'exit-mcq'
  | 'prompt-study-exit'
  | 'exit-study-discard'
  | 'exit-papers-to-subject'
  | 'exit-subject-to-home'
  | 'exit-planner-to-home'
  | 'allow-app-exit';

export const EMPTY_BACK_NAV_SNAPSHOT: BackNavSnapshot = {
  routeView: 'home',
  installModalOpen: false,
  settingsOpen: false,
  sessionLogOpen: false,
  authModalOpen: false,
  demoPaperGateOpen: false,
  mcqModePickerOpen: false,
  mcqTimeUpOpen: false,
  mcqSubmitSheetOpen: false,
  mcqJumpGridOpen: false,
  mcqWiwaranaOpen: false,
  studyExitPromptOpen: false,
  studyQuickLogOpen: false,
  studyAudioPopoverOpen: false,
  studyElapsedWorkSeconds: 0,
  plannerBlockModalOpen: false,
  plannerTargetPopoverOpen: false,
  plannerCopyPopoverOpen: false,
};

/**
 * Pure priority resolver for Android / browser back navigation in LockIn 27.
 *
 * Strict priority order:
 * 1. Close any open modal / sheet / popover / drawer first.
 * 2. Exit fullscreen MCQ Mode back to Past Papers / Subject (preserving draft).
 * 3. From fullscreen Study Mode, show the Leave Study Mode confirm when elapsed > 0
 *    (or safely exit when 0s) so logged study time is never lost.
 * 4. From Past Papers Hub -> Subject; from Subject -> Dashboard.
 * 5. Only allow the app to exit/minimize when on Dashboard with zero overlays open.
 */
export function resolveBackAction(snapshot: BackNavSnapshot): BackAction {
  // 1. Top-level modals (nested InstallAppModal closes before SettingsModal)
  if (snapshot.settingsOpen && snapshot.installModalOpen) {
    return 'close-install-modal';
  }
  if (snapshot.settingsOpen) {
    return 'close-settings-modal';
  }
  if (snapshot.sessionLogOpen) {
    return 'close-session-log-modal';
  }
  if (snapshot.authModalOpen) {
    return 'close-auth-modal';
  }
  if (snapshot.demoPaperGateOpen) {
    return 'close-demo-paper-gate';
  }
  if (snapshot.mcqModePickerOpen) {
    return 'close-mcq-mode-picker';
  }

  // 1b. MCQ Mode overlays & panels
  if (snapshot.routeView === 'mcq-session') {
    if (snapshot.mcqTimeUpOpen) return 'close-mcq-time-up';
    if (snapshot.mcqSubmitSheetOpen) return 'close-mcq-submit-sheet';
    if (snapshot.mcqJumpGridOpen) return 'close-mcq-jump-grid';
    if (snapshot.mcqWiwaranaOpen) return 'close-mcq-wiwarana';
    // 2. Exit fullscreen MCQ Mode
    return 'exit-mcq';
  }

  // 1c. Study Mode overlays & panels
  if (snapshot.routeView === 'study') {
    if (snapshot.studyExitPromptOpen) return 'close-study-exit-prompt';
    if (snapshot.studyQuickLogOpen) return 'close-study-quick-log';
    if (snapshot.studyAudioPopoverOpen) return 'close-study-audio-popover';
    // 3. Protect logged study time with exit confirm when elapsed > 0
    return snapshot.studyElapsedWorkSeconds > 0 ? 'prompt-study-exit' : 'exit-study-discard';
  }

  // 1d. Week Planner modals & popovers
  if (snapshot.routeView === 'planner') {
    if (snapshot.plannerBlockModalOpen) return 'close-planner-block-modal';
    if (snapshot.plannerTargetPopoverOpen) return 'close-planner-target-popover';
    if (snapshot.plannerCopyPopoverOpen) return 'close-planner-copy-popover';
    return 'exit-planner-to-home';
  }

  // 4. Past Papers Hub -> Subject -> Dashboard
  if (snapshot.routeView === 'papers') {
    return 'exit-papers-to-subject';
  }
  if (snapshot.routeView === 'subject') {
    return 'exit-subject-to-home';
  }

  // 5. Idle Dashboard with zero open overlays -> allow app exit/minimize
  return 'allow-app-exit';
}

/**
 * Returns true whenever a back press should be intercepted inside the app
 * instead of exiting/minimizing the PWA or Android APK.
 */
export function shouldArmHistoryGuard(snapshot: BackNavSnapshot): boolean {
  return resolveBackAction(snapshot) !== 'allow-app-exit';
}

/**
 * Computes the next snapshot immediately after executing a resolved BackAction
 * so history guard re-arming knows deterministically whether another back press
 * should still stay inside the app (even before React finishes committing state).
 */
export function predictNextBackNavSnapshot(
  snapshot: BackNavSnapshot,
  action: BackAction,
): BackNavSnapshot {
  switch (action) {
    case 'close-install-modal':
      return { ...snapshot, installModalOpen: false };
    case 'close-settings-modal':
      return { ...snapshot, settingsOpen: false, installModalOpen: false };
    case 'close-session-log-modal':
      return { ...snapshot, sessionLogOpen: false };
    case 'close-auth-modal':
      return { ...snapshot, authModalOpen: false };
    case 'close-demo-paper-gate':
      return { ...snapshot, demoPaperGateOpen: false };
    case 'close-mcq-mode-picker':
      return { ...snapshot, mcqModePickerOpen: false };
    case 'close-mcq-time-up':
      return { ...snapshot, mcqTimeUpOpen: false };
    case 'close-mcq-submit-sheet':
      return { ...snapshot, mcqSubmitSheetOpen: false };
    case 'close-mcq-jump-grid':
      return { ...snapshot, mcqJumpGridOpen: false };
    case 'close-mcq-wiwarana':
      return { ...snapshot, mcqWiwaranaOpen: false };
    case 'close-study-exit-prompt':
      return { ...snapshot, studyExitPromptOpen: false };
    case 'close-study-quick-log':
      return { ...snapshot, studyQuickLogOpen: false };
    case 'close-study-audio-popover':
      return { ...snapshot, studyAudioPopoverOpen: false };
    case 'close-planner-block-modal':
      return { ...snapshot, plannerBlockModalOpen: false };
    case 'close-planner-target-popover':
      return { ...snapshot, plannerTargetPopoverOpen: false };
    case 'close-planner-copy-popover':
      return { ...snapshot, plannerCopyPopoverOpen: false };
    case 'exit-mcq':
      return {
        ...snapshot,
        routeView: snapshot.mcqReturnTo === 'papers' ? 'papers' : 'subject',
        mcqTimeUpOpen: false,
        mcqSubmitSheetOpen: false,
        mcqJumpGridOpen: false,
        mcqWiwaranaOpen: false,
      };
    case 'prompt-study-exit':
      return { ...snapshot, studyExitPromptOpen: true };
    case 'exit-study-discard':
      return {
        ...snapshot,
        routeView: 'subject',
        studyExitPromptOpen: false,
        studyQuickLogOpen: false,
        studyAudioPopoverOpen: false,
      };
    case 'exit-papers-to-subject':
      return { ...snapshot, routeView: 'subject' };
    case 'exit-subject-to-home':
      return { ...snapshot, routeView: 'home' };
    case 'exit-planner-to-home':
      return {
        ...snapshot,
        routeView: 'home',
        plannerBlockModalOpen: false,
        plannerTargetPopoverOpen: false,
        plannerCopyPopoverOpen: false,
      };
    case 'allow-app-exit':
      return snapshot;
  }
}

export interface CapacitorListenerHandle {
  remove: () => void | Promise<void>;
}

export interface CapacitorAppPluginLike {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (event: { canGoBack?: boolean }) => void,
  ) => CapacitorListenerHandle | Promise<CapacitorListenerHandle>;
  minimizeApp?: () => void | Promise<void>;
  exitApp?: () => void | Promise<void>;
}

interface CapacitorWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      App?: CapacitorAppPluginLike;
    };
  };
}

/**
 * Safely registers the Capacitor native Android hardware/gesture backButton listener
 * when running inside a native Capacitor APK that includes the App plugin.
 *
 * - Never fails on web/PWA builds where @capacitor/app is not installed.
 * - Calls `onBackPressed()`: if it returns `true`, the back press was handled in-app.
 * - If it returns `false` (already on idle Dashboard with no overlays), minimizes or exits the app.
 */
export function registerCapacitorBackButton(
  onBackPressed: () => boolean,
  hostWindow: CapacitorWindowLike | undefined = typeof window !== 'undefined'
    ? (window as unknown as CapacitorWindowLike)
    : undefined,
): { registered: boolean; cleanup: () => void } {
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
  if (!isNative || typeof appPlugin?.addListener !== 'function') {
    return { registered: false, cleanup: () => {} };
  }

  let disposed = false;
  let resolvedHandle: CapacitorListenerHandle | null = null;

  try {
    const maybePromise = appPlugin.addListener('backButton', () => {
      const handled = onBackPressed();
      if (!handled) {
        if (typeof appPlugin.minimizeApp === 'function') {
          void appPlugin.minimizeApp();
        } else if (typeof appPlugin.exitApp === 'function') {
          void appPlugin.exitApp();
        }
      }
    });

    if (maybePromise && typeof (maybePromise as Promise<CapacitorListenerHandle>).then === 'function') {
      void (maybePromise as Promise<CapacitorListenerHandle>).then((handle) => {
        if (disposed) {
          void handle?.remove?.();
        } else {
          resolvedHandle = handle;
        }
      });
    } else {
      resolvedHandle = maybePromise as CapacitorListenerHandle;
    }
  } catch {
    return { registered: false, cleanup: () => {} };
  }

  return {
    registered: true,
    cleanup: () => {
      disposed = true;
      if (resolvedHandle) {
        void resolvedHandle.remove();
        resolvedHandle = null;
      }
    },
  };
}
