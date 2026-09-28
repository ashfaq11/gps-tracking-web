import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ViewerLocation } from '../../core/geolocation.service';
import { createPoller } from '../../core/polling';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { trackSummary } from '../../core/format';
import { Geofence } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { MapView } from '../../shared/map/map';
import { ExtraStats, toDeviceMarkers } from '../../shared/map/device-markers';
import { MapMarker } from '../../shared/map/map.types';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { StatusBadge } from '../../shared/ui/status-badge';

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Every device's latest position on one map. */
@Component({
  selector: 'app-live-map',
  imports: [
    RouterLink,
    DecimalPipe,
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
  protected readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);
  private readonly language = inject(Language);
  private readonly api = inject(ApiService);
  protected readonly viewer = inject(ViewerLocation);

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

  private readonly map = viewChild(MapView);

  /** Distance from the viewer to each device, when both positions are known. */
  protected readonly nearest = computed(() => {
    const here = this.viewer.position();
    if (!here) {
      return null;
    }
    const ranked = this.store
      .positioned()
      .map((entry) => ({
        entry,
        km: haversineKm(here.lat, here.lng, entry.latest.latitude, entry.latest.longitude),
      }))
      .sort((a, b) => a.km - b.km);
    return ranked[0] ?? null;
  });

  protected showMe(): void {
    if (!this.viewer.active()) {
      this.viewer.start();
      return;
    }
    this.map()?.centreOnViewer();
  }

  // On by default: this is the live-tracking screen. Still one click away
  // to turn off via the Auto toggle in the refresh bar.
  protected readonly poller = createPoller(
    (manual) => (manual ? this.store.refresh() : this.store.refreshIfStale()),
    this.refreshMs,
    true,
  );

  constructor() {
    this.store.refreshIfStale();
    // Once per visit, not per poll: fences change only when someone edits
    // them in Settings, and a failure just leaves the map without outlines.
    this.api.geofences().subscribe({
      next: (fences) => this.geofences.set(fences),
      error: () => {},
    });
  }

  protected select(deviceId: string): void {
    this.selected.update((current) => (current === deviceId ? null : deviceId));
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
