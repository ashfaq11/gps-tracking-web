import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ReportVehicle } from './report-vehicle';
import { ApiService } from '../../core/api.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { formatDistanceKm, formatDurationMin, formatSpeed } from '../../core/format';
import { DeviceReport, TripReport } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { REPORT_PERIODS, ReportPeriod, clampedRangeEnd, pickableDays, pickedDayWindow, pickedRangeWindow, reportWindow } from './report-window';
import { CsvExportButton } from '../../shared/ui/csv-export-button';
import { Skeleton } from '../../shared/ui/skeleton';
import { DayRangePicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { MatSort, MatSortHeader, Sort } from '@angular/material/sort';
import { sortRows } from '../../shared/ui/sort-rows';

/** A heavier query than the headline counts, so a fast dashboard poll does
 * not re-run it more often than this; changing the period always does. */
const MIN_RELOAD_MS = 60_000;

/**
 * Trip report: distance, running time, halts and top speed, as headline
 * figures and per vehicle.
 *
 * One component for both audiences. The API already scopes the report --
 * an admin gets the whole fleet, a user only their own vehicles -- so what
 * differs here is presentation: an admin reads "Fleet report" with an
 * owner column to see whose vehicle is whose; a user reads "Trip report"
 * about their own.
 */
@Component({
  selector: 'app-trip-report',
  imports: [MatSort, MatSortHeader, ErrorAlert, ...MAT_TABLE, Segmented, DayRangePicker, Skeleton, RouterLink, TranslatePipe, MarkerPreview, CsvExportButton],
  templateUrl: './trip-report.html',
  styleUrl: './trip-report.css',
})
export class TripReportCard {
  /** Whole-fleet view, with owners -- set for admins. */
  readonly fleet = input(false);
  /** Bumped by the dashboard on each refresh; see MIN_RELOAD_MS. */
  readonly refreshKey = input(0);

  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly store = inject(TrackingStore);
  private readonly vehicle = inject(ReportVehicle);
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);
  private readonly language = inject(Language);
  /** An admin is told what to fix; a customer only that it is not there. */
  private readonly isAdmin = inject(AuthService).isAdmin;

  protected readonly periods = REPORT_PERIODS;
  /** The period buttons; a day picked in the calendar selects none of them. */
  protected readonly periodOptions = computed<SegmentedOption[]>(() =>
    this.periods.map((value) => ({ value, label: this.language.t('report.period.' + value) })),
  );
  protected readonly period = signal<ReportPeriod>('today');
  /** The owner column only shows in a fleet report (an admin looking at everyone). */
  protected readonly columns = computed(() => [
    'vehicle',
    ...(this.fleet() ? ['owner'] : []),
    'distance',
    'running',
    'topSpeed',
    'halts',
    'halted',
    'longest',
    'shortStops',
    'noData',
  ]);
  /** A single picked day, which then replaces the period; null otherwise. */
  protected readonly day = signal<string | null>(null);
  protected readonly days = pickableDays(new Date());
  /** The last day of a picked range, once a first day is picked; null = just that day. */
  protected readonly dayTo = signal<string | null>(null);
  /** The window on screen, for the export button. */
  protected readonly window = signal<{ since: string; until: string } | null>(null);
  protected readonly report = signal<TripReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private loadedAt = 0;
  private request = 0;

  protected readonly formatDistance = formatDistanceKm;
  protected readonly formatSpeed = formatSpeed;
  protected readonly formatDuration = formatDurationMin;

  /** The report as shown: the picked vehicle's row alone, with the headline figures worked out from it. */
  protected readonly view = computed<TripReport | null>(() => {
    const report = this.report();
    const id = this.vehicle.picked();
    if (!report || !id) {
      return report;
    }
    const devices = report.devices.filter((d) => d.device_id === id);
    const sum = (pick: (d: DeviceReport) => number | undefined) => devices.reduce((n, d) => n + (pick(d) ?? 0), 0);
    const speeds = devices.map((d) => d.max_speed_kmh).filter((v): v is number => v != null);
    return {
      ...report,
      devices,
      totals: {
        ...report.totals,
        devices: devices.length,
        distance_km: sum((d) => d.distance_km),
        max_speed_kmh: speeds.length ? Math.max(...speeds) : null,
        running_minutes: sum((d) => d.running_minutes),
        halt_count: sum((d) => d.halt_count),
        halt_minutes: sum((d) => d.halt_minutes),
        ...(report.totals.short_stop_minutes !== undefined ? { short_stop_minutes: sum((d) => d.short_stop_minutes) } : {}),
        ...(report.totals.no_data_minutes !== undefined ? { no_data_minutes: sum((d) => d.no_data_minutes) } : {}),
      },
    };
  });

  /** The picked vehicle goes to the export, so the file matches the screen. */
  protected readonly exportExtra = computed<Record<string, string | number>>(() => {
    const id = this.vehicle.picked();
    const extra: Record<string, string | number> = {};
    if (id) {
      extra['device_id'] = id;
    }
    return extra;
  });

  /** Longest distance in the report -- the full width of each row's bar. */
  private readonly maxDistance = computed(() =>
    Math.max(0, ...(this.view()?.devices.map((d) => d.distance_km) ?? [])),
  );

  protected readonly rows = computed(() => {
    const report = this.view();
    if (!report) {
      return [];
    }
    const owners = new Map(this.store.devices().map((d) => [d.device_id, d.owner_username ?? null]));
    const max = this.maxDistance();
    const rows = report.devices.map((device) => ({
      ...device,
      owner: owners.get(device.device_id) ?? null,
      share: max > 0 ? device.distance_km / max : 0,
    }));
    return sortRows(rows, this.sort(), {
      vehicle: (r) => this.names.labelFor(r.device_id),
      owner: (r) => r.owner,
      distance: (r) => r.distance_km,
      running: (r) => r.running_minutes,
      topSpeed: (r) => r.max_speed_kmh,
      halts: (r) => r.halt_count,
      halted: (r) => r.halt_minutes,
      longest: (r) => r.longest_halt_minutes,
      shortStops: (r) => r.short_stop_minutes,
      noData: (r) => r.no_data_minutes,
    });
  });

  /** The column a header click sorted by; none keeps the API's order. */
  protected readonly sort = signal<Sort | null>(null);

  constructor() {
    effect(() => {
      this.refreshKey();
      untracked(() => {
        if (Date.now() - this.loadedAt >= MIN_RELOAD_MS) {
          this.load();
        }
      });
    });
  }

  protected setPeriod(period: ReportPeriod): void {
    if (period !== this.period() || this.day() !== null) {
      this.period.set(period);
      this.day.set(null);
      this.dayTo.set(null);
      this.report.set(null);
      this.load();
    }
  }

  /** The end of a range, or empty for just the first day; ignored if not a valid range. */
  protected setDayTo(value: string): void {
    const from = this.day();
    if (from && value !== (this.dayTo() ?? '')) {
      if (value === '') {
        this.dayTo.set(null);
      } else if (pickedRangeWindow(from, value, new Date(), 31)) {
        this.dayTo.set(value);
      } else {
        return;
      }
      this.report.set(null);
      this.load();
    }
  }

  /**
   * A range settled in the picker: `to` is null for a single day. A first day that is not a real day in range is
   * ignored; an end that would make the range longer than 31 days is pulled in to the longest allowed
   * (so the picker and the report agree on what is shown).
   */
  protected setRange(range: { from: string; to: string | null }): void {
    const now = new Date();
    if (!pickedDayWindow(range.from, now)) {
      return;
    }
    let to = range.to;
    if (to !== null && !pickedRangeWindow(range.from, to, now, 31)) {
      to = clampedRangeEnd(range.from, to, this.days.today, 31);
    }
    if (range.from !== this.day() || (to ?? '') !== (this.dayTo() ?? '')) {
      this.day.set(range.from);
      this.dayTo.set(to);
      this.report.set(null);
      this.load();
    }
  }

  /** A date typed or picked; ignored unless it is a real day in range. */
  protected setDay(value: string): void {
    if (value !== this.day() && pickedDayWindow(value, new Date())) {
      this.dayTo.set(null);
      this.day.set(value);
      this.report.set(null);
      this.load();
    }
  }

  protected load(): void {
    const period = this.period();
    const day = this.day();
    const now = new Date();
    const to = this.dayTo();
    const { since, until } =
      (day && to && pickedRangeWindow(day, to, now, 31)) ||
      (day && pickedDayWindow(day, now)) ||
      reportWindow(period, now);
    this.window.set({ since: since.toISOString(), until: until.toISOString() });
    // A finished day cannot change; one still running can.
    const closed = day ? (to ?? day) < this.days.today : period === 'yesterday';
    const request = ++this.request;
    this.loading.set(true);
    this.cache
      .get(`trip-report:${day ?? period}:${to ?? ''}`, closed ? CLOSED_TTL_MS : RECENT_TTL_MS, () =>
        this.api.tripReport(since.toISOString(), until.toISOString()),
      )
      .subscribe({
        next: (report) => {
          // A slow answer for a period since switched away from is dropped.
          if (request === this.request) {
            this.report.set(report);
            this.error.set(null);
            this.loadedAt = Date.now();
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          if (request === this.request) {
            // A 404 here is the endpoint, not a vehicle: an API server
            // deployed before reports existed. Say that, not "Not Found".
            this.error.set(
              error instanceof ApiFailure && error.isNotFound
                ? this.language.t(this.isAdmin() ? 'report.unavailable' : 'report.unavailable.user')
                : messageFor(error),
            );
            this.loading.set(false);
          }
        },
      });
  }
}
