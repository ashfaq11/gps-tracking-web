import { Component, inject, input, output } from '@angular/core';

import { Clock } from '../../core/clock';
import { relativeTime } from '../../core/format';

/** "Updated 4s ago", a manual refresh, and an auto-refresh switch. */
@Component({
  selector: 'app-refresh-bar',
  template: `
    <div class="bar">
      <span class="faint">
        @if (lastLoadedAt()) {
          Updated {{ ago() }}
        } @else {
          Never updated
        }
      </span>
      <button type="button" (click)="refresh.emit()" [disabled]="loading()">
        {{ loading() ? 'Refreshing…' : 'Refresh' }}
      </button>
      <button
        type="button"
        [class.active]="auto()"
        (click)="toggleAuto.emit()"
        [attr.aria-pressed]="auto()"
        [title]="'Poll the API every ' + (intervalMs() / 1000) + 's while this tab is visible'"
      >
        Auto {{ auto() ? 'on' : 'off' }}
      </button>
    </div>
  `,
  styles: `
    .bar {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.8125rem;
    }
  `,
})
export class RefreshBar {
  readonly lastLoadedAt = input<number | null>(null);
  readonly loading = input(false);
  readonly auto = input(true);
  readonly intervalMs = input(15000);

  readonly refresh = output<void>();
  readonly toggleAuto = output<void>();

  private readonly clock = inject(Clock);

  protected ago(): string {
    const at = this.lastLoadedAt();
    return at === null ? '--' : relativeTime(new Date(at).toISOString(), this.clock.now());
  }
}
