import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ReportVehicle } from './report-vehicle';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatDurationMin } from '../../core/format';
import { Language } from '../../core/language.service';
import { EngineHoursReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { CsvExportButton } from '../../shared/ui/csv-export-button';
import { Skeleton } from '../../shared/ui/skeleton';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { REPORT_PERIODS, ReportPeriod, clampedRangeEnd, pickableDays, pickedDayWindow, pickedRangeWindow, reportWindow } from './report-window';
import { DayRangePicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

/**
 * Engine hours: how long each vehicle's ignition was on, in total and per
 * day. Read from the ignition log by the API (api/engine_hours.py), so a JCB
 * or a generator that never moves still counts. A vehicle that has never
 * reported its ignition is not listed -- unknown, not zero.
 */
@Component({
  selector: 'app-engine-hours-report',
  imports: [ErrorAlert, Segmented, DayRangePicker, Skeleton, RouterLink, TranslatePipe, MarkerPreview, CsvExportButton],
  templateUrl: './engine-hours-report.html',
  styleUrl: './engine-hours-report.css',
  host: { '[class.absent]': 'absent()' },
})
export class EngineHoursReportCard {
  private readonly api = inject(ApiService);
  private readonly vehicle = inject(ReportVehicle);
  private readonly cache = inject(ApiCache);
  private readonly language = inject(Language);
  private readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);

  protected readonly periods = REPORT_PERIODS;
  /** The period buttons; a day picked in the calendar selects none of them. */
  protected readonly periodOptions = computed<SegmentedOption[]>(() =>
    this.periods.map((value) => ({ value, label: this.language.t('report.period.' + value) })),
  );
  protected readonly period = signal<ReportPeriod>('7d');
  /** A single picked day, which then replaces the period; null otherwise. */
  protected readonly day = signal<string | null>(null);
  protected readonly days = pickableDays(new Date());
  /** The last day of a picked range, once a first day is picked; null = just that day. */
  protected readonly dayTo = signal<string | null>(null);
  /** The window on screen, for the export button. */
  protected readonly window = signal<{ since: string; until: string } | null>(null);
  protected readonly report = signal<EngineHoursReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server older than this report: a customer sees no card, an admin is told. */
  protected readonly absent = signal(false);
  private request = 0;

  protected readonly rows = computed(() =>
    (this.report()?.devices ?? []).filter((device) => !this.vehicle.picked() || device.device_id === this.vehicle.picked()).map((device) => ({
      ...device,
      hours: hours(device.engine_hours),
      longest: hours(device.longest_session_hours),
      perDay: device.days.map((d) => ({ day: d.day, text: hours(d.hours) })),
    })),
  );
  /** Vehicles with an unbroken 24 h+ engine-on stretch, for the summary line. */
  protected readonly checkCount = computed(() => this.rows().filter((r) => r.check_ignition).length);
  protected readonly total = computed(() =>
    hours(this.vehicle.picked() ? this.rows().reduce((n, r) => n + r.engine_hours, 0) : (this.report()?.total_hours ?? 0)),
  );
  protected readonly exportExtra = computed<Record<string, string | number>>(() => {
    const id = this.vehicle.picked();
    const extra: Record<string, string | number> = {};
    if (id) {
      extra['device_id'] = id;
    }
    return extra;
  });

  constructor() {
    this.load();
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
      } else if (pickedRangeWindow(from, value, new Date(), 92)) {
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
   * ignored; an end that would make the range longer than 92 days is pulled in to the longest allowed
   * (so the picker and the report agree on what is shown).
   */
  protected setRange(range: { from: string; to: string | null }): void {
    const now = new Date();
    if (!pickedDayWindow(range.from, now)) {
      return;
    }
    let to = range.to;
    if (to !== null && !pickedRangeWindow(range.from, to, now, 92)) {
      to = clampedRangeEnd(range.from, to, this.days.today, 92);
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
      (day && to && pickedRangeWindow(day, to, now, 92)) ||
      (day && pickedDayWindow(day, now)) ||
      reportWindow(period, now);
    this.window.set({ since: since.toISOString(), until: until.toISOString() });
    const closed = day ? (to ?? day) < this.days.today : period === 'yesterday';
    const request = ++this.request;
    this.loading.set(true);
    this.cache
      .get(`engine-hours:${day ?? period}:${to ?? ''}`, closed ? CLOSED_TTL_MS : RECENT_TTL_MS, () =>
        this.api.engineHours(since.toISOString(), until.toISOString()),
      )
      .subscribe({
        next: (report) => {
          // A slow answer for a choice since changed is dropped.
          if (request === this.request) {
            this.report.set(report);
            this.error.set(null);
            this.absent.set(false);
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          if (request === this.request) {
            const missing = error instanceof ApiFailure && error.isNotFound;
            this.absent.set(missing && !this.isAdmin());
            this.error.set(missing ? this.language.t('report.unavailable') : messageFor(error));
            this.loading.set(false);
          }
        },
      });
  }
}

/** Under a minute still ran; "0m" would read as none. */
function hours(value: number): string {
  const minutes = value * 60;
  return minutes > 0 && minutes < 1 ? '<1m' : formatDurationMin(minutes);
}
