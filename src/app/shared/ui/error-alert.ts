import { Component, input, output } from '@angular/core';

import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * The red "this failed" line with a Try again button beside it, so a page that could not
 * load is never a dead end: `<app-error-alert [message]="message" (retry)="load()" />`.
 * Leave `retryable` on unless trying again cannot help (a validation message, say).
 */
@Component({
  selector: 'app-error-alert',
  imports: [TranslatePipe],
  template: `<p class="alert error-alert" role="alert">
    <span class="error-alert-text">{{ message() }}</span>
    @if (retryable()) {
      <button type="button" class="error-alert-retry" (click)="retry.emit()">
        {{ 'common.retry' | translate }}
      </button>
    }
  </p>`,
  styles: `
    :host {
      display: block;
    }
    .error-alert {
      flex-wrap: wrap;
    }
    .error-alert-text {
      flex: 1 1 12em;
      min-width: 0;
    }
    .error-alert-retry {
      flex: none;
      min-height: 36px;
      padding: 6px 14px;
      border-radius: var(--radius-sm);
      border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
      background: var(--bg-raised);
      color: var(--alert-text);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .error-alert-retry:hover {
      background: color-mix(in srgb, var(--danger) 10%, var(--bg-raised));
    }
    .error-alert-retry:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  `,
})
export class ErrorAlert {
  readonly message = input.required<string>();
  readonly retryable = input(true);
  readonly retry = output<void>();
}
