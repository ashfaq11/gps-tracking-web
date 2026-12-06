import { Component, inject, input, output } from '@angular/core';

import { AlertCenter } from '../../core/alert-center.service';
import { VehicleNotifications } from '../../core/vehicle-notifications.service';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * The bell that opens the notification panel. Its mark is the unread
 * count, or a red "!" while alerts are not reaching the phone at all --
 * that outranks a count, since it is why the count may be all there is.
 */
@Component({
  selector: 'app-alerts-bell',
  imports: [TranslatePipe],
  template: `
    <button
      type="button"
      class="ghost bell"
      (click)="toggled.emit()"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="'alerts.title' | translate"
      [title]="'alerts.title' | translate"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />
      </svg>
      @if (notifications.blocked()) {
        <span class="mark warn" aria-hidden="true">!</span>
      } @else if (alerts.unread()) {
        <span class="mark" aria-hidden="true">{{ alerts.unread() > 9 ? '9+' : alerts.unread() }}</span>
      }
    </button>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
    }

    /* Pushed to the far end of the phone's top bar; in the side panel it
       simply follows the theme button. */
    :host-context(.topbar) {
      margin-left: auto;
    }

    /* The drawer's copy is for wide screens, which have no top bar. */
    @media (max-width: 860px) {
      :host-context(.account) {
        display: none;
      }
    }

    .bell {
      position: relative;
      padding: 5px 8px;
      line-height: 1;
    }

    svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
      display: block;
    }

    .mark {
      position: absolute;
      top: -4px;
      right: -4px;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: 999px;
      background: var(--accent);
      color: var(--on-accent);
      font-size: 0.625rem;
      font-weight: 600;
      line-height: 16px;
      text-align: center;
    }

    .mark.warn {
      background: var(--danger);
      color: var(--bg-raised);
    }
  `,
})
export class AlertsBell {
  protected readonly alerts = inject(AlertCenter);
  protected readonly notifications = inject(VehicleNotifications);

  readonly open = input(false);
  readonly toggled = output<void>();
}
