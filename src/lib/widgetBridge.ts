import { Capacitor, registerPlugin } from '@capacitor/core';

export const WIDGET_TOKEN_SYNCED_USER_KEY = 'lockin_widget_token_synced_for_user';
export const ANDROID_HOME_WIDGET_LABEL = 'Android Home Widget';

export interface LockInWidgetConfig {
  apiBaseUrl: string;
  token: string;
}

interface LockInWidgetBridgePlugin {
  saveConfig(options: LockInWidgetConfig): Promise<{ saved: boolean }>;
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

export function resolveWidgetApiBaseUrl(overrideUrl?: string): string {
  const candidate = (overrideUrl ?? '').trim();
  if (candidate && /^https?:\/\//i.test(candidate)) {
    return candidate.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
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
