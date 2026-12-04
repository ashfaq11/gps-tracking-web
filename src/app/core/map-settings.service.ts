import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { MapChoice, MapSettings } from './models';

/** The last settings seen, so a reload can draw the right map before the server answers. */
const CACHE_KEY = 'gps.mapSettings';

/** Which map to fall back to, in order, when the one picked is switched off. */
export const MAP_ORDER: readonly MapChoice[] = ['maplibre', 'ola', 'leaflet'];

const DEFAULTS: MapSettings = { ola_maps_key: null, maps_enabled: ['maplibre', 'leaflet'] };

/**
 * The admin's map settings, shared by every viewer: which maps are switched
 * on, and the Ola Maps API key.
 *
 * Ola Maps counts as on only while a key is saved; without one it is never
 * offered. A browser map key is not a secret -- it rides on every tile
 * request -- so it is cached here like any other setting.
 */
@Injectable({ providedIn: 'root' })
export class MapSettingsStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  private readonly settings = signal<MapSettings>(readCache());
  private loaded?: Promise<void>;

  /** The saved Ola key, or null. */
  readonly olaKey = computed(() => this.settings().ola_maps_key?.trim() || null);
  /** What the admin switched on, as saved. */
  readonly enabled = computed(() => this.settings().maps_enabled);
  /** The maps a viewer can actually pick: switched on, and Ola only with a key. Never empty. */
  readonly usable = computed<MapChoice[]>(() => {
    const on = MAP_ORDER.filter(
      (map) => this.enabled().includes(map) && (map !== 'ola' || this.olaKey()),
    );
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
      ola_maps_key: settings.ola_maps_key?.trim() || null,
      maps_enabled: settings.maps_enabled?.length ? settings.maps_enabled : DEFAULTS.maps_enabled,
    };
    this.settings.set(value);
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(value));
    } catch {
      /* private browsing: the settings last for this tab */
    }
  }
}

function readCache(): MapSettings {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as MapSettings | null;
    return cached?.maps_enabled ? cached : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}
