import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_APK_DOWNLOAD_URL,
  shouldShowAndroidApkBanner,
} from './androidAppBanner';

test('shouldShowAndroidApkBanner shows on Android browser and Android PWA but never on Capacitor native, desktop, iOS, or when dismissed', () => {
  const androidChromeUa =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
  const iosSafariUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const desktopUa =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  // Android mobile browser & Android installed PWA (non-native Capacitor) -> visible
  assert.equal(
    shouldShowAndroidApkBanner({
      isNativePlatform: false,
      userAgent: androidChromeUa,
      dismissed: false,
    }),
    true,
  );

  // Native Capacitor Android APK -> hidden
  assert.equal(
    shouldShowAndroidApkBanner({
      isNativePlatform: true,
      userAgent: androidChromeUa,
      dismissed: false,
    }),
    false,
  );

  // Dismissed in current session -> hidden
  assert.equal(
    shouldShowAndroidApkBanner({
      isNativePlatform: false,
      userAgent: androidChromeUa,
      dismissed: true,
    }),
    false,
  );

  // iOS -> hidden
  assert.equal(
    shouldShowAndroidApkBanner({
      isNativePlatform: false,
      userAgent: iosSafariUa,
      dismissed: false,
    }),
    false,
  );

  // Desktop -> hidden
  assert.equal(
    shouldShowAndroidApkBanner({
      isNativePlatform: false,
      userAgent: desktopUa,
      dismissed: false,
    }),
    false,
  );

  assert.equal(
    ANDROID_APK_DOWNLOAD_URL,
    'https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk',
  );
});
