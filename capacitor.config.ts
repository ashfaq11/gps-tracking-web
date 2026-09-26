import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.gpstracking.app',
  appName: 'GPS Tracking',
  webDir: 'dist/web/browser',
  server: {
    // Capacitor's default WebView origin is https://localhost -- fine for
    // an HTTPS API, but it makes every fetch() to this app's plain-HTTP
    // backend (see .env's API_BASE_URL) mixed content, blocked by the same
    // policy that blocks any HTTPS page from fetching http://, regardless
    // of AndroidManifest's cleartext exception (that permits cleartext at
    // the OS level; mixed-content blocking is a separate WebView rule
    // keyed off the page's own origin scheme). Matching the origin to http
    // avoids the mismatch entirely.
    androidScheme: 'http',
  },
  plugins: {
    SplashScreen: {
      // Held until the first screen has actually rendered (NativeChrome
      // hides it), instead of a fixed timer that either cuts to a blank
      // WebView on a slow phone or keeps a fast one waiting.
      launchAutoHide: false,
      backgroundColor: '#0b1017',
      showSpinner: false,
    },
  },
};

export default config;
