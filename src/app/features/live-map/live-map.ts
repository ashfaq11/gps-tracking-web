import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { createPoller } from '../../core/polling';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { IST_OFFSET_MINUTES, byFixTime, cleanRoute, trackSummary } from '../../core/format';
import { LiveSocket } from '../../core/live-socket.service';
import { Fix, Geofence } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { MapView } from '../../shared/map/map';
import { ExtraStats, toDeviceMarkers } from '../../shared/map/device-markers';
import { MapMarker, MapTrack } from '../../shared/map/map.types';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { StatusBadge } from '../../shared/ui/status-badge';
import { Loading } from '../../shared/ui/loading';

/** Every device's latest position on one map. */
@Component({
  selector: 'app-live-map',
  imports: [
    Loading,
    RouterLink,
    MapView,
    StatusBadge,
    RefreshBar,
    RelativeTimePipe,
    DeviceName,
    TranslatePipe,
  ],
  templateUrl: './live-map.html',
  styleUrl: './live-map.css',
})
export class LiveMap {
  protected readonly store = inject(TrackingStore);
  /** Status badges are for admins; a user account sees last-seen only. */
  private readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);
  private readonly language = inject(Language);
  private readonly api = inject(ApiService);

  protected readonly selected = signal<string | null>(null);
  protected readonly follow = signal(false);
  protected readonly panelCollapsed = signal(false);
  protected readonly refreshMs = signal(environment.refreshMs);

  /** See dashboard.ts's own copy of this -- fetched only for a clicked
   * marker, not the whole fleet on every poll. */
  private readonly extraStats = signal<Record<string, ExtraStats>>({});

  /** Every geofence this account can see -- the API scopes the list. */
  protected readonly geofences = signal<Geofence[]>([]);
  protected readonly showGeofences = signal(true);

  /**
   * The vehicle whose trail is drawn: the one selected, or the only one.
   * Its route today, then each live position as it arrives -- a line from
   * where it was to where it is, with the history page's direction arrows
   * -- and the camera follows it.
   */
  protected readonly trailId = computed(() => {
    const picked = this.selected();
    if (picked) {
      return picked;
    }
    const all = this.store.positioned();
    return all.length === 1 ? all[0].device.device_id : null;
  });
  private readonly trailFixes = signal<Fix[]>([]);
  protected readonly liveTrack = computed<MapTrack | null>(() => {
    const route = cleanRoute(this.trailFixes());
    return route.length > 1 ? { points: route.map((f) => [f.latitude, f.longitude] as const) } : null;
  });

  protected readonly markers = computed<MapMarker[]>(() =>
    toDeviceMarkers(
      this.store.positioned(),
      (id) => this.names.labelFor(id),
      (id) => this.store.haltedMinutes(id),
      (id) => this.icons.iconFor(id),
      (key) => this.language.t(key),
      (id) => this.extraStats()[id] ?? null,
      this.isAdmin(),
    ),
  );

  /** Devices in the list but with no readable fix -- they cannot be plotted. */
  protected readonly unplotted = computed(
    () => this.store.fleet().length - this.store.positioned().length,
  );

  // On by default: this is the live-tracking screen. Still one click away
  // to turn off via the Auto toggle in the refresh bar.
  protected readonly poller = createPoller(
    (manual) => (manual ? this.store.refresh() : this.store.refreshIfStale()),
    this.refreshMs,
    true,
  );

  constructor() {
    this.store.refreshIfStale();
    const live = inject(LiveSocket);
    let loading = 0;
    effect(() => {
      const id = this.trailId();
      untracked(() => {
        this.trailFixes.set([]);
        if (!id) {
          return;
        }
        // Focus on the vehicle as its trail starts.
        this.follow.set(true);
        const request = ++loading;
        const now = new Date();
        const ist = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
        const midnight = new Date(
          Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MINUTES * 60_000,
        );
        this.api.history(id, 2000, midnight.toISOString()).subscribe({
          next: (fixes) => {
            if (request === loading) {
              this.trailFixes.update((liveSoFar) => byFixTime([...fixes, ...liveSoFar]));
            }
          },
          error: () => {},
        });
      });
    });
    const positions = live.fixes$.subscribe((fix) => {
      if (fix.device_id !== this.trailId()) {
        return;
      }
      this.trailFixes.update((fixes) =>
        fixes.some((f) => f.id === fix.id) ? fixes : byFixTime([...fixes, fix]).slice(-5000),
      );
    });
    inject(DestroyRef).onDestroy(() => positions.unsubscribe());
    // Once per visit, not per poll: fences change only when someone edits
    // them in Settings, and a failure just leaves the map without outlines.
    // Only for an account with geofences switched on -- the API refuses others.
    if (this.auth.canUseGeofences()) {
      this.api.geofences().subscribe({
        next: (fences) => this.geofences.set(fences),
        error: () => {},
      });
    }
  }

  /** A click on a vehicle selects it and follows it -- every click, the
   * same vehicle again included (it used to toggle the selection off,
   * which read as the click not working). Clear deselects. */
  protected select(deviceId: string): void {
    this.selected.set(deviceId);
    this.follow.set(true);
    this.loadExtraStats(deviceId);
  }

  private loadExtraStats(deviceId: string): void {
    if (this.extraStats()[deviceId]) {
      return;
    }
    const since = new Date(Date.now() - 24 * 3_600_000).toISOString();
    this.api.history(deviceId, 500, since).subscribe({
      next: (fixes) => {
        this.extraStats.update((current) => ({ ...current, [deviceId]: trackSummary(fixes) }));
      },
      error: () => {},
    });
  }
}
