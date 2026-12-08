import { Injectable, inject } from '@angular/core';

import { ApiService } from './api.service';
import { TrackingStore } from './tracking-store';

/**
 * Human names for devices -- a nickname, a vehicle registration, or the
 * driver assigned to it. An IMEI is a serial number; nobody discussing the
 * fleet says "868120303372111".
 *
 * Backed by the API's device profile (see api/schemas.py's
 * DeviceProfileUpdate), not this browser's localStorage: a name one account
 * sets now shows the same way to every other account that can see the
 * device, on every screen and every browser, which is the whole point of a
 * shared fleet dashboard. `TrackingStore` already holds the fetched device
 * list, so this class is a thin, synchronous-looking read/write layer over
 * it -- `set()` applies the change to the store immediately (so the caller
 * sees it right away) and fires the API write in the background; a failed
 * write self-heals on the next poll, which always wins.
 */
@Injectable({ providedIn: 'root' })
export class DeviceNames {
  private readonly store = inject(TrackingStore);
  private readonly api = inject(ApiService);

  /** The name if one is set, otherwise null -- callers decide the fallback. */
  nameFor(deviceId: string): string | null {
    return this.deviceRow(deviceId)?.name ?? null;
  }

  /** What to show on screen: the name, or the id when unnamed. */
  labelFor(deviceId: string): string {
    return this.nameFor(deviceId) || deviceId;
  }

  /** True when the device has a name, so the id can be shown as secondary. */
  hasName(deviceId: string): boolean {
    return Boolean(this.nameFor(deviceId));
  }

  /** An empty or blank name clears it rather than storing whitespace. */
  set(deviceId: string, name: string): void {
    const trimmed = name.trim().slice(0, 64);
    // Shown immediately, for an editor that feels instant -- but this is a
    // guess, not the answer. What the label ends up showing is settled by
    // the `next` below, from the API's own response body, not from what
    // was sent: the server is the one source of truth for what got stored.
    this.store.applyDeviceProfile(deviceId, { name: trimmed || null });
    this.api.updateDeviceProfile(deviceId, { name: trimmed }).subscribe({
      next: (profile) => {
        this.store.applyDeviceProfile(deviceId, { name: profile.name });
        this.store.confirmDeviceProfile(deviceId);
      },
      // The write never landed -- let the next refresh fall back to
      // whatever the server actually has, rather than keep showing the guess.
      error: () => this.store.confirmDeviceProfile(deviceId),
    });
  }

  clear(deviceId: string): void {
    this.set(deviceId, '');
  }

  /**
   * Does this device match a search term, by name, id or owner? Spaces,
   * dashes and dots are ignored, so "ka36ab1234" finds "KA 36 AB-1234".
   */
  matches(deviceId: string, needle: string): boolean {
    const term = squash(needle);
    if (!term) {
      return true;
    }
    const row = this.deviceRow(deviceId);
    return [deviceId, row?.name, row?.owner_username].some((text) => !!text && squash(text).includes(term));
  }

  private deviceRow(deviceId: string) {
    return this.store.devices().find((device) => device.device_id === deviceId);
  }
}

/** Lower case, without the spaces and separators people type differently. */
function squash(text: string): string {
  return text.toLowerCase().replace(/[\s\-._/]+/g, '');
}
