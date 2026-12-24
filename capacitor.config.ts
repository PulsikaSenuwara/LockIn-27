/**
 * Capacitor configuration for the LockIn 27 Android wrapper APK.
 * Loads the live Vercel PWA URL so UI/feature updates ship instantly without rebuilding the APK.
 */
interface LockInCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  backgroundColor?: string;
  server?: {
    url?: string;
    cleartext?: boolean;
    androidScheme?: string;
  };
  android?: {
    backgroundColor?: string;
    allowMixedContent?: boolean;
  };
}

const serverUrl = (
  process.env.CAPACITOR_SERVER_URL || 'https://YOUR_VERCEL_DOMAIN.vercel.app'
).replace(/\/+$/, '');

const config: LockInCapacitorConfig = {
  appId: 'com.lockin27.app',
  appName: 'LockIn 27',
  webDir: 'dist',
  backgroundColor: '#0A0A0C',
  server: {
    url: serverUrl,
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0A0A0C',
    allowMixedContent: false,
  },
};

export default config;
