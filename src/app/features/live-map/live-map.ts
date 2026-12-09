import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { createPoller } from '../../core/polling';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { HALTED_THRESHOLD_MIN, cleanRoute, formatDurationMin, istDayStart, trackDistanceKm, trackSummary } from '../../core/format';
import { LiveSocket } from '../../core/live-socket.service';
import { withLiveTrail } from '../../core/live-trail';
import { Fix, Geofence } from '../../core/models';
import { TrackingStore } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { MapView } from '../../shared/map/map';
import { ExtraStats, toDeviceMarkers } from '../../shared/map/device-markers';
import { MapMarker, MapPoint, MapTrack, MapTrail } from '../../shared/map/map.types';
import { ClusterResult, clusterMarkers } from '../../shared/map/marker-clusters';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { StatusBadge } from '../../shared/ui/status-badge';
import { IgnitionBadge } from '../../shared/ui/ignition-badge';
import { Loading } from '../../shared/ui/loading';
import { AskAi } from '../../shared/ui/ask-ai';
import { AiStore } from '../../core/ai-store';
import { focusSearchOnSlash } from '../../shared/slash-focus';

/** The most positions kept per vehicle for its live line. */
const MAX_TRAIL_FIXES = 600;
/** A vehicle gets a line once it has gone this far since the map was opened. */
const MIN_TRAIL_METRES = 30;
/** Fleet positions loaded longer ago than this (a saved snapshot) do not seed the trails. */
const SAVED_POSITIONS_OLD_MS = 10 * 60_000;
const TRAIL_COLORS = ['#0ea5e9', '#f97316', '#10b981', '#e11d48', '#8b5cf6', '#eab308', '#14b8a6', '#ec4899'];

/** One stable colour per vehicle. */
function trailColor(deviceId: string): string {
  let h = 0;
  for (const ch of deviceId) {
    h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return TRAIL_COLORS[h % TRAIL_COLORS.length];
}

/** Every device's latest position on one map. */
@Component({
  selector: 'app-live-map',
  imports: [
    AskAi,
    Loading,
    RouterLink,
    MapView,
    StatusBadge,
    IgnitionBadge,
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
  /** Ask AI shows only on the web, and only once an admin saved a Gemini key. */
  protected readonly ai = inject(AiStore);

  protected readonly selected = signal<string | null>(null);
  /** Client-side fleet search; it never triggers another API request. */
  protected readonly search = signal('');
  protected readonly visibleEntries = computed(() => {
    const query = this.search();
    const entries = this.store.positioned();
    if (!query.trim()) return entries;
    // Same rule as the Devices list: name, id or owner, spaces and dashes ignored.
    return entries.filter(({ device }) => this.names.matches(device.device_id, query));
  });
  protected readonly follow = signal(false);
  /** Admin-only diagnostics: individual received fixes stay hidden until requested. */
  protected readonly adminMapMenuOpen = signal(false);
  protected readonly showReceivedPoints = signal(false);
  protected readonly receivedPoints = computed<MapPoint[]>(() => {
    if (!this.isAdmin() || !this.showReceivedPoints()) return [];
    return Object.values(this.seen()).flatMap((fixes) => fixes.map((fix) => ({
      id: fix.id,
      lat: fix.latitude,
      lng: fix.longitude,
      label: fix.device_id + ' · Received ' + new Date(fix.received_at).toLocaleString(),
    })));
  });
  protected readonly panelCollapsed = signal(false);
  protected readonly refreshMs = signal(environment.refreshMs);

  /** See dashboard.ts's own copy of this -- fetched only for a clicked
   * marker, not the whole fleet on every poll. */
  protected readonly extraStats = signal<Record<string, ExtraStats>>({});

  /** Every geofence this account can see -- the API scopes the list. */
  protected readonly geofences = signal<Geofence[]>([]);
  protected readonly showGeofences = signal(true);

  /**
   * The vehicle whose trail is drawn: the one selected, or the only one.
   * From where it was when watching began, each live position as it
   * arrives -- a line from where it was to where it is, with the history
   * page's direction arrows. The camera follows it once clicked.
   */
  protected readonly trailId = computed(() => {
    const picked = this.selected();
    if (picked) {
      return picked;
    }
    const all = this.store.positioned();
    return all.length === 1 ? all[0].device.device_id : null;
  });
  /** Every vehicle's positions since this map was opened (not the day's route: that is History's). */
  private readonly seen = signal<Record<string, Fix[]>>({});
  protected readonly liveTrack = computed<MapTrack | null>(() => {
    const id = this.trailId();
    const route = id ? cleanRoute(this.seen()[id] ?? []) : [];
    return route.length > 1 ? { points: route.map((f) => [f.latitude, f.longitude] as const) } : null;
  });

  /** A thin line for every OTHER vehicle that has really moved since opening; the selected one has the full trail. */
  protected readonly otherTrails = computed<MapTrail[]>(() => {
    const selected = this.trailId();
    const out: MapTrail[] = [];
    for (const [id, fixes] of Object.entries(this.seen())) {
      if (id === selected) {
        continue;
      }
      const route = cleanRoute(fixes);
      // Parked vehicles jitter: a line only once it has gone some way.
      if (route.length < 2 || trackDistanceKm(route) * 1000 < MIN_TRAIL_METRES) {
        continue;
      }
      out.push({ id, color: trailColor(id), points: route.map((f) => [f.latitude, f.longitude] as const) });
    }
    return out;
  });

  private addFixes(fixes: readonly Fix[]): void {
    this.seen.update((all) => withLiveTrail(all, fixes, MAX_TRAIL_FIXES));
  }

  /** The vehicles of a group marker the user clicked: only they are shown (so the map frames them). */
  protected readonly groupOnly = signal<readonly string[] | null>(null);

  /** Every vehicle's marker, crowded ones grouped on a big fleet (see marker-clusters.ts). */
  private readonly clustered = computed<ClusterResult>(() => {
    const only = this.groupOnly();
    const all = this.vehicleMarkers();
    const shown = only ? all.filter((m) => only.includes(m.id)) : all;
    return clusterMarkers(shown, this.selected(), (count) => this.language.t('map.group', { count }));
  });
  protected readonly markers = computed<MapMarker[]>(() => this.clustered().markers);

  /** A click on a marker: a group shows only its vehicles, a vehicle is selected. */
  protected onMarker(id: string): void {
    const members = this.clustered().members[id];
    if (members) {
      this.groupOnly.set(members);
      return;
    }
    this.select(id);
  }

  private readonly vehicleMarkers = computed<MapMarker[]>(() =>
    toDeviceMarkers(
      this.store.positioned(),
      (id) => this.names.labelFor(id),
      (id) => this.store.haltedMinutes(id),
      (id) => this.icons.iconFor(id),
      (key) => this.language.t(key),
      (id) => this.extraStats()[id] ?? null,
      this.isAdmin(),
      true,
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

  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  constructor() {
    this.store.refreshIfStale();
    focusSearchOnSlash(() => this.searchBox()?.nativeElement);
    const live = inject(LiveSocket);
    // The tapped vehicle in real time, the rest every 30 s; back to every fix on leaving.
    effect(() => live.setFocus(this.selected()));
    inject(DestroyRef).onDestroy(() => live.setFocus(null));
    // Every refresh and live batch adds each vehicle's shown position to its line -- not last
    // session's saved ones, which are not where watching began.
    effect(() => {
      const entries = this.store.positioned();
      untracked(() => {
        const at = this.store.lastLoadedAt();
        if (at !== null && Date.now() - at <= SAVED_POSITIONS_OLD_MS) {
          this.addFixes(entries.map((e) => e.latest));
        }
      });
    });
    // And every real position the socket sends, late ones from a backlog included. Not a raw stale
    // repeat of the halt spot: that drew the line back to the old halt.
    const positions = live.fixes$.subscribe((fix) => {
      if (this.store.isLivePosition(fix)) {
        this.addFixes([fix]);
      }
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
   * which read as the click not working). Clear deselects and frames
   * every vehicle again. */
  protected readonly selectedEntry = computed(() => {
    const id = this.selected();
    return id ? (this.store.positioned().find((e) => e.device.device_id === id) ?? null) : null;
  });

  /** "2h 5m" once a vehicle has stood still long enough to call it halted; else empty. */
  protected haltedFor(deviceId: string): string {
    const minutes = this.store.haltedMinutes(deviceId);
    return minutes !== null && minutes >= HALTED_THRESHOLD_MIN ? formatDurationMin(minutes) : '';
  }

  /** The app's "show all": drop the selection and frame every vehicle. */
  protected showAll(): void {
    this.clearSelection();
  }

  protected clearSelection(): void {
    this.groupOnly.set(null);
    this.selected.set(null);
    this.follow.set(false);
  }

  protected select(deviceId: string): void {
    this.selected.set(deviceId);
    this.follow.set(true);
    this.loadExtraStats(deviceId);
  }

  private loadExtraStats(deviceId: string): void {
    if (this.extraStats()[deviceId]) {
      return;
    }
    const since = istDayStart().toISOString();
    this.api.history(deviceId, 500, since).subscribe({
      next: (fixes) => {
        this.extraStats.update((current) => ({ ...current, [deviceId]: trackSummary(fixes) }));
      },
      error: () => {},
    });
  }
}
