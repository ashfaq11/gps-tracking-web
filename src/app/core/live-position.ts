import { hasGpsLock, parseTime } from './format';
import { Fix } from './models';

/**
 * Where a live fix puts a vehicle. A fix that is not a real position now keeps the
 * position already shown (its time, speed and ignition still count):
 * - no GPS lock (or 0,0): the tracker's old position, not where it is;
 * - a stale repeat: the PT06 Lite resends its halt spot with a fresh time and live
 *   speed after it drives away -- the same coordinates as a fix from the last 30
 *   minutes, while moving or with the same fix time (the API's NOT_STALE_REPEAT_SQL).
 * Without this, Open in Maps, Directions and Share pointed at the old halt.
 * Twin of android-native FleetRepository.placed().
 */
export const STALE_LOOKBACK_MS = 30 * 60_000;
export const STALE_MIN_KMH = 5;

export interface SeenPosition {
  latitude: number;
  longitude: number;
  at: number;
  fixedAt: string | null;
}

function hasLock(fix: Fix): boolean {
  return hasGpsLock(fix) && !(fix.latitude === 0 && fix.longitude === 0);
}

export function isStaleRepeat(fix: Fix, seen: readonly SeenPosition[]): boolean {
  const at = parseTime(fix.received_at) ?? 0;
  return seen.some(
    (p) =>
      p.latitude === fix.latitude &&
      p.longitude === fix.longitude &&
      p.at <= at &&
      p.at >= at - STALE_LOOKBACK_MS &&
      ((fix.speed_kmh ?? 0) >= STALE_MIN_KMH || p.fixedAt === fix.fixed_at),
  );
}

/** A real new position: a GPS lock, not 0,0, not a stale repeat of a recent spot. A late (buffered) fix counts. */
export function isLivePosition(fix: Fix, seen: readonly SeenPosition[]): boolean {
  return hasLock(fix) && !isStaleRepeat(fix, seen);
}

/** `fix` as it should stand on the map, given the position shown now and the vehicle's recent positions. */
export function placeLiveFix(current: Fix | undefined, fix: Fix, seen: readonly SeenPosition[]): Fix {
  if (!current || (hasLock(fix) && !isStaleRepeat(fix, seen))) {
    return fix;
  }
  return { ...fix, latitude: current.latitude, longitude: current.longitude, course_deg: current.course_deg };
}

/** `seen` with `fix` added (a real position only), anything older than the look-back dropped. */
export function rememberPosition(seen: readonly SeenPosition[], fix: Fix): SeenPosition[] {
  const at = parseTime(fix.received_at) ?? 0;
  const kept = seen.filter((p) => p.at >= at - STALE_LOOKBACK_MS);
  if (hasLock(fix)) {
    kept.push({ latitude: fix.latitude, longitude: fix.longitude, at, fixedAt: fix.fixed_at });
  }
  return kept;
}

