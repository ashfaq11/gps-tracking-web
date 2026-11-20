import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { VehicleDocument } from '../../core/models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { documentTone } from '../device-detail/vehicle-documents';

/** Insurance / PUC / service dates past or within 30 days, soonest first; hidden when none (or an older backend). */
@Component({
  selector: 'app-documents-due',
  imports: [RouterLink, TranslatePipe],
  template: `
    @if (rows().length) {
      <section class="card due-card">
        <h2>{{ 'doc.due.title' | translate }}</h2>
        <p class="faint">{{ 'doc.due.hint' | translate }}</p>
        <ul>
          @for (d of rows(); track d.device_id + d.kind) {
            <li [class]="'tone-' + tone(d.days_left)">
              <a [routerLink]="['/devices', d.device_id]">
                {{ names.labelFor(d.device_id) }} · {{ 'doc.kind.' + d.kind | translate }}
              </a>
              <span class="when">
                @if (d.days_left < 0) {
                  {{ 'doc.overdue' | translate: { days: -d.days_left } }}
                } @else if (d.days_left === 0) {
                  {{ 'doc.today' | translate }}
                } @else {
                  {{ 'doc.left' | translate: { days: d.days_left } }}
                }
              </span>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    .due-card { margin: 16px 0; padding: 14px 16px; }
    .due-card h2 { margin: 0 0 4px; }
    ul { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
    li { display: flex; justify-content: space-between; gap: 12px; padding: 8px 10px; border-left: 4px solid var(--border); border-radius: 8px; }
    .when { font-weight: 600; white-space: nowrap; }
    .tone-late { border-left-color: #dc2626; } .tone-late .when { color: #dc2626; }
    .tone-soon { border-left-color: #d97706; } .tone-soon .when { color: #d97706; }
    .tone-ok { border-left-color: #16a34a; } .tone-ok .when { color: #16a34a; }
  `,
})
export class DocumentsDue {
  private readonly api = inject(ApiService);
  protected readonly names = inject(DeviceNames);
  protected readonly tone = documentTone;
  protected readonly rows = signal<VehicleDocument[]>([]);

  constructor() {
    this.api.documentsDue(30).subscribe({
      next: (rows) => this.rows.set(rows),
      error: () => this.rows.set([]),
    });
  }
}
