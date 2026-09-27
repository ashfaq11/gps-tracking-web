import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { ApiFailure } from './api-error.interceptor';
import { parseTime, statusOf } from './format';
import { loadFleetSnapshot, saveFleetSnapshot } from './fleet-snapshot';
import { LiveSocket } from './live-socket.service';
import { Device, DeviceStatus, DeviceWithFix, Fix, Health, StatsSummary } from './models';

/**
 * What the dashboard tiles show.
 *
 * A thin wrapper around the API's own response, not a client-side
 * recomputation of it: `/stats/summary` scopes itself to the caller's
 * assigned devices server-side, so a scoped account's numbers are already
 * correct by the time they arrive here. `scoped` is only for copy ("Your
 * devices" vs. "Fleet overview") -- it changes no number.
 */
export interface DashboardSummary extends StatsSummary {
  scoped: boolean;
}

/**
 * A device's latest fix crossing the stopped/moving line between one poll
 * and the next -- the client-side echo of the server's `notify_vehicle_motion`
 * trigger (sql/schema.sql), for an in-app toast rather than a push message.
 */
export interface MotionEvent {
  deviceId: string;
  moving: boolean;
  speedKmh: number | null;
  at: number;
}

/**
 * Fleet-wide state, shared by the dashboard, the device list and the map.
 *
 * One store rather than a fetch per screen: all three want the same devices
 * and their latest fixes, and three independent pollers would triple the
 * request rate against an API that a tracker is already writing to every ten
 * seconds. Screens read the signals and call `refresh()`; nothing here polls
 * on its own, so a screen decides its own cadence with `createPoller`.
 */
@Injectable({ providedIn: 'root' })
export class TrackingStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly liveSocket = inject(LiveSocket);

  /** True while the live-location socket is connected. Screens can use this
   * to show "Live" instead of the poll interval; polling itself is
   * unchanged either way -- it is what fills in devices/stats the socket
   * does not cover, and what a client relies on until this connects. */
  readonly live = this.liveSocket.connected;

  private readonly devicesRaw = signal<Device[]>([]);
  private readonly latestByDevice = signal<Record<string, Fix>>({});
  private readonly summaryState = signal<StatsSummary | null>(null);
  private readonly healthState = signal<Health | null>(null);
  private readonly loadingState = signal(false);
  private readonly errorState = signal<string | null>(null);
  private readonly loadedAt = signal<number | null>(null);
  private readonly motionEventsState = signal<MotionEvent[]>([]);
  /** True from restoring a saved fleet until the first live refresh lands. */
  private restoredFromSnapshot = false;

  constructor() {
    // The socket already only ever receives fixes for devices this account
    // can see -- the API enforces that at connect time -- but visible()
    // costs nothing and keeps this store from trusting the transport alone.
    const subscription = this.liveSocket.fixes$.subscribe((fix) => this.applyLiveFix(fix));
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    this.restoreSnapshot();
  }

  /**
   * Last session's fleet, shown until the first refresh answers (see
   * fleet-snapshot.ts). loadedAt is the snapshot's own time, so "Updated
   * 3h ago" says plainly how old these positions are.
   */
  private restoreSnapshot(): void {
    const userId = this.auth.current()?.userId;
    const snapshot = userId === undefined ? null : loadFleetSnapshot(userId);
    if (!snapshot) {
      return;
    }
    this.devicesRaw.set(snapshot.devices);
    this.latestByDevice.set(snapshot.latest);
    this.loadedAt.set(snapshot.savedAt);
    this.restoredFromSnapshot = true;
  }

  /** Devices the signed-in role may see, most recently seen first. A device
   * that has never reported (last_seen null -- named or claimed but no
   * fix yet) sorts to the end, not to NaN-driven arbitrary positions. */
  readonly devices = computed(() =>
    this.auth
      .visible(this.devicesRaw())
      .slice()
      .sort((a, b) => (parseTime(b.last_seen) ?? -Infinity) - (parseTime(a.last_seen) ?? -Infinity)),
  );

  /** Straight from the API -- it already scopes itself to the caller. */
  readonly summary = computed<DashboardSummary | null>(() => {
    const fromApi = this.summaryState();
    if (!fromApi) {
      return null;
    }
    const scope = this.auth.current()?.scope;
    return { ...fromApi, scoped: !!scope && scope !== 'all' };
  });
  readonly health = this.healthState.asReadonly();
  readonly loading = this.loadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly lastLoadedAt = this.loadedAt.asReadonly();
  readonly hasLoaded = computed(() => this.loadedAt() !== null);
  /** The devices that just crossed stopped/moving on the most recent poll.
   * Replaced (not accumulated) each time -- a consumer wanting a running
   * toast list watches this and keeps its own history. */
  readonly motionEvents = this.motionEventsState.asReadonly();

  /** Devices paired with their latest fix, for the map and the list. */
  readonly fleet = computed<DeviceWithFix[]>(() => {
    const latest = this.latestByDevice();
    return this.devices().map((device) => ({
      device,
      latest: latest[device.device_id] ?? null,
    }));
  });

  readonly positioned = computed(() =>
    this.fleet().filter((entry): entry is DeviceWithFix & { latest: Fix } => entry.latest !== null),
  );

  /** Counts by status, for the fleet strip on the dashboard. */
  readonly statusCounts = computed(() => {
    const counts: Record<DeviceStatus, number> = { live: 0, idle: 0, stale: 0, offline: 0 };
    for (const device of this.devices()) {
      counts[statusOf(device.last_seen)]++;
    }
    return counts;
  });

  latestFor(deviceId: string): Fix | null {
    return this.latestByDevice()[deviceId] ?? null;
  }

  /**
   * Minutes this device has read 0 km/h, or null if it is currently moving
   * (or there is nothing to go on yet). Derived from `halted_since` -- the
   * API's own answer, computed from history -- rather than this browser
   * having watched it happen, so it is correct on a fresh page load and for
   * a device nobody has had open before.
   */
  haltedMinutes(deviceId: string): number | null {
    const fix = this.latestByDevice()[deviceId];
    if (!fix || (fix.speed_kmh ?? 0) !== 0) {
      return null;
    }
    const since = this.devicesRaw().find((d) => d.device_id === deviceId)?.halted_since;
    const at = since ? Date.parse(since) : NaN;
    return Number.isNaN(at) ? null : (Date.now() - at) / 60_000;
  }

  /**
   * Reload devices, their latest fixes, the summary and health.
   *
   * Latest fixes are fetched per device because the API has no bulk endpoint
   * for them; the calls go out together rather than in sequence. A device
   * whose fix fails (a 404 means it has a row in the device list but no
   * readable fix) is kept in the list without a position instead of failing
   * the whole refresh.
   */
  refresh(activeMinutes = 15, recentHours = 24): void {
    this.loadingState.set(true);

    forkJoin({
      devices: this.api.devices(),
      summary: this.api.summary(activeMinutes, recentHours).pipe(catchError(() => of(null))),
      health: this.api.health().pipe(catchError(() => of(null))),
    })
      .pipe(
        map((result) => result),
        catchError((error: unknown) => {
          this.errorState.set(messageFor(error));
          this.loadingState.set(false);
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (!result) {
          return;
        }
        // A profile write in flight (see applyDeviceProfile) can lose a race
        // with this fetch: the GET can land before the PATCH it started
        // after has committed, carrying the pre-write value. Re-applying the
        // pending patch on top keeps the UI showing what the user just
        // chose until the write itself settles, instead of it flickering
        // back to the old value for one refresh cycle.
        this.devicesRaw.set(
          result.devices.map((device) => {
            const pending = this.pendingProfilePatches.get(device.device_id);
            return pending ? { ...device, ...pending } : device;
          }),
        );
        if (result.summary) {
          this.summaryState.set(result.summary);
        }
        this.healthState.set(result.health);
        this.errorState.set(null);
        this.loadedAt.set(Date.now());
        this.loadFixes(result.devices);
      });
  }

  private loadFixes(devices: readonly Device[]): void {
    const visible = this.auth.visible(devices);
    if (!visible.length) {
      this.latestByDevice.set({});
      this.loadingState.set(false);
      return;
    }

    // Motion toasts compare this refresh with the last one. After a restore
    // the "last one" is the saved snapshot, possibly hours old, and every
    // vehicle that moved since would toast as if it had just happened.
    const previous = this.restoredFromSnapshot ? {} : this.latestByDevice();
    this.restoredFromSnapshot = false;
    const visibleIds = new Set(visible.map((device) => device.device_id));

    // One request for the whole fleet's latest fixes (GET /devices/latest)
    // instead of one per device -- a scoped account still only ever sees
    // its own devices, since the API applies the exact same scoping there,
    // but visibleIds is kept as a defense-in-depth filter rather than
    // trusting that unconditionally.
    this.api.latestAll().subscribe({
      next: (all) => {
        const next: Record<string, Fix> = {};
        for (const [deviceId, fix] of Object.entries(all)) {
          if (visibleIds.has(deviceId)) {
            next[deviceId] = fix;
          }
        }
        this.latestByDevice.set(next);
        this.loadingState.set(false);
        this.detectMotionChanges(previous, next);
        const userId = this.auth.current()?.userId;
        if (userId !== undefined) {
          saveFleetSnapshot(userId, { savedAt: Date.now(), devices: this.devicesRaw(), latest: next });
        }
      },
      error: () => this.loadingState.set(false),
    });
  }

  /**
   * Client-side echo of the server's own `notify_vehicle_motion` trigger
   * (sql/schema.sql) -- a device whose latest fix crosses the
   * stopped/moving line (speed_kmh 0 vs >0) between one poll and the next
   * gets an in-app toast. Independent of the push-notification pipeline
   * (VehicleNotifications/sw.js), which needs a service worker, granted
   * browser permission and a reachable push service to work at all; this
   * needs nothing but the poll that already happens on every refresh --
   * including the one that fires right when the page loads. A device with
   * no prior fix is skipped, same as the SQL trigger: nothing to compare
   * it to yet.
   */
  private detectMotionChanges(previous: Record<string, Fix>, next: Record<string, Fix>): void {
    const events: MotionEvent[] = [];
    for (const [deviceId, fix] of Object.entries(next)) {
      const before = previous[deviceId];
      if (!before) {
        continue;
      }
      const wasMoving = (before.speed_kmh ?? 0) > 0;
      const isMoving = (fix.speed_kmh ?? 0) > 0;
      if (wasMoving !== isMoving) {
        events.push({ deviceId, moving: isMoving, speedKmh: fix.speed_kmh ?? null, at: Date.now() });
      }
    }
    if (events.length) {
      this.motionEventsState.set(events);
    }
  }

  /**
   * A profile write that has been applied locally but not yet confirmed by
   * the API's own response -- see applyDeviceProfile/confirmDeviceProfile.
   * Re-applied over whatever a `refresh()` that lands in the meantime
   * fetches, so that refresh cannot win a race against the PATCH it is
   * racing and flicker the UI back to the pre-write value.
   */
  private readonly pendingProfilePatches = new Map<string, Pick<Device, 'name' | 'icon'>>();

  /**
   * Apply a name/icon change to the local copy of a device immediately,
   * without waiting on the next poll -- the write itself already went to
   * the API (see DeviceNames/DeviceIcons), this is purely so the picker that
   * just changed it, and every marker on screen, redraw at once instead of
   * up to `refreshMs` later.
   *
   * Marked pending until `confirmDeviceProfile` is called: a `refresh()`
   * that completes before the PATCH does would otherwise overwrite this
   * with the still-stale value it fetched, which read as "the change did
   * not save" even though the write later landed fine.
   */
  applyDeviceProfile(deviceId: string, patch: Pick<Device, 'name' | 'icon'>): void {
    this.pendingProfilePatches.set(deviceId, {
      ...this.pendingProfilePatches.get(deviceId),
      ...patch,
    });
    this.devicesRaw.update((devices) =>
      devices.map((device) => (device.device_id === deviceId ? { ...device, ...patch } : device)),
    );
  }

  /**
   * The write behind the last `applyDeviceProfile` for this device has
   * settled -- succeeded or failed, either way the server is now the
   * authority again and a `refresh()` no longer needs defending against.
   * On a failed write this is what lets the next refresh correct the
   * optimistic guess back to what the server actually has.
   */
  confirmDeviceProfile(deviceId: string): void {
    this.pendingProfilePatches.delete(deviceId);
  }

  /** Drop everything on sign-out, so the next account starts clean. */
  clear(): void {
    this.devicesRaw.set([]);
    this.latestByDevice.set({});
    this.summaryState.set(null);
    this.healthState.set(null);
    this.errorState.set(null);
    this.loadedAt.set(null);
    this.loadingState.set(false);
  }

  /**
   * A fix pushed over the live socket, applied the instant it arrives
   * instead of waiting for the next poll.
   *
   * Only ever one device at a time, unlike a poll's full snapshot, so this
   * must never treat "not mentioned" as "gone" the way `refresh()` can. A
   * device not seen before gets a minimal stand-in row so it shows up
   * immediately; the next poll corrects `fix_count` (and `halted_since`,
   * which a push alone has no way to compute) to the API's exact figures.
   *
   * A fix that reports ignition moves it at once, by the same rule as the
   * server's record_ignition(): only a flip resets `ignition_changed_at`.
   * Heartbeat-only changes carry no fix, so those still arrive by poll.
   */
  private applyLiveFix(fix: Fix): void {
    if (!this.auth.canSee(fix.device_id)) {
      return;
    }
    this.latestByDevice.update((current) => ({ ...current, [fix.device_id]: fix }));
    this.devicesRaw.update((devices) => {
      const at = devices.findIndex((device) => device.device_id === fix.device_id);
      if (at === -1) {
        return [
          ...devices,
          {
            device_id: fix.device_id,
            last_seen: fix.received_at,
            fix_count: 1,
            ...ignitionAfter({}, fix),
          },
        ];
      }
      const next = devices.slice();
      next[at] = {
        ...next[at],
        last_seen: fix.received_at,
        fix_count: next[at].fix_count + 1,
        ...ignitionAfter(next[at], fix),
      };
      return next;
    });
  }
}

/** The ignition fields a device should hold after `fix`; empty (leave them
 * alone) when the fix did not report ignition. */
export function ignitionAfter(
  device: Pick<Device, 'ignition' | 'ignition_changed_at'>,
  fix: Pick<Fix, 'ignition' | 'received_at'>,
): Pick<Device, 'ignition' | 'ignition_changed_at'> {
  if (fix.ignition == null) {
    return {};
  }
  if (fix.ignition === device.ignition) {
    return { ignition: fix.ignition, ignition_changed_at: device.ignition_changed_at };
  }
  return { ignition: fix.ignition, ignition_changed_at: fix.received_at };
}

export function messageFor(error: unknown): string {
  if (error instanceof ApiFailure) {
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}
