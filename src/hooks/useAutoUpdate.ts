import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  INITIAL_CHECK_DELAY_MS,
  LAST_AUTO_RELOAD_AT_KEY,
  PENDING_RESUME_DELAY_MS,
  POLL_INTERVAL_MS,
  RELOADED_FOR_BUILD_KEY,
  RELOAD_TOAST_DELAY_MS,
  SW_UPDATE_TIMEOUT_MS,
  clearReloadLockIfUpdated,
  evaluateAutoReloadGuards,
  parseRemoteBuildId,
  shouldEnableAutoUpdate,
  shouldThrottleVisibilityCheck,
} from '../lib/autoUpdate';

export interface AutoUpdateState {
  /** True when a new deployment is detected while the user is in a busy session (MCQ / Study / Upload) */
  updatePending: boolean;
  /** True during the brief ~600ms monochrome toast right before reloading */
  isUpdating: boolean;
}

function getSafeSessionStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getSafeLocalStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getCurrentBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : '';
  } catch {
    return '';
  }
}

function isNativeCapacitorRuntime(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Best-effort Service Worker update + SKIP_WAITING activation bounded by a strict timeout
 * so reload is never blocked if a SW is slow or unresponsive.
 */
async function updateAndActivateServiceWorker(timeoutMs: number): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  const task = (async () => {
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) return;
      try {
        await registration.update();
      } catch {
        // Ignore network/offline SW update error
      }
      if (registration.waiting) {
        registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch {
      // Ignore SW access failure
    }
  })();

  let timeoutId: number | null = null;
  const timeoutPromise = new Promise<void>((resolve) => {
    timeoutId = window.setTimeout(resolve, timeoutMs);
  });

  try {
    await Promise.race([task, timeoutPromise]);
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

/**
 * Root-level, zero-loop auto-update hook.
 * Mount EXACTLY ONCE in App.tsx.
 *
 * - Polls `/version.json?t=...` gently in production web, PWA, and live-URL Capacitor APK builds.
 * - Completely disabled in dev mode and inside Capacitor when loading bundled local assets.
 * - Enforces 4 anti-reload-loop guards (same-build sessionStorage lock, 5-minute localStorage
 *   cooldown, clear-on-success on mount, and single-shot ref lock).
 * - Never interrupts MCQ Mode, active Study/Focus Mode sessions, or Admin ZIP uploads.
 */
export function useAutoUpdate(isBusySession: boolean): AutoUpdateState {
  const [updatePending, setUpdatePending] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const isBusyRef = useRef(isBusySession);
  isBusyRef.current = isBusySession;

  const pendingRemoteBuildIdRef = useRef<string | null>(null);
  const isReloadingRef = useRef(false);
  const inFlightCheckRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const pendingResumeTimerRef = useRef<number | null>(null);
  const reloadToastTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const triggerGuardedReload = useCallback(async (remoteBuildId: string) => {
    // Guard 4: single-shot lock prevents concurrent checks from firing two reloads
    if (isReloadingRef.current) return;

    const currentBuildId = getCurrentBuildId();
    const sessionStore = getSafeSessionStorage();
    const localStore = getSafeLocalStorage();

    let reloadedForBuild: string | null = null;
    let lastAutoReloadAtRaw: string | null = null;
    try {
      reloadedForBuild = sessionStore?.getItem(RELOADED_FOR_BUILD_KEY) ?? null;
      lastAutoReloadAtRaw = localStore?.getItem(LAST_AUTO_RELOAD_AT_KEY) ?? null;
    } catch {
      // Ignore storage read errors
    }

    const decision = evaluateAutoReloadGuards({
      currentBuildId,
      remoteBuildId,
      reloadedForBuild,
      lastAutoReloadAtRaw,
      nowMs: Date.now(),
    });

    if (!decision.allowed) {
      pendingRemoteBuildIdRef.current = null;
      if (mountedRef.current) {
        setUpdatePending(false);
      }
      return;
    }

    isReloadingRef.current = true;
    pendingRemoteBuildIdRef.current = null;

    // Step 1: Write anti-loop guards before reloading
    try {
      sessionStore?.setItem(RELOADED_FOR_BUILD_KEY, remoteBuildId);
    } catch {
      // Ignore storage quota/restriction errors
    }
    try {
      localStore?.setItem(LAST_AUTO_RELOAD_AT_KEY, String(Date.now()));
    } catch {
      // Ignore storage quota/restriction errors
    }

    // Step 2: Show brief clean monochrome toast
    if (mountedRef.current) {
      setUpdatePending(false);
      setIsUpdating(true);
    }

    // Step 3: Trigger SW update + SKIP_WAITING (bounded to 800ms) alongside the ~600ms toast
    const toastStart = Date.now();
    await updateAndActivateServiceWorker(SW_UPDATE_TIMEOUT_MS);

    const remainingToastMs = Math.max(0, RELOAD_TOAST_DELAY_MS - (Date.now() - toastStart));
    reloadToastTimerRef.current = window.setTimeout(() => {
      reloadToastTimerRef.current = null;
      window.location.reload();
    }, remainingToastMs);
  }, []);

  const checkForUpdate = useCallback(async () => {
    if (isReloadingRef.current || inFlightCheckRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const currentBuildId = getCurrentBuildId();
    if (!currentBuildId) return;

    inFlightCheckRef.current = true;
    lastCheckAtRef.current = Date.now();

    try {
      const response = await fetch(`/version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      });
      if (!response.ok) return;

      let json: unknown;
      try {
        json = await response.json();
      } catch {
        return;
      }

      const remoteBuildId = parseRemoteBuildId(json);
      if (!remoteBuildId || remoteBuildId === currentBuildId) return;

      // Evaluate Guards 1 & 2 before queueing or triggering reload
      const sessionStore = getSafeSessionStorage();
      const localStore = getSafeLocalStorage();
      let reloadedForBuild: string | null = null;
      let lastAutoReloadAtRaw: string | null = null;
      try {
        reloadedForBuild = sessionStore?.getItem(RELOADED_FOR_BUILD_KEY) ?? null;
        lastAutoReloadAtRaw = localStore?.getItem(LAST_AUTO_RELOAD_AT_KEY) ?? null;
      } catch {
        // Ignore storage read errors
      }

      const decision = evaluateAutoReloadGuards({
        currentBuildId,
        remoteBuildId,
        reloadedForBuild,
        lastAutoReloadAtRaw,
        nowMs: Date.now(),
      });
      if (!decision.allowed) return;

      if (isBusyRef.current) {
        pendingRemoteBuildIdRef.current = remoteBuildId;
        if (mountedRef.current) {
          setUpdatePending(true);
        }
        return;
      }

      await triggerGuardedReload(remoteBuildId);
    } catch {
      // Silently ignore network/offline errors; never retry in a tight loop
    } finally {
      inFlightCheckRef.current = false;
    }
  }, [triggerGuardedReload]);

  // Mount-once poller + visibility listener + Guard 3 clear-on-success + StrictMode-safe cleanup
  useEffect(() => {
    mountedRef.current = true;

    const currentBuildId = getCurrentBuildId();
    // Guard 3: clear session lock once the updated bundle is actually running
    clearReloadLockIfUpdated(currentBuildId, getSafeSessionStorage());

    const enabled = shouldEnableAutoUpdate({
      isDev: Boolean(import.meta.env.DEV),
      isNativeCapacitor: isNativeCapacitorRuntime(),
      protocol: typeof window !== 'undefined' ? window.location.protocol : '',
      hostname: typeof window !== 'undefined' ? window.location.hostname : '',
      currentBuildId,
    });

    if (!enabled) {
      return () => {
        mountedRef.current = false;
      };
    }

    // 1. Check once ~15 seconds after initial mount
    const initialTimer = window.setTimeout(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void checkForUpdate();
      }
    }, INITIAL_CHECK_DELAY_MS);

    // 2. Check on tab focus / Android resume (throttled to at most once per 60 seconds)
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (navigator.onLine === false) return;
      if (shouldThrottleVisibilityCheck(lastCheckAtRef.current, Date.now())) return;
      void checkForUpdate();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // 3. Gentle 3-minute interval while visible & online
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (navigator.onLine === false) return;
      void checkForUpdate();
    }, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (pendingResumeTimerRef.current !== null) {
        window.clearTimeout(pendingResumeTimerRef.current);
        pendingResumeTimerRef.current = null;
      }
      if (reloadToastTimerRef.current !== null) {
        window.clearTimeout(reloadToastTimerRef.current);
        reloadToastTimerRef.current = null;
      }
    };
  }, [checkForUpdate]);

  // When a pending update was deferred during a busy session, refresh ~1s after the session ends
  useEffect(() => {
    if (pendingResumeTimerRef.current !== null) {
      window.clearTimeout(pendingResumeTimerRef.current);
      pendingResumeTimerRef.current = null;
    }

    if (isBusySession || !updatePending || isReloadingRef.current) return;
    const remoteBuildId = pendingRemoteBuildIdRef.current;
    if (!remoteBuildId) return;

    pendingResumeTimerRef.current = window.setTimeout(() => {
      pendingResumeTimerRef.current = null;
      if (isBusyRef.current || isReloadingRef.current) return;
      void triggerGuardedReload(remoteBuildId);
    }, PENDING_RESUME_DELAY_MS);

    return () => {
      if (pendingResumeTimerRef.current !== null) {
        window.clearTimeout(pendingResumeTimerRef.current);
        pendingResumeTimerRef.current = null;
      }
    };
  }, [isBusySession, triggerGuardedReload, updatePending]);

  return {
    updatePending,
    isUpdating,
  };
}
