#!/usr/bin/env node
/**
 * Copy maplibre-gl's own web worker -- and the shared chunk it statically
 * imports -- into public/, so both are served at exactly the URLs the
 * library requests them from.
 *
 * MapLibre resolves its worker script with `new URL('maplibre-gl-worker.mjs',
 * import.meta.url)`, which is correct when the package is loaded as its own
 * untouched file. Angular's application builder does not load it that way --
 * it bundles maplibre-gl into one of its own lazy chunks with esbuild, so
 * `import.meta.url` at runtime points at that chunk's own URL (served from
 * the site root) rather than at maplibre-gl's dist folder. The worker
 * request that falls out of that is a plain root-relative
 * `/maplibre-gl-worker.mjs` -- in both dev and this app's production
 * deploys, since neither serves the app under a sub-path.
 *
 * Placing the real file at that exact path is simpler and more robust than
 * fighting the bundler over import.meta.url: nothing here depends on which
 * chunk name esbuild picks, and it keeps working across an Angular or
 * esbuild upgrade that changes how chunks are built.
 *
 * maplibre-gl-worker.mjs is a thin wrapper: the actual worker code lives in
 * maplibre-gl-shared.mjs, which it reaches with a plain relative import
 * (`from './maplibre-gl-shared.mjs'`). That import is exactly why copying
 * only the worker file is not enough on its own -- the main maplibre-gl.mjs
 * entry point has the identical import, but Angular's bundler inlines it
 * away when it builds the app's own chunk; this raw, unbundled copy of the
 * worker never goes through that step, so the relative import survives
 * as-is and needs a real sibling file to resolve against. Serving the
 * worker without it fails silently: the browser reports a bare "Failed to
 * fetch dynamically imported module", the worker's error event carries no
 * message at all, and the worker never wires up its message handler -- so
 * postMessage calls to it go nowhere and the map sits on "Loading map…"
 * forever with nothing in the console to explain why.
 *
 * Both files must be re-copied whenever maplibre-gl's version changes --
 * hence postinstall, rather than a one-time manual copy someone has to
 * remember.
 */
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = resolve(root, 'node_modules/maplibre-gl/dist');
const publicDir = resolve(root, 'public');

const FILES = ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs'];

for (const name of FILES) {
  const src = resolve(distDir, name);
  if (!existsSync(src)) {
    console.warn(`[copy-maplibre-worker] ${src} not found -- is maplibre-gl installed?`);
    continue;
  }
  copyFileSync(src, resolve(publicDir, name));
  console.log(`[copy-maplibre-worker] public/${name} synced from maplibre-gl`);
}
