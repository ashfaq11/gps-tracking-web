import { generatedEnv } from './env.generated';

/**
 * Production configuration. Swapped in by the fileReplacements entry in
 * angular.json; the values still come from .env.
 */
export const environment = {
  production: true,
  // Must be absolute: there is no dev proxy in a built bundle, and the
  // Android WebView has no origin to be relative to.
  /** package.json's version -- the Android app shows the same one. */
  version: generatedEnv.appVersion as string,
  apiBaseUrl: generatedEnv.apiBaseUrl || generatedEnv.apiBaseUrlProd,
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
