import { Injectable, effect, signal } from '@angular/core';

/**
 * v2: MapLibre became the default. The old key cannot tell a deliberate
 * choice from the default this service wrote back on every start, so every
 * existing install held "leaflet" there; a fresh key lets the new default
 * reach them. Choosing an engine in Settings still sticks, under this key.
 */
const STORAGE_KEY = 'gps.mapEngine.v2';

export type MapEngineKind = 'leaflet' | 'maplibre';

/**
 * Which map renderer the app draws with, as a per-browser preference.
 *
 * MapLibre is the default -- vector tiles, camera rotation, a basemap
 * switcher. Leaflet (raster tiles, no rotation) stays selectable in
 * Settings as a fallback rather than deleted.
 * Both live behind the same `app-map` wrapper (see shared/map/map.ts), so
 * switching this is the only thing a viewer has to do.
 */
@Injectable({ providedIn: 'root' })
export class MapEngine {
  readonly current = signal<MapEngineKind>(restore());

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, this.current());
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });
  }

  set(engine: MapEngineKind): void {
    this.current.set(engine);
  }

  /**
   * Start downloading the current engine's code now, at start-up, instead
   * of when the first map opens. Both engines are separate chunks loaded on
   * demand, so without this every first map of a session showed "Loading
   * map..." for that whole download before it could draw anything. The
   * map's own import then finds it already there.
   */
  warmUp(): void {
    const engine = this.current() === 'maplibre' ? import('maplibre-gl') : import('leaflet');
    // Only warming: if this fails, the map's own import retries and reports.
    engine.catch(() => undefined);
  }
}

function restore(): MapEngineKind {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'leaflet' || stored === 'maplibre' ? stored : 'maplibre';
  } catch {
    return 'maplibre';
  }
}
