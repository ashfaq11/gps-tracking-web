import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from './api.service';
import { SavedPlacesService } from './saved-places.service';

const STORAGE_KEY = 'gps.addresses';
const MAX_SAVED = 500;
const BATCH_MS = 300;
const BATCH_SIZE = 20;
const RETRY_MS = 60_000;
const MAX_TRIES = 3;

/** The key the server's cache uses too: coordinates to 4 decimals, about 11 m. */
export function addressKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

/**
 * Street addresses under positions ("MG Road, Koramangala, Bengaluru"): the answer of GET /addresses,
 * which looks each spot up once for everyone (free OpenStreetMap, cached on the server).
 *
 * `addressFor()` answers from memory and, for a spot not known yet, schedules a lookup: requests made
 * within 300 ms go out as one call of up to 20 spots. A spot the server has not looked up yet comes
 * back empty and is asked for again after a minute, three times at most; a failed call is silent.
 * The answers are kept in this browser, so a reload does not ask again.
 */
@Injectable({ providedIn: 'root' })
export class AddressService {
  private readonly api = inject(ApiService);
  private readonly saved = inject(SavedPlacesService);

  /** Bumped when an address arrives, so a template reading `addressFor` redraws. */
  private readonly version = signal(0);
  private readonly known = new Map<string, string>(loadSaved());
  private readonly queued = new Set<string>();
  private readonly tries = new Map<string, { count: number; at: number }>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  /**
   * What to show for a position: the name of a saved place it is at ("Home"), else its street address, or
   * null (unknown, none, or not worth asking: 0,0 and no GPS lock).
   */
  addressFor(latitude: number | null | undefined, longitude: number | null | undefined, gpsFixed?: boolean | null): string | null {
    if (!this.usable(latitude, longitude, gpsFixed)) return null;
    this.saved.ensureLoaded();
    return this.saved.nameFor(latitude as number, longitude as number) ?? this.streetAddressFor(latitude, longitude, gpsFixed);
  }

  private usable(latitude: number | null | undefined, longitude: number | null | undefined, gpsFixed?: boolean | null): boolean {
    if (latitude == null || longitude == null || gpsFixed === false) return false;
    return Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0);
  }

  /** The street address alone, ignoring saved places (the Saved places page shows both). */
  streetAddressFor(latitude: number | null | undefined, longitude: number | null | undefined, gpsFixed?: boolean | null): string | null {
    this.version(); // read, so the caller is told when an address arrives
    if (!this.usable(latitude, longitude, gpsFixed)) return null;
    const key = addressKey(latitude as number, longitude as number);
    const hit = this.known.get(key);
    if (hit !== undefined) return hit || null;
    this.want(key);
    return null;
  }

  private want(key: string): void {
    const tried = this.tries.get(key);
    if (this.queued.has(key) || (tried && (tried.count >= MAX_TRIES || Date.now() - tried.at < RETRY_MS))) return;
    this.queued.add(key);
    this.timer ??= setTimeout(() => this.flush(), BATCH_MS);
  }

  private flush(): void {
    this.timer = null;
    const batch = [...this.queued].slice(0, BATCH_SIZE);
    batch.forEach((key) => this.queued.delete(key));
    if (batch.length === 0) return;
    for (const key of batch) this.tries.set(key, { count: (this.tries.get(key)?.count ?? 0) + 1, at: Date.now() });
    this.api.addresses(batch).subscribe({
      next: (answers) => {
        let changed = false;
        answers.forEach((answer, i) => {
          const key = batch[i];
          if (answer.address) {
            this.known.set(key, answer.address);
            changed = true;
          }
        });
        if (changed) {
          this.save();
          this.version.update((v) => v + 1);
        }
      },
      error: () => {
        /* silent: asked for again on a later look */
      },
    });
    // More waiting than one call carries: the next batch follows at once.
    if (this.queued.size > 0) this.timer = setTimeout(() => this.flush(), BATCH_MS);
  }

  private save(): void {
    try {
      const entries = [...this.known.entries()].slice(-MAX_SAVED);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
      /* private window or full storage: the addresses are simply asked for again */
    }
  }
}

function loadSaved(): [string, string][] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((e): e is [string, string] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string')
      : [];
  } catch {
    return [];
  }
}
