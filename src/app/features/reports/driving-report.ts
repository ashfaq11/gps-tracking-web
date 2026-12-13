import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ReportVehicle } from './report-vehicle';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import {
  formatAlertTime,
  formatDistanceKm,
  formatDurationMin,
  formatSpeed,
  parseTime,
} from '../../core/format';
import { Language } from '../../core/language.service';
import { DeviceDriving, DrivingEvent, DrivingReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { ReportPeriod, pickableDays, pickedDayWindow, reportWindow } from './report-window';
import { CsvExportButton } from '../../shared/ui/csv-export-button';
import { Skeleton } from '../../shared/ui/skeleton';
import { DayPicker } from '../../shared/ui/day-picker';
import { ErrorAlert } from '../../shared/ui/error-alert';

const LIMIT_KEY = 'gps.driving.speedLimit';
const IDLE_RATE_KEY = 'gps.driving.idleRate';
/** The API covers at most 8 days, so there is no 30-day option here. */
const PERIODS: readonly ReportPeriod[] = ['today', 'yesterday', '7d'];
const LIMITS = [60, 80, 100, 120] as const;
const DEFAULT_LIMIT = 80;
/** Stretches shown per vehicle before the list gets longer than the score
 * it explains. */
const MAX_EVENTS = 5;

/** One figure on a vehicle's row. */
interface Factor {
  labelKey: string;
  value: string;
  /** It cost the score points. */
  hit: boolean;
}

/**
 * Driving behaviour: a score out of 100 per vehicle, the figures it is made
 * from, and the stretches worth a second look (sustained overspeed, a
 * night drive, a long idle, a vehicle parked for a day).
 *
 * The rules are the API's (api/driving.py) -- nothing is judged here. The
 * one choice made in the browser is the speed limit, which differs by
 * vehicle and road and so is the viewer's to set; it is remembered per
 * browser like the theme.
 *
 * Laid out as a block per vehicle, not a table: this is read on a phone,
 * by someone with one or two vehicles, and a ten-column table of mostly
 * zeroes says less than "92 -- over the limit for 3 min".
 */
@Component({
  selector: 'app-driving-report',
  imports: [ErrorAlert, Segmented, DayPicker, Skeleton, RouterLink, TranslatePipe, MarkerPreview, CsvExportButton],
  templateUrl: './driving-report.html',
  styleUrl: './driving-report.css',
  host: { '[class.absent]': 'absent()' },
})
export class DrivingReportCard {
  private readonly api = inject(ApiService);
  private readonly vehicle = inject(ReportVehicle);
  private readonly cache = inject(ApiCache);
  private readonly language = inject(Language);
  private readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);

  protected readonly periods = PERIODS;
  protected readonly limits = LIMITS;
  /** The period buttons; a day picked in the calendar selects none of them. */
  protected readonly periodOptions = computed<SegmentedOption[]>(() =>
    this.periods.map((value) => ({ value, label: this.language.t('report.period.' + value) })),
  );
  protected readonly period = signal<ReportPeriod>('today');
  /** A single picked day, which then replaces the period; null otherwise. */
  protected readonly day = signal<string | null>(null);
  protected readonly days = pickableDays(new Date());
  protected readonly limit = signal(restoreLimit());
  /** What an hour of idling costs, in rupees (0 = not shown); remembered per browser. */
  protected readonly idleRate = signal(restoreIdleRate());
  /** The window on screen, for the export button. */
  protected readonly window = signal<{ since: string; until: string } | null>(null);
  protected readonly exportExtra = computed(() => ({
    ...(this.vehicle.picked() ? { device_id: this.vehicle.picked()! } : {}),
    speed_limit_kmh: this.limit(),
    ...(this.idleRate() > 0 ? { idle_cost_per_hour: this.idleRate() } : {}),
  }));
  protected readonly report = signal<DrivingReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /**
   * The server has no driving report yet (it is deployed separately from
   * this app). A customer then sees no card at all rather than a red box
   * about something they never had; an admin is told what to update.
   */
  protected readonly absent = signal(false);
  private request = 0;

  protected readonly formatDistance = formatDistanceKm;
  /** The lines under "How the score works", in the order of the figures. */
  protected readonly explanations = [
    'driving.how.score',
    'driving.how.overspeed',
    'driving.how.sudden',
    'driving.how.night',
    'driving.how.idle',
  ];

  protected readonly rows = computed(() =>
    (this.report()?.devices ?? []).filter((device) => !this.vehicle.picked() || device.device_id === this.vehicle.picked()).map((device) => ({
      ...device,
      band: band(device.score),
      factors: this.factorsOf(device),
      shown: device.events.slice(0, MAX_EVENTS).map((event) => ({
        kind: event.kind,
        text: this.describe(event),
        when: formatAlertTime(parseTime(event.at) ?? Date.now()),
      })),
      more: Math.max(0, device.events.length - MAX_EVENTS),
    })),
  );

  constructor() {
    this.load();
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

  protected setLimit(value: string): void {
    const limit = Number(value);
    if (limit !== this.limit() && (LIMITS as readonly number[]).includes(limit)) {
      this.limit.set(limit);
      persistLimit(limit);
      this.load();
    }
  }

  /**
   * Every figure, zero or not: a row of nothing but the ones that went
   * wrong left no way to tell "no night driving" from "not measured". The
   * ones that cost points are marked, so they still stand out.
   */
  private factorsOf(device: DeviceDriving): Factor[] {
    return [
      { labelKey: 'report.kpi.running', value: duration(device.driving_minutes), hit: false },
      { labelKey: 'report.kpi.topSpeed', value: formatSpeed(device.max_speed_kmh), hit: false },
      {
        labelKey: 'driving.overspeed',
        value: duration(device.overspeed_minutes),
        hit: device.overspeed_minutes > 0,
      },
      {
        labelKey: 'driving.suddenStops',
        value: `${device.sudden_stops}`,
        hit: device.sudden_stops > 0,
      },
      {
        labelKey: 'driving.suddenStarts',
        value: `${device.sudden_starts}`,
        hit: device.sudden_starts > 0,
      },
      {
        labelKey: 'driving.night',
        value: duration(device.night_minutes),
        hit: device.night_minutes > 0,
      },
      {
        labelKey: 'driving.idle',
        // Unknown until the vehicle has ignition history -- never "0m".
        value: device.idle_minutes === null ? '--' : duration(device.idle_minutes),
        hit: (device.idle_minutes ?? 0) >= 1,
      },
      ...(device.idle_cost != null
        ? [{ labelKey: 'driving.idleCost', value: `₹${Math.round(device.idle_cost)}`, hit: device.idle_cost > 0 }]
        : []),
    ];
  }

  private describe(event: DrivingEvent): string {
    return this.language.t(`driving.event.${event.kind}`, {
      duration: duration(event.minutes),
      speed: formatSpeed(event.max_speed_kmh),
    });
  }

  protected setIdleRate(value: string): void {
    const rate = Math.max(0, Math.min(100000, Number(value) || 0));
    if (rate !== this.idleRate()) {
      this.idleRate.set(rate);
      try {
        localStorage.setItem(IDLE_RATE_KEY, String(rate));
      } catch {
        // Private mode: it just is not remembered.
      }
      this.load();
    }
  }

  protected load(): void {
    const period = this.period();
    const limit = this.limit();
    const rate = this.idleRate();
    const day = this.day();
    const now = new Date();
    const { since, until } = (day && pickedDayWindow(day, now)) || reportWindow(period, now);
    this.window.set({ since: since.toISOString(), until: until.toISOString() });
    const closed = day ? day < this.days.today : period === 'yesterday';
    const request = ++this.request;
    this.loading.set(true);
    this.cache
      .get(
        `driving-report:${day ?? period}:${limit}:${rate}`,
        closed ? CLOSED_TTL_MS : RECENT_TTL_MS,
        () => this.api.drivingReport(since.toISOString(), until.toISOString(), limit, rate),
      )
      .subscribe({
        next: (report) => {
          // A slow answer for a choice since changed is dropped.
          if (request === this.request) {
            this.report.set(report);
            this.error.set(null);
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          if (request === this.request) {
            // A 404 is the endpoint, not a vehicle: an API server deployed
            // before driving reports existed.
            const missing = error instanceof ApiFailure && error.isNotFound;
            this.absent.set(missing && !this.isAdmin());
            this.error.set(missing ? this.language.t('report.unavailable') : messageFor(error));
            this.loading.set(false);
          }
        },
      });
  }
}

/** Under a minute still happened; "0m" would read as none. */
function duration(minutes: number): string {
  return minutes > 0 && minutes < 1 ? '<1m' : formatDurationMin(minutes);
}

function band(score: number | null): 'good' | 'fair' | 'poor' | 'none' {
  if (score === null) {
    return 'none';
  }
  return score >= 85 ? 'good' : score >= 60 ? 'fair' : 'poor';
}

function restoreLimit(): number {
  try {
    const stored = Number(localStorage.getItem(LIMIT_KEY));
    return (LIMITS as readonly number[]).includes(stored) ? stored : DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
}

function persistLimit(limit: number): void {
  try {
    localStorage.setItem(LIMIT_KEY, String(limit));
  } catch {
    /* private browsing; the choice lasts for this visit */
  }
}

function restoreIdleRate(): number {
  try {
    const stored = Number(localStorage.getItem(IDLE_RATE_KEY));
    return Number.isFinite(stored) && stored > 0 ? Math.min(stored, 100000) : 0;
  } catch {
    return 0;
  }
}
