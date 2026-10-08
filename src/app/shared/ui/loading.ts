import { Component } from '@angular/core';

/**
 * A small spinner beside "Loading…" text, for any part of a page still
 * waiting for its data: `<app-loading>{{ 'report.loading' | translate }}</app-loading>`.
 *
 * Inline, so it sits inside whatever empty-state paragraph, table cell or
 * list item already held the text and keeps that element's alignment.
 */
@Component({
  selector: 'app-loading',
  template: `<span class="spinner" aria-hidden="true"></span><span><ng-content /></span>`,
  host: { role: 'status', 'aria-live': 'polite' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 0.5em;
      vertical-align: middle;
    }

    .spinner {
      flex: none;
      width: 1em;
      height: 1em;
      border-radius: 50%;
      border: 2px solid var(--accent-soft);
      border-top-color: var(--accent);
      animation: app-loading-spin 0.8s linear infinite;
    }

    @keyframes app-loading-spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation-duration: 2s;
      }
    }
  `,
})
export class Loading {}
