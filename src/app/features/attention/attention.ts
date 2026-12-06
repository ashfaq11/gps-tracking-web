import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { AttentionIssue, TrackerAttention } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';

function dayLabel(iso: string | null | undefined): string {
  return iso
    ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
    : '--';
}

/**
 * Trackers needing attention (admin): every tracker with something to fix -- an ignition wire that looks
 * unconnected, a nearly empty battery, a SIM plan ending -- one line per problem, in plain words. A row opens
 * the vehicle. A list for an installer, or for you before you promise a customer anti-theft.
 */
@Component({
  selector: 'app-attention',
  imports: [RouterLink, Skeleton, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'nav.attention' | translate }}</h1>
          <p class="sub">{{ 'attention.hint' | translate }}</p>
        </div>
        <button type="button" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      <section class="card">
        @if (rows() === null) {
          <app-skeleton [rows]="5" [label]="'devices.loading' | translate" />
        } @else if (!rows()!.length) {
          <p class="empty">{{ 'attention.empty' | translate }}</p>
        } @else {
          <p class="summary">{{ 'attention.summary' | translate: { count: rows()!.length } }}</p>
          <ul class="rows">
            @for (r of rows(); track r.device_id) {
              <li>
                <a class="row" [routerLink]="['/devices', r.device_id]">
                  <strong>{{ r.name || r.device_id }}</strong>
                  <span class="issues">
                    @for (issue of r.issues; track issue.kind) {
                      <span class="issue">{{ issueText(issue) }}</span>
                    }
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      </section>
    </div>
  `,
  styles: `
    .summary { margin: 0; padding: 12px 16px; font-weight: 600; border-bottom: 1px solid var(--border); }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li + li { border-top: 1px solid var(--border); }
    .row {
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px;
      padding: 12px 16px; color: inherit; text-decoration: none;
    }
    .row:hover { background: var(--surface-2, rgba(127, 127, 127, 0.08)); }
    .row strong { overflow-wrap: anywhere; }
    .issues { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 0.875rem; }
    .issue { color: var(--warning, var(--idle)); font-weight: 600; text-align: right; }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
  `,
})
export class Attention {
  private readonly api = inject(ApiService);
  private readonly lang = inject(Language);

  protected readonly data = signal<TrackerAttention[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly rows = computed(() => this.data());

  constructor() {
    this.load();
  }

  protected load(): void {
    this.error.set(null);
    this.api.trackersAttention().subscribe({
      next: (rows) => this.data.set(rows),
      // An older backend without the route: an empty list rather than an error.
      error: (e: { status?: number }) => {
        if (e?.status === 404) {
          this.data.set([]);
        } else {
          this.error.set(messageFor(e));
        }
      },
    });
  }

  protected issueText(issue: AttentionIssue): string {
    const date = dayLabel(issue.detail);
    switch (issue.kind) {
      case 'ignition_unknown':
        return this.lang.t('ignition.hint.unknown');
      case 'ignition_stuck_off':
        return this.lang.t('ignition.hint.stuck_off');
      case 'ignition_stuck_on':
        return this.lang.t('ignition.hint.stuck_on');
      case 'battery_low':
        return this.lang.t('attention.battery');
      case 'sim_expiring':
        return this.lang.t('attention.sim.ends', { date });
      case 'sim_expired':
        return this.lang.t('attention.sim.ended', { date });
    }
  }
}
