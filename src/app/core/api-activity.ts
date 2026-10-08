import { HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';

/** A request quicker than this never shows the bar -- a flash on every
 * fast answer reads as flicker, not as "loading". */
export const SHOW_AFTER_MS = 300;

/**
 * How many API requests are still waiting for an answer, for the loading
 * bar at the top of every screen.
 *
 * Pages open straight away and fill in as their data arrives; this is what
 * tells the user something is still on its way. It counts every request,
 * a poller's too: a slow refresh is data being waited for as much as a
 * first load is.
 */
@Injectable({ providedIn: 'root' })
export class ApiActivity {
  private pendingCount = 0;
  private readonly shown = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** True once something has been pending for SHOW_AFTER_MS, until nothing is. */
  readonly visible = this.shown.asReadonly();

  start(): void {
    this.pendingCount++;
    if (this.timer === undefined && !this.shown()) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.shown.set(this.pendingCount > 0);
      }, SHOW_AFTER_MS);
    }
  }

  done(): void {
    this.pendingCount = Math.max(0, this.pendingCount - 1);
    if (this.pendingCount === 0) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.shown.set(false);
    }
  }
}

/** Counts each request in ApiActivity until it answers, fails or is cancelled. */
export const apiActivityInterceptor: HttpInterceptorFn = (req, next) => {
  const activity = inject(ApiActivity);
  activity.start();
  return next(req).pipe(finalize(() => activity.done()));
};
