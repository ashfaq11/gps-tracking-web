import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EMPTY, Observable, Subscription, expand, forkJoin, map, reduce } from 'rxjs';

import { AddressService } from '../../core/address.service';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import {
  HALTED_THRESHOLD_MIN,
  HISTORY_HALT_MIN,
  IST_OFFSET_MINUTES,
  STOP_ENDS_WITHIN_M,
  byFixTime,
  cleanRoute,
  drawingRoute,
  hasGpsLock,
  fixTime,
  formatClock,
  formatCoords,
  formatCourse,
  formatDistanceKm,
  formatDurationMin,
  formatNumber,
  formatSpeed,
  formatShortTimestamp,
  formatTimestamp,
  haversineMetres,
  parseTime,
  relativeTime,
  signalIsFresh,
  statusOf,
  plausibleTopSpeed,
  trackDistanceKm,
  batteryVoltsState,
  VOLTS_BARS,
} from '../../core/format';
import { Clock } from '../../core/clock';
import { Fix } from '../../core/models';
import { createPoller } from '../../core/polling';
import { DeviceNames } from '../../core/device-names.service';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { Language } from '../../core/language.service';
import { LiveSocket } from '../../core/live-socket.service';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { environment } from '../../../environments/environment';
import { MapView } from '../../shared/map/map';
import {
  HALT_CLUSTER_FAR_M,
  HALT_CLUSTER_NEAR_M,
  HALT_CLUSTER_ZOOM,
  HaltCluster,
  HaltInput,
  clusterHalts,
  haltClusterRadius,
} from '../../shared/map/halt-clusters';
import { MapMarker, MapPin, MapPoint, MapTrack } from '../../shared/map/map.types';
import { unrecordedCorners } from '../../shared/map/unrecorded-corners';
import { DEFAULT_VEHICLE_ICON } from '../../shared/map/vehicle-icons';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { IgnitionBadge } from '../../shared/ui/ignition-badge';
import { IgnitionChip } from '../../shared/ui/ignition-chip';
import { RefreshBar } from '../../shared/ui/refresh-bar';
import { DeviceSubscriptionPanel } from './device-subscription';
import { AntiTheftCard } from './anti-theft-card';
import { NotReportingCard } from './not-reporting-card';
import { SavePlaceForm } from '../../shared/ui/save-place-form';
import { TopPlaces } from './top-places-card';
import { EnginePanel } from './engine-panel';
import { TrackerPanel } from './tracker-panel';
import { dayWindow, shiftDate, toDateInput } from '../geofence-report/day-window';
import { Loading } from '../../shared/ui/loading';

/**
 * The default: the vehicle's current position and nothing else. Opening a
 * device used to pull its last hour of history straight away -- several
 * paged requests and a trail most visits never looked at. The route is now
 * fetched only once a day is picked.
 */
const CURRENT_ONLY = -2;

/** Stat cards that summarise a loaded window, hidden when there is none. */
const WINDOW_STATS = new Set([
  'detail.stat.pointsShown',
  'detail.stat.distance',
  'detail.stat.topSpeed',
  'detail.stat.avgSpeed',
  'detail.stat.moving',
  'detail.stat.halts',
]);

/**
 * Two ways to look at a vehicle: where it is now, or one whole day (the
 * Date option, hours: -1) -- its route, stops and replay for that day.
 * Rolling 1h/12h/1d/7d windows are gone: a replay is always of one day.
 */
const WINDOWS = [
  { label: 'Current', hours: CURRENT_ONLY, adminOnly: false },
  { label: 'Date', hours: -1, adminOnly: false },
];

/** How far back the date picker goes. */
const DATE_PICKER_MAX_DAYS_BACK = 90;

/**
 * Two consecutive fixes this close together are the same parking spot, not
 * travel. Measured rather than read off `speed_kmh`, because a tracker at
 * rest reports a jittery 1-3 km/h as often as a clean zero, and a halt that
 * only *sometimes* counts as one would play back inconsistently.
 */
const PARKED_RADIUS_M = 20;
/** Under this, a fix within PARKED_RADIUS_M of a stop is parking jitter, not a departure. */
const PARKED_JITTER_KMH = 5;
/**
 * A tracker that goes silent while parked (28212: no ignition wire) leaves a
 * gap of this many minutes or more that starts and ends within
 * STOP_ENDS_WITHIN_M: it stood there for the whole gap, whatever speed its
 * last fix before the gap read. The same silence after the latest fix shows
 * it parked at its last spot.
 */
const QUIET_PARKED_MIN = 10;
/** A silence that ends farther than STOP_ENDS_WITHIN_M still counts as a stop
 * up to this far, if covering it would have averaged GAP_STOP_MAX_KMH or less. */
const GAP_STOP_MAX_M = 2000;
const GAP_STOP_MAX_KMH = 3;

/**
 * Above this, the vehicle did not drive there -- fixes are missing.
 *
 * Generous on purpose: it is a "no road vehicle did this" line, not a speed
 * limit. Anything under it is left alone, because a trail that breaks itself
 * over ordinary fast driving is worse than one that occasionally bridges a
 * short outage.
 */
const IMPLAUSIBLE_KMH = 150;

/** Silence longer than this, with real movement across it, is a gap rather
 * than a slow stretch: the device stopped reporting and resumed elsewhere. */
const GAP_SILENCE_S = 15 * 60;

/** Under this, a move is parking drift or a slow crawl, never a gap --
 * whatever the clock says. */
const GAP_MIN_METRES = 500;
/** Leaving a halt, a tracker's first fix on the move can come this far down the road; nearer is a departure, not a gap. */
const GAP_PARKED_MIN_METRES = 3000;

/** Trail dots are canvas-rendered, but a few hundred is still the point at
 * which panning starts to cost -- see `preferCanvas` in map.ts. A window
 * holding more fixes than this is thinned evenly across its whole span, not
 * truncated at one end. */
const MAX_TRAIL_DOTS = 400;

/**
 * The longest a replay will dwell on a single halt, however many fixes the
 * vehicle emitted while it sat there.
 *
 * A parked tracker still heartbeats -- every 30 minutes on the GT06 units
 * here -- and playback gave each of those fixes the same screen time as a
 * fix from a vehicle doing 60 km/h. An overnight stop then swallowed the
 * entire replay: the marker sat motionless while the clock ran, which reads
 * as playback being broken rather than as a van parked outside a depot.
 */
const PARKED_DWELL_MS = 5_000;

/** "Today" and the date picker both work in IST wall-clock. */
const IST_OFFSET_MIN = IST_OFFSET_MINUTES;

/** Today in IST, midnight through now -- the Date option's fallback. Moves
 * the instant forward by the IST offset, then reads UTC fields back off it to get
 * today's date *as IST sees it*, not this machine's. */
function todayRangeIso(): { since: string; until: string } {
  const now = new Date();
  const ist = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const midnight = new Date(
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) -
      IST_OFFSET_MIN * 60_000,
  );
  return { since: midnight.toISOString(), until: now.toISOString() };
}

const GREEN = '#16a34a';
const AMBER = '#f59e0b';
const RED = '#dc2626';
const DIM = 'rgba(148, 163, 184, 0.45)';

@Component({
  selector: 'app-device-detail',
  imports: [
    Segmented,
    Loading,
    FormsModule,
    MapView,
    RefreshBar,
    RelativeTimePipe,
    DeviceName,
    DeviceSubscriptionPanel,
    AntiTheftCard,
    NotReportingCard,
    SavePlaceForm,
    TopPlaces,
    EnginePanel,
    TrackerPanel,
    IgnitionBadge,
    IgnitionChip,
    TranslatePipe,
  ],
  templateUrl: './device-detail.html',
  styleUrl: './device-detail.css',
  // Escape comes back from a maximized map.
  host: { '(document:keydown.escape)': 'maximized.set(false)' },
})
export class DeviceDetail {
  /** Bound from the :deviceId route param by withComponentInputBinding. */
  readonly deviceId = input.required<string>();
  /** `?day=YYYY-MM-DD` (IST), from the History page: open on that day's
   * route, ready to replay, instead of the current position. */
  readonly day = input<string | undefined>(undefined);

  private readonly api = inject(ApiService);
  private readonly clock = inject(Clock);
  private readonly store = inject(TrackingStore);
  private readonly names = inject(DeviceNames);
  /** Whether this vehicle has a name. Without one the heading is the IMEI
   * itself, so the line under it leaves the IMEI out rather than repeat it. */
  protected readonly named = computed(() => this.names.hasName(this.deviceId()));
  protected readonly vehicleLabel = computed(() => this.names.labelFor(this.deviceId()));
  private readonly language = inject(Language);
  protected readonly auth = inject(AuthService);

  /** The stat grid beside the map. Labels are translation keys; the template
   * pipes them through `| translate` so they follow the language. */
  protected readonly statCards = computed(() => {
    // The replay head's fix, not the newest one -- shownFix falls back to
    // latest() whenever a replay is not running, so the live reading is
    // unchanged. Reading latest() directly left every per-fix card frozen
    // at the live value for the whole of a playback: the marker slid along
    // the trail while the speed, heading and coordinates beside it never
    // moved, which reads as a replay that is not working at all.
    //
    // The aggregate cards below (distance, top speed, points shown, GPS
    // signal) describe the whole window rather than one fix, and the halt
    // is a live state, so those stay as they are.
    const fix = this.shownFix();
    // How long it has been stopped, for any stop -- the 10-minute threshold
    // is for calling it a halt on the map, but a card reading "--" for a
    // vehicle stopped 6 minutes looked broken. "Moving" when it is moving;
    // "--" only when there is nothing to judge from.
    const haltedMinutes = this.store.haltedMinutes(this.deviceId());
    const latestFix = this.store.latestFor(this.deviceId());
    // A tracker that went quiet mid-journey leaves a speed on its last
    // fix. Days later "40 km/h · Moving" is not a reading, it is the last
    // thing heard -- so outside a replay, a silent tracker says so instead.
    const status = statusOf(latestFix?.received_at);
    const silent =
      this.replayIndex() === null && !!latestFix && (status === 'stale' || status === 'offline');
    const cards = [
      { label: 'detail.stat.speed', value: silent ? '--' : formatSpeed(fix?.speed_kmh) },
      {
        // "Halted: Offline" answered a question nobody asked.
        label: silent ? 'devices.col.status' : 'detail.stat.halted',
        value: silent
          ? this.language.t(`status.${status}`)
          : haltedMinutes !== null
            ? formatDurationMin(haltedMinutes)
            : (latestFix?.speed_kmh ?? 0) > 0
              ? this.language.t('detail.halted.moving')
              : '--',
      },
      // Heading and satellite count: tracker diagnostics, admin only.
      ...(this.auth.isAdmin()
        ? [
            { label: 'detail.stat.heading', value: formatCourse(fix?.course_deg) },
            { label: 'detail.stat.satellites', value: `${fix?.satellites ?? '--'}` },
          ]
        : []),
      { label: 'detail.stat.pointsShown', value: `${this.history().length}` },
      { label: 'detail.stat.distance', value: this.distance() },
      { label: 'detail.stat.topSpeed', value: this.topSpeed() },
      // What else the day's fixes give: how fast it went when it went, when it
      // was on the move, and how long it sat in halts.
      { label: 'detail.stat.avgSpeed', value: this.dayFigures().avgSpeed },
      { label: 'detail.stat.moving', value: this.dayFigures().moving },
      { label: 'detail.stat.halts', value: this.dayFigures().halts },
      { label: 'detail.stat.gpsSignal', value: this.fixQuality() },
      ...(this.auth.isAdmin()
        ? [
            {
              label: 'detail.stat.position',
              value: fix ? `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}` : '--',
            },
          ]
        : []),
    ];
    // With no window loaded these describe nothing -- 0 points, no distance.
    return this.isCurrent() ? cards.filter((card) => !WINDOW_STATS.has(card.label)) : cards;
  });

  /** The window's figures that are not one fix's: average speed while moving,
   * the first and last move, and the halts (10 minutes or more) with their total. */
  private readonly dayFigures = computed(() => {
    const fixes = this.chronological();
    const moving = fixes.filter((fix) => (fix.speed_kmh ?? 0) > 0);
    const avg = moving.length
      ? Math.round(moving.reduce((sum, fix) => sum + (fix.speed_kmh ?? 0), 0) / moving.length)
      : null;
    const first = moving[0];
    const last = moving[moving.length - 1];
    const halts = this.stops().filter((stop) => stop.minutes >= HISTORY_HALT_MIN);
    return {
      avgSpeed: avg === null ? '--' : formatSpeed(avg),
      moving: first && last ? `${formatClock(fixTime(first))} – ${formatClock(fixTime(last))}` : '--',
      halts: halts.length
        ? `${halts.length} · ${formatDurationMin(halts.reduce((sum, stop) => sum + stop.minutes, 0))}`
        : '0',
    };
  });

  /** The map and its replay bar filling the window -- the map alone can go
   * fullscreen from its own control, but that leaves the replay behind. */
  protected readonly maximized = signal(false);

  /** WINDOWS filtered to what this account is allowed to pick -- 7d hides
   * itself for a scoped account rather than showing and then refusing it. */
  protected readonly windows = computed(() =>
    this.auth.isAdmin() ? WINDOWS : WINDOWS.filter((w) => !w.adminOnly),
  );
  protected readonly window = signal(WINDOWS[0]);
  /** The windows this account may pick, as a segmented switch (the label is what tells them apart). */
  protected readonly windowOptions = computed<SegmentedOption[]>(() =>
    this.windows().map((option) => ({
      value: option.label,
      label:
        option.hours === -2
          ? this.language.t('detail.window.current')
          : option.hours === -1
            ? this.language.t('detail.window.date')
            : option.label,
    })),
  );
  protected pickWindow(label: string): void {
    const option = this.windows().find((w) => w.label === label);
    if (option) {
      this.selectWindow(option);
    }
  }
  /**
   * The server's own cap (api/config.py's max_page_size, currently 1000) --
   * used as the page size for `fetchAllHistory` below, not a viewer-chosen
   * total any more. This used to be a dropdown capped at one request, so a
   * wide window silently showed only its newest slice; the map or the
   * gap-detection then read as wrong when it was really just a cutoff no
   * one could see. A plain constant, not a signal: nothing writes to it.
   */
  private readonly pageSize = 1000;

  /**
   * Hard stop on how many pages one load() will walk, so a bug in the
   * pagination below (or a device with an implausible number of fixes)
   * cannot turn one request into an unbounded loop. 50 pages is 50,000
   * fixes -- for scale, a tracker heartbeating every 30s all day is under
   * 3,000, so a real window should never come close to this.
   */
  private readonly maxHistoryPages = 50;
  /**
   * The one day the Date option shows, as YYYY-MM-DD in IST -- the whole
   * day, midnight to midnight (today: midnight to now). Picking a day
   * loads it straight away; there is no second date to get wrong.
   */
  protected readonly dayLocal = signal(toDateInput(new Date()));
  /** The history fetch in flight, cancelled when a newer one starts. */
  private historyRequest?: Subscription;
  protected readonly todayLocal = toDateInput(new Date());
  protected readonly earliestDayLocal = shiftDate(this.todayLocal, -DATE_PICKER_MAX_DAYS_BACK);
  protected readonly isCustom = computed(() => this.window().hours === -1);
  /** Showing the current position only -- no history fetched or drawn. */
  protected readonly isCurrent = computed(() => this.window().hours === CURRENT_ONLY);

  /** The bounds actually sent to the API. A preset is a rolling lower
   * bound; the Date option is the picked day (today when the field is
   * empty or not a real date -- never an unbounded "everything"). */
  protected readonly range = computed<{ since?: string; until?: string }>(() => {
    if (this.isCustom()) {
      const bounds = dayWindow(this.dayLocal());
      if (!bounds) {
        return todayRangeIso();
      }
      const until = new Date(Math.min(bounds.until.getTime(), Date.now()));
      return { since: bounds.since.toISOString(), until: until.toISOString() };
    }
    const hours = this.window().hours;
    return {
      since: hours > 0 ? new Date(Date.now() - hours * 3_600_000).toISOString() : undefined,
    };
  });

  /** A day in the future has nothing to show yet. */
  protected readonly rangeError = computed(() => {
    if (!this.isCustom()) {
      return null;
    }
    return this.dayLocal() > this.todayLocal ? 'Pick a day up to today.' : null;
  });

  /**
   * A closed historical range cannot change, so polling it re-fetches an
   * identical answer every 15 seconds. Auto-refresh stays available for the
   * presets and for a half-open custom range, which can still grow.
   */
  protected readonly liveRange = computed(() => {
    // Today is still growing; any earlier day is closed.
    return !this.isCustom() || this.dayLocal() >= this.todayLocal;
  });
  protected readonly refreshMs = signal(environment.refreshMs);

  protected readonly history = signal<Fix[]>([]);
  /** The history row the user clicked, dropped as a pin on the map. */
  protected readonly selectedFixId = signal<number | null>(null);

  /**
   * Trip replay: a *fractional* position along `chronological`, or null when
   * showing the live position. Every fleet product has this, and it is the
   * only way to answer "where was it at 3pm" without reading coordinates off
   * a table.
   *
   * Fractional, not an integer index, because a vehicle does not teleport
   * between fixes. 2.4 means "40% of the way from fix 2 to fix 3", and the
   * marker is drawn there -- so it slides along each segment of the trail
   * instead of hopping from point to point once a second.
   */
  private readonly replayAt = signal<number | null>(null);

  /** The whole fix the replay head is on or has just passed. */
  protected readonly replayIndex = computed(() => {
    const at = this.replayAt();
    return at === null ? null : Math.floor(at);
  });

  protected readonly playing = signal(false);
  /**
   * Playback speed as a multiple of real time. Real time itself is useless
   * here -- two hours of history would take two hours -- so the range starts
   * where a journey is watchable and ends where it is a quick scan.
   */
  protected readonly speeds = [16, 60, 300, 1200, 3600];
  protected readonly speed = signal(60);
  /** The newest fix in the loaded window, or null if the window is empty. */
  private readonly newestInWindow = signal<Fix | null>(null);

  /**
   * The vehicle's position: the newest fix in the window, or -- when the
   * window is empty, a device quiet for longer than it -- the store's last
   * known one. Computed rather than copied at load time: the store fetches
   * that /latest just *after* the history returns, so a copy taken then was
   * still null, and the page showed no vehicle (and nothing to focus the
   * map on) until the next poll.
   */
  protected readonly latest = computed(
    () => this.newestInWindow() ?? this.store.latestFor(this.deviceId()),
  );
  protected readonly addresses = inject(AddressService);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadedAt = signal<number | null>(null);

  /**
   * History arrives newest first; a trail has to be drawn oldest first --
   * in the order the device took the fixes (`fixed_at`), not the order the
   * API received them.
   *
   * Those differ whenever a tracker buffers: out of coverage it keeps
   * fixing, then uploads the backlog in one burst on reconnect, interleaved
   * with live fixes (the GT06 units here arrive up to ~9 min late). Sorted
   * by arrival, each late fix was drawn back where the vehicle used to be,
   * and gapIndices, seeing time run backwards between neighbours, called
   * it an impossible speed and cut the line -- so the more data fed in, the
   * more broken the route.
   */
  protected readonly chronological = computed(() =>
    // Cleaned of positions the tracker did not really occupy -- no-lock
    // fixes and isolated "dirty point" jumps (see cleanRoute) -- so the
    // route, replay, stops and distance all follow the real path. The
    // history table reads history() and still lists every fix.
    cleanRoute(byFixTime(this.history())),
  );

  /** The fixes the route *line* is drawn through: `chronological` without
   * weak-satellite fixes, impossible jumps and the drift around a halt (see
   * drawingRoute). Replay, stops and distance keep `chronological`. */
  private readonly drawn = computed(() => drawingRoute(this.chronological()));

  /**
   * The trail: each fix connected to the next by a straight line, nothing
   * else. This page used to walk the result through OSRM's Route API to
   * follow the actual road, but Route answers with the real drivable path
   * between whatever two points it is given, however far apart or however
   * they were reached -- for two fixes that were not actually adjacent on
   * one continuous drive (a lane change, a service road at GPS-noise
   * resolution, a stretch the sparser history skips over) that path is a
   * real road, just not the one this vehicle took, and it drew on the map
   * as a route nobody drove. A straight line between two real fixes is
   * never wrong about anything except the curve of the road in between; an
   * invented route can be wrong about the road itself.
   */
  private readonly rawTrackPoints = computed(() =>
    this.drawn().map((fix) => [fix.latitude, fix.longitude] as const),
  );

  /**
   * Where the trail is not known to be continuous -- indices into
   * `rawTrackPoints`, each starting a new segment. A parked tracker
   * heartbeating every half hour is silent for ages and goes nowhere, which
   * is not a gap; `gapIndices` only breaks the line where real movement
   * implies missing fixes (implausible speed or long silence), so those
   * stretches draw as a break rather than a straight line jumping between
   * two unrelated places.
   */
  private readonly rawGaps = computed(() => gapIndices(this.drawn()));

  /** Edges that cut straight across a turn the tracker never reported
   * (unrecorded-corners.ts): drawn dashed like a gap, so the map says "path
   * not recorded here" rather than claiming a road through the buildings. */
  private readonly cornerGaps = computed(() =>
    unrecordedCorners(this.drawn(), this.rawGaps()),
  );

  protected readonly track = computed<MapTrack>(() => ({
    points: this.rawTrackPoints(),
    gaps: [...this.rawGaps(), ...this.cornerGaps()].sort((a, b) => a - b),
  }));

  /** The fix the replay head is on -- what the popup and telemetry describe. */
  protected readonly shownFix = computed(() => {
    const index = this.replayIndex();
    if (index === null) {
      return this.latest();
    }
    return this.chronological()[index] ?? this.latest();
  });

  /**
   * Exactly where to draw the marker: between two fixes while replaying,
   * on the newest fix otherwise.
   *
   * The heading comes from the segment being travelled rather than the
   * fix's own `course_deg`. Over a straight line between two points those
   * agree, but the reported course is whatever the vehicle was doing at the
   * instant of the fix -- using it would point the car off the line it is
   * visibly sliding along.
   */
  protected readonly shownPoint = computed(() => {
    const at = this.replayAt();
    const fixes = this.chronological();
    const live = this.latest();

    if (at === null || fixes.length < 2) {
      return live
        ? { lat: live.latitude, lng: live.longitude, course: live.course_deg }
        : null;
    }

    const index = Math.min(Math.floor(at), fixes.length - 1);
    const from = fixes[index];
    const to = fixes[index + 1];
    if (!from) {
      return live ? { lat: live.latitude, lng: live.longitude, course: live.course_deg } : null;
    }
    if (!to) {
      return { lat: from.latitude, lng: from.longitude, course: from.course_deg };
    }

    const fraction = at - index;
    return {
      lat: from.latitude + (to.latitude - from.latitude) * fraction,
      lng: from.longitude + (to.longitude - from.longitude) * fraction,
      course: bearing(from.latitude, from.longitude, to.latitude, to.longitude),
    };
  });

  protected readonly markers = computed<MapMarker[]>(() => {
    const fix = this.shownFix();
    const point = this.shownPoint();
    if (!fix || !point) {
      return [];
    }
    const icon = this.deviceRow()?.icon ?? DEFAULT_VEHICLE_ICON;
    // Was missing entirely before -- this marker never carried halted state
    // at all, unlike the fleet map's, so this page's own vehicle showed
    // neither the indigo disc nor a "Halted" row no matter how long it had
    // been stopped. store.haltedMinutes is the same derived-from-history
    // value the fleet map already uses, not a second computation of it --
    // but it is *live* state (the device's latest fix, right now), which
    // only describes the vehicle while this marker is sitting on that
    // latest fix. Mid-replay it sits on some earlier fix instead, and a
    // device that happens to be parked right now (a bus back at the depot,
    // an auto pulled over for the night) would report itself halted for
    // every frame of the replay, including the ones where it was plainly
    // driving -- which also silently kills the direction arrow, since
    // `iconFor` never rotates a halted marker. haltedMinutesAt looks at the
    // fix actually being shown instead.
    const replayIndex = this.replayIndex();
    const haltedMinutes =
      replayIndex === null
        ? this.store.haltedMinutes(fix.device_id)
        : haltedMinutesAt(this.chronological(), replayIndex);
    const halted = haltedMinutes !== null && haltedMinutes >= HALTED_THRESHOLD_MIN;
    const status = statusOf(fix.received_at);
    // The speed rides beside the vehicle while it moves: through a replay,
    // the fix being played; on its current position, only a fresh one, so a
    // tracker gone quiet mid-drive never shows a stale speed. Standing still
    // (0 km/h, or halted) shows nothing -- markerCaption leaves a stop's
    // own "Halted" caption as it was.
    const speedKmh = fix.speed_kmh ?? 0;
    const moving =
      speedKmh > 0 && !halted && (replayIndex !== null || status === 'live' || status === 'idle');
    return [
      {
        id: fix.device_id,
        lat: point.lat,
        lng: point.lng,
        label: this.names.labelFor(fix.device_id),
        status,
        // One device on this screen, so its marker is "here" rather than
        // one of many: the standard blue location puck, not a status colour.
        kind: 'current',
        icon,
        courseDeg: point.course,
        halted,
        haltedMinutes,
        moving,
        speedKmh: moving ? speedKmh : null,
        // Current location (not mid-replay) on a fresh fix pulses like the
        // replay dot does, even when parked or reporting no course.
        livePulse: replayIndex === null && (status === 'live' || status === 'idle'),
        details: [
          [this.language.t('device.positionRecorded'), formatShortTimestamp(fixTime(fix))],
          // No "Type" row: the icon on the map already says it.
          [this.language.t('detail.stat.speed'), formatSpeed(fix.speed_kmh)],
          ...this.diagnosticRows(fix, false),
          ...this.positionRow(fix),
          ...(halted
            ? ([[this.language.t('map.halted'), formatDurationMin(haltedMinutes)]] as const)
            : []),
        ],
      },
    ];
  });

  /**
   * Every fix as a clickable dot. Capped: past a few hundred the dots merge
   * into the line anyway, and the newest are the ones worth clicking.
   */
  /**
   * Every stretch of consecutive 0 km/h fixes in the window shown, not just
   * whichever one is happening right now -- a trip replay should show every
   * stop it made, not only the one it is currently sitting in. `minutes` is
   * the gap between the run's first and last fix, which slightly
   * underestimates the true stop (it started somewhere between the last
   * moving fix and this run's first, and likewise at the other end) by
   * about one fix interval -- the same approximation `medianGapMs` already
   * accepts elsewhere on this page.
   *
   * The one exception is the run that ends on the device's actual latest
   * fix: if it stopped there and simply has not reported again, the stop
   * keeps growing after that last ping, so bounding it by "last fix in the
   * run" would freeze it (and, worse, hide it entirely for a device whose
   * very last fix is its only stationary one -- a single fix is otherwise
   * too little to call a "stop"). That run alone is measured against now.
   */
  private readonly stops = computed<{ fixes: Fix[]; minutes: number; midpoint: Fix }[]>(() => {
    const stops: { fixes: Fix[]; minutes: number; midpoint: Fix }[] = [];
    const latestId = this.latest()?.id;
    let run: Fix[] = [];
    // `next` is the fix that ended the run (the vehicle moving again), if any.
    const flush = (trailing: boolean, next?: Fix) => {
      const ongoing = trailing && run.length > 0 && run[run.length - 1].id === latestId;
      if (run.length > 0) {
        // The stop lasts until the vehicle was seen leaving, not just to its last
        // stationary fix: a parked tracker reports every few minutes (or once as
        // the engine goes off), so a long stop can hold a single fix. Only when
        // that next fix is still close by (the same rule as the app's findStops).
        const departure =
          next && haversineMetres(run[run.length - 1], next) <= STOP_ENDS_WITHIN_M ? next : undefined;
        const first = parseTime(fixTime(run[0]));
        const last = ongoing ? Date.now() : parseTime(fixTime(departure ?? run[run.length - 1]));
        const minutes = first !== null && last !== null ? (last - first) / 60_000 : 0;
        // One stationary fix is a stop only if it was seen standing for a minute or more.
        if (run.length >= 2 || ongoing || (departure !== undefined && minutes >= HISTORY_HALT_MIN)) {
          stops.push({ fixes: run, minutes, midpoint: run[Math.floor(run.length / 2)] });
        }
      }
      run = [];
    };
    for (const fix of this.chronological()) {
      // A parked tracker reads a jittery 1-4 km/h as often as 0: still within
      // PARKED_RADIUS_M of where the stop began, it is the same stop.
      const speed = fix.speed_kmh ?? 0;
      if (speed === 0 || (speed < PARKED_JITTER_KMH && run.length > 0 && haversineMetres(run[0], fix) <= PARKED_RADIUS_M)) {
        run.push(fix);
      } else {
        flush(false, fix);
      }
    }
    flush(true); // a still-ongoing stop, if the most recent fix is also stationary
    return addGapStops(this.chronological(), stops, latestId);
  });

  /**
   * The history table's rows: every fix, except that a stop collapses down
   * to just its first reading -- the moment it arrived and went stationary,
   * which is what "Halted for 60 min" is describing the start of. Keeping
   * the last reading instead read as a contradiction ("38 min ago... halted
   * for 1 h?"): the row's own time is when THAT fix was taken, and a stop's
   * defining moment is when it began, not its most recent confirmation that
   * it was still going. The map trail (`points`, below) still carries every
   * one of those fixes, since a replay does need each point on the path
   * even when they overlap on screen.
   */
  protected readonly historyRows = computed<Fix[]>(() => {
    const dropExceptFirst = new Set<number>();
    for (const stop of this.stops()) {
      for (const fix of stop.fixes.slice(1)) {
        dropExceptFirst.add(fix.id);
      }
    }
    return this.history().filter((fix) => !dropExceptFirst.has(fix.id));
  });

  /**
   * The history table's rows, every text already worked out.
   *
   * Computed here rather than by calling formatTimestamp/fixTime/
   * haltedNoteFor from the template: the template re-evaluates on every
   * replay frame, and those calls per row -- 700 rows for a day, the halt
   * lookup scanning every stop for each -- were most of a frame's cost and
   * the reason replay stuttered on phones. This only re-runs when the day's
   * fixes, its stops, the language or the minute changes.
   */
  /** The clock to the half-minute: enough for "5 min ago", and it keeps the
   * table below from rebuilding on the clock's every one-second tick. */
  private readonly halfMinute = computed(() => Math.floor(this.clock.now() / 30_000));

  protected readonly historyTable = computed(() => {
    const now = this.halfMinute() * 30_000;
    const haltedById = new Map<number, string>();
    for (const stop of this.stops()) {
      if (stop.minutes >= HISTORY_HALT_MIN && stop.fixes.length) {
        haltedById.set(
          stop.fixes[0].id,
          this.language.t('map.haltedFor', { duration: formatDurationMin(stop.minutes) }),
        );
      }
    }
    return this.historyRows().map((fix) => {
      const time = fixTime(fix);
      return {
        fix,
        ago: relativeTime(time, now),
        stamp: formatTimestamp(time),
        halted: haltedById.get(fix.id) ?? null,
        speed: formatSpeed(fix.speed_kmh),
        course: formatCourse(fix.course_deg),
        weakSignal: !hasGpsLock(fix),
      };
    });
  });

  /** The map's zoom is below the level where halt badges collide over a wider circle (see halt-clusters.ts). */
  private readonly zoomedOut = signal(true);
  /** The "Name this place" form under the live position is open. */
  protected readonly namingLive = signal(false);

  protected onMapZoom(zoom: number): void {
    this.zoomedOut.set(haltClusterRadius(zoom) > haltClusterRadius(HALT_CLUSTER_ZOOM));
  }

  private haltInput(stop: { fixes: Fix[]; minutes: number; midpoint: Fix }): HaltInput {
    const from = parseTime(fixTime(stop.fixes[0])) ?? 0;
    return {
      id: stop.midpoint.id,
      lat: stop.midpoint.latitude,
      lng: stop.midpoint.longitude,
      minutes: stop.minutes,
      from,
      to: from + stop.minutes * 60_000,
    };
  }

  /**
   * The halts that get a permanent badge, merged where they sit close together. Only a stop past
   * the same threshold the live map badges gets one, and the stop still going on right now is left
   * to the vehicle's own marker -- which shows it with its own "Halted for" label (map.ts's
   * syncHaltedLabel) -- when the marker really does; a second badge from a trail dot would sit right
   * on top of it. Every halt of the day shown gets one, however old the day.
   */
  private readonly haltClusters = computed<HaltCluster[]>(() => {
    const latestId = this.latest()?.id;
    const markerShowsHalt =
      (this.store.haltedMinutes(this.deviceId()) ?? -1) >= HALTED_THRESHOLD_MIN;
    const halts: HaltInput[] = [];
    for (const stop of this.stops()) {
      const isOngoing = stop.fixes[stop.fixes.length - 1]?.id === latestId && markerShowsHalt;
      if (stop.minutes >= HISTORY_HALT_MIN && !isOngoing) {
        halts.push(this.haltInput(stop));
      }
    }
    return clusterHalts(halts, this.zoomedOut() ? HALT_CLUSTER_FAR_M : HALT_CLUSTER_NEAR_M);
  });

  protected readonly points = computed<MapPoint[]>(() => {
    const halted = new Set<number>();
    // Every fix of a stop is coloured as halted; only one of them -- the longest halt's middle fix,
    // standing for every halt merged into it -- carries the permanent label.
    const labelMinutes = new Map<number, number>();
    const labelCount = new Map<number, number>();
    for (const stop of this.stops()) {
      for (const fix of stop.fixes) {
        halted.add(fix.id);
      }
    }
    for (const cluster of this.haltClusters()) {
      labelMinutes.set(cluster.id, cluster.totalMinutes);
      if (cluster.count > 1) {
        labelCount.set(cluster.id, cluster.count);
      }
    }

    // Thinned evenly across the window rather than sliced off one end.
    // `history()` arrives newest-first, so `.slice(0, MAX_TRAIL_DOTS)` kept
    // the newest dots and dropped the oldest outright: on a window holding
    // more fixes than the cap, the earliest stretch of the journey was drawn
    // as trail but carried no dots at all -- nothing to hover for a time and
    // speed, nothing to click to pin. Keeping every Nth fix instead covers
    // the whole window at a lower density.
    //
    // A halted fix is never dropped: recent ones carry permanent labels and
    // older ones remain visible as clickable indigo dots whose selected pin
    // shows the full halt duration.
    //
    // Only fixes on the cleaned route (see `chronological`): a dirty point
    // left off the line must not stay behind as a stray dot. Its history
    // row still pins it on the map when clicked.
    const onRoute = new Set(this.chronological().map((fix) => fix.id));
    const fixes = this.history().filter((fix) => onRoute.has(fix.id));
    const stride = Math.max(1, Math.ceil(fixes.length / MAX_TRAIL_DOTS));
    return fixes
      .filter((fix, index) => index % stride === 0 || halted.has(fix.id))
      .map((fix) => ({
        id: fix.id,
        lat: fix.latitude,
        lng: fix.longitude,
        label: `${formatClock(fixTime(fix))} · ${formatSpeed(fix.speed_kmh)}`,
        halted: halted.has(fix.id),
        haltedMinutes: labelMinutes.get(fix.id) ?? null,
        haltedCount: labelCount.get(fix.id) ?? null,
        courseDeg: fix.course_deg,
      }));
  });

  protected readonly selectedFix = computed(
    () => this.history().find((fix) => fix.id === this.selectedFixId()) ?? null,
  );

  protected readonly pin = computed<MapPin | null>(() => {
    const fix = this.selectedFix();
    if (!fix) {
      return null;
    }
    // Was this fix part of a stop of at least HALTED_THRESHOLD_MIN? Pinning
    // a row from the middle of a long halt is exactly when someone wants to
    // know how long it sat there -- this was previously the one place on
    // the page that showed a stationary fix without saying so.
    const stop = this.stops().find((s) => s.fixes.some((f) => f.id === fix.id));
    const haltedMinutes = stop && stop.minutes >= HISTORY_HALT_MIN ? stop.minutes : null;
    // The badge of several merged halts: its popup lists them, each with when and for how long.
    const cluster = this.haltClusters().find((c) => c.id === fix.id && c.count > 1);
    if (cluster) {
      return {
        id: fix.id,
        lat: fix.latitude,
        lng: fix.longitude,
        label: `${this.language.t('detail.stat.halts')} · ${cluster.count} · ${formatDurationMin(cluster.totalMinutes)}`,
        details: [
          ...cluster.members.map(
            (m) =>
              [
                `${formatClock(new Date(m.from).toISOString())} – ${formatClock(new Date(m.to).toISOString())}`,
                formatDurationMin(m.minutes),
              ] as const,
          ),
          ...this.positionRow(fix),
        ],
      };
    }
    return {
      id: fix.id,
      lat: fix.latitude,
      lng: fix.longitude,
      label: formatTimestamp(fixTime(fix)),
      details: [
        ['Speed', formatSpeed(fix.speed_kmh)],
        ...this.diagnosticRows(fix, true),
        ...this.positionRow(fix),
        ...(haltedMinutes !== null
          ? ([[this.language.t('map.halted'), formatDurationMin(haltedMinutes)]] as const)
          : []),
      ],
    };
  });

  protected readonly distance = computed(() =>
    formatDistanceKm(trackDistanceKm(this.chronological())),
  );

  // Plausible readings only -- see plausibleTopSpeed. One junk fix in a
  // week of history used to become the headline "top speed".
  protected readonly topSpeed = computed(() =>
    formatSpeed(plausibleTopSpeed(this.chronological())),
  );

  protected readonly fixQuality = computed(() => {
    const fixes = this.history();
    if (!fixes.length) {
      return '--';
    }
    const good = fixes.filter(hasGpsLock).length;
    return `${Math.round((good / fixes.length) * 100)}%`;
  });

  /**
   * What the tracker last said about itself: mobile signal and battery from its heartbeat,
   * and GPS satellites from the newest position. A tracker that does not send one of them
   * (some models do not) says "not reported" for it, rather than the field going missing.
   */
  protected readonly signalInfo = computed(() => {
    const row = this.deviceRow();
    if (!row) {
      return null;
    }
    const fix = this.latest();
    const notSent = this.language.t('signal.notSent');
    const gsm = row.gsm_level;
    // The vehicle battery's voltage, when the tracker reports it, says more than the 0-6 level.
    const volts = row.power_volts ?? null;
    const voltsState = volts != null ? batteryVoltsState(volts) : null;
    const battery = voltsState ? VOLTS_BARS[voltsState] : row.battery_level;
    const gps =
      !fix || (fix.satellites == null && fix.gps_fixed == null)
        ? notSent
        : fix.gps_fixed === false
          ? this.language.t('signal.noLock')
          : this.gpsText(fix.satellites ?? 0);
    // A reading that is not current says so, instead of passing for the vehicle's network now.
    // A reading that is not current says so, instead of passing for the vehicle's network now.
    const stale = !!row.signal_at && !signalIsFresh(row);
    // Chips with drawn icons, as in the app's details sheet: the old text bars
    // (box-drawing characters) rendered unevenly in most browser fonts.
    return {
      gsm: gsm ?? null,
      gsmText: gsm == null ? notSent : this.language.t(`signal.gsm.${gsm}`),
      gsmColor: gsm == null ? DIM : gsm >= 3 ? GREEN : gsm === 2 ? AMBER : RED,
      battery: battery ?? null,
      // The vehicle battery's voltage when the tracker reports it; otherwise the 0-6 level. A raw byte
      // in an unknown unit is not shown: "reading 240" tells nobody anything.
      batteryText:
        voltsState != null
          ? this.language.t(`signal.volts.${voltsState}`, { volts: volts!.toFixed(1) })
          : battery != null
            ? this.language.t(`signal.battery.${battery}`)
            : notSent,
      batteryColor: battery == null ? DIM : battery >= 4 ? GREEN : battery === 3 ? AMBER : RED,
      gps,
      stale,
    };
  });
  protected readonly bars = [0, 1, 2, 3];
  protected readonly dim = DIM;

  /**
   * "Excellent · 15+ satellites": a word for how good the GPS is, then the count. The tracker
   * reports the count in 4 bits, so 15 means 15 or more.
   */
  private gpsText(satellites: number): string {
    const quality =
      satellites >= 10 ? 'excellent' : satellites >= 7 ? 'good' : satellites >= 4 ? 'fair' : satellites >= 1 ? 'weak' : null;
    const count = this.language.t('signal.satellites', { count: satellites >= 15 ? '15+' : satellites });
    return quality ? `${this.language.t(`signal.gps.${quality}`)} · ${count}` : this.language.t('signal.noLock');
  }

  protected readonly deviceRow = computed(() =>
    this.store.devices().find((device) => device.device_id === this.deviceId()) ?? null,
  );

  /**
   * Auto-refresh, suspended while a replay is on screen.
   *
   * Polling during playback fought it: every refresh rebuilt the history and
   * the replay head lost its place, so the marker jumped back to the newest
   * fix a few seconds into every play. A replay is a look at the past and
   * nothing about it goes stale, so the poll can simply wait.
   */
  protected readonly poller = createPoller((manual) => {
    if (this.replayIndex() !== null || !this.liveRange()) {
      return;
    }
    this.load(manual);
    // deviceRow()/haltedMinutes() both read the shared store, not this
    // page's own history fetch -- without this, icon, name, subscription
    // state and halted_since all stay frozen at whatever they were when
    // this page happened to load, which is "never fetched at all" if this
    // was the first screen opened this session (see the constructor below).
    // Current mode's load() already refreshes the store -- once is enough.
    if (!this.isCurrent()) {
      this.refreshStore(manual);
    }
  }, this.refreshMs, false); // off by default -- Refresh/Auto are right there if wanted

  constructor() {
    // This vehicle in real time, the others at most every 30 s; back to every fix on leaving.
    const liveSocket = inject(LiveSocket);
    effect(() => liveSocket.setFocus(this.deviceId()));
    inject(DestroyRef).onDestroy(() => liveSocket.setFocus(null));
    // Arriving from History with a day: the same as picking Date and
    // that day, done for the viewer.
    effect(() => {
      const day = this.day() ?? '';
      if (!dayWindow(day)) {
        return;
      }
      untracked(() => {
        this.dayLocal.set(day);
        this.window.set(WINDOWS.find((w) => w.hours === -1)!);
      });
    });

    // Playback advances on animation frames rather than a timer, and by a
    // fraction of a fix rather than a whole one. A timer stepping whole
    // fixes made the marker hop from point to point -- at any speed slow
    // enough to follow, each hop was a visible teleport. Driving the
    // position from elapsed time instead lets it travel the straight line
    // between fixes, and the browser schedules the frames.
    let frame: number | undefined;
    const stop = () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
    };
    inject(DestroyRef).onDestroy(stop);
    inject(DestroyRef).onDestroy(() => this.historyRequest?.unsubscribe());

    effect(() => {
      const playing = this.playing();
      const costs = this.segmentCostsMs();
      stop();
      if (!playing) {
        return;
      }

      let previous = performance.now();
      const step = (now: number) => {
        const elapsed = now - previous;
        previous = now;

        const fixes = this.chronological();
        const end = Math.max(0, fixes.length - 1);
        const at = this.replayAt() ?? 0;
        // Elapsed wall-clock time becomes a fraction of the segment the
        // head is on. Per-segment rather than one global rate, because a
        // parked stretch is deliberately crossed faster than a moving one
        // -- see segmentCostsMs.
        //
        // A frame that spans a segment boundary spends its whole budget at
        // the rate of the segment it started in. At 60fps that is a ~16ms
        // misattribution against segments of at least tens of ms, and it
        // does not accumulate: the next frame reads the new segment's cost.
        const index = Math.min(Math.floor(at), costs.length - 1);
        const cost = costs[index];

        // A free segment is a halt at one end of the window -- skip the
        // whole run of them in this one frame rather than a segment per
        // frame, so the jump is instant however many fixes it holds. The
        // run is walked here rather than precomputed because the head can
        // also arrive inside one by being dragged there on the scrubber.
        if (cost === 0) {
          let skip = index;
          while (skip < costs.length && costs[skip] === 0) {
            skip++;
          }
          // All-free means there is no journey here, only a parked
          // vehicle: let the normal end-of-playback path stop it.
          if (skip >= costs.length) {
            this.replayAt.set(end);
            this.playing.set(false);
            return;
          }
          this.replayAt.set(skip);
          frame = requestAnimationFrame(step);
          return;
        }

        const advance = elapsed / cost;
        const next = at + advance;

        if (next >= end) {
          this.replayAt.set(end);
          this.playing.set(false);
          return;
        }
        this.replayAt.set(next);
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });

    // Reload when the route id or the selected window changes -- the same
    // component instance is reused when navigating between two devices.
    //
    // `key` -- not just "this effect ran" -- is what decides whether the
    // replay head and any dropped pin get invalidated. An effect can be
    // re-evaluated for reasons that leave its actual inputs unchanged (this
    // one only reads deviceId/window/limit/range, but Angular is free to
    // re-run it more often than that), and treating every run as "this is
    // a different set of fixes now" wiped out a just-selected history row
    // before `load()` even got a chance to confirm it was still there --
    // wiped the replay position, and the trail's pin, for the exact same
    // reason. `load()` already has its own careful "is the selection still
    // in the new data" check; this only needs to catch a real transition.
    let lastRangeKey: string | undefined;
    effect(() => {
      const id = this.deviceId();
      const windowLabel = this.window().label;
      const { since, until } = this.range();
      const key = `${id}|${windowLabel}|${since ?? ''}|${until ?? ''}`;
      if (key !== lastRangeKey) {
        lastRangeKey = key;
        // A genuinely different device or range is a different set of
        // fixes, so the replay head and any dropped pin no longer refer to
        // anything.
        this.exitReplay();
        this.selectedFixId.set(null);
      }
      this.load();
    });

    // deviceRow()/haltedMinutes() read the shared store, and this page
    // never otherwise populates it -- opened directly (a bookmark, a
    // reload, a shared link) rather than via Devices or the Dashboard
    // first, `store.devices()` would be empty and everything derived from
    // it (icon, name, subscription state, halted duration) silently fell
    // back to nothing instead of this device's real values.
    this.store.refreshIfStale();
  }

  /** Refresh pressed: always fetch. Otherwise only if the store is old. */
  private refreshStore(manual: boolean): void {
    if (manual) {
      this.store.refresh();
    } else {
      this.store.refreshIfStale();
    }
  }

  /**
   * Typical milliseconds between fixes, measured from the data.
   *
   * Measured on `fixed_at` -- when the device took the fix -- not
   * `received_at`. Arrival time says when the API accepted the row, and a
   * backfilled history arrives in one burst: its `received_at` gaps are
   * sub-millisecond, which made playback compute a stride of hundreds of
   * fixes per frame and flash through an entire journey in under a second.
   *
   * The median ignores the outliers a device produces when it loses signal
   * and reports an hour late, and the result is clamped so that a device
   * with no usable clock cannot drive playback to either extreme.
   */
  private readonly medianGapMs = computed(() => {
    const fixes = this.chronological();
    const gaps: number[] = [];
    for (let i = 1; i < fixes.length; i++) {
      const previous = parseTime(fixTime(fixes[i - 1]));
      const current = parseTime(fixTime(fixes[i]));
      if (previous !== null && current !== null && current - previous > 0) {
        gaps.push(current - previous);
      }
    }
    if (!gaps.length) {
      return 10_000;
    }
    gaps.sort((a, b) => a - b);
    const median = gaps[Math.floor(gaps.length / 2)];
    return Math.min(5 * 60_000, Math.max(1_000, median));
  });

  /**
   * Wall-clock milliseconds playback spends crossing each segment
   * `i -> i+1`, so a halt cannot eat the whole replay.
   *
   * Moving segments keep the old uniform cost -- one median gap, divided by
   * the speed multiplier. A *run* of consecutive parked segments is instead
   * given one shared budget of at most PARKED_DWELL_MS, split between them,
   * so the marker crosses a five-minute wait and an eight-hour one in the
   * same few seconds.
   *
   * The cap only ever shortens: `Math.min` against the natural cost means a
   * high multiplier, where a halt is already quicker than the cap, is left
   * exactly as it was. Nothing here stretches a halt to fill five seconds.
   */
  private readonly segmentCostsMs = computed<number[]>(() => {
    const fixes = this.chronological();
    const natural = this.medianGapMs() / this.speed();
    const costs = new Array<number>(Math.max(0, fixes.length - 1)).fill(natural);

    let runStart: number | null = null;
    const closeRun = (end: number) => {
      if (runStart === null) {
        return;
      }
      const length = end - runStart;
      // A halt at either end of the window costs nothing at all. Neither is
      // part of the journey: they are however long the vehicle happened to
      // be sat there before the period being watched began, and however
      // long it has been sat there since. Seconds spent on them are seconds
      // watching a motionless marker either side of everything that
      // actually happened -- so playback starts where the vehicle starts
      // and ends where it stops.
      //
      // A halt *within* the journey is a real event and stays visible, but
      // capped as a whole and shared out: the marker crosses the entire
      // stop in five seconds, not five seconds per fix in it.
      const atEdge = runStart === 0 || end === costs.length;
      const perSegment = atEdge ? 0 : Math.min(natural * length, PARKED_DWELL_MS) / length;
      costs.fill(perSegment, runStart, end);
      runStart = null;
    };

    for (let i = 0; i < costs.length; i++) {
      if (haversineMetres(fixes[i], fixes[i + 1]) <= PARKED_RADIUS_M) {
        runStart ??= i;
      } else {
        closeRun(i);
      }
    }
    closeRun(costs.length);

    return costs;
  });

  /** How long a full playback takes at the current speed. */
  protected readonly replayDuration = computed(() => {
    const costs = this.segmentCostsMs();
    // Summed rather than derived from the fix count: halts are compressed,
    // so the two no longer agree and the label should say what playback
    // will actually do.
    const seconds = Math.round(costs.reduce((total, cost) => total + cost, 0) / 1000);
    return seconds < 60 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
  });

  /** Trail up to the replay head, so the route draws itself as it plays. */
  protected readonly replayProgress = computed(() => {
    const index = this.replayIndex();
    const fixes = this.chronological();
    return index === null || !fixes.length ? 1 : (index + 1) / fixes.length;
  });

  protected readonly replayClock = computed(() => {
    const fix = this.shownFix();
    return fix ? formatTimestamp(fixTime(fix)) : '--';
  });

  protected scrub(value: number): void {
    this.replayAt.set(value);
    // Scrubbing is a deliberate look at one moment; keep it there.
    this.playing.set(false);
  }

  protected togglePlay(): void {
    const fixes = this.chronological();
    if (!fixes.length) {
      return;
    }
    if (this.playing()) {
      this.playing.set(false);
      return;
    }
    // Restarting from the end replays from the beginning.
    const at = this.replayAt();
    if (at === null || at >= fixes.length - 1) {
      this.replayAt.set(0);
    }
    this.playing.set(true);
  }

  protected exitReplay(): void {
    this.playing.set(false);
    this.replayAt.set(null);
  }

  /** Click a row to pin it; click it again to clear. */
  protected selectFix(id: number): void {
    this.selectedFixId.update((current) => (current === id ? null : id));
  }

  protected formatSpeed = formatSpeed;
  protected formatCourse = formatCourse;
  protected formatTimestamp = formatTimestamp;
  protected formatNumber = formatNumber;
  protected fixTime = fixTime;
  protected hasGpsLock = hasGpsLock;

  /**
   * "Halted for 34 min" for a history row, only when that fix falls inside
   * a stop of at least HALTED_THRESHOLD_MIN -- the same `stops` the trail's
   * indigo dots and permanent labels already use, so the table and the map
   * never disagree about which rows were part of a stop.
   */
  protected haltedNoteFor(fixId: number): string | null {
    const stop = this.stops().find((s) => s.fixes.some((f) => f.id === fixId));
    if (!stop || stop.minutes < HISTORY_HALT_MIN) {
      return null;
    }
    return this.language.t('map.haltedFor', { duration: formatDurationMin(stop.minutes) });
  }

  /**
   * The date field changed. A phone's picker can report an empty or
   * half-typed value on the way to a real one; that is ignored rather than
   * treated as "no date" -- which quietly fell back to today and showed
   * today's route instead of the day picked.
   */
  protected pickDay(value: string): void {
    if (dayWindow(value) && value >= this.earliestDayLocal && value <= this.todayLocal) {
      this.dayLocal.set(value);
    }
  }

  protected selectWindow(option: (typeof WINDOWS)[number]): void {
    this.window.set(option);
  }

  /**
   * Every fix in [since, until], not just the newest page of it -- the API
   * clamps a single request to its own max_page_size (see the `pageSize`
   * comment above), so a window wider than that used to come back truncated
   * with no sign anything was missing.
   *
   * Walks backward in time: each page's oldest fix becomes the next page's
   * `until`. Both bounds are inclusive on the server, so re-sending that
   * exact timestamp (rather than nudging it back by a millisecond) is
   * deliberate -- a naive -1ms boundary would silently drop any other fix
   * that happens to share that same instant. The one row of overlap this
   * creates instead is removed by id in `reduce` below.
   */
  private fetchAllHistory(
    deviceId: string,
    since: string | undefined,
    until: string | undefined,
  ): Observable<Fix[]> {
    const pieces = historyPieces(since, until);
    if (pieces.length === 1) {
      return this.fetchPaged(deviceId, since, until);
    }
    // Pages of one window can only be walked one after another (each starts
    // where the last ended), so a busy day cost a round trip per thousand
    // fixes in a row. Cut into pieces fetched together, each paged as usual.
    return forkJoin(pieces.map(([from, to]) => this.fetchPaged(deviceId, from, to))).pipe(
      map((parts) => {
        const seen = new Set<number>();
        // The pieces share a boundary instant (both ends are inclusive): once, by id.
        return parts
          .flat()
          .filter((fix) => !seen.has(fix.id) && !!seen.add(fix.id))
          .sort(
            (a, b) =>
              (parseTime(fixTime(b)) ?? 0) - (parseTime(fixTime(a)) ?? 0) || b.id - a.id,
          );
      }),
    );
  }

  /** One window, newest page first, walked back a page at a time. */
  private fetchPaged(
    deviceId: string,
    since: string | undefined,
    until: string | undefined,
  ): Observable<Fix[]> {
    // By GPS time (see ApiService.history): pages come newest fix time
    // first, so the oldest row's fix time is where the next page ends.
    return this.api.history(deviceId, this.pageSize, since, until, true).pipe(
      expand((page, pageIndex) => {
        const mayHaveMore = page.length === this.pageSize;
        if (!mayHaveMore || pageIndex + 1 >= this.maxHistoryPages) {
          return EMPTY;
        }
        // Without `since` the server stays by arrival, so page by arrival too.
        const last = page[page.length - 1];
        const oldest = since ? fixTime(last) : last.received_at;
        return this.api.history(deviceId, this.pageSize, since, oldest, true);
      }),
      reduce((all, page) => {
        const seen = new Set(all.map((fix) => fix.id));
        return all.concat(page.filter((fix) => !seen.has(fix.id)));
      }, [] as Fix[]),
    );
  }

  /** `manual`: Refresh was pressed -- see refreshStore. */
  protected load(manual = false): void {
    const deviceId = this.deviceId();
    if (!deviceId) {
      return;
    }
    // An inverted range is the user's typo, not a server error -- show it
    // without spending a request, and leave the previous results on screen.
    if (this.rangeError()) {
      this.loading.set(false);
      return;
    }
    if (this.isCurrent()) {
      // No history: the position comes from the shared store (see
      // `latest`), which this refresh keeps current.
      this.history.set([]);
      this.newestInWindow.set(null);
      this.selectedFixId.set(null);
      this.refreshStore(manual);
      this.finish();
      return;
    }
    this.loading.set(true);

    const { since, until } = this.range();

    // Only the newest request may land. Picking dates quickly used to let
    // an earlier day's answer arrive last and overwrite the day on screen
    // (or clear the loading state while the right day was still coming),
    // which read as "changed the date and it didn't load".
    this.historyRequest?.unsubscribe();
    this.historyRequest = this.fetchAllHistory(deviceId, since, until).subscribe({
      next: (fixes) => {
        this.history.set(fixes);
        // A pin from the previous window may not exist in this one.
        if (!fixes.some((fix) => fix.id === this.selectedFixId())) {
          this.selectedFixId.set(null);
        }
        // The replay head is an index into this list, so a reload that
        // returned fewer rows has to bring it back into range -- but a
        // refresh must not throw the user's position away. Changing device
        // or window resets it explicitly, below.
        this.replayAt.update((at) =>
          at === null ? null : Math.min(at, Math.max(0, fixes.length - 1)),
        );
        // The newest row of the history is the latest fix; a separate
        // /latest call would only repeat it. An empty window falls back to
        // the store's copy (see `latest`), which store.refresh() -- run right
        // after this, below -- already fetches; a call of our own here just
        // duplicated that request every cycle.
        //
        // Newest by fix time, not arrival: the first row can be a buffered
        // fix from minutes ago that only just uploaded, and the marker would
        // sit back down the route instead of at its end.
        this.newestInWindow.set(byFixTime(fixes).at(-1) ?? null);
        this.finish();
      },
      error: (error: unknown) => {
        this.error.set(messageFor(error));
        this.loading.set(false);
      },
    });
  }

  /** A popup's coordinates row -- admins only, like the history table's
   * latitude/longitude columns; everyone else sees the spot on the map. */
  private positionRow(fix: Fix): (readonly [string, string])[] {
    return this.auth.isAdmin() ? [['Position', formatCoords(fix.latitude, fix.longitude)]] : [];
  }

  /** Heading (and, where shown, satellite count) rows -- tracker
   * diagnostics, admins only, like the history table's columns. */
  private diagnosticRows(fix: Fix, withSatellites: boolean): (readonly [string, string])[] {
    if (!this.auth.isAdmin()) {
      return [];
    }
    const rows: (readonly [string, string])[] = [['Heading', formatCourse(fix.course_deg)]];
    if (withSatellites) {
      rows.push(['Satellites', fix.satellites?.toString() ?? '--']);
    }
    return rows;
  }

  private finish(): void {
    this.error.set(null);
    this.loading.set(false);
    this.loadedAt.set(Date.now());
  }
}

/**
 * Minutes `fixes[index]` has read 0 km/h, walking back through the halt it
 * sits inside -- the replay-time equivalent of `TrackingStore.haltedMinutes`,
 * which only knows the device's *current* halt via the API's `halted_since`
 * and cannot answer for an arbitrary earlier fix. `fixes` must be
 * chronological (oldest first, as `chronological()` already is); null if the
 * fix at `index` was moving, same as the live version.
 */
function haltedMinutesAt(fixes: readonly Fix[], index: number): number | null {
  const fix = fixes[index];
  if (!fix || (fix.speed_kmh ?? 0) !== 0) {
    return null;
  }
  let start = index;
  while (start > 0 && (fixes[start - 1].speed_kmh ?? 0) === 0) {
    start--;
  }
  const startedAt = parseTime(fixTime(fixes[start]));
  const now = parseTime(fixTime(fix));
  return startedAt !== null && now !== null ? (now - startedAt) / 60_000 : null;
}

/**
 * Initial bearing from one point to another, degrees, 0 = north.
 *
 * The marker slides along the straight line between two fixes, so this is
 * the direction it is actually travelling on screen.
 */
function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLon = rad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(rad(lat2));
  const x =
    Math.cos(rad(lat1)) * Math.sin(rad(lat2)) -
    Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Indices where the trail should break: the fix at that index is not known
 * to follow on from the one before it.
 *
 * Two ways that happens, and both need the vehicle to have actually moved --
 * a parked tracker heartbeating every half hour is silent for ages and goes
 * nowhere, which is not a gap. Either it covered ground faster than any road
 * vehicle could, or it went quiet for a long time and turned up somewhere
 * else. Both mean fixes are missing, not that a journey happened.
 */
function gapIndices(fixes: readonly Fix[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < fixes.length; i++) {
    const metres = haversineMetres(fixes[i - 1], fixes[i]);
    if (metres < GAP_MIN_METRES) {
      continue;
    }
    const before = parseTime(fixTime(fixes[i - 1]));
    const after = parseTime(fixTime(fixes[i]));
    const seconds = before !== null && after !== null ? (after - before) / 1000 : 0;
    const impliedKmh = seconds > 0 ? (metres / seconds) * 3.6 : Infinity;
    // A silence that starts parked is the halt itself, not missing fixes.
    const parked = (fixes[i - 1].speed_kmh ?? 0) === 0 && metres < GAP_PARKED_MIN_METRES;
    if (impliedKmh > IMPLAUSIBLE_KMH || (seconds > GAP_SILENCE_S && !parked)) {
      gaps.push(i);
    }
  }
  return gaps;
}

/** A history window longer than this is fetched in pieces. */
const HISTORY_SPLIT_OVER_MS = 3 * 3_600_000;
/** How long each piece is: about a page of fixes for a tracker reporting every 10 s. */
const HISTORY_PIECE_MS = 2 * 3_600_000;

/**
 * The pieces of a closed history window ([from, to] ISO pairs), or the window
 * itself when it is short or open-ended -- see fetchAllHistory.
 */
export function historyPieces(
  since: string | undefined,
  until: string | undefined,
): [string | undefined, string | undefined][] {
  const from = parseTime(since);
  const to = parseTime(until);
  if (from === null || to === null || to - from <= HISTORY_SPLIT_OVER_MS) {
    return [[since, until]];
  }
  const pieces: [string, string][] = [];
  for (let start = from; start < to; start += HISTORY_PIECE_MS) {
    pieces.push([
      new Date(start).toISOString(),
      new Date(Math.min(start + HISTORY_PIECE_MS, to)).toISOString(),
    ]);
  }
  return pieces;
}

type Stop = { fixes: Fix[]; minutes: number; midpoint: Fix };

/**
 * Stops the speed rule misses, for trackers that go silent while parked: a
 * gap of QUIET_PARKED_MIN or more that ends within STOP_ENDS_WITHIN_M of where
 * it began is a stop from the fix before the gap to the fix after it (joined
 * to a stop that starts at that fix), and the latest fix is a stop once the
 * tracker has been silent QUIET_PARKED_MIN. Speed-0 stops are left as they were.
 */
/**
 * Whether a silence of `minutes` that ends `metres` from where it began was
 * spent standing: within STOP_ENDS_WITHIN_M, or a short way off at a crawl
 * (28212 parked 3 h 22 min and its first fix after was 650 m from its frozen
 * last one, 0.2 km/h on average).
 */
function stoodThroughGap(metres: number, minutes: number): boolean {
  return (
    metres <= STOP_ENDS_WITHIN_M ||
    (metres <= GAP_STOP_MAX_M && metres / 1000 / (minutes / 60) <= GAP_STOP_MAX_KMH)
  );
}

function addGapStops(fixes: Fix[], stops: Stop[], latestId: number | undefined): Stop[] {
  const at = (fix: Fix) => parseTime(fixTime(fix));
  const inStop = new Map<number, Stop>();
  for (const stop of stops) {
    for (const fix of stop.fixes) {
      inStop.set(fix.id, stop);
    }
  }
  const result = [...stops];
  const replace = (old: Stop, next: Stop) => {
    result[result.indexOf(old)] = next;
    for (const fix of next.fixes) {
      inStop.set(fix.id, next);
    }
  };
  for (let i = 1; i < fixes.length; i++) {
    const before = fixes[i - 1];
    const after = fixes[i];
    const from = at(before);
    const to = at(after);
    if (from === null || to === null || (to - from) / 60_000 < QUIET_PARKED_MIN) {
      continue;
    }
    if (!stoodThroughGap(haversineMetres(before, after), (to - from) / 60_000) || inStop.has(before.id)) {
      continue; // moved during the gap, or the stop already spans it
    }
    const next = inStop.get(after.id);
    if (next && next.fixes[0].id === after.id) {
      // Silent on arrival, seen again only once stationary: the stop began at the gap.
      const fixesOf = [before, ...next.fixes];
      const end = (at(after) ?? to) + next.minutes * 60_000;
      replace(next, { fixes: fixesOf, minutes: (end - from) / 60_000, midpoint: fixesOf[Math.floor(fixesOf.length / 2)] });
    } else {
      // The P goes on the first fix after the gap: a tracker like 28212 repeats a frozen
      // position just before it falls silent, and the first fix after is a fresh one.
      const stop = { fixes: [before, after], minutes: (to - from) / 60_000, midpoint: after };
      result.push(stop);
      inStop.set(before.id, stop);
      inStop.set(after.id, stop);
    }
  }
  const last = fixes[fixes.length - 1];
  const lastAt = last ? at(last) : null;
  if (last && last.id === latestId && !inStop.has(last.id) && lastAt !== null && (Date.now() - lastAt) / 60_000 >= QUIET_PARKED_MIN) {
    result.push({ fixes: [last], minutes: (Date.now() - lastAt) / 60_000, midpoint: last });
  }
  const start = (stop: Stop) => at(stop.fixes[0]) ?? 0;
  return result.sort((x, y) => start(x) - start(y));
}

