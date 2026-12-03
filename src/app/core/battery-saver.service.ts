import { Injectable, computed, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const STORAGE_KEY = 'gps.batterySaver';

/** 'auto' follows the device's battery; 'on' and 'off' are the viewer's say. */
export type SaverMode = 'auto' | 'on' | 'off';

/** The slow-down while saving: every poll interval is this many times longer. */
const SLOW_FACTOR = 3;
const LOW_LEVEL = 0.2;

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

function restore(): SaverMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'on' || value === 'off' ? value : 'auto';
  } catch {
    return 'auto';
  }
}

/**
 * Battery saver: when the device is low on power the dashboard polls three times less often.
 * Only how often it refreshes changes -- the data shown is the same, just a little older.
 *
 * Active when the viewer chose 'on', or in 'auto' when `navigator.getBattery()` (Chrome and
 * Android browsers; absent elsewhere, where 'auto' simply never saves) reports 20% or less and
 * not charging. A hidden tab already stops polling altogether (core/polling.ts).
 *
 * Phone app only: in a browser a laptop's battery is no reason to show a battery chip or slow
 * the dashboard, so on the web it is never active and Settings hides it.
 */
@Injectable({ providedIn: 'root' })
export class BatterySaver {
  readonly supported = Capacitor.isNativePlatform();
  readonly mode = signal<SaverMode>(restore());
  private readonly low = signal(false);

  readonly active = computed(() => {
    if (!this.supported) {
      return false;
    }
    const mode = this.mode();
    return mode === 'on' || (mode === 'auto' && this.low());
  });

  /** What the poller multiplies its interval by. */
  readonly factor = computed(() => (this.active() ? SLOW_FACTOR : 1));

  constructor() {
    const getBattery = (navigator as unknown as { getBattery?: () => Promise<BatteryLike> }).getBattery;
    if (this.supported && typeof getBattery === 'function') {
      getBattery
        .call(navigator)
        .then((battery) => {
          const update = () => this.low.set(battery.level <= LOW_LEVEL && !battery.charging);
          update();
          battery.addEventListener('levelchange', update);
          battery.addEventListener('chargingchange', update);
        })
        .catch(() => undefined);
    }
  }

  set(mode: SaverMode): void {
    this.mode.set(mode);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Private mode: the choice lasts until the page is closed.
    }
  }
}
