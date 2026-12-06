import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { MapChoice, MapSettings } from './models';

/** The last settings seen, so a reload can draw the right map before the server answers. */
const CACHE_KEY = 'gps.mapSettings';

/** Which map to fall back to, in order, when the one picked is switched off. */
export const MAP_ORDER: readonly MapChoice[] = ['maplibre', 'leaflet'];

const DEFAULTS: MapSettings = { maps_enabled: ['maplibre', 'leaflet'] };

/** Admin-controlled map availability, shared by every viewer. */
@Injectable({ providedIn: 'root' })
export class MapSettingsStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  private readonly settings = signal<MapSettings>(readCache());
  private loaded?: Promise<void>;

  /** What the admin switched on, as saved. */
  readonly enabled = computed(() => this.settings().maps_enabled);
  /** The maps a viewer can actually pick. Never empty. */
  readonly usable = computed<MapChoice[]>(() => {
    const on = MAP_ORDER.filter((map) => this.enabled().includes(map));
    return on.length ? on : ['maplibre'];
  });

  constructor() {
    effect(() => {
      if (this.auth.username()) {
        this.loaded = undefined;
        void this.load();
      }
    });
  }

  /** Fetch the settings once per sign-in; resolves even when the server cannot be reached. */
  load(): Promise<void> {
    this.loaded ??= firstValueFrom(this.api.mapSettings())
      .then((settings) => this.remember(settings))
      .catch(() => undefined);
    return this.loaded;
  }

  /** Admin only. Sends just the fields given; the server refuses leaving no map on. */
  async save(changes: Partial<MapSettings>): Promise<void> {
    this.remember(await firstValueFrom(this.api.setMapSettings(changes)));
  }

  private remember(settings: MapSettings): void {
    const value: MapSettings = {
      maps_enabled: settings.maps_enabled?.length ? settings.maps_enabled : DEFAULTS.maps_enabled,
    };
    this.settings.set(value);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    } catch {
      /* private browsing; the settings last for this tab */
    }
  }
}

function readCache(): MapSettings {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as MapSettings | null;
    const enabled = cached?.maps_enabled?.filter(
      (map) => map === 'maplibre' || map === 'leaflet' || map === 'google',
    );
    // Google is Android-only, but a Google-only setting is still valid server
    // configuration. The web renderer independently falls back to MapLibre.
    const value: MapSettings = enabled?.length ? { maps_enabled: enabled } : DEFAULTS;
    // Rewrite old cached settings so retired provider names and credentials are discarded.
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    return value;
  } catch {
    return DEFAULTS;
  }
}
