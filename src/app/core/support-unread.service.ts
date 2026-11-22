import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { createPoller } from './polling';

/** A slow poll: a support reply is not urgent, and the tab is only polled while it is visible. */
const SUPPORT_POLL_MS = 120_000;

/**
 * How many support tickets have something the signed-in account has not read, for the badge on the nav entry.
 * An older server without the route (404) hides the feature (`available` false).
 */
@Injectable({ providedIn: 'root' })
export class SupportUnread {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly unread = signal(0);
  readonly available = signal(true);

  constructor() {
    createPoller(() => this.refresh(), signal(SUPPORT_POLL_MS));
    this.refresh();
  }

  /** Reads the count now; ignored while signed out. Called after a thread is read or answered, too. */
  refresh(): void {
    if (!this.auth.current()) {
      this.unread.set(0);
      return;
    }
    this.api.supportUnread().subscribe({
      next: (r) => {
        this.available.set(true);
        this.unread.set(r.unread);
      },
      error: (e: { status?: number }) => {
        if (e?.status === 404) {
          this.available.set(false);
        }
      },
    });
  }
}
