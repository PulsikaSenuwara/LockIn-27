import { Capacitor, registerPlugin } from '@capacitor/core';
import type { WidgetSummaryResponse } from './widgetSummary';

export const WIDGET_TOKEN_SYNCED_USER_KEY = 'lockin_widget_token_synced_for_user';
export const ANDROID_HOME_WIDGET_LABEL = 'Android Home Widget';
export const DEFAULT_WIDGET_API_BASE_URL = 'https://lockin27.vercel.app';

export interface LockInWidgetConfig {
  apiBaseUrl: string;
  token: string;
}

interface LockInWidgetBridgePlugin {
  saveConfig(options: LockInWidgetConfig): Promise<{ saved: boolean }>;
  saveSummary(options: { summaryJson: string }): Promise<{ saved: boolean }>;
  clearConfig(): Promise<{ cleared: boolean }>;
  refreshWidget(): Promise<{ refreshed: boolean }>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const LockInWidgetBridge = registerPlugin<LockInWidgetBridgePlugin>('LockInWidgetBridge');

export function isNativeCapacitorPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isCapacitorAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function isUsableRemoteWidgetOrigin(candidate: string): boolean {
  if (!/^https:\/\//i.test(candidate)) return false;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves the production HTTPS API base URL for native Android widget background fetches.
 * Never returns localhost / capacitor:// origins (which always fail from Android AppWidgetProvider).
 */
export function resolveWidgetApiBaseUrl(overrideUrl?: string): string {
  const candidate = (overrideUrl ?? '').trim().replace(/\/+$/, '');
  if (candidate && isUsableRemoteWidgetOrigin(candidate)) {
    return candidate;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin.trim().replace(/\/+$/, '');
    if (isUsableRemoteWidgetOrigin(origin)) {
      return origin;
    }
  }
  return DEFAULT_WIDGET_API_BASE_URL;
}

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage !== undefined) return customStorage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

export function getSyncedWidgetTokenUserId(storage?: StorageLike | null): string | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const val = store.getItem(WIDGET_TOKEN_SYNCED_USER_KEY);
    return val && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function setSyncedWidgetTokenUserId(
  userId: string,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store || !userId.trim()) return;
  try {
    store.setItem(WIDGET_TOKEN_SYNCED_USER_KEY, userId.trim());
  } catch {
    // Ignore quota/storage errors
  }
}

export function clearSyncedWidgetTokenUserId(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(WIDGET_TOKEN_SYNCED_USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Native Capacitor bridge wrapper. Safe no-op on normal web browsers.
 */
export const widgetBridge = {
  async saveConfig(config: LockInWidgetConfig): Promise<boolean> {
    if (!isNativeCapacitorPlatform()) return false;
    const cleanToken = config.token.trim();
    const baseUrl = resolveWidgetApiBaseUrl(config.apiBaseUrl);
    if (!cleanToken || !baseUrl) return false;
    try {
      await LockInWidgetBridge.saveConfig({ apiBaseUrl: baseUrl, token: cleanToken });
      await LockInWidgetBridge.refreshWidget();
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Pushes a live locally-computed summary JSON straight into Android SharedPreferences
   * and triggers an immediate home screen widget redraw (no network required).
   */
  async saveSummary(summary: WidgetSummaryResponse): Promise<boolean> {
    if (!isNativeCapacitorPlatform()) return false;
    try {
      const summaryJson = JSON.stringify(summary);
      await LockInWidgetBridge.saveSummary({ summaryJson });
      return true;
    } catch {
      // Fallback for older APKs that do not yet expose saveSummary
      try {
        await LockInWidgetBridge.refreshWidget();
        return true;
      } catch {
        return false;
      }
    }
  },

  async clearConfig(): Promise<boolean> {
    if (!isNativeCapacitorPlatform()) return false;
    try {
      await LockInWidgetBridge.clearConfig();
      await LockInWidgetBridge.refreshWidget();
      return true;
    } catch {
      return false;
    }
  },

  async refreshWidget(): Promise<boolean> {
    if (!isNativeCapacitorPlatform()) return false;
    try {
      await LockInWidgetBridge.refreshWidget();
      return true;
    } catch {
      return false;
    }
  },
};

/**
 * Safe no-op on normal web browsers.
 * Inside Capacitor Android, persists apiBaseUrl + widget token into Android SharedPreferences
 * and triggers an immediate AppWidgetProvider refresh.
 */
export async function syncNativeWidgetConfig(
  token: string,
  apiBaseUrl?: string,
): Promise<boolean> {
  return widgetBridge.saveConfig({
    apiBaseUrl: resolveWidgetApiBaseUrl(apiBaseUrl),
    token,
  });
}

/**
 * Safe no-op on normal web browsers.
 * Pushes live study summary JSON directly into Android SharedPreferences + triggers immediate refresh.
 */
export async function pushNativeWidgetSummary(
  summary: WidgetSummaryResponse,
): Promise<boolean> {
  return widgetBridge.saveSummary(summary);
}

/**
 * Clears saved widget token from native Android SharedPreferences on sign-out or reset.
 */
export async function clearNativeWidgetConfig(): Promise<boolean> {
  return widgetBridge.clearConfig();
}

export type WidgetProvisionResult =
  | { status: 'skipped_web' }
  | { status: 'already_synced' }
  | { status: 'offline' }
  | { status: 'provisioned' }
  | { status: 'failed' };

export interface EnsureNativeWidgetProvisionOptions {
  userId: string;
  createToken: (
    userId: string,
    label: string,
  ) => Promise<{ rawToken: string } | { error: string }>;
  isNative?: boolean;
  isOnline?: boolean;
  apiBaseUrl?: string;
  storage?: StorageLike | null;
  saveConfig?: (config: LockInWidgetConfig) => Promise<boolean>;
}

/**
 * Silently provisions and syncs a native Android Home Widget token on first login
 * (or account switch) inside Capacitor. Never throws and never displays raw tokens.
 */
export async function ensureNativeWidgetTokenProvisioned(
  options: EnsureNativeWidgetProvisionOptions,
): Promise<WidgetProvisionResult> {
  const {
    userId,
    createToken,
    isNative = isNativeCapacitorPlatform(),
    isOnline = typeof navigator === 'undefined' ? true : navigator.onLine,
    apiBaseUrl,
    storage,
    saveConfig = (cfg) => widgetBridge.saveConfig(cfg),
  } = options;

  if (!isNative || !userId.trim()) {
    return { status: 'skipped_web' };
  }

  if (getSyncedWidgetTokenUserId(storage) === userId) {
    return { status: 'already_synced' };
  }

  if (!isOnline) {
    return { status: 'offline' };
  }

  const resolvedBaseUrl = resolveWidgetApiBaseUrl(apiBaseUrl);
  if (!resolvedBaseUrl) {
    return { status: 'failed' };
  }

  try {
    const created = await createToken(userId, ANDROID_HOME_WIDGET_LABEL);
    if (!('rawToken' in created) || !created.rawToken.trim()) {
      return { status: 'failed' };
    }

    const saved = await saveConfig({
      apiBaseUrl: resolvedBaseUrl,
      token: created.rawToken,
    });
    if (!saved) {
      return { status: 'failed' };
    }

    setSyncedWidgetTokenUserId(userId, storage);
    return { status: 'provisioned' };
  } catch {
    return { status: 'failed' };
  }
}
