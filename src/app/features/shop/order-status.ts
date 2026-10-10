import { Component, input } from '@angular/core';

import { OrderEvent, OrderStatus } from '../../core/models';
import { formatShortTimestamp } from '../../core/format';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** The order's status as a coloured badge -- shared by both shop pages. */
@Component({
  selector: 'app-order-status',
  imports: [TranslatePipe],
  template: `<span class="badge" [class]="'order-' + status()">{{
    'shop.status.' + status() | translate
  }}</span>`,
  styles: `
    .badge {
      display: inline-flex;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 600;
      white-space: nowrap;
      border: 1px solid transparent;
    }
    .order-placed {
      color: var(--accent);
      background: var(--accent-soft);
    }
    .order-confirmed {
      color: var(--idle);
      background: color-mix(in srgb, var(--idle) 12%, transparent);
    }
    .order-shipped {
      color: var(--accent-strong);
      background: color-mix(in srgb, var(--accent-strong) 14%, transparent);
    }
    .order-delivered {
      color: var(--live);
      background: color-mix(in srgb, var(--live) 12%, transparent);
    }
    .order-cancelled {
      color: var(--text-muted);
      background: color-mix(in srgb, var(--text-muted) 12%, transparent);
    }
  `,
})
export class OrderStatusBadge {
  readonly status = input.required<OrderStatus>();
}

/** The order's steps, oldest first, each with when and any note. */
@Component({
  selector: 'app-order-timeline',
  imports: [TranslatePipe],
  template: `
    <ol>
      @for (event of events(); track $index) {
        <li [class.cancelled]="event.status === 'cancelled'">
          <strong>{{ 'shop.status.' + event.status | translate }}</strong>
          <span class="faint">{{ when(event.changed_at) }}</span>
          @if (event.note) {
            <span class="note">{{ event.note }}</span>
          }
        </li>
      }
    </ol>
  `,
  styles: `
    ol {
      list-style: none;
      margin: 0;
      padding: 0 0 0 14px;
      border-left: 2px solid var(--border-strong);
    }
    li {
      position: relative;
      display: flex;
      flex-wrap: wrap;
      gap: 2px 8px;
      padding: 2px 0 8px;
      font-size: 0.8125rem;
    }
    li::before {
      content: '';
      position: absolute;
      left: -20px;
      top: 6px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
    }
    li.cancelled::before {
      background: var(--text-muted);
    }
    .note {
      flex-basis: 100%;
      color: var(--text-muted);
    }
  `,
})
export class OrderTimeline {
  readonly events = input.required<OrderEvent[]>();
  protected readonly when = formatShortTimestamp;
}
