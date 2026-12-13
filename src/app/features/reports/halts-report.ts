import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { EMPTY, Observable, Subscription, expand, reduce } from 'rxjs';

import { AddressService } from '../../core/address.service';
import { ReportVehicle } from './report-vehicle';
import { ApiService } from '../../core/api.service';
import {
  HALTED_THRESHOLD_MIN,
  HISTORY_HALT_MIN,
  IST_OFFSET_MINUTES,
  STOP_ENDS_WITHIN_M,
  byFixTime,
  fixTime,
  formatClock,
  formatCoords,
  formatDurationMin,
  formatTimestamp,
  haversineMetres,
  parseTime,
} from '../../core/format';
import { Fix } from '../../core/models';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { MapView } from '../../shared/map/map';
import { MapMarker } from '../../shared/map/map.types';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { Language } from '../../core/language.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';
import { shiftDate } from '../geofence-report/day-window';
import { pickableDays, pickedDayWindow } from './report-window';
import { DayPicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

const PAGE = 1000;
const MAX_PAGES = 50;

/** A run of stationary fixes, the app's Stops.kt rule. */
export interface Halt {
  from: number;
  to: number;
  /** When to say it ended: a halt to the end of the day ends at 11:59 pm, not at the next 12:00 am. */
  shownTo: number;
  minutes: number;
  lat: number;
  lng: number;
  /** The way the vehicle was heading as it stopped (its last moving fix), for the icon on the map. */
  course: number | null;
}

/**
 * Every stop of `minMinutes` or more (10 by default) in `fixes` (oldest first): two
 * or more 0 km/h fixes in a row, or one if it is the newest (still going,
 * measured to `end`) or if the vehicle was seen leaving it a minute or more
 * later -- a stop lasts until that next fix. The app's findStops, so both list
 * the same halts.
 * No halt is measured outside [since, end] -- a halt there from the day's
 * first fix began before it and starts at `since` (12:00 am), and one still
 * going at the last fix of a finished day runs to `end` (said as 11:59 pm).
 */
export function findHalts(
  fixes: readonly Fix[],
  since: number,
  end: number,
  minMinutes = HALTED_THRESHOLD_MIN,
): Halt[] {
  const halts: Halt[] = [];
  const latestId = fixes.at(-1)?.id;
  let run: Fix[] = [];
  // The heading of the last fix that was moving: a stopped vehicle faces the way it arrived.
  let heading: number | null = null;
  let runHeading: number | null = null;
  // `next` is the fix that ended the run (the vehicle moving again), if any.
  const flush = (trailing: boolean, next?: Fix) => {
    const ongoing = trailing && run.length > 0 && run[run.length - 1].id === latestId;
    if (run.length > 0) {
      // The stop lasts until the vehicle was seen leaving, not just to its last
      // stationary fix: a parked tracker reports every few minutes (or once as
      // the engine goes off). Only if that next fix is still close by -- a far one
      // means it moved during the gap and nothing says how long it stood.
      const departure =
        next && haversineMetres(run[run.length - 1], next) <= STOP_ENDS_WITHIN_M ? next : undefined;
      // There from the day's first fix: it began before the day, so the day shows it from 12:00 am.
      const leading = run[0].id === fixes[0].id;
      const first = leading ? since : Math.max(since, parseTime(fixTime(run[0])) ?? since);
      const last = Math.min(end, ongoing ? end : (parseTime(fixTime(departure ?? run[run.length - 1])) ?? end));
      const minutes = Math.max(0, last - first) / 60_000;
      const mid = run[Math.floor(run.length / 2)];
      // One stationary fix is a stop only if it was seen standing for a minute or more.
      const isStop = run.length >= 2 || ongoing || (departure !== undefined && minutes >= HISTORY_HALT_MIN);
      if (isStop && minutes > 0 && minutes >= minMinutes) {
        const to = first + minutes * 60_000;
        // A finished day ends at an IST midnight; today's window ends at "now".
        const atDayEnd = ongoing && (end + IST_OFFSET_MINUTES * 60_000) % 86_400_000 === 0;
        halts.push({
          from: first,
          to,
          shownTo: atDayEnd ? to - 1000 : to,
          minutes,
          lat: mid.latitude,
          lng: mid.longitude,
          course: runHeading ?? mid.course_deg ?? null,
        });
      }
    }
    run = [];
  };
  for (const fix of fixes) {
    if ((fix.speed_kmh ?? 0) === 0) {
      if (run.length === 0) {
        runHeading = heading;
      }
      run.push(fix);
    } else {
      flush(false, fix);
      if (fix.course_deg !== null && fix.course_deg !== undefined) {
        heading = fix.course_deg;
      }
    }
  }
  flush(true);
  return halts;
}

/**
 * One vehicle's halts on one day, as the app's Halts report lists them:
 * each with "Show on map" (a small map of where it stood) and Share --
 * the way a geofence crossing opens. No day map above the list.
 */
@Component({
  selector: 'app-halts-report',
  imports: [ErrorAlert, Segmented, DayPicker, Skeleton, TranslatePipe, MapView],
  templateUrl: './halts-report.html',
  styleUrl: './halts-report.css',
})
export class HaltsReportCard {
  private readonly api = inject(ApiService);
  protected readonly store = inject(TrackingStore);
  private readonly vehicle = inject(ReportVehicle);
  protected readonly names = inject(DeviceNames);
  protected readonly addresses = inject(AddressService);
  private readonly icons = inject(DeviceIcons);

  protected readonly days = pickableDays(new Date());
  protected readonly yesterday = shiftDate(this.days.today, -1);
  private readonly language = inject(Language);
  /** Today / Yesterday; a day picked in the calendar selects neither. */
  protected readonly dayOptions = computed<SegmentedOption[]>(() => [
    { value: this.days.today, label: this.language.t('report.period.today') },
    { value: this.yesterday, label: this.language.t('report.period.yesterday') },
  ]);
  protected readonly day = signal(this.days.today);
  private readonly picked = signal<string | null>(null);
  protected readonly deviceId = computed(() => this.vehicle.picked() ?? this.picked() ?? this.store.fleet()[0]?.device.device_id ?? null);

  protected readonly halts = signal<Halt[] | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly opened = signal<Halt | null>(null);
  protected readonly totalMinutes = computed(() => (this.halts() ?? []).reduce((sum, h) => sum + h.minutes, 0));
  /** The vehicle itself where it stood, with how long it halted written beside it. */
  protected readonly openedMarkers = computed<MapMarker[]>(() => {
    const h = this.opened();
    const id = this.deviceId();
    return h && id
      ? [
          {
            id,
            lat: h.lat,
            lng: h.lng,
            label: this.names.labelFor(id),
            // 'current' turns the icon to its heading; the duration is in the dialog's title.
            kind: 'current',
            status: 'idle',
            icon: this.icons.iconFor(id),
            courseDeg: h.course,
          },
        ]
      : [];
  });

  protected readonly formatDurationMin = formatDurationMin;
  protected readonly formatCoords = formatCoords;
  protected readonly clock = (at: number) => formatClock(new Date(at).toISOString());
  protected readonly when = (at: number) => formatTimestamp(new Date(at).toISOString());

  private request: Subscription | null = null;

  constructor() {
    effect(() => {
      const id = this.deviceId();
      const day = this.day();
      untracked(() => this.load(id, day));
    });
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  protected pick(id: string): void {
    this.picked.set(id);
    // One vehicle for every report on the page, as the app's picker does.
    this.vehicle.chosen.set(id);
  }

  protected setDay(day: string): void {
    if (day) {
      this.day.set(day);
    }
  }

  protected retry(): void {
    this.load(this.deviceId(), this.day());
  }

  private load(id: string | null, day: string): void {
    this.request?.unsubscribe();
    this.halts.set(null);
    this.opened.set(null);
    this.error.set(null);
    const window = pickedDayWindow(day, new Date());
    if (!id || !window) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    const since = window.since.toISOString();
    this.request = this.allHistory(id, since, window.until.toISOString()).subscribe({
      next: (fixes) => {
        this.halts.set(findHalts(byFixTime(fixes), window.since.getTime(), window.until.getTime(), HISTORY_HALT_MIN));
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(messageFor(err));
        this.loading.set(false);
      },
    });
  }

  /** The whole day, a page at a time (the API caps one answer). */
  private allHistory(id: string, since: string, until: string): Observable<Fix[]> {
    return this.api.history(id, PAGE, since, until).pipe(
      expand((page, index) =>
        page.length < PAGE || index + 1 >= MAX_PAGES
          ? EMPTY
          : this.api.history(id, PAGE, since, page[page.length - 1].received_at),
      ),
      reduce((all, page) => {
        const seen = new Set(all.map((f) => f.id));
        return all.concat(page.filter((f) => !seen.has(f.id)));
      }, [] as Fix[]),
    );
  }

  /** The vehicle, how long, when, and a map link -- the app's haltText. */
  private shareText(h: Halt): string {
    const vehicle = this.names.labelFor(this.deviceId() ?? '');
    return [
      vehicle,
      `Halted ${formatDurationMin(h.minutes)}`,
      `${this.when(h.from)} – ${this.clock(h.shownTo)}`,
      `${h.lat.toFixed(5)}, ${h.lng.toFixed(5)}`,
      `https://www.google.com/maps?q=${h.lat.toFixed(6)},${h.lng.toFixed(6)}`,
    ].join('\n');
  }

  protected async share(h: Halt): Promise<void> {
    const text = this.shareText(h);
    const title = `${this.names.labelFor(this.deviceId() ?? '')} · Halted ${formatDurationMin(h.minutes)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      /* dismissed */
    }
  }

  protected readonly copied = signal(false);
}
