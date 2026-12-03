import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ApiCache, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { formatNumber, formatSpeed, formatTimestamp, istDayStart, statusOf, trackSummary } from '../../core/format';
import { DeviceWithFix, FixBucket } from '../../core/models';
import { createPoller } from '../../core/polling';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { MapView } from '../../shared/map/map';
import { ExtraStats, toDeviceMarkers } from '../../shared/map/device-markers';
import { MapMarker } from '../../shared/map/map.types';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { FixesChart } from '../../shared/ui/fixes-chart';
import { DeviceName } from '../../shared/ui/device-name';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { StatTile } from '../../shared/ui/stat-tile';
import { IgnitionBadge } from '../../shared/ui/ignition-badge';
import { TrackerSignal } from '../../shared/ui/tracker-signal';
import { DrivingSummary } from './driving-summary';
import { Loading } from '../../shared/ui/loading';

/** What the dashboard says a vehicle is doing: reporting and moving, reporting and stopped, or not reporting. */
type DriveState = 'moving' | 'parked' | 'offline';

function driveStateOf(entry: DeviceWithFix): DriveState {
  const status = statusOf(entry.device.last_seen);
  if (status === 'stale' || status === 'offline') {
    return 'offline';
  }
  return (entry.latest?.speed_kmh ?? 0) > 0 ? 'moving' : 'parked';
}

/** Each state's label key, in the order the summary strip shows them. */
const DRIVE_STATES: { key: DriveState; label: string }[] = [
  { key: 'moving', label: 'dash.strip.moving' },
  { key: 'parked', label: 'dash.strip.parked' },
  { key: 'offline', label: 'status.offline' },
];

interface Range {
  label: string;
  hours: number;
  bucketMinutes: number;
}

const RANGES: Range[] = [
  { label: '6h', hours: 6, bucketMinutes: 15 },
  { label: '24h', hours: 24, bucketMinutes: 60 },
  { label: '7d', hours: 168, bucketMinutes: 360 },
  { label: '30d', hours: 720, bucketMinutes: 1440 },
];

@Component({
  selector: 'app-dashboard',
  imports: [Segmented, 
    Loading,
    RouterLink,
    MapView,
    StatTile,
    IgnitionBadge,
    TrackerSignal,
    DrivingSummary,
    FixesChart,
    RefreshBar,
    RelativeTimePipe,
    DeviceName,
    TranslatePipe,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
})
export class Dashboard {
  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly router = inject(Router);
  protected readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);
  private readonly language = inject(Language);
  private readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;
  /** The last-24-hours card reads the trip report, which an admin can switch off per account. */
  protected readonly canSeeReports = computed(() => this.auth.hasFeature('reports'));
  protected readonly displayName = this.auth.displayName;
  protected readonly formatSpeed = formatSpeed;
  protected readonly formatNumber = formatNumber;

  protected readonly ranges = RANGES;
  protected readonly range = signal(RANGES[1]);
  protected readonly rangeOptions: SegmentedOption[] = RANGES.map((r) => ({ value: r.label, label: r.label }));
  protected pickRange(label: string): void {
    const range = RANGES.find((r) => r.label === label);
    if (range) {
      this.setRange(range);
    }
  }
  protected readonly buckets = signal<readonly FixBucket[]>([]);
  protected readonly chartError = signal<string | null>(null);
  protected readonly refreshMs = signal(environment.refreshMs);
  /** Bumped on every refresh; the trip report decides whether to reload. */
  protected readonly refreshKey = signal(0);

  protected readonly counts = this.store.statusCounts;

  /** The fleet-status breakdown. Labels and hints are translation keys, not
   * text, so the rows follow the language; the template pipes them through
   * `| translate`. */
  protected readonly statusRows = computed(() => {
    const counts = this.counts();
    return [
      { key: 'live', label: 'status.live', hint: 'dash.status.live.hint', count: counts.live },
      { key: 'idle', label: 'status.idle', hint: 'dash.status.idle.hint', count: counts.idle },
      { key: 'stale', label: 'status.stale', hint: 'dash.status.stale.hint', count: counts.stale },
      {
        key: 'offline',
        label: 'status.offline',
        hint: 'dash.status.offline.hint',
        count: counts.offline,
      },
    ];
  });
  protected readonly summary = this.store.summary;

  /** The vehicles, most recently seen first, each with what it is doing. */
  protected readonly recent = computed(() =>
    this.store
      .fleet()
      // An account's own vehicles: all of them. An admin's whole fleet: the most recent twelve.
      .slice(0, this.isAdmin() ? 12 : undefined)
      .map((entry) => ({ ...entry, state: driveStateOf(entry) })),
  );

  /** The summary strip: how many vehicles are moving, parked and not reporting. */
  protected readonly driveCounts = computed(() => {
    const counts: Record<DriveState, number> = { moving: 0, parked: 0, offline: 0 };
    for (const entry of this.store.fleet()) {
      counts[driveStateOf(entry)]++;
    }
    return DRIVE_STATES.map((state) => ({ ...state, count: counts[state.key] }));
  });

  protected readonly lastFixLabel = computed(() =>
    formatTimestamp(this.summary()?.last_fix_at ?? null),
  );

  /**
   * Where everything is right now.
   *
   * The map is on the home screen because "where are my vehicles" is the
   * question this app exists to answer, and it was previously a click away
   * behind a nav link. The counts above it are context for the map, not a
   * substitute for it.
   */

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

  /**
   * Distance/top-speed/GPS-signal, fetched only for a device someone has
   * actually clicked -- a fleet poll fetches just each device's latest fix,
   * so getting these for all of them up front would mean one history
   * request per device, every poll, for a popup most will never open.
   */
  private readonly extraStats = signal<Record<string, ExtraStats>>({});

  /** A marker click both selects the device and, the first time, kicks off
   * fetching the extra popup stats for it. */
  protected onMarkerClick(deviceId: string): void {
    this.selected.set(deviceId);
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
      // Popup just keeps showing its base fields -- no error banner for a
      // detail nobody asked to see fail.
      error: () => {},
    });
  }

  protected readonly selected = signal<string | null>(null);

  /** Devices with no readable fix cannot be plotted; say so rather than hide it. */
  protected readonly unplotted = computed(
    () => this.store.fleet().length - this.store.positioned().length,
  );

  protected openSelected(): void {
    const id = this.selected();
    if (id) {
      void this.router.navigate(['/devices', id]);
    }
  }

  // Off by default -- a plain browse should not keep polling in the
  // background; Refresh and the Auto toggle are right there if wanted.
  protected readonly poller = createPoller((manual) => this.load(manual), this.refreshMs, false);

  constructor() {
    this.load(false);
  }

  protected setRange(range: Range): void {
    this.range.set(range);
    this.loadChart();
  }

  /** `manual`: Refresh was pressed, so fetch even a fleet that is fresh. */
  protected load(manual = true): void {
    if (manual) {
      this.cache.invalidate('fixes:');
      this.store.refresh(15, this.range().hours, { summary: true });
    } else {
      this.store.refreshIfStale({ summary: true, recentHours: this.range().hours });
    }
    this.loadChart();
    this.refreshKey.update((key) => key + 1);
  }

  protected format(value: number | null | undefined): string {
    return formatNumber(value);
  }

  private loadChart(): void {
    const { hours, bucketMinutes } = this.range();
    this.cache
      .get(`fixes:${hours}:${bucketMinutes}`, RECENT_TTL_MS, () =>
        this.api.fixesOverTime(hours, bucketMinutes),
      )
      .subscribe({
        next: (buckets) => {
          this.buckets.set(buckets);
          this.chartError.set(null);
        },
        error: (error: unknown) => this.chartError.set(messageFor(error)),
      });
  }
}
