import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from './api.service';

/**
 * Which vehicles are in anti-theft mode (armed: it alerts when the vehicle moves with its
 * ignition off). Loaded once per page load and shared by the vehicle list's chip and the
 * vehicle screen's switch. An older backend answers 404 -- `available` then stays false and
 * both hide themselves.
 */
@Injectable({ providedIn: 'root' })
export class AntiTheftStore {
  private readonly api = inject(ApiService);
  private loaded = false;

  readonly armed = signal<ReadonlySet<string>>(new Set());
  readonly available = signal(false);

  isArmed(deviceId: string): boolean {
    return this.armed().has(deviceId);
  }

  /** Fetches the list the first time it is asked for; later calls are free. */
  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.api.antiTheftIds().subscribe({
      next: (r) => {
        this.armed.set(new Set(r.device_ids));
        this.available.set(true);
      },
      error: () => {
        this.available.set(false);
        this.loaded = false;
      },
    });
  }

  set(deviceId: string, enabled: boolean, done: (ok: boolean) => void): void {
    this.api.setAntiTheft(deviceId, enabled).subscribe({
      next: () => {
        this.armed.update((s) => {
          const next = new Set(s);
          if (enabled) next.add(deviceId);
          else next.delete(deviceId);
          return next;
        });
        done(true);
      },
      error: () => done(false),
    });
  }
}
