import { Component, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatDistanceKm, formatDurationMin, formatSpeed } from '../../core/format';
import { DriverReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { REPORT_PERIODS, ReportPeriod, reportWindow } from './report-window';

/**
 * Drivers: a report per driver for the chosen period -- the API's
 * `/drivers/report`.
 */
@Component({
  selector: 'app-drivers-report',
  imports: [Loading, TranslatePipe],
  template: `
    <section class="card report">
      <div class="card-head">
        <h2>{{ 'native.drivers.title' | translate }}</h2>
        <button type="button" (click)="toggle()" [attr.aria-expanded]="open()">
          {{ (open() ? 'native.drivers.hide' : 'native.drivers.show') | translate }}
        </button>
        @if (open()) {
        <div class="segmented" role="radiogroup">
          @for (option of periods; track option) {
            <button type="button" role="radio" [class.active]="period() === option" (click)="setPeriod(option)">
              {{ 'report.period.' + option | translate }}
            </button>
          }
        </div>
        }
      </div>
      @if (open()) {
      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (report(); as data) {
        @if (!data.drivers.length) {
          <p class="faint">{{ 'native.drivers.noneDriving' | translate }}</p>
        }
        @for (r of data.drivers; track r.driver_id) {
          <div class="driver">
            <strong>{{ r.name }}</strong>
            <span>
              {{ formatDistance(r.distance_km) }} · {{ formatDuration(r.running_minutes) }} ·
              {{ 'report.kpi.halts' | translate }} {{ r.halt_count }}
              @if (r.max_speed_kmh !== null) { · {{ formatSpeed(r.max_speed_kmh) }} }
            </span>
            @for (v of r.vehicles; track v.device_id) {
              <small class="faint">{{ names.labelFor(v.device_id) }} · {{ formatDistance(v.distance_km) }} · {{ formatDuration(v.minutes) }}</small>
            }
          </div>
        }
      } @else if (!error()) {
        <app-loading />
      }

      }
    </section>
  `,
  styles: `
    .driver { display: grid; gap: 4px; padding: 8px 0; border-top: 1px solid var(--border, #e2e8f0); }
  `,
})
export class DriversReportCard {
  private readonly api = inject(ApiService);
  protected readonly names = inject(DeviceNames);
  protected readonly periods = REPORT_PERIODS;
  protected readonly period = signal<ReportPeriod>('7d');
  protected readonly report = signal<DriverReport | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly formatDistance = formatDistanceKm;
  protected readonly formatDuration = formatDurationMin;
  protected readonly formatSpeed = formatSpeed;

  /** Closed until opened: a query nobody should pay for on every visit to Reports. */
  protected readonly open = signal(false);

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next && this.report() === null) {
      this.reload();
    }
  }

  protected setPeriod(period: ReportPeriod): void {
    this.period.set(period);
    this.reload();
  }

  private fail(error: unknown): void {
    this.error.set(messageFor(error));
  }

  private reload(): void {
    const { since, until } = reportWindow(this.period(), new Date());
    this.api.driverReport(since.toISOString(), until.toISOString()).subscribe({
      next: (r) => {
        this.report.set(r);
        this.error.set(null);
      },
      error: (e) => this.fail(e),
    });
  }
}
