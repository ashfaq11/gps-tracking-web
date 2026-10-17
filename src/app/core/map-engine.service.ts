import { Injectable, effect, signal } from '@angular/core';

const STORAGE_KEY = 'gps.mapEngine';

export type MapEngineKind = 'leaflet' | 'maplibre';

/**
 * Which map renderer the app draws with, as a per-browser preference.
 *
 * MapLibre is the newer engine -- vector tiles, camera rotation, a basemap
 * switcher -- but it is new enough that Leaflet (raster tiles, no rotation,
 * much longer track record here) is kept as a fallback rather than deleted.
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
    return stored === 'leaflet' || stored === 'maplibre' ? stored : 'leaflet';
  } catch {
    return 'leaflet';
  }
}
