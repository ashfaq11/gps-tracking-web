import { Component, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { formatDistanceKm } from '../../core/format';
import { TrendWeek } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';

/** Week-on-week distance, halts and (where allowed) the mean driving score; the API's `/stats/trend`. */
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
      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (weeks(); as rows) {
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
      } @else if (!error()) {
        <app-loading />
      }
      }
    </section>
  `,
  styles: `
    /* The card has no .card-body: inset the rows like the card's title. */
    .report > :not(.card-head) {
      margin: 14px var(--card-inset) 16px;
    }
    .weeks { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
    .row { display: flex; justify-content: space-between; }
    .bar { height: 8px; border-radius: 4px; background: var(--border, #e2e8f0); margin: 4px 0; overflow: hidden; }
    .bar span { display: block; height: 100%; background: var(--accent, #2563eb); }
  `,
})
export class TrendReportCard {
  private readonly api = inject(ApiService);
  protected readonly weeks = signal<TrendWeek[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly formatDistance = formatDistanceKm;

  /** Closed until opened: the figures are a database query nobody should pay for on every visit. */
  protected readonly open = signal(false);

  protected toggle(): void {
    const next = !this.open();
    this.open.set(next);
    if (next && this.weeks() === null) {
      this.api.trend(4).subscribe({
        next: (report) => this.weeks.set([...report.weeks].reverse()),
        error: (error: unknown) => this.error.set(messageFor(error)),
      });
    }
  }

  protected share(week: TrendWeek): number {
    const max = Math.max(1, ...(this.weeks() ?? []).map((w) => w.distance_km));
    return (week.distance_km / max) * 100;
  }
}
