import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';
import { TrackingStore } from './tracking-store';
import { DEFAULT_VEHICLE_ICON, VehicleIcon } from '../shared/map/vehicle-icons';

/**
 * Which marker glyph each device draws -- a car, a bike, an auto, a truck.
 *
 * Backed by the API's device profile, same as DeviceNames: the choice is
 * server-side now, so it is identical on the live map for every account
 * that can see the device, not just the browser that picked it. A device
 * nobody has chosen for draws DEFAULT_VEHICLE_ICON.
 */
@Injectable({ providedIn: 'root' })
export class DeviceIcons {
  private readonly store = inject(TrackingStore);
  private readonly api = inject(ApiService);

  /** The chosen icon, or the default when the device has none. */
  iconFor = (deviceId: string): VehicleIcon =>
    this.store.devices().find((d) => d.device_id === deviceId)?.icon ?? DEFAULT_VEHICLE_ICON;

  /** True when the device has an explicit choice, rather than the default. */
  hasIcon(deviceId: string): boolean {
    return this.store.devices().some((d) => d.device_id === deviceId && !!d.icon);
  }

  set(deviceId: string, icon: VehicleIcon): void {
    // Shown immediately, for a picker that feels instant -- but this is a
    // guess, not the answer. What the dropdown ends up showing is settled
    // by the `next` below, from the API's own response body, not from what
    // was sent: the server is the one source of truth for what got stored.
    this.store.applyDeviceProfile(deviceId, { icon });
    this.api.updateDeviceProfile(deviceId, { icon }).subscribe({
      next: (profile) => {
        this.store.applyDeviceProfile(deviceId, { icon: profile.icon });
        this.store.confirmDeviceProfile(deviceId);
      },
      // The write never landed -- let the next refresh fall back to
      // whatever the server actually has, rather than keep showing the guess.
      error: () => this.store.confirmDeviceProfile(deviceId),
    });
  }

  clear(deviceId: string): void {
    this.set(deviceId, DEFAULT_VEHICLE_ICON);
  }
}
