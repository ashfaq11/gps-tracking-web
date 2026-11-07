import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiCache, CLOSED_TTL_MS, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatDurationMin } from '../../core/format';
import { Language } from '../../core/language.service';
import { EngineHoursReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { REPORT_PERIODS, ReportPeriod, pickableDays, pickedDayWindow, reportWindow } from './report-window';

/**
 * Engine hours: how long each vehicle's ignition was on, in total and per
 * day. Read from the ignition log by the API (api/engine_hours.py), so a JCB
 * or a generator that never moves still counts. A vehicle that has never
 * reported its ignition is not listed -- unknown, not zero.
 */
@Component({
  selector: 'app-engine-hours-report',
  imports: [Loading, RouterLink, TranslatePipe, MarkerPreview],
  templateUrl: './engine-hours-report.html',
  styleUrl: './engine-hours-report.css',
  host: { '[class.absent]': 'absent()' },
})
export class EngineHoursReportCard {
  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly language = inject(Language);
  private readonly isAdmin = inject(AuthService).isAdmin;
  protected readonly names = inject(DeviceNames);
  protected readonly icons = inject(DeviceIcons);

  protected readonly periods = REPORT_PERIODS;
  protected readonly period = signal<ReportPeriod>('7d');
  /** A single picked day, which then replaces the period; null otherwise. */
  protected readonly day = signal<string | null>(null);
  protected readonly days = pickableDays(new Date());
  protected readonly report = signal<EngineHoursReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server older than this report: a customer sees no card, an admin is told. */
  protected readonly absent = signal(false);
  private request = 0;

  protected readonly rows = computed(() =>
    (this.report()?.devices ?? []).map((device) => ({
      ...device,
      hours: hours(device.engine_hours),
      longest: hours(device.longest_session_hours),
      perDay: device.days.map((d) => ({ day: d.day, text: hours(d.hours) })),
    })),
  );
  protected readonly total = computed(() => hours(this.report()?.total_hours ?? 0));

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

  private load(): void {
    const period = this.period();
    const day = this.day();
    const now = new Date();
    const { since, until } = (day && pickedDayWindow(day, now)) || reportWindow(period, now);
    const closed = day ? day < this.days.today : period === 'yesterday';
    const request = ++this.request;
    this.loading.set(true);
    this.cache
      .get(`engine-hours:${day ?? period}`, closed ? CLOSED_TTL_MS : RECENT_TTL_MS, () =>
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
