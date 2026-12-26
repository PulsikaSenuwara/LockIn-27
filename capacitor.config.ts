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
    adjustMarginsForEdgeToEdge?: 'auto' | 'force' | 'disable';
  };
  plugins?: {
    StatusBar?: {
      overlaysWebView?: boolean;
      style?: 'DARK' | 'LIGHT' | 'DEFAULT';
      backgroundColor?: string;
    };
    SystemBars?: {
      insetsHandling?: 'css' | 'disable';
    };
  };
}

const serverUrl = (
  process.env.CAPACITOR_SERVER_URL || 'https://YOUR_VERCEL_DOMAIN.vercel.app'
).replace(/\/+$/, '');

const config: LockInCapacitorConfig = {
  appId: 'com.lockin27.app',
  appName: 'LockIn 27',
  webDir: 'dist',
  backgroundColor: '#050507',
  server: {
    url: serverUrl,
    cleartext: false,
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#050507',
    allowMixedContent: false,
    adjustMarginsForEdgeToEdge: 'auto',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#050507',
    },
    SystemBars: {
      insetsHandling: 'css',
    },
  },
};

export default config;
