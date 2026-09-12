import { Component, input } from '@angular/core';

/** One headline number. The label says what it counts; the hint qualifies it. */
@Component({
  selector: 'app-stat-tile',
  template: `
    <div class="tile card">
      <span class="label">{{ label() }}</span>
      <span class="value" [class.accent]="accent()">{{ value() }}</span>
      @if (hint()) {
        <span class="hint faint">{{ hint() }}</span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .tile {
      padding: 13px 15px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      height: 100%;
    }

    .label {
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-faint);
      font-weight: 600;
    }

    .value {
      font-size: 1.625rem;
      font-weight: 600;
      letter-spacing: -0.02em;
      font-variant-numeric: tabular-nums;
      line-height: 1.2;
    }

    .value.accent {
      color: var(--accent);
    }

    .hint {
      font-size: 0.75rem;
    }
  `,
})
export class StatTile {
  readonly label = input.required<string>();
  readonly value = input.required<string | number>();
  readonly hint = input<string | null>(null);
  readonly accent = input(false);
}
