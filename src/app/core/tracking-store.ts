import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { ApiFailure } from './api-error.interceptor';
import { fixTime, parseTime, statusOf } from './format';
import { loadFleetSnapshot, saveFleetSnapshot } from './fleet-snapshot';
import { LiveSocket } from './live-socket.service';
import { SeenPosition, placeLiveFix, placeServerFix, rememberPosition, isLivePosition } from './live-position';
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
  /** When the fix that crossed the line was taken, not when this browser
   * noticed -- the two are hours apart after the phone has been asleep. */
  at: number;
}

/**
 * A device's ignition (ACC) switching on or off between one look and the
 * next. Unknown to known is not a switch: a tracker that has never reported
 * ignition is "unknown", never "off" (see Device.ignition).
 */
export interface IgnitionEvent {
  deviceId: string;
  on: boolean;
  /** Device.ignition_changed_at -- when it switched, not when it was seen. */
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
/** How long a fetched fleet counts as fresh for refreshIfStale. */
const FRESH_MS = 60_000;
/** The same while the live socket is connected and pushing positions --
 * a fetch then only picks up what the socket does not carry (device names,
 * icons, subscriptions, halted_since). */
const LIVE_FRESH_MS = 2 * 60_000;
/** /health backs only the sidebar's status pill; checking it on every
 * refresh doubled as a heartbeat nobody needed. A failed refresh re-checks
 * it straight away. */
const HEALTH_EVERY_MS = 5 * 60_000;
/** The shortest gap between two start/stop announcements for one vehicle
 * off the live socket -- see detectLiveMotionChange. */
const MOTION_QUIET_MS = 60_000;

/** Live fixes are applied at most this often (see queueLiveFix). */
const LIVE_BATCH_MS = 250;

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
  /** The same devices by id: a map marker asks for its own row, and a linear
   * search per marker made the live map O(n²) on a big fleet. */
  private readonly devicesById = computed(() => new Map(this.devicesRaw().map((d) => [d.device_id, d])));
  private readonly latestByDevice = signal<Record<string, Fix>>({});
  /** Each vehicle's real positions of the last 30 minutes, to spot a stale repeat (see live-position.ts). */
  private readonly seenPositions = new Map<string, SeenPosition[]>();
  private readonly summaryState = signal<StatsSummary | null>(null);
  private readonly healthState = signal<Health | null>(null);
  private readonly loadingState = signal(false);
  private readonly errorState = signal<string | null>(null);
  private readonly loadedAt = signal<number | null>(null);
  /** The last refresh never reached the server (no connection, API down): what is shown is the
   * last known fleet, kept on screen rather than replaced by an error. Cleared by the next answer. */
  private readonly offlineState = signal(false);
  private readonly motionEventsState = signal<MotionEvent[]>([]);
  private readonly ignitionEventsState = signal<IgnitionEvent[]>([]);
  /** True from restoring a saved fleet until the first live refresh lands. */
  private restoredFromSnapshot = false;
  /** When this tab last fetched devices + latest fixes from the API -- not
   * `loadedAt`, which a restored snapshot sets to its own (old) time. */
  private fetchedAt = 0;
  /** Increments with every refresh(); see there. */
  private refreshSeq = 0;
  private healthAt = 0;
  private summaryAt = 0;
  private summaryHours: number | null = null;

  constructor() {
    // The socket already only ever receives fixes for devices this account
    // can see -- the API enforces that at connect time -- but visible()
    // costs nothing and keeps this store from trusting the transport alone.
    const subscription = this.liveSocket.fixes$.subscribe((fix) => this.queueLiveFix(fix));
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

  /** A live fix that is a real position (late ones included), judged by this vehicle's recent positions (live-position.ts). */
  isLivePosition(fix: Fix): boolean {
    return isLivePosition(fix, this.seenPositions.get(fix.device_id) ?? []);
  }
  readonly offline = this.offlineState.asReadonly();
  readonly hasLoaded = computed(() => this.loadedAt() !== null);
  /** The devices that just crossed stopped/moving on the most recent poll.
   * Replaced (not accumulated) each time -- a consumer wanting a running
   * toast list watches this and keeps its own history. */
  readonly motionEvents = this.motionEventsState.asReadonly();
  /** Replaced per batch and never cleared, exactly like motionEvents. */
  readonly ignitionEvents = this.ignitionEventsState.asReadonly();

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
   * Minutes this device has been stopped, or null if it is moving (or there
   * is nothing to go on yet). See haltedMinutesOf for the rules.
   */
  haltedMinutes(deviceId: string): number | null {
    return haltedMinutesOf(
      this.devicesById().get(deviceId),
      this.latestByDevice()[deviceId],
    );
  }

  /**
   * Refresh only if what is on screen is old -- what opening a page and an
   * automatic poll tick call, so moving between screens does not re-fetch
   * a fleet that arrived seconds ago. "Old" is FRESH_MS, or LIVE_FRESH_MS
   * while the live socket is connected: it pushes every new position as it
   * lands, so the store is current without asking. The Refresh button
   * calls `refresh()` instead, which always fetches.
   *
   * `summary` asks for the dashboard's headline counts as well. When the
   * fleet itself is fresh but those counts are not, only they are fetched.
   */
  refreshIfStale(options: { summary?: boolean; recentHours?: number } = {}): void {
    const recentHours = options.recentHours ?? 24;
    const maxAge = this.live() ? LIVE_FRESH_MS : FRESH_MS;
    const now = Date.now();
    const summaryStale =
      !!options.summary && (now - this.summaryAt >= maxAge || this.summaryHours !== recentHours);
    if (now - this.fetchedAt >= maxAge) {
      this.refresh(15, recentHours, { summary: options.summary });
    } else if (summaryStale) {
      this.loadSummary(15, recentHours);
    }
  }

  /**
   * Reload devices and their latest fixes -- plus the dashboard's summary
   * counts when asked, and health (the sidebar's status pill) when it has
   * not been checked for HEALTH_EVERY_MS. Each is a request; the summary is
   * shown only on the dashboard, so no other screen pays for it.
   *
   * Latest fixes are fetched per device because the API has no bulk endpoint
   * for them; the calls go out together rather than in sequence. A device
   * whose fix fails (a 404 means it has a row in the device list but no
   * readable fix) is kept in the list without a position instead of failing
   * the whole refresh.
   */
  refresh(activeMinutes = 15, recentHours = 24, options: { summary?: boolean } = {}): void {
    // Refreshes can overlap (a poll and a button press): only the newest one's
    // answer is applied, so a slow older response never overwrites newer data.
    const seq = ++this.refreshSeq;
    this.loadingState.set(true);
    const now = Date.now();
    this.fetchedAt = now;
    const wantHealth = now - this.healthAt >= HEALTH_EVERY_MS;
    if (wantHealth) {
      this.healthAt = now;
    }
    if (options.summary) {
      this.summaryAt = now;
      this.summaryHours = recentHours;
    }

    forkJoin({
      devices: this.api.devices(),
      summary: options.summary
        ? this.api.summary(activeMinutes, recentHours).pipe(catchError(() => of(null)))
        : of(null),
      health: wantHealth
        ? this.api.health().pipe(catchError(() => of(null)))
        : of(undefined),
    })
      .pipe(
        map((result) => result),
        catchError((error: unknown) => {
          this.errorState.set(messageFor(error));
          this.offlineState.set(error instanceof ApiFailure && error.isOffline);
          this.loadingState.set(false);
          // Failed, so nothing on screen is fresh: the next page or poll
          // should try again rather than wait out FRESH_MS. Health too --
          // the status pill should say what went wrong.
          this.fetchedAt = 0;
          this.healthAt = 0;
          return of(null);
        }),
      )
      .subscribe((result) => {
        if (!result || seq !== this.refreshSeq) {
          return;
        }
        // A profile write in flight (see applyDeviceProfile) can lose a race
        // with this fetch: the GET can land before the PATCH it started
        // after has committed, carrying the pre-write value. Re-applying the
        // pending patch on top keeps the UI showing what the user just
        // chose until the write itself settles, instead of it flickering
        // back to the old value for one refresh cycle.
        // Same reasoning as loadFixes' `previous`: after a restore the
        // device list is last session's, and every ignition that switched
        // since would be announced as if it had just happened.
        const before = this.restoredFromSnapshot ? [] : this.devicesRaw();
        this.devicesRaw.set(
          result.devices.map((device) => {
            const pending = this.pendingProfilePatches.get(device.device_id);
            return pending ? { ...device, ...pending } : device;
          }),
        );
        this.detectIgnitionChanges(before, result.devices);
        if (result.summary) {
          this.summaryState.set(result.summary);
        }
        if (result.health !== undefined) {
          this.healthState.set(result.health);
        }
        this.errorState.set(null);
        this.offlineState.set(false);
        this.loadedAt.set(Date.now());
        this.loadFixes(result.devices);
      });
  }

  /** Just the dashboard's headline counts, for a fleet that is otherwise
   * fresh (see refreshIfStale). */
  private loadSummary(activeMinutes: number, recentHours: number): void {
    this.summaryAt = Date.now();
    this.summaryHours = recentHours;
    this.api.summary(activeMinutes, recentHours).subscribe({
      next: (summary) => this.summaryState.set(summary),
      error: () => {
        this.summaryAt = 0;
      },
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
        // The server's answer stands, except a repeat of a spot the vehicle has left (parked at
        // a new halt, the tracker resending the previous one), judged by what this browser saw.
        const shown = this.latestByDevice();
        for (const [deviceId, fix] of Object.entries(all)) {
          if (visibleIds.has(deviceId)) {
            const seen = this.seenPositions.get(deviceId) ?? [];
            next[deviceId] = placeServerFix(shown[deviceId], fix, seen);
            this.seenPositions.set(deviceId, rememberPosition(seen, fix));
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
      error: (error: unknown) => {
        // The positions could not be read: say so rather than leave the map
        // quietly showing old ones as if they were current.
        this.errorState.set(messageFor(error));
        this.offlineState.set(error instanceof ApiFailure && error.isOffline);
        this.loadingState.set(false);
        // Nothing fresh came: the next poll or page tries again instead of waiting out the fresh window.
        this.fetchedAt = 0;
      },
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
        events.push({
          deviceId,
          moving: isMoving,
          speedKmh: fix.speed_kmh ?? null,
          at: parseTime(fixTime(fix)) ?? Date.now(),
        });
      }
    }
    if (events.length) {
      this.motionEventsState.set(events);
    }
  }

  /**
   * The same crossing, seen on a pushed fix the moment it lands. While the
   * socket is connected the poll above runs minutes apart, so on its own
   * it announced "started moving" long after the vehicle had left; the
   * poll then finds the latest fix already updated and nothing to add.
   *
   * A speed reading dithers around zero in traffic and at a kerb, and at
   * a fix every ten seconds that would be an alert every ten seconds --
   * hence one announcement per vehicle per MOTION_QUIET_MS.
   */
  private detectLiveMotionChange(before: Fix, fix: Fix): void {
    const isMoving = (fix.speed_kmh ?? 0) > 0;
    if ((before.speed_kmh ?? 0) > 0 === isMoving) {
      return;
    }
    const now = Date.now();
    if (now - (this.motionAnnouncedAt.get(fix.device_id) ?? 0) < MOTION_QUIET_MS) {
      return;
    }
    this.motionAnnouncedAt.set(fix.device_id, now);
    this.motionEventsState.set([
      {
        deviceId: fix.device_id,
        moving: isMoving,
        speedKmh: fix.speed_kmh ?? null,
        at: parseTime(fixTime(fix)) ?? now,
      },
    ]);
  }

  private readonly motionAnnouncedAt = new Map<string, number>();

  /**
   * Ignition switching on or off, by comparing the device list before and
   * after an update -- a poll's or a live fix's, so a switch is announced
   * by whichever sees it first and the other finds nothing left to report.
   * A device not in `previous`, or one whose ignition was unknown, is
   * skipped: there is nothing to have switched from.
   */
  private detectIgnitionChanges(previous: readonly Device[], next: readonly Device[]): void {
    const before = new Map(previous.map((device) => [device.device_id, device.ignition]));
    const events: IgnitionEvent[] = [];
    for (const device of next) {
      const was = before.get(device.device_id);
      if (was == null || device.ignition == null || was === device.ignition) {
        continue;
      }
      if (!this.auth.canSee(device.device_id)) {
        continue;
      }
      events.push({
        deviceId: device.device_id,
        on: device.ignition,
        at: parseTime(device.ignition_changed_at) ?? Date.now(),
      });
    }
    if (events.length) {
      this.ignitionEventsState.set(events);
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
    this.seenPositions.clear();
    this.summaryState.set(null);
    this.healthState.set(null);
    this.errorState.set(null);
    this.offlineState.set(false);
    this.loadedAt.set(null);
    this.loadingState.set(false);
    this.fetchedAt = 0;
    this.healthAt = 0;
    this.summaryAt = 0;
    this.summaryHours = null;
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
  /** Live fixes waiting to be applied, newest per vehicle. */
  private readonly pendingLiveFixes = new Map<string, Fix>();
  private liveFlushTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Live fixes are applied in batches, every LIVE_BATCH_MS: each one copies
   * the fleet's maps and redraws the table and the map, and a 500-vehicle
   * fleet sends many a second. Within a batch only a vehicle's newest fix
   * counts -- its older ones would be overwritten at once anyway.
   */
  private queueLiveFix(fix: Fix): void {
    const queued = this.pendingLiveFixes.get(fix.device_id);
    if (!queued || newerOrSame(fix, queued)) {
      this.pendingLiveFixes.set(fix.device_id, fix);
    }
    if (this.liveFlushTimer === null) {
      this.liveFlushTimer = setTimeout(() => {
        this.liveFlushTimer = null;
        const batch = [...this.pendingLiveFixes.values()];
        this.pendingLiveFixes.clear();
        for (const queuedFix of batch) {
          this.applyLiveFix(queuedFix);
        }
      }, LIVE_BATCH_MS);
    }
  }

  private applyLiveFix(fix: Fix): void {
    if (!this.auth.canSee(fix.device_id)) {
      return;
    }
    // A backlog upload (taken minutes ago, out of coverage) arrives after
    // newer live fixes: it belongs in history, not on the map as "now" --
    // where its old speed would also read as moving and blank the halt.
    const current = this.latestByDevice()[fix.device_id];
    if (!current || newerOrSame(fix, current)) {
      // A fix with no lock or a stale repeat of the halt spot keeps the position shown.
      const seen = this.seenPositions.get(fix.device_id) ?? [];
      const placed = placeLiveFix(current, fix, seen);
      this.seenPositions.set(fix.device_id, rememberPosition(seen, fix));
      this.latestByDevice.update((latest) => ({ ...latest, [fix.device_id]: placed }));
      if (current) {
        this.detectLiveMotionChange(current, placed);
      }
    }
    const before = this.devicesRaw();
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
        ...haltAfter(next[at], fix),
        ...ignitionAfter(next[at], fix),
      };
      return next;
    });
    if (fix.ignition != null) {
      this.detectIgnitionChanges(before, this.devicesRaw());
    }
  }
}

/** Fix times compared, newest wins; equal times keep the later arrival. */
function newerOrSame(fix: Fix, than: Fix): boolean {
  return (parseTime(fixTime(fix)) ?? 0) >= (parseTime(fixTime(than)) ?? 0);
}

/**
 * GPS drift: a parked tracker with the ignition off can still read a few
 * km/h. Below this, ignition off counts as stopped.
 */
export const PARKED_DRIFT_KMH = 10;

/**
 * Minutes a device has been stopped, or null while it is moving or there is
 * nothing to go on.
 *
 * - Latest fix at 0 km/h: stopped since `halted_since` -- the API's answer
 *   from history (last fix with speed, by fix time), so it is right on a
 *   fresh load and for a device nobody has had open. A device seen only
 *   over the live socket has none until the next poll: unknown, not a guess
 *   that would read "0m" for a vehicle parked all day.
 * - Latest fix above 0 but under PARKED_DRIFT_KMH with the ignition known
 *   off: GPS drift on a parked vehicle, stopped since the ignition went off.
 * - Never negative: a tracker clock slightly ahead must not read as "-2m".
 */
export function haltedMinutesOf(
  device: Pick<Device, 'halted_since' | 'ignition' | 'ignition_changed_at'> | undefined,
  fix: Fix | null | undefined,
  now = Date.now(),
): number | null {
  if (!fix) {
    return null;
  }
  const speed = fix.speed_kmh ?? 0;
  let since: number | null = null;
  if (speed === 0) {
    since = parseTime(device?.halted_since ?? null);
  } else if (speed < PARKED_DRIFT_KMH && device?.ignition === false) {
    since = parseTime(device.ignition_changed_at ?? null) ?? parseTime(device.halted_since ?? null);
  }
  return since === null ? null : Math.max(0, (now - since) / 60_000);
}

/** `halted_since` after a live fix: a moving fix moves it to that fix (the
 * newest moving moment we know of); a stationary one leaves it alone. */
export function haltAfter(
  device: Pick<Device, 'halted_since'>,
  fix: Fix,
): Pick<Device, 'halted_since'> {
  if ((fix.speed_kmh ?? 0) === 0) {
    return {};
  }
  const at = fixTime(fix);
  const known = parseTime(device.halted_since ?? null);
  return known !== null && known >= (parseTime(at) ?? 0) ? {} : { halted_since: at };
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
