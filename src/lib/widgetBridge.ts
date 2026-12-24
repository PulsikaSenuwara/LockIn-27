import { Capacitor, registerPlugin } from '@capacitor/core';

export interface LockInWidgetConfig {
  apiBaseUrl: string;
  token: string;
}

interface LockInWidgetBridgePlugin {
  saveConfig(options: LockInWidgetConfig): Promise<{ saved: boolean }>;
  clearConfig(): Promise<{ cleared: boolean }>;
  refreshWidget(): Promise<{ refreshed: boolean }>;
}

const LockInWidgetBridge = registerPlugin<LockInWidgetBridgePlugin>('LockInWidgetBridge');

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

/**
 * Safe no-op on normal web browsers.
 * Inside Capacitor Android, persists apiBaseUrl + widget token into Android SharedPreferences
 * and triggers an immediate AppWidgetProvider refresh.
 */
export async function syncNativeWidgetConfig(
  token: string,
  apiBaseUrl?: string,
): Promise<boolean> {
  if (!isCapacitorAndroid()) return false;
  const cleanToken = token.trim();
  const baseUrl = resolveWidgetApiBaseUrl(apiBaseUrl);
  if (!cleanToken || !baseUrl) return false;
  try {
    await LockInWidgetBridge.saveConfig({ apiBaseUrl: baseUrl, token: cleanToken });
    await LockInWidgetBridge.refreshWidget();
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears saved widget token from native Android SharedPreferences on sign-out or revocation.
 */
export async function clearNativeWidgetConfig(): Promise<boolean> {
  if (!isCapacitorAndroid()) return false;
  try {
    await LockInWidgetBridge.clearConfig();
    await LockInWidgetBridge.refreshWidget();
    return true;
  } catch {
    return false;
  }
}
