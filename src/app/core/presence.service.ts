import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';

/** How often an open, visible dashboard says so. */
export const PRESENCE_EVERY_MS = 5 * 60 * 1000;

/**
 * Tells the server this dashboard is really open, so the Users page's "last active" means a person using it.
 * Ordinary requests no longer count (the app polls for alerts on its own), so this is the signal: once when
 * signed in, whenever the tab comes back to the foreground, and every five minutes while it stays visible.
 * Never while the tab is hidden, never inside an admin's "view as" session (not the account's own activity),
 * and every failure is ignored: at most one try per trigger, no retries.
 */
@Injectable({ providedIn: 'root' })
export class Presence {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private timer: ReturnType<typeof setInterval> | null = null;
  private listening = false;

  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') {
      this.ping();
    }
  };
  private readonly onFocus = () => this.ping();

  constructor() {
    effect(() => {
      const open = this.auth.isAuthenticated() && !this.auth.viewing();
      untracked(() => (open ? this.begin() : this.end()));
    });
    inject(DestroyRef).onDestroy(() => this.end());
  }

  private begin(): void {
    if (this.listening) {
      return;
    }
    this.listening = true;
    document.addEventListener('visibilitychange', this.onVisible);
    window.addEventListener('focus', this.onFocus);
    this.timer = setInterval(() => this.ping(), PRESENCE_EVERY_MS);
    this.ping();
  }

  private end(): void {
    if (!this.listening) {
      return;
    }
    this.listening = false;
    document.removeEventListener('visibilitychange', this.onVisible);
    window.removeEventListener('focus', this.onFocus);
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private ping(): void {
    if (document.visibilityState !== 'visible' || !this.auth.isAuthenticated() || this.auth.viewing()) {
      return;
    }
    this.api.markActive().subscribe({ error: () => undefined });
  }
}
