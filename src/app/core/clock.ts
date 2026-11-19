import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';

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
    // Every 10 s, outside Angular's zone: a 1 s timer inside it re-ran change
    // detection for the whole app every second (every row's "ago" text on a
    // 500-vehicle table). The signal still updates exactly the views that read
    // it; nothing shown needs finer than 10 s ("just now", "3m ago").
    const id = inject(NgZone).runOutsideAngular(() => setInterval(() => this.current.set(Date.now()), 10_000));
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
