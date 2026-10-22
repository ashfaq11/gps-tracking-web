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
  // The app's icon (its blue tile and pin) inside the spinning ring -- the
  // Android app's AppLoadingMark, so both wait the same way.
  template: `<span class="spinner" aria-hidden="true"
      ><svg viewBox="0 0 108 108"
        ><circle cx="54" cy="54" r="54" fill="#0369A1" /><path
          d="M54,24 C43.5,24 35,32.3 35,42.6 C35,56 54,76 54,76 C54,76 73,56 73,42.6 C73,32.3 64.5,24 54,24 Z"
          fill="#fff" /><path d="M54,32 L62,52 L54,47.5 L46,52 Z" fill="#0369A1" /></svg></span
    ><span><ng-content /></span>`,
  host: { role: 'status', 'aria-live': 'polite' },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 0.5em;
      vertical-align: middle;
    }

    /* The icon stays still; only the ring around it turns. */
    .spinner {
      position: relative;
      flex: none;
      display: grid;
      place-items: center;
      width: 1.6em;
      height: 1.6em;
    }

    .spinner::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: 50%;
      border: 2px solid var(--accent-soft);
      border-top-color: var(--accent);
      animation: app-loading-spin 0.8s linear infinite;
    }

    .spinner svg {
      width: 1.1em;
      height: 1.1em;
    }

    @keyframes app-loading-spin {
      to {
        transform: rotate(360deg);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner::before {
        animation-duration: 2s;
      }
    }
  `,
})
export class Loading {}
