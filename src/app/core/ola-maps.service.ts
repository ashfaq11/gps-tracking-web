import { Injectable, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';

/** The last key seen, so a reload can draw Ola Maps before the server answers. */
const CACHE_KEY = 'gps.olaMapsKey';

/**
 * The Ola Maps API key an admin saved in Settings, shared by every viewer.
 *
 * No key means no Ola Maps: the choice is hidden in Settings and the map
 * never builds an Ola style. A browser map key is not a secret -- it rides
 * on every tile request -- so it is cached here like any other setting.
 */
@Injectable({ providedIn: 'root' })
export class OlaMaps {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** The saved key, or null when none is saved (or not known yet). */
  readonly key = signal<string | null>(readCache());
  private loaded?: Promise<void>;

  constructor() {
    effect(() => {
      if (this.auth.username()) {
        this.loaded = undefined;
        void this.load();
      }
    });
  }

  /** Fetch the key once per sign-in; resolves even when the server cannot be reached. */
  load(): Promise<void> {
    this.loaded ??= firstValueFrom(this.api.mapSettings())
      .then((settings) => this.remember(settings.ola_maps_key))
      .catch(() => undefined);
    return this.loaded;
  }

  /** Admin only. An empty key removes Ola Maps for everyone. */
  async save(key: string): Promise<void> {
    const settings = await firstValueFrom(this.api.setOlaMapsKey(key.trim()));
    this.remember(settings.ola_maps_key);
  }

  private remember(key: string | null | undefined): void {
    const value = key?.trim() || null;
    this.key.set(value);
    try {
      if (value) {
        localStorage.setItem(CACHE_KEY, value);
      } else {
        localStorage.removeItem(CACHE_KEY);
      }
    } catch {
      /* private browsing: the key lasts for this tab */
    }
  }
}

function readCache(): string | null {
  try {
    return localStorage.getItem(CACHE_KEY) || null;
  } catch {
    return null;
  }
}
