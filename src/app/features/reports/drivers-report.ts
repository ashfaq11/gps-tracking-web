import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatDistanceKm, formatDurationMin, formatSpeed } from '../../core/format';
import { Driver, DriverReport } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { REPORT_PERIODS, ReportPeriod, reportWindow } from './report-window';

/**
 * Drivers: who drives which vehicle (one at a time; handing it over keeps the
 * history), and a report per driver for the chosen period -- the API's
 * `/drivers` and `/drivers/report`. Each account manages its own drivers.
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

      <h3>{{ 'native.drivers.manage' | translate }}</h3>
      <form class="add" (submit)="add($event, nameInput.value, phoneInput.value); nameInput.value = ''; phoneInput.value = ''">
        <input #nameInput maxlength="120" [placeholder]="'native.drivers.name' | translate" required />
        <input #phoneInput maxlength="32" [placeholder]="'native.drivers.phone' | translate" />
        <button type="submit">{{ 'native.drivers.add' | translate }}</button>
      </form>
      @for (d of drivers(); track d.id) {
        <div class="driver">
          <strong>{{ d.name }}</strong>
          <small class="faint">
            @if (d.devices.length) { {{ labels(d) }} } @else { {{ 'native.drivers.noVehicle' | translate }} }
          </small>
          <span class="actions">
            <select #pick (change)="give(d, pick.value); pick.value = ''">
              <option value="">{{ 'native.drivers.give' | translate }}</option>
              @for (v of vehicles(); track v) {
                <option [value]="v">{{ names.labelFor(v) }}</option>
              }
            </select>
            @for (id of d.devices; track id) {
              <button type="button" (click)="free(id)">{{ 'native.drivers.free' | translate: { vehicle: names.labelFor(id) } }}</button>
            }
            <button type="button" (click)="remove(d)">{{ 'native.drivers.remove' | translate }}</button>
          </span>
        </div>
      }
      }
    </section>
  `,
  styles: `
    .driver { display: grid; gap: 4px; padding: 8px 0; border-top: 1px solid var(--border, #e2e8f0); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .add { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  `,
})
export class DriversReportCard {
  private readonly api = inject(ApiService);
  private readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  protected readonly periods = REPORT_PERIODS;
  protected readonly period = signal<ReportPeriod>('7d');
  protected readonly report = signal<DriverReport | null>(null);
  protected readonly drivers = signal<Driver[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly vehicles = computed(() => this.store.devices().map((d) => d.device_id));
  protected readonly formatDistance = formatDistanceKm;
  protected readonly formatDuration = formatDurationMin;
  protected readonly formatSpeed = formatSpeed;

  /** Closed until opened: two queries nobody should pay for on every visit to Reports. */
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

  protected labels(driver: Driver): string {
    return driver.devices.map((id) => this.names.labelFor(id)).join(', ');
  }

  protected add(event: Event, name: string, phone: string): void {
    event.preventDefault();
    if (name.trim()) {
      this.api.createDriver(name.trim(), phone.trim() || null).subscribe({ next: () => this.reload(), error: (e) => this.fail(e) });
    }
  }

  protected give(driver: Driver, deviceId: string): void {
    if (deviceId) {
      this.api.assignDriver(driver.id, deviceId).subscribe({ next: () => this.reload(), error: (e) => this.fail(e) });
    }
  }

  protected free(deviceId: string): void {
    this.api.freeVehicle(deviceId).subscribe({ next: () => this.reload(), error: (e) => this.fail(e) });
  }

  protected remove(driver: Driver): void {
    this.api.deleteDriver(driver.id).subscribe({ next: () => this.reload(), error: (e) => this.fail(e) });
  }

  private fail(error: unknown): void {
    this.error.set(messageFor(error));
  }

  private reload(): void {
    const { since, until } = reportWindow(this.period(), new Date());
    this.api.drivers().subscribe({ next: (d) => this.drivers.set(d), error: (e) => this.fail(e) });
    this.api.driverReport(since.toISOString(), until.toISOString()).subscribe({
      next: (r) => {
        this.report.set(r);
        this.error.set(null);
      },
      error: (e) => this.fail(e),
    });
  }
}
