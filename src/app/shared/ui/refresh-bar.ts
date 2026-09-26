import { Component, inject, input, output } from '@angular/core';

import { Clock } from '../../core/clock';
import { relativeTime } from '../../core/format';

/**
 * "Updated 4s ago", a manual refresh, and an auto-refresh switch.
 *
 * On a phone the words go and the controls shrink to a pair of small
 * buttons -- ↻ and an Auto pill whose dot says on/off -- since this sits in
 * a page header that is already short of width. `compact` asks for the
 * same at any width.
 */
@Component({
  selector: 'app-refresh-bar',
  template: `
    <div class="bar">
      <span class="faint stamp">
        @if (lastLoadedAt()) {
          <span class="wide">Updated </span>{{ ago() }}
        } @else {
          <span class="wide">Never updated</span><span class="narrow">--</span>
        }
      </span>
      <button
        type="button"
        class="refresh"
        (click)="refresh.emit()"
        [disabled]="loading()"
        title="Refresh now"
        aria-label="Refresh now"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" [class.spin]="loading()">
          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />
        </svg>
        <span class="wide">{{ loading() ? 'Refreshing…' : 'Refresh' }}</span>
      </button>
      <button
        type="button"
        class="auto"
        [class.active]="auto()"
        (click)="toggleAuto.emit()"
        [attr.aria-pressed]="auto()"
        [title]="'Auto refresh ' + (auto() ? 'on' : 'off') + ' -- polls every ' + (intervalMs() / 1000) + 's while visible'"
      >
        <span class="dot" aria-hidden="true"></span>Auto<span class="wide">&nbsp;{{ auto() ? 'on' : 'off' }}</span>
      </button>
    </div>
  `,
  host: { '[class.compact]': 'compact()' },
  styles: `
    .bar {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.8125rem;
      white-space: nowrap;
    }

    .refresh svg {
      width: 14px;
      height: 14px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .spin {
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to {
        rotate: 360deg;
      }
    }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--text-faint);
    }

    .auto.active .dot {
      background: var(--live);
    }

    .narrow {
      display: none;
    }

    @media (max-width: 600px) {
      .bar {
        gap: 6px;
        font-size: 0.75rem;
      }

      .wide {
        display: none;
      }

      .narrow {
        display: inline;
      }

      button {
        padding: 4px 8px;
        gap: 5px;
        font-size: 0.75rem;
      }

      .refresh {
        padding: 5px;
      }
    }

    /* The same, on demand, for a narrow spot on a wide screen. */
    :host(.compact) .bar {
      gap: 6px;
      font-size: 0.75rem;
    }

    :host(.compact) .wide {
      display: none;
    }

    :host(.compact) .narrow {
      display: inline;
    }

    :host(.compact) button {
      padding: 4px 8px;
      gap: 5px;
      font-size: 0.75rem;
    }

    :host(.compact) .refresh {
      padding: 5px;
    }

    @media (prefers-reduced-motion: reduce) {
      .spin {
        animation: none;
      }
    }
  `,
})
export class RefreshBar {
  readonly lastLoadedAt = input<number | null>(null);
  readonly loading = input(false);
  readonly auto = input(true);
  readonly intervalMs = input(15000);
  /** The phone layout at any width -- for a narrow panel on a wide screen. */
  readonly compact = input(false);

  readonly refresh = output<void>();
  readonly toggleAuto = output<void>();

  private readonly clock = inject(Clock);

  protected ago(): string {
    const at = this.lastLoadedAt();
    return at === null ? '--' : relativeTime(new Date(at).toISOString(), this.clock.now());
  }
}
