import { Component, effect, inject, signal, untracked } from '@angular/core';
import { Subscription, finalize } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { formatDistanceKm } from '../../core/format';
import { TrendWeek } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { ReportVehicle } from './report-vehicle';

/** Week-on-week distance, halts and driving score, scoped to the selected vehicle. */
@Component({
  selector: 'app-trend-report',
  imports: [Loading, TranslatePipe],
  template: `
    <section class="card report">
      <div class="card-head">
        <h2>{{ 'native.trend.title' | translate }}</h2>
        <button type="button" (click)="toggle()" [attr.aria-expanded]="open()">
          {{ (open() ? 'report.card.hide' : 'report.card.show') | translate }}
        </button>
      </div>
      @if (open()) {
        <div class="filters">
          <label>
            <span>Period</span>
            <select #range [value]="weeksCount()" (change)="changeWeeks(range.value)">
              <option value="4">Last 4 weeks</option>
              <option value="8">Last 8 weeks</option>
              <option value="12">Last 12 weeks</option>
            </select>
          </label>
        </div>
        @if (error(); as message) {
          <div class="alert" role="alert">
            <span>{{ message }}</span>
            <button type="button" (click)="load()">Retry</button>
          </div>
        }
        @if (weeks(); as rows) {
          <div class="chart-area" [attr.aria-busy]="loading()">
            <ul class="weeks">
              @for (w of rows; track w.week_start) {
                <li>
                  <div class="row">
                    <strong>{{ w.week_start }}@if (w.partial) { · {{ 'native.trend.thisWeek' | translate }} }</strong>
                    <span>{{ formatDistance(w.distance_km) }}</span>
                  </div>
                  <div class="bar"><span [style.width.%]="share(w)"></span></div>
                  <small class="faint">
                    {{ 'native.trend.line' | translate: { halts: w.halt_count, vehicles: w.vehicles } }}
                    @if (w.avg_score !== null) { · {{ 'native.report.score' | translate }} {{ w.avg_score }} }
                  </small>
                </li>
              }
            </ul>
            @if (loading()) {
              <div class="refreshing" role="status" aria-label="Refreshing weekly trends">
                <app-loading />
              </div>
            }
          </div>
        } @else if (loading()) {
          <div class="initial-loading" role="status" aria-label="Loading weekly trends">
            <app-loading />
          </div>
        }
      }
    </section>
  `,
  styles: `
    .report > :not(.card-head) { margin: 14px var(--card-inset) 16px; }
    .filters { display: flex; justify-content: flex-end; }
    .filters label { display: inline-flex; align-items: center; gap: 8px; font-size: .875rem; }
    .filters select { max-width: 180px; }
    .weeks { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
    .row { display: flex; justify-content: space-between; gap: 12px; }
    .bar { height: 8px; border-radius: 4px; background: var(--border, #e2e8f0); margin: 4px 0; overflow: hidden; }
    .bar span { display: block; height: 100%; background: var(--accent, #2563eb); transition: width .25s ease; }
    .chart-area { position: relative; min-height: 72px; }
    .refreshing { position: absolute; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, var(--surface, white) 72%, transparent); }
    .initial-loading { display: grid; place-items: center; min-height: 100px; }
    .alert { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  `,
})
export class TrendReportCard {
  private readonly api = inject(ApiService);
  private readonly vehicle = inject(ReportVehicle);
  private request?: Subscription;

  protected readonly weeks = signal<TrendWeek[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly weeksCount = signal(4);
  protected readonly formatDistance = formatDistanceKm;
  protected readonly open = signal(false);

  constructor() {
    // Reload an expanded card when the shared Reports-page vehicle filter changes.
    effect(() => {
      this.vehicle.picked();
      if (untracked(() => this.open())) {
        untracked(() => this.load());
      }
    });
  }

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next) {
      this.load();
    } else {
      this.request?.unsubscribe();
      this.request = undefined;
      this.loading.set(false);
    }
  }

  protected changeWeeks(value: string): void {
    const weeks = Number(value);
    if (![4, 8, 12].includes(weeks)) return;
    this.weeksCount.set(weeks);
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.error.set(null);
    this.loading.set(true);
    this.request = this.api.trend(this.weeksCount(), this.vehicle.picked())
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (report) => this.weeks.set([...report.weeks].reverse()),
        error: (error: unknown) => this.error.set(messageFor(error)),
      });
  }

  protected share(week: TrendWeek): number {
    const max = Math.max(1, ...(this.weeks() ?? []).map((w) => w.distance_km));
    return (week.distance_km / max) * 100;
  }
}
