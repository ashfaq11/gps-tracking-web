import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  catchError,
  concat,
  forkJoin,
  from,
  map,
  Observable,
  of,
  startWith,
  switchMap,
  tap,
  throwError,
} from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import {
  DISPLAY_TIMEZONE,
  displayLocale,
  fixTime,
  formatDistanceKm,
  formatDurationMin,
  formatSpeed,
  HISTORY_HALT_MIN,
  parseTime,
  statusOf,
} from '../../core/format';
import { Language } from '../../core/language.service';
import { DayTimeline, DeviceReport, Fix, TimelineEntry } from '../../core/models';
import {
  isSettled,
  loadDay,
  offlineAvailable,
  offlineKey,
  pruneDays,
  saveDay,
} from '../../core/offline-days';
import { TrackingStore } from '../../core/tracking-store';
import { dayWindow, shiftDate, toDateInput } from '../geofence-report/day-window';
import { findHalts } from '../reports/halts-report';
import { MAX_DAYS_BACK } from '../reports/report-window';
import { toDeviceMarkers } from '../../shared/map/device-markers';
import { MapView } from '../../shared/map/map';
import { HALT_CLUSTER_NEAR_M, clusterHalts, HaltInput } from '../../shared/map/halt-clusters';
import { MapMarker, MapPoint, MapTrack } from '../../shared/map/map.types';
import { SpeedLegend } from '../../shared/map/speed-legend';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DayPicker } from '../../shared/ui/day-picker';
import { Loading } from '../../shared/ui/loading';

/** Each day's trip report, per account, kept for the page's lifetime: past days do not change. */
const reportCache = new Map<string, Record<string, DeviceReport>>();

/** One row of the day timeline, ready to show. */
export interface TimelineRow {
  trip: boolean;
  title: string;
  time: string;
  detail: string;
}

/** undefined while loading, null when it failed. */
type Loaded<T> = T | null | undefined;

/**
 * History: pick a vehicle (chips) and a day (the week strip, or any day up to
 * 90 days back), see that day at a glance -- its route, figures and trips and
 * halts in order -- and open the replay, which lives on the vehicle's page
 * (`?day=`) and is unchanged. The Android app's History screen, on the web.
 */
@Component({
  selector: 'app-history',
  imports: [DayPicker, Loading, RouterLink, TranslatePipe, MapView, SpeedLegend],
  templateUrl: './history.html',
  styleUrl: './history.css',
})
export class History {
  protected readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  private readonly icons = inject(DeviceIcons);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly language = inject(Language);

  /** Today in the display zone (IST) -- the newest day there is. */
  protected readonly today = toDateInput(new Date(), DISPLAY_TIMEZONE);
  protected readonly earliest = shiftDate(this.today, -MAX_DAYS_BACK);
  protected readonly day = signal(this.today);
  /** The last 7 days, oldest first. */
  protected readonly weekDays = [6, 5, 4, 3, 2, 1, 0].map((back) => shiftDate(this.today, -back));

  /** Most recently seen first; the first one is picked until the user picks another. */
  protected readonly vehicles = computed(() =>
    [...this.store.fleet()].sort((a, b) =>
      (b.device.last_seen ?? '').localeCompare(a.device.last_seen ?? ''),
    ),
  );
  private readonly pickedVehicle = signal<string | null>(readSaved());
  protected readonly vehicle = computed(() => {
    const list = this.vehicles();
    const picked = this.pickedVehicle();
    return (
      list.find((e) => e.device.device_id === picked)?.device.device_id ??
      list[0]?.device.device_id ??
      null
    );
  });

  /** The week strip's numbers: each day's trip report (all vehicles), fetched once. */
  private readonly week = toSignal(
    forkJoin(this.weekDays.map((d) => this.dayReports(d).pipe(catchError(() => of(null))))).pipe(
      map((reports) => Object.fromEntries(this.weekDays.map((d, i) => [d, reports[i]]))),
    ),
    { initialValue: {} as Record<string, Record<string, DeviceReport> | null> },
  );

  protected readonly weekCells = computed(() => {
    const id = this.vehicle();
    const week = this.week();
    const km = this.weekDays.map((d) => (id ? (week[d]?.[id]?.distance_km ?? null) : null));
    const max = Math.max(1, ...km.map((k) => k ?? 0));
    const name = new Intl.DateTimeFormat(displayLocale(), { weekday: 'short', timeZone: 'UTC' });
    return this.weekDays.map((d, i) => {
      const k = km[i] ?? 0;
      return {
        day: d,
        name: name.format(new Date(`${d}T00:00:00Z`)),
        date: Number(d.slice(8)),
        km: k > 0 ? String(Math.round(k)) : '–',
        height: Math.max(2, Math.round((30 * k) / max)),
        moved: k > 0,
      };
    });
  });

  /** "December 2026", or the full date when the picked day is older than the strip. */
  protected readonly heading = computed(() => {
    const d = new Date(`${this.day()}T00:00:00Z`);
    const options: Intl.DateTimeFormatOptions =
      this.day() < this.weekDays[0]
        ? { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }
        : { month: 'long', year: 'numeric', timeZone: 'UTC' };
    return new Intl.DateTimeFormat(displayLocale(), options).format(d);
  });

  private readonly key = computed(() => ({ id: this.vehicle(), day: this.day() }));

  /** The picked day's trips, halts and totals: the server's one calculation. */
  protected readonly timeline = toSignal(
    toObservable(this.key).pipe(
      switchMap(({ id, day }) => {
        const w = dayWindow(day);
        if (!id || !w) {
          return of(null);
        }
        return this.offline('timeline', id, day, () =>
          this.api.dayTimeline(id, w.since.toISOString(), w.until.toISOString()),
        );
      }),
    ),
    { initialValue: undefined as Loaded<DayTimeline> },
  );

  /** The picked day's positions, oldest first: the route preview. */
  private readonly route = toSignal(
    toObservable(this.key).pipe(
      switchMap(({ id, day }) => {
        const w = dayWindow(day);
        if (!id || !w) {
          return of([] as Fix[]);
        }
        return this.offline('route', id, day, () =>
          this.dayRoute(id, w.since.toISOString(), w.until.toISOString()),
        );
      }),
    ),
    { initialValue: undefined as Loaded<Fix[]> },
  );

  protected readonly routeLoading = computed(() => this.route() === undefined);
  protected readonly routeEmpty = computed(
    () => !this.routeLoading() && (this.route() ?? []).length === 0,
  );

  /** Overspeed limits by vehicle: where red starts on the speed-coloured track. */
  private readonly speedLimits = toSignal(
    this.api.speedLimits().pipe(
      map((list) => Object.fromEntries(list.map((l) => [l.device_id, l.limit_kmh] as const))),
      catchError(() => of({} as Record<string, number>)),
    ),
    { initialValue: {} as Record<string, number> },
  );
  protected readonly speedLimit = computed(() => this.speedLimits()[this.vehicle() ?? ''] ?? null);

  protected readonly track = computed<MapTrack | null>(() => {
    const fixes = this.route() ?? [];
    return fixes.length
      ? {
          points: fixes.map((f) => [f.latitude, f.longitude] as const),
          gaps: [],
          speeds: fixes.map((f) => f.speed_kmh),
          speedLimitKmh: this.speedLimit(),
        }
      : null;
  });

  /**
   * A P pin for every stop of a minute or more on the day's route, as the app's History map draws
   * them. Stops a few metres apart are one pin.
   */
  protected readonly points = computed<MapPoint[]>(() => {
    const w = dayWindow(this.day());
    return w
      ? haltPoints(this.route() ?? [], w.since.getTime(), Math.min(w.until.getTime(), Date.now()))
      : [];
  });

  /** With no route that day, the vehicle at its last reported place. */
  protected readonly markers = computed<MapMarker[]>(() => {
    const id = this.vehicle();
    if (!id || !this.routeEmpty()) {
      return [];
    }
    const latest = this.store.latestFor(id);
    const device = this.store.fleet().find((e) => e.device.device_id === id)?.device;
    if (!latest || !device) {
      return [];
    }
    return toDeviceMarkers(
      [{ device, latest }],
      (d) => this.names.labelFor(d),
      undefined,
      (d) => this.icons.iconFor(d),
      (k) => this.language.t(k),
    );
  });

  /** Distance, running, halts and top speed for the picked day. */
  protected readonly figures = computed(() => {
    const t = this.timeline();
    const dash = '–';
    return [
      {
        label: this.language.t('report.kpi.distance'),
        value: t ? formatDistanceKm(t.distance_km) : dash,
      },
      {
        label: this.language.t('native.history.running'),
        value: t ? formatDurationMin(t.running_minutes) : dash,
      },
      {
        label: this.language.t(t?.halt_count === 1 ? 'native.history.halt1' : 'report.kpi.halts'),
        value: t ? String(t.halt_count) : dash,
      },
      {
        label: this.language.t('native.history.top'),
        value: t?.max_speed_kmh ? formatSpeed(t.max_speed_kmh) : dash,
      },
    ];
  });

  protected readonly rows = computed<TimelineRow[]>(() => {
    const t = this.timeline();
    const w = dayWindow(this.day());
    if (!t || !w) {
      return [];
    }
    return t.entries.map((e) => timelineRow(e, w.until.getTime(), (k, p) => this.language.t(k, p)));
  });

  constructor() {
    this.store.refreshIfStale();
    // Days older than the offline window go each time History opens.
    void pruneDays(this.today);
  }

  /**
   * A day's data with the copy saved in this browser (offline-days.ts) shown first: a past day
   * saved after it ended needs no request, a failed request keeps the copy, and each answer is
   * saved for next time. Only what History loads anyway is saved -- nothing extra is fetched.
   */
  private offline<T>(
    kind: string,
    id: string,
    day: string,
    live: () => Observable<T>,
  ): Observable<Loaded<T>> {
    const userId = this.auth.userId();
    if (userId === null || !offlineAvailable()) {
      const fresh = live().pipe(
        map((v): Loaded<T> => v),
        catchError(() => of<Loaded<T>>(null)),
      );
      return concat(of<Loaded<T>>(undefined), fresh);
    }
    const key = offlineKey(userId, kind, id, day);
    return from(loadDay<T>(key)).pipe(
      switchMap((stored): Observable<Loaded<T>> => {
        if (stored && isSettled(day, this.today, stored.savedAt)) {
          return of(stored.value);
        }
        const fresh = live().pipe(
          tap((v) => void saveDay(key, day, this.today, v)),
          map((v): Loaded<T> => v),
          catchError(() => of<Loaded<T>>(stored ? stored.value : null)),
        );
        return concat(of<Loaded<T>>(stored ? stored.value : undefined), fresh);
      }),
      startWith(undefined as Loaded<T>),
    );
  }

  protected statusFor(lastSeen: string | null | undefined): string {
    return statusOf(lastSeen);
  }

  protected pickVehicle(id: string): void {
    this.pickedVehicle.set(id);
    try {
      localStorage.setItem(SAVED_KEY, id);
    } catch {
      // Private mode: the pick just isn't remembered.
    }
  }

  /** A typed date is only taken once it is a real day inside the range. */
  protected pick(value: string): void {
    if (dayWindow(value) && value >= this.earliest && value <= this.today) {
      this.day.set(value);
    }
  }

  private dayReports(day: string): Observable<Record<string, DeviceReport>> {
    const cacheKey = `${this.auth.userId() ?? 0}|${day}`;
    const cached = day !== this.today ? reportCache.get(cacheKey) : undefined;
    const w = dayWindow(day);
    if (cached || !w) {
      return of(cached ?? {});
    }
    const live = this.api.tripReport(w.since.toISOString(), w.until.toISOString()).pipe(
      map((report) => {
        const byId = Object.fromEntries(report.devices.map((d) => [d.device_id, d]));
        reportCache.set(cacheKey, byId);
        return byId;
      }),
    );
    const userId = this.auth.userId();
    if (userId === null || !offlineAvailable()) {
      return live;
    }
    // The week strip offline too: the fleet's report per day, saved like the route.
    const key = offlineKey(userId, 'report', '*', day);
    return from(loadDay<Record<string, DeviceReport>>(key)).pipe(
      switchMap((stored) => {
        if (stored && isSettled(day, this.today, stored.savedAt)) {
          reportCache.set(cacheKey, stored.value);
          return of(stored.value);
        }
        return live.pipe(
          tap((byId) => void saveDay(key, day, this.today, byId)),
          catchError((e: unknown) => (stored ? of(stored.value) : throwError(() => e))),
        );
      }),
    );
  }

  /** A day's fixes for the preview: one page per piece of the day, fetched together. */
  private dayRoute(id: string, since: string, until: string): Observable<Fix[]> {
    return forkJoin(
      dayPieces(since, until).map(([from, to]) =>
        this.api.history(id, PREVIEW_PAGE, from, to, true),
      ),
    ).pipe(
      map((parts) => {
        const seen = new Set<number>();
        return parts
          .flat()
          .filter((fix) => !seen.has(fix.id) && !!seen.add(fix.id))
          .sort((a, b) => (parseTime(fixTime(a)) ?? 0) - (parseTime(fixTime(b)) ?? 0));
      }),
    );
  }
}

const SAVED_KEY = 'history.vehicle';
/** A 2-hour piece at one fix every 10 s is 720 fixes. */
const PREVIEW_PAGE = 1000;

/** The day in 2-hour pieces (both ends inclusive), so each fits one page. */
function dayPieces(since: string, until: string): [string, string][] {
  const from = parseTime(since) ?? 0;
  const to = parseTime(until) ?? from;
  const pieces: [string, string][] = [];
  for (let start = from; start < to; start += PIECE_MS) {
    pieces.push([
      new Date(start).toISOString(),
      new Date(Math.min(start + PIECE_MS, to)).toISOString(),
    ]);
  }
  return pieces.length ? pieces : [[since, until]];
}

const PIECE_MS = 2 * 3_600_000;

function readSaved(): string | null {
  try {
    return localStorage.getItem(SAVED_KEY);
  } catch {
    return null;
  }
}

function clock(ms: number): string {
  return new Intl.DateTimeFormat(displayLocale(), {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: DISPLAY_TIMEZONE,
  }).format(new Date(ms));
}

/**
 * Every stop of a minute or more in the day's positions (oldest first), as map points: a P pin at
 * where the vehicle stood, with how long. Stops a few metres apart are one pin ("× 3 · 6h 20m").
 * A halt still going on runs to `end` (now, today).
 */
export function haltPoints(
  fixes: readonly Fix[],
  since: number,
  end: number,
  radiusM = HALT_CLUSTER_NEAR_M,
): MapPoint[] {
  if (!fixes.length) {
    return [];
  }
  const halts: HaltInput[] = findHalts(fixes, since, end, HISTORY_HALT_MIN).map((h, i) => ({
    id: -(i + 1),
    lat: h.lat,
    lng: h.lng,
    // The same minutes as the halt's row in the list (see timelineRow).
    minutes: Math.floor(h.shownTo / 60_000) - Math.floor(h.from / 60_000),
    from: h.from,
    to: h.to,
  }));
  return clusterHalts(halts, radiusM).map((c) => ({
    id: c.id,
    lat: c.lat,
    lng: c.lng,
    halted: true,
    haltedMinutes: c.totalMinutes,
    haltedCount: c.count > 1 ? c.count : null,
  }));
}

/** One trip (times, km, top speed) or halt (times, how long), as the Android app shows it. */
export function timelineRow(
  e: TimelineEntry,
  dayEndMs: number,
  t: (key: string, params?: Record<string, string | number>) => string,
): TimelineRow {
  const from = parseTime(e.start) ?? 0;
  const to = parseTime(e.end) ?? from;
  // A halt to the end of a finished day ends at 11:59 pm, not the next 12:00 am.
  const shownEnd = to === dayEndMs ? to - 1000 : to;
  if (e.kind === 'trip') {
    const detail = [
      e.max_speed_kmh ? t('native.top', { speed: formatSpeed(e.max_speed_kmh) }) : null,
      e.from_before ? t('native.history.fromPrevDay') : null,
    ].filter((x): x is string => !!x);
    return {
      trip: true,
      title: t('native.history.trip', { km: formatDistanceKm(e.distance_km ?? 0) }),
      time: `${clock(from)} – ${clock(shownEnd)}`,
      detail: detail.join(' · '),
    };
  }
  // Minutes between the clock times shown, so "1:38 am – 9:59 pm" reads 20h 21m.
  const minutes = Math.floor(shownEnd / 60_000) - Math.floor(from / 60_000);
  return {
    trip: false,
    title: t('native.history.halt', { duration: formatDurationMin(minutes) }),
    time: `${clock(from)} – ${e.ongoing ? t('native.halt.now') : clock(shownEnd)}`,
    detail: e.ongoing ? t('native.history.ongoing') : '',
  };
}
