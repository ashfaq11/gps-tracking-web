import { Component, inject } from '@angular/core';

import { DeviceNames } from '../../core/device-names.service';
import { TrackingStore } from '../../core/tracking-store';
import { ReportVehicle } from './report-vehicle';

import { Feature } from '../../core/models';
import { AuthService } from '../../core/auth.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DrivingReportCard } from './driving-report';
import { EngineHoursReportCard } from './engine-hours-report';
import { GeofenceReportCard } from './geofence-report';
import { HaltsReportCard } from './halts-report';
import { TrendReportCard } from './trend-report';
import { TripReportCard } from './trip-report';

/**
 * Reports: the full trip report (per vehicle, today / yesterday / 7 / 30
 * days), driving behaviour, halts (each on a map, shareable) and the geofence report, moved off the dashboard so it stays a
 * quick overview. Both are scoped by the API -- an admin sees the whole
 * fleet (with owners), anyone else their own vehicles.
 */
@Component({
  selector: 'app-reports-page',
  imports: [
    TranslatePipe,
    TripReportCard,
    DrivingReportCard,
    EngineHoursReportCard,
    HaltsReportCard,
    GeofenceReportCard,
    TrendReportCard,
  ],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'reports.title' | translate }}</h1>
          <p class="sub">{{ 'reports.subtitle' | translate }}</p>
        </div>
      </div>
      @if (store.fleet().length > 1) {
        <label class="vehicle-filter">
          <span>{{ 'halts.vehicle' | translate }}</span>
          <select #pick (change)="choose(pick.value)">
            <option value="" [selected]="!vehicle.picked()">{{ 'native.vehicle.all' | translate }}</option>
            @for (entry of store.fleet(); track entry.device.device_id) {
              <option [value]="entry.device.device_id" [selected]="entry.device.device_id === vehicle.picked()">
                {{ names.labelFor(entry.device.device_id) }}
              </option>
            }
          </select>
        </label>
      }
      @if (hasFeature('reports')) {
        <app-trip-report [fleet]="isAdmin()" />
      }
      @if (canUseDriving()) {
        <app-driving-report />
      }
      @if (canUseEngineHours()) {
        <app-engine-hours-report />
      }
      @if (canUseHalts()) {
        <app-halts-report />
      }
      @if (hasFeature('trend')) {
        <app-trend-report />
      }
      @if (canUseGeofences()) {
        <app-geofence-report />
      }
    </div>
  `,
  styles: `
    .vehicle-filter {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
      font-size: 0.875rem;
    }
    .vehicle-filter select {
      max-width: 260px;
    }
  `,
})
export class ReportsPage {
  protected readonly store = inject(TrackingStore);
  protected readonly names = inject(DeviceNames);
  protected readonly vehicle = inject(ReportVehicle);
  constructor() {
    // The vehicle list for the filter, when this page is the first one opened.
    this.store.refreshIfStale();
  }

  protected choose(id: string): void {
    this.vehicle.chosen.set(id || null);
  }

  private readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly hasFeature = (name: Feature) => this.auth.hasFeature(name);
  /** The geofence report only for an account with geofences switched on. */
  protected readonly canUseGeofences = this.auth.canUseGeofences;
  /** The driving and engine-hours reports, each only where an admin switched it on. */
  protected readonly canUseDriving = this.auth.canUseDriving;
  protected readonly canUseEngineHours = this.auth.canUseEngineHours;
  protected readonly canUseHalts = this.auth.canUseHalts;
}
