import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { GeofenceEvent } from './models';

const STORAGE_KEY = 'gps.geofence.lastSeenEvent';
const POLL_MS = 60_000;
/** Catching up after the app was closed: announce at most this many, the
 * newest -- a day's worth of a vehicle bouncing in and out of a fence is
 * not something anyone wants as a wall of pop-ups. */
const MAX_CATCH_UP = 3;

/**
 * Geofence alerts while the app is open.
 *
 * Crossings are detected on the server (the `check_geofences` trigger), and
 * a browser with push turned on is also sent a push for each one. This is
 * the in-app side: it asks the report for anything newer than the last
 * crossing it has seen, and hands the ones that alert to the app shell as a
 * batch -- the pop-up, and on Android the notification-tray entry, since
 * Android's WebView cannot receive a push at all (see NativeNotifications).
 *
 * The last seen id is kept per browser, so reopening the app shows what
 * happened while it was closed -- a few of them, not all.
 */
@Injectable({ providedIn: 'root' })
export class GeofenceAlerts {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** The latest batch of new alerting crossings, oldest first. Replaced,
   * never appended to -- the app shell announces each batch once. */
  readonly batch = signal<readonly GeofenceEvent[]>([]);

  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
    effect(() => {
      const signedIn = this.auth.isAuthenticated();
      untracked(() => (signedIn ? this.start() : this.stop()));
    });
  }

  private start(): void {
    if (this.timer) {
      return;
    }
    void this.check();
    this.timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        void this.check();
      }
    }, POLL_MS);
  }

  private stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Look for crossings newer than the last one seen. Also callable after
   * something that may have produced one (a refresh). */
  async check(): Promise<void> {
    if (this.busy || !this.auth.isAuthenticated()) {
      return;
    }
    this.busy = true;
    try {
      const lastSeen = readLastSeen();
      if (lastSeen === null) {
        // First run in this browser: start from now rather than announcing
        // the whole history.
        const [newest] = await firstValueFrom(this.api.geofenceEvents({ limit: 1 }));
        writeLastSeen(newest?.id ?? 0);
        return;
      }
      const fresh = await firstValueFrom(
        this.api.geofenceEvents({ afterId: lastSeen, limit: 50 }),
      );
      if (!fresh.length) {
        return;
      }
      writeLastSeen(Math.max(...fresh.map((e) => e.id)));
      const alerting = fresh.filter((e) => e.alerted).slice(0, MAX_CATCH_UP).reverse();
      if (alerting.length) {
        this.batch.set(alerting);
      }
    } catch {
      // A server without geofences yet, or offline -- try again next time.
    } finally {
      this.busy = false;
    }
  }
}

function readLastSeen(): number | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeLastSeen(id: number): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    /* private mode -- alerts still work, just without catch-up */
  }
}
