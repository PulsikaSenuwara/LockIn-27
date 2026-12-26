export const RELOADED_FOR_BUILD_KEY = 'lockin27_reloaded_for_build';
export const LAST_AUTO_RELOAD_AT_KEY = 'lockin27_last_auto_reload_at';

export const AUTO_RELOAD_COOLDOWN_MS = 5 * 60 * 1000; // 300,000 ms (5 minutes)
export const INITIAL_CHECK_DELAY_MS = 15_000; // 15 seconds after initial mount
export const VISIBILITY_THROTTLE_MS = 60_000; // at most once per 60 seconds on tab/app resume
export const POLL_INTERVAL_MS = 3 * 60 * 1000; // gentle 3-minute interval while visible & online
export const PENDING_RESUME_DELAY_MS = 1_000; // ~1s after busy session finishes
export const RELOAD_TOAST_DELAY_MS = 600; // ~600ms monochrome toast before single reload
export const SW_UPDATE_TIMEOUT_MS = 800; // max 800ms wait for SW update / SKIP_WAITING
export const MIN_BUILD_ID_LENGTH = 6;

export interface AutoUpdateEnvInput {
  isDev: boolean;
  isNativeCapacitor: boolean;
  protocol: string;
  hostname: string;
  currentBuildId: string;
}

/**
 * Enables auto-update polling for production web, PWA, and live-URL Capacitor Android builds.
 * Disables completely in dev mode AND inside Capacitor when serving bundled local assets
 * (`capacitor:` protocol or `localhost` hostname).
 */
export function shouldEnableAutoUpdate({
  isDev,
  isNativeCapacitor,
  protocol,
  hostname,
  currentBuildId,
}: AutoUpdateEnvInput): boolean {
  if (isDev) return false;
  if (typeof currentBuildId !== 'string' || currentBuildId.trim().length < MIN_BUILD_ID_LENGTH) {
    return false;
  }
  if (isNativeCapacitor) {
    const normalizedProtocol = protocol.toLowerCase();
    const normalizedHost = hostname.toLowerCase();
    if (normalizedProtocol === 'capacitor:' || normalizedHost === 'localhost') {
      return false;
    }
  }
  return true;
}

/**
 * Validates the JSON payload returned by `/version.json`.
 * Returns a trimmed buildId string (length >= 6) or null if invalid.
 */
export function parseRemoteBuildId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const candidate = (payload as { buildId?: unknown }).buildId;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (trimmed.length < MIN_BUILD_ID_LENGTH) return null;
  return trimmed;
}

export type AutoReloadGuardReason =
  | 'ready'
  | 'up-to-date'
  | 'invalid-build-id'
  | 'same-build-lock'
  | 'cooldown-lock';

export interface AutoReloadGuardDecision {
  allowed: boolean;
  reason: AutoReloadGuardReason;
}

export interface AutoReloadGuardInput {
  currentBuildId: string;
  remoteBuildId: string | null;
  reloadedForBuild: string | null;
  lastAutoReloadAtRaw: string | null;
  nowMs: number;
}

/**
 * Evaluates anti-reload-loop guards before allowing an automatic page reload:
 * - Guard 1 (same-build lock): aborts if sessionStorage already recorded a reload for `remoteBuildId`.
 * - Guard 2 (cooldown lock): aborts if an auto-reload ran less than 5 minutes (300,000ms) ago.
 */
export function evaluateAutoReloadGuards({
  currentBuildId,
  remoteBuildId,
  reloadedForBuild,
  lastAutoReloadAtRaw,
  nowMs,
}: AutoReloadGuardInput): AutoReloadGuardDecision {
  if (!remoteBuildId || remoteBuildId.trim().length < MIN_BUILD_ID_LENGTH) {
    return { allowed: false, reason: 'invalid-build-id' };
  }

  const normalizedRemote = remoteBuildId.trim();
  const normalizedCurrent = currentBuildId.trim();
  if (normalizedRemote === normalizedCurrent) {
    return { allowed: false, reason: 'up-to-date' };
  }

  // Guard 1: same-build session lock
  if (reloadedForBuild !== null && reloadedForBuild === normalizedRemote) {
    return { allowed: false, reason: 'same-build-lock' };
  }

  // Guard 2: 5-minute cooldown lock
  if (lastAutoReloadAtRaw !== null && lastAutoReloadAtRaw.trim() !== '') {
    const lastReloadAt = Number(lastAutoReloadAtRaw);
    if (
      Number.isFinite(lastReloadAt) &&
      lastReloadAt > 0 &&
      nowMs - lastReloadAt < AUTO_RELOAD_COOLDOWN_MS
    ) {
      return { allowed: false, reason: 'cooldown-lock' };
    }
  }

  return { allowed: true, reason: 'ready' };
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

/**
 * Guard 3 (clear on success): on mount, if the running bundle matches the build ID
 * we previously reloaded for, clear the session lock so future deployments work cleanly.
 */
export function clearReloadLockIfUpdated(
  currentBuildId: string,
  storage: StorageLike | null,
): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(RELOADED_FOR_BUILD_KEY) === currentBuildId) {
      storage.removeItem(RELOADED_FOR_BUILD_KEY);
      return true;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return false;
}

export function shouldThrottleVisibilityCheck(
  lastCheckAtMs: number,
  nowMs: number,
): boolean {
  if (lastCheckAtMs <= 0) return false;
  return nowMs - lastCheckAtMs < VISIBILITY_THROTTLE_MS;
}
