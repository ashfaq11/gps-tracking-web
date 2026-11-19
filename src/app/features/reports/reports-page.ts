import { Component, inject } from '@angular/core';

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
})
export class ReportsPage {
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
