import { Component, inject } from '@angular/core';

import { AuthService } from '../../core/auth.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { GeofenceReportCard } from './geofence-report';
import { TripReportCard } from './trip-report';

/**
 * Reports: the full trip report (per vehicle, today / yesterday / 7 / 30
 * days) and the geofence report, moved off the dashboard so it stays a
 * quick overview. Both are scoped by the API -- an admin sees the whole
 * fleet (with owners), anyone else their own vehicles.
 */
@Component({
  selector: 'app-reports-page',
  imports: [TranslatePipe, TripReportCard, GeofenceReportCard],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'reports.title' | translate }}</h1>
          <p class="sub">{{ 'reports.subtitle' | translate }}</p>
        </div>
      </div>
      <app-trip-report [fleet]="isAdmin()" />
      <app-geofence-report />
    </div>
  `,
})
export class ReportsPage {
  protected readonly isAdmin = inject(AuthService).isAdmin;
}
