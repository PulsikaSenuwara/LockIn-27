export const DEFAULT_APK_DOWNLOAD_URL =
  'https://github.com/PulsikaSenuwara/LockIn-27/releases/latest/download/LockIn27.apk';

function isSafeDownloadUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Resolves the direct Android APK download URL from `VITE_APK_DOWNLOAD_URL`,
 * falling back cleanly to the official GitHub Latest Release APK asset.
 */
export function resolveApkDownloadUrl(override?: string): string {
  const explicit = typeof override === 'string' ? override.trim() : '';
  if (explicit && isSafeDownloadUrl(explicit)) {
    return explicit;
  }

  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const viteUrl =
      typeof env?.VITE_APK_DOWNLOAD_URL === 'string' ? env.VITE_APK_DOWNLOAD_URL.trim() : '';
    if (viteUrl && isSafeDownloadUrl(viteUrl)) {
      return viteUrl;
    }
  } catch {
    // Ignore non-Vite runtimes
  }

  if (
    typeof process !== 'undefined' &&
    typeof process.env?.VITE_APK_DOWNLOAD_URL === 'string'
  ) {
    const nodeUrl = process.env.VITE_APK_DOWNLOAD_URL.trim();
    if (nodeUrl && isSafeDownloadUrl(nodeUrl)) {
      return nodeUrl;
    }
  }

  return DEFAULT_APK_DOWNLOAD_URL;
}
