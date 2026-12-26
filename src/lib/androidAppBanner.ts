import { Capacitor } from '@capacitor/core';

export const ANDROID_APK_DOWNLOAD_URL =
  'https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk';

export interface AndroidApkBannerCheckInput {
  isNativePlatform: boolean;
  userAgent: string;
  dismissed: boolean;
}

/**
 * Strict visibility predicate for the compact "Install native Android app" banner:
 * - Shown ONLY on Android web browsers AND Android installed PWAs (never gated on display-mode).
 * - NEVER shown inside the native Capacitor APK (`isNativePlatform === true`).
 * - NEVER shown on desktop or iOS.
 * - Hidden for the current session only when dismissed via in-memory React state (no localStorage).
 */
export function shouldShowAndroidApkBanner({
  isNativePlatform,
  userAgent,
  dismissed,
}: AndroidApkBannerCheckInput): boolean {
  if (dismissed) return false;
  if (isNativePlatform) return false;
  return /android/i.test(userAgent);
}

/**
 * Evaluates current browser/Capacitor runtime environment safely.
 */
export function isAndroidWebEnvironment(): boolean {
  if (typeof navigator === 'undefined') return false;
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }
  return shouldShowAndroidApkBanner({
    isNativePlatform: isNative,
    userAgent: navigator.userAgent ?? '',
    dismissed: false,
  });
}
