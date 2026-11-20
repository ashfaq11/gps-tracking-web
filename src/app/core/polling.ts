import { DestroyRef, Signal, computed, effect, inject, signal } from '@angular/core';
import { BatterySaver } from './battery-saver.service';

export interface Poller {
  /** False while the tab is hidden or polling is switched off. */
  readonly running: Signal<boolean>;
  readonly enabled: Signal<boolean>;
  setEnabled(enabled: boolean): void;
  toggle(): void;
  /** Run the task now and restart the interval from this moment. */
  runNow(): void;
}

/**
 * Run `task` on an interval while the tab is visible.
 *
 * Polling a hidden tab is wasted requests against the API and a battery cost
 * on a phone, so the timer stops on `visibilitychange` and the task runs once
 * on the way back -- a dashboard that was hidden for an hour is stale, and
 * waiting a full interval to correct that is the wrong first impression.
 *
 * Must be called from an injection context; it cleans itself up on destroy.
 *
 * `initialEnabled` defaults to on. The live map passes true explicitly (it
 * is the live-tracking screen -- auto-refresh is the point of it); other
 * screens (dashboard, devices list, device-detail) pass false, so a plain
 * browse does not keep polling in the background -- Refresh and the Auto
 * toggle are still right there when it is actually wanted.
 */
export function createPoller(
  /** `manual` is true for Refresh and for switching Auto on -- the user
   * asked for fresh data -- and false for a timer tick or the tab coming
   * back into view, which a task may skip when its data is still fresh
   * (TrackingStore.refreshIfStale). */
  task: (manual: boolean) => void,
  intervalMs: Signal<number>,
  initialEnabled = true,
): Poller {
  const enabled = signal(initialEnabled);
  const visible = signal(!document.hidden);
  const destroyRef = inject(DestroyRef);
  const saver = inject(BatterySaver);

  const onVisibility = () => {
    const nowVisible = !document.hidden;
    visible.set(nowVisible);
    if (nowVisible && enabled()) {
      task(false);
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));

  let timer: ReturnType<typeof setInterval> | undefined;
  let period = 0;
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const restart = () => {
    stop();
    if (enabled() && visible() && period > 0) {
      timer = setInterval(() => task(false), period);
    }
  };
  destroyRef.onDestroy(stop);

  effect(() => {
    // The battery saver stretches every poll in the app by one factor, here and nowhere else.
    period = intervalMs() * saver.factor();
    // Read both so the effect re-runs when either changes.
    enabled();
    visible();
    restart();
  });

  return {
    running: computed(() => enabled() && visible()),
    enabled: enabled.asReadonly(),
    setEnabled: (value: boolean) => {
      enabled.set(value);
      if (value) {
        task(true);
      }
    },
    toggle: () => {
      const next = !enabled();
      enabled.set(next);
      if (next) {
        task(true);
      }
    },
    runNow: () => {
      task(true);
      // Re-arm, so a manual refresh does not leave the next automatic one
      // firing a fraction of a second later.
      restart();
    },
  };
}
