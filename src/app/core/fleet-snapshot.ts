import { Device, Fix } from './models';

/**
 * The last fleet the dashboard loaded, kept on the device so the next start
 * shows every vehicle at its last known position straight away instead of
 * an empty map, until the first live refresh replaces it a moment later.
 *
 * Per account (a shared browser must not show one user another's fleet),
 * bounded in size, ignored once older than MAX_AGE_MS, and removed on
 * sign-out -- see AuthService.signOut. Every read and write tolerates
 * storage being unavailable (private browsing, a full quota).
 */

const PREFIX = 'gps.fleetSnapshot.';
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** Roughly 1 MB of JSON; a fleet bigger than that just loads live. */
const MAX_CHARS = 1_000_000;

export interface FleetSnapshot {
  savedAt: number;
  devices: Device[];
  latest: Record<string, Fix>;
}

export function saveFleetSnapshot(userId: number, snapshot: FleetSnapshot): void {
  try {
    const json = JSON.stringify(snapshot);
    if (json.length <= MAX_CHARS) {
      localStorage.setItem(PREFIX + userId, json);
    } else {
      localStorage.removeItem(PREFIX + userId);
    }
  } catch {
    /* storage unavailable or full: the next start just loads live */
  }
}

export function loadFleetSnapshot(userId: number, now = Date.now()): FleetSnapshot | null {
  try {
    const raw = localStorage.getItem(PREFIX + userId);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<FleetSnapshot>;
    if (
      typeof parsed.savedAt !== 'number' ||
      now - parsed.savedAt > MAX_AGE_MS ||
      !Array.isArray(parsed.devices) ||
      typeof parsed.latest !== 'object' ||
      parsed.latest === null
    ) {
      return null;
    }
    return parsed as FleetSnapshot;
  } catch {
    return null;
  }
}

export function clearFleetSnapshots(): void {
  try {
    // Backwards, so removing an item does not shift the ones still to visit.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    /* nothing stored, or nothing reachable to clear */
  }
}
