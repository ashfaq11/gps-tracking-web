import { Injectable, computed, inject, signal } from '@angular/core';

import { TrackingStore } from '../../core/tracking-store';

/**
 * The vehicle the Reports page is filtered to, shared by every report on it (as the app's one vehicle picker).
 * Null = the whole fleet. A vehicle that is no longer in the list reads as the whole fleet again.
 */
@Injectable({ providedIn: 'root' })
export class ReportVehicle {
  private readonly store = inject(TrackingStore);
  readonly chosen = signal<string | null>(null);
  readonly picked = computed(() => {
    const id = this.chosen();
    return id && this.store.fleet().some((entry) => entry.device.device_id === id) ? id : null;
  });
}
