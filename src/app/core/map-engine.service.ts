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
}

function restore(): MapEngineKind {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'leaflet' || stored === 'maplibre' ? stored : 'leaflet';
  } catch {
    return 'leaflet';
  }
}
