import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';

import { MAP_ORDER, MapSettingsStore } from './map-settings.service';
import { MapChoice } from './models';
import { ENGINE_CHAIN, browserStore, forgetSource, rememberSource, rememberedSource } from '../shared/map/tile-fallback';

/**
 * v2: MapLibre became the default. The old key cannot tell a deliberate
 * choice from the default this service wrote back on every start, so every
 * existing install held "leaflet" there; a fresh key lets the new default
 * reach them. Choosing an engine in Settings still sticks, under this key.
 */
const STORAGE_KEY = 'gps.mapEngine.v2';

export type MapEngineKind = 'leaflet' | 'maplibre';

/** Whose vector maps MapLibre draws: OpenFreeMap (no key) or Ola Maps (the admin's key). */
export type VectorProvider = 'ofm' | 'ola';

export type { MapChoice } from './models';

const PROVIDER_KEY = 'gps.mapProvider';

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
  /** What the person chose (or the default): the only thing that is saved. */
  private readonly preferred = signal<MapEngineKind>(restore());
  /**
   * What is drawing now. Normally the preferred engine; for up to 30 minutes after MapLibre's
   * tile source failed it is Leaflet instead (see fallbackTo), without touching the saved choice.
   */
  readonly current = signal<MapEngineKind>('maplibre');

  private readonly mapSettings = inject(MapSettingsStore);
  private readonly provider = signal<VectorProvider>(restoreProvider());
  /** The map this person picked, whether or not the admin still has it switched on. */
  private readonly picked = computed<MapChoice>(() =>
    this.preferred() === 'leaflet' ? 'leaflet' : this.provider() === 'ola' ? 'ola' : 'maplibre',
  );
  /** The maps this person may pick from: the ones the admin switched on (Ola only with a key). */
  readonly usable = this.mapSettings.usable;
  /** The map drawn: their pick while it is switched on, otherwise the first one that is. */
  readonly choice = computed<MapChoice>(() => {
    const usable = this.usable();
    return usable.includes(this.picked()) ? this.picked() : (MAP_ORDER.find((m) => usable.includes(m)) ?? 'maplibre');
  });
  /** Whose vector maps MapLibre draws. */
  readonly vectorProvider = computed<VectorProvider>(() => (this.choice() === 'ola' ? 'ola' : 'ofm'));

  constructor() {
    this.current.set(this.withFallback(this.choice() === 'leaflet' ? 'leaflet' : 'maplibre'));
    // An admin switching a map off moves everyone on it to a map that is still on.
    let first = true;
    effect(() => {
      const engine: MapEngineKind = this.choice() === 'leaflet' ? 'leaflet' : 'maplibre';
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        if (this.current() !== engine) {
          this.current.set(engine === 'maplibre' ? this.withFallback(engine) : engine);
        }
      });
    });
    effect(() => {
      try {
        localStorage.setItem(PROVIDER_KEY, this.provider());
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, this.preferred());
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });
  }

  /** The person's own choice (Settings, the engine switch): saved, and it ends any fallback. */
  set(engine: MapEngineKind): void {
    this.provider.set('ofm');
    forgetSource(browserStore(), ENGINE_CHAIN[0]);
    this.preferred.set(engine);
    this.current.set(engine);
  }

  /** Ola Maps: MapLibre drawing Ola's vector maps with the admin's key. */
  useOla(): void {
    this.set('maplibre');
    this.provider.set('ola');
  }

  /**
   * MapLibre's tile source is blocked or down: draw with Leaflet for now. Temporary -- the saved
   * preference stays MapLibre, and it is tried again after 30 minutes or the next choice.
   */
  fallbackTo(engine: MapEngineKind): void {
    if (this.preferred() === 'maplibre' && engine === 'leaflet') {
      rememberSource(browserStore(), ENGINE_CHAIN[0], engine, Date.now());
    }
    this.current.set(engine);
  }

  /** MapLibre, unless its tiles failed in the last 30 minutes (then Leaflet for now). */
  private withFallback(engine: MapEngineKind): MapEngineKind {
    const preferred = engine;
    if (preferred !== 'maplibre') {
      return preferred;
    }
    const remembered = rememberedSource(browserStore(), ENGINE_CHAIN[0], Date.now(), ENGINE_CHAIN);
    return remembered === 'leaflet' ? 'leaflet' : preferred;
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

function restoreProvider(): VectorProvider {
  try {
    return localStorage.getItem(PROVIDER_KEY) === 'ola' ? 'ola' : 'ofm';
  } catch {
    return 'ofm';
  }
}
