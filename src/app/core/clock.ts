import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/**
 * One ticking `now` for the whole app.
 *
 * "Last seen 3 min ago" has to age even when no data arrives, and a timer per
 * row would mean hundreds of them. A single second-resolution signal drives
 * every relative timestamp instead.
 */
@Injectable({ providedIn: 'root' })
export class Clock {
  private readonly current = signal(Date.now());
  readonly now = this.current.asReadonly();

  constructor() {
    const id = setInterval(() => this.current.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
