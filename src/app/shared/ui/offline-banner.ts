import { Component, inject } from '@angular/core';

import { formatClock } from '../../core/format';
import { TrackingStore } from '../../core/tracking-store';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * "Offline - showing data from 10:42": a slim strip above the page while the
 * last refresh could not reach the server. What is on screen is the last known
 * fleet, so this says how old it is rather than letting it pass for live. It
 * goes by itself when a refresh gets through. Only a failure to reach the
 * server counts: a refused request (a 401, a 500) shows its own error.
 */
@Component({
  selector: 'app-offline-banner',
  imports: [TranslatePipe],
  template: `
    @if (store.offline() && store.lastLoadedAt() !== null) {
      <div class="offline" role="status" aria-live="polite">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M1 1l22 22M16.7 11.1A11 11 0 0 1 21.9 14M5 12.6a11 11 0 0 1 5.2-2.5M10.7 5.1A16 16 0 0 1 22.6 9M1.4 9a16 16 0 0 1 4.2-2.7M8.5 16.1a6 6 0 0 1 7 0M12 20h.01" />
        </svg>
        <span>{{ 'offline.banner' | translate: { time: clock(store.lastLoadedAt()) } }}</span>
        <button type="button" class="ghost" (click)="store.refresh()">{{ 'track.retry' | translate }}</button>
      </div>
    }
  `,
  styles: `
    .offline {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 12px;
      padding: 8px 12px;
      border-radius: 8px;
      font-size: 0.8125rem;
      background: rgba(245, 158, 11, 0.16);
      border: 1px solid rgba(245, 158, 11, 0.45);
    }

    .offline span {
      flex: 1;
    }
  `,
})
export class OfflineBanner {
  protected readonly store = inject(TrackingStore);

  protected clock(at: number | null): string {
    return at === null ? '' : formatClock(new Date(at).toISOString());
  }
}
