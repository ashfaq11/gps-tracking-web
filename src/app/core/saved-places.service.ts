import { Injectable, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

import { ApiService } from './api.service';
import { SavedPlace, SavedPlaceInput } from './models';

const EARTH_M = 6_371_000;

/** Metres between two positions (haversine). */
export function distanceMetres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The nearest saved place whose own radius contains the position, or null. */
export function nearestSavedPlace(places: readonly SavedPlace[], latitude: number, longitude: number): SavedPlace | null {
  let best: SavedPlace | null = null;
  let bestDistance = Infinity;
  for (const place of places) {
    const d = distanceMetres(latitude, longitude, place.latitude, place.longitude);
    if (d <= place.radius_m && d < bestDistance) {
      best = place;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Saved places: names the account gave to spots ("Home", "Depot"), plus the ones an admin shared. The list
 * is loaded once per session and refreshed after every add, change or delete. `nameFor()` is the one matcher
 * that AddressService puts in front of street addresses, so a saved name shows wherever an address would.
 * An older server without the route (404), or any failure, leaves the list empty: addresses show as before.
 */
@Injectable({ providedIn: 'root' })
export class SavedPlacesService {
  private readonly api = inject(ApiService);

  readonly places = signal<readonly SavedPlace[]>([]);
  /** False once the server answers 404: the feature is hidden rather than broken. */
  readonly available = signal(true);
  readonly loaded = signal(false);
  private requested = false;

  /**
   * Loads the list the first time it is asked for; later calls do nothing. Called from templates (through
   * AddressService.addressFor), so the request starts on a microtask: an answer that comes back at once (a
   * cache, a test's `of([])`) must not write `places` while Angular renders the template (NG0600).
   */
  ensureLoaded(): void {
    if (this.requested) return;
    this.requested = true;
    queueMicrotask(() => this.reload());
  }

  reload(): void {
    this.api.savedPlaces().subscribe({
      next: (rows) => {
        this.places.set(rows);
        this.loaded.set(true);
      },
      error: (e: HttpErrorResponse) => {
        if (e?.status === 404) this.available.set(false);
        this.loaded.set(true);
      },
    });
  }

  /** The saved name for a position, or null. Reads the list, so a template using it redraws on a change. */
  nameFor(latitude: number, longitude: number): string | null {
    return nearestSavedPlace(this.places(), latitude, longitude)?.name ?? null;
  }

  add(body: SavedPlaceInput): Observable<SavedPlace> {
    return this.api.addSavedPlace(body).pipe(tap(() => this.reload()));
  }

  update(id: number, body: SavedPlaceInput): Observable<SavedPlace> {
    return this.api.updateSavedPlace(id, body).pipe(tap(() => this.reload()));
  }

  remove(id: number): Observable<void> {
    return this.api.deleteSavedPlace(id).pipe(tap(() => this.reload()));
  }
}
