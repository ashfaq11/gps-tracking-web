import { Component, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiCache, RECENT_TTL_MS } from '../../core/api-cache';
import { ApiService } from '../../core/api.service';
import { formatDistanceKm, formatDurationMin, formatSpeed, istDayStart, istTodayLabel } from '../../core/format';
import { Language } from '../../core/language.service';
import { DeviceReport, TripReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { Loading } from '../../shared/ui/loading';

/** Same throttle the full report uses: a fast dashboard poll must not
 * re-run a day of fixes every few seconds. */
const MIN_RELOAD_MS = 60_000;

/**
 * The dashboard's driving summary: today since midnight IST, as five
 * headline figures -- distance, running time, halts, parked time and top
 * speed. The per-vehicle tables and other periods live on the Reports page;
 * this is the at-a-glance answer to "how did the fleet drive today".
 *
 * Scoped by the API like the full report: an admin's figures cover the whole
 * fleet, anyone else's their own vehicles.
 */
@Component({
  selector: 'app-driving-summary',
  imports: [DeviceName, Loading, RouterLink, TranslatePipe],
  templateUrl: './driving-summary.html',
  styleUrl: './driving-summary.css',
})
export class DrivingSummary {
  /** Bumped by the dashboard on each refresh; see MIN_RELOAD_MS. */
  readonly refreshKey = input(0);

  private readonly api = inject(ApiService);
  private readonly cache = inject(ApiCache);
  private readonly language = inject(Language);
  /** An admin is told what to fix; a customer only that it is not there. */
  private readonly isAdmin = inject(AuthService).isAdmin;

  protected readonly report = signal<TripReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private loadedAt = 0;
  private request = 0;

  protected readonly formatDistance = formatDistanceKm;
  protected readonly formatDuration = formatDurationMin;
  protected readonly formatSpeed = formatSpeed;
  /**
   * Each vehicle's day as shares of the time so far: running, halted, short
   * stops and no data add up to the window (api/reports.py), so the bar shows
   * where one vehicle's day went -- the totals above add the vehicles together.
   */
  protected share(row: DeviceReport, minutes: number | undefined): number {
    const total =
      row.running_minutes + row.halt_minutes + (row.short_stop_minutes ?? 0) + (row.no_data_minutes ?? 0);
    return total > 0 ? Math.round(((minutes ?? 0) / total) * 1000) / 10 : 0;
  }

  /** "19 Nov": the heading reads "Today, 19 Nov". */
  protected readonly todayLabel = () => istTodayLabel();

  /**
   * Running, parked, short-stop and no-data time per vehicle: summed over the fleet they ran past
   * 24 hours a day ("Parked 1 day 14 h" for two vehicles), which read as a bug. Averaged, each one
   * fits the day like a single vehicle's does.
   */
  protected perVehicle(minutes: number | undefined, devices: number): number {
    return (minutes ?? 0) / Math.max(1, devices);
  }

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

  private load(): void {
    const until = new Date();
    // Today since midnight IST, not a rolling 24 hours.
    const since = istDayStart(until);
    const request = ++this.request;
    this.loading.set(true);
    // Keyed by meaning, not URL: the window rolls with every call.
    this.cache
      .get(`trip-report:today:${since.toISOString()}`, RECENT_TTL_MS, () =>
        this.api.tripReport(since.toISOString(), until.toISOString()),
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
                ? this.language.t(this.isAdmin() ? 'report.unavailable' : 'report.unavailable.user')
                : messageFor(error),
            );
            this.loading.set(false);
          }
        },
      });
  }
}
