import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { auditTime, firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { LiveSocket } from './live-socket.service';
import { GeofenceEvent } from './models';

const STORAGE_KEY = 'gps.geofence.lastSeenEvent';
const POLL_MS = 60_000;
/**
 * While the live socket is connected, a crossing can only follow a new
 * position -- the server detects it on insert -- so a check is run once a
 * position arrives (at most one per POLL_MS, however many vehicles are
 * moving), and the timer only backs that up at this slower pace. A parked
 * fleet then costs a request every few minutes instead of every minute.
 */
const LIVE_FALLBACK_MS = 5 * 60_000;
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
  private readonly live = inject(LiveSocket);

  /** The latest batch of new alerting crossings, oldest first. Replaced,
   * never appended to -- the app shell announces each batch once. */
  readonly batch = signal<readonly GeofenceEvent[]>([]);

  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private checkedAt = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
    // The first position after a quiet spell is checked up to POLL_MS
    // later -- the same worst-case delay as the plain poll, with no
    // request at all while nothing moves.
    const positions = this.live.fixes$.pipe(auditTime(POLL_MS)).subscribe(() => {
      if (this.timer && this.visible()) {
        void this.check();
      }
    });
    inject(DestroyRef).onDestroy(() => positions.unsubscribe());
    // Only an account with geofences switched on has crossings to fetch;
    // for any other the API answers 403.
    effect(() => {
      const watching = this.auth.isAuthenticated() && this.auth.canUseGeofences();
      untracked(() => (watching ? this.start() : this.stop()));
    });
  }

  private start(): void {
    if (this.timer) {
      return;
    }
    void this.check();
    this.timer = setInterval(() => {
      const quietFor = Date.now() - this.checkedAt;
      if (this.visible() && (!this.live.connected() || quietFor >= LIVE_FALLBACK_MS)) {
        void this.check();
      }
    }, POLL_MS);
  }

  private visible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden';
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
    this.checkedAt = Date.now();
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
