import { Injectable, inject, signal } from '@angular/core';

import { AuthService } from './auth.service';

const PREFIX = 'gps.tourSeen.';

function seen(userId: number): boolean {
  try {
    return localStorage.getItem(PREFIX + userId) === '1';
  } catch {
    // Blocked storage: show it once per page load rather than on every screen.
    return false;
  }
}

function markSeen(userId: number): void {
  try {
    localStorage.setItem(PREFIX + userId, '1');
  } catch {
    /* it just comes back next time */
  }
}

/**
 * The first-run tour: a short intro shown once per account on each device,
 * after its first sign-in, and again from Settings ("Show the tour again").
 * "Seen" is kept per user id in localStorage, so it never reappears by itself
 * and a second account on the same browser gets its own.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly auth = inject(AuthService);

  /** The tour is on screen. */
  readonly open = signal(false);
  private shownThisLoad = false;

  /** Opens it for an account that has not seen it; called once the app is up and signed in. */
  openIfFirstRun(): void {
    const userId = this.auth.userId();
    if (userId === null || this.shownThisLoad || seen(userId)) {
      return;
    }
    this.shownThisLoad = true;
    this.open.set(true);
  }

  /** From Settings. */
  show(): void {
    this.open.set(true);
  }

  /** Done or Skip: it is seen either way. */
  close(): void {
    const userId = this.auth.userId();
    if (userId !== null) {
      markSeen(userId);
    }
    this.open.set(false);
  }
}
