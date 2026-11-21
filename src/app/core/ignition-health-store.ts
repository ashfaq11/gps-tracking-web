import { Injectable, inject, signal } from '@angular/core';

import { ApiService } from './api.service';
import { IgnitionHealthStatus } from './models';

/**
 * Which vehicles' ignition wire looks wrong (never reported / always off though it drives / on for days),
 * loaded once and shared by the vehicle list's and the vehicle screen's chips. Healthy vehicles are not in
 * the list. An older backend (404) or any failure leaves it empty: no chips, nothing broken.
 */
@Injectable({ providedIn: 'root' })
export class IgnitionHealthStore {
  private readonly api = inject(ApiService);
  private requested = false;

  readonly problems = signal<ReadonlyMap<string, IgnitionHealthStatus>>(new Map());

  /** The verdict for a vehicle when it is not ok, else null. */
  problemFor(deviceId: string): IgnitionHealthStatus | null {
    return this.problems().get(deviceId) ?? null;
  }

  /**
   * Loads the list the first time it is asked for. Called from components that render it, so the request
   * starts a microtask later: an answer that arrives at once must not write the signal mid-render (NG0600).
   */
  ensureLoaded(): void {
    if (this.requested) return;
    this.requested = true;
    queueMicrotask(() => {
      this.api.ignitionHealthList().subscribe({
        next: (rows) => this.problems.set(new Map(rows.map((r) => [r.device_id, r.status]))),
        error: () => this.problems.set(new Map()),
      });
    });
  }
}
