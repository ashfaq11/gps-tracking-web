import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

export interface ViewerPosition {
  lat: number;
  lng: number;
  /** Radius in metres the browser is confident about. */
  accuracy: number;
  at: number;
}

/**
 * Where the person looking at the dashboard is.
 *
 * Separate from the tracked devices in every way: it comes from the browser,
 * never touches the API, and is never stored. It is here so a dispatcher can
 * see which of their vehicles is nearest to them, and so someone in the
 * field can tell where they are relative to the fleet.
 *
 * Watching is opt-in and off by default. A dashboard that asks for location
 * the moment it loads is the kind of thing people deny permanently, and it
 * is not needed to read the map.
 */
@Injectable({ providedIn: 'root' })
export class ViewerLocation {
  private readonly state = signal<ViewerPosition | null>(null);
  private readonly errorState = signal<string | null>(null);
  private readonly watching = signal(false);
  private watchId: number | null = null;

  readonly position = this.state.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly active = this.watching.asReadonly();
  readonly supported = 'geolocation' in navigator;
  readonly available = computed(() => this.state() !== null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  toggle(): void {
    if (this.watching()) {
      this.stop();
    } else {
      this.start();
    }
  }

  start(): void {
    if (!this.supported) {
      this.errorState.set('This browser cannot report a location.');
      return;
    }
    if (this.watchId !== null) {
      return;
    }

    this.errorState.set(null);
    this.watching.set(true);
    // watchPosition rather than getCurrentPosition: someone in the field is
    // moving, and a location fixed at page load would be wrong within a
    // minute.
    this.watchId = navigator.geolocation.watchPosition(
      (result) => {
        this.state.set({
          lat: result.coords.latitude,
          lng: result.coords.longitude,
          accuracy: result.coords.accuracy,
          at: result.timestamp,
        });
        this.errorState.set(null);
      },
      (failure) => {
        this.errorState.set(describe(failure));
        this.stop();
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 },
    );
  }

  stop(): void {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.watching.set(false);
  }
}

function describe(failure: GeolocationPositionError): string {
  switch (failure.code) {
    case failure.PERMISSION_DENIED:
      return 'Location permission denied. Allow it in the browser to use this.';
    case failure.POSITION_UNAVAILABLE:
      return 'No location available right now.';
    case failure.TIMEOUT:
      return 'Timed out looking for a location.';
    default:
      return 'Could not read a location.';
  }
}
