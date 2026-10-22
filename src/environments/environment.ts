import { generatedEnv } from './env.generated';

/**
 * Development configuration.
 *
 * Values come from .env via scripts/generate-env.mjs, so pointing the
 * dashboard at a different API host is an edit to .env plus `npm run config`
 * -- never an edit to this file.
 */
export const environment = {
  production: false,
  /**
   * Base URL of the FastAPI service.
   *
   * Empty means "same origin", which in development is the Angular dev
   * server proxying /api to API_PROXY_TARGET (proxy.conf.json). The Android
   * build CANNOT use a relative URL -- inside the WebView the origin is
   * capacitor://localhost, which is not the API -- so set API_BASE_URL there.
   */
  /** package.json's version -- the Android app shows the same one. */
  version: generatedEnv.appVersion as string,
  apiBaseUrl: generatedEnv.apiBaseUrl,
  /** Dashboard poll interval. Trackers report every 10-30s. */
  refreshMs: generatedEnv.refreshMs,
  /**
   * An extra basemap from .env. Blank url means "use the built-in ones",
   * which need no key.
   */
  mapTile: {
    name: generatedEnv.mapTileName as string,
    url: generatedEnv.mapTileUrl as string,
    attribution: generatedEnv.mapTileAttribution as string,
  },
};
