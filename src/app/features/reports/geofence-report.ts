import { Component, effect, inject, input, signal, untracked, computed } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ReportVehicle } from './report-vehicle';
import { ApiService } from '../../core/api.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { Language } from '../../core/language.service';
import { GeofenceEvent, GeofenceReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { GeofenceSummary } from '../geofence-report/geofence-summary';
import {
  REPORT_PERIODS,
  ReportPeriod,
  pickableDays,
  pickedDayWindow,
  reportWindow,
} from './report-window';
import { Skeleton } from '../../shared/ui/skeleton';
import { DayPicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

/** Same throttle as the trip report: a fast dashboard poll must not re-run
 * a month of crossings; changing the period always does. */
const MIN_RELOAD_MS = 60_000;
const RECENT_CROSSINGS = 8;

/**
 * Geofence report: per geofence over a period, how often vehicles came and
 * went, which vehicles, and how long they spent inside -- plus the latest
 * crossings as they happened.
 *
 * The API scopes both (an admin every geofence, a user their own geofences
 * and vehicles). "Recent crossings" uses the long-standing /geofences/events
 * endpoint, so it shows even on an API server deployed before
 * /geofences/report existed; the period figures then say the API needs
 * updating instead of "Not Found".
 */
@Component({
  selector: 'app-geofence-report',
  imports: [ErrorAlert, Segmented, DayPicker, Skeleton, RouterLink, TranslatePipe, RelativeTimePipe, MarkerPreview, GeofenceSummary],
  templateUrl: './geofence-report.html',
  styleUrl: './geofence-report.css',
})
export class GeofenceReportCard {
  /** Bumped by the dashboard on each refresh; see MIN_RELOAD_MS. */
  readonly refreshKey = input(0);

  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly language = inject(Language);
  /** An admin is told what to fix; a customer only that it is not there. */
  private readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);

  protected readonly periods = REPORT_PERIODS;
  /** The period buttons; a day picked in the calendar selects none of them. */
  protected readonly periodOptions = computed<SegmentedOption[]>(() =>
    this.periods.map((value) => ({ value, label: this.language.t('report.period.' + value) })),
  );
  protected readonly period = signal<ReportPeriod>('today');
  /** A single picked day, which then replaces the period; null otherwise. */
  protected readonly day = signal<string | null>(null);
  protected readonly days = pickableDays(new Date());
  protected readonly report = signal<GeofenceReport | null>(null);
  protected readonly recent = signal<GeofenceEvent[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private loadedAt = 0;
  private request = 0;
  private readonly vehicle = inject(ReportVehicle);

  constructor() {
    // The page's vehicle filter: the server narrows the report and the recent crossings to it.
    effect(() => {
      this.vehicle.picked();
      untracked(() => this.load());
    });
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
      this.report.set(null);
      this.load();
    }
  }

  /** A date typed or picked; ignored unless it is a real day in range. */
  protected setDay(value: string): void {
    if (value !== this.day() && pickedDayWindow(value, new Date())) {
      this.day.set(value);
      this.report.set(null);
      this.load();
    }
  }

  protected load(): void {
    const period = this.period();
    const day = this.day();
    const now = new Date();
    const { since, until } = (day && pickedDayWindow(day, now)) || reportWindow(period, now);
    // A finished day cannot change; one still running can.
    const closed = day ? day < this.days.today : period === 'yesterday';
    const deviceId = this.vehicle.picked() ?? undefined;
    const request = ++this.request;
    this.loading.set(true);
    this.cache
      .get(
        `geofence-report:${day ?? period}:${deviceId ?? ''}`,
        closed ? CLOSED_TTL_MS : RECENT_TTL_MS,
        () => this.api.geofenceReport(since.toISOString(), until.toISOString(), { deviceId }),
      )
      .subscribe({
        next: (report) => {
          if (request === this.request) {
            this.report.set(report);
            this.error.set(null);
            this.loadedAt = Date.now();
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          if (request === this.request) {
            this.error.set(
              error instanceof ApiFailure && error.isMissingEndpoint
                ? this.language.t(this.isAdmin() ? 'geo.report.unavailable' : 'report.unavailable.user')
                : messageFor(error),
            );
            this.loading.set(false);
          }
        },
      });
    // The latest crossings, whatever the period -- a live feed, not a total.
    this.cache
      .get(`geofence-events:recent:${deviceId ?? ''}`, RECENT_TTL_MS, () =>
        this.api.geofenceEvents({ limit: RECENT_CROSSINGS, deviceId }),
      )
      .subscribe({
        next: (events) => this.recent.set(events),
        error: () => this.recent.set([]),
      });
  }
}
