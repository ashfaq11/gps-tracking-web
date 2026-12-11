import { hasGpsLock, haversineMetres, parseTime } from './format';
import { Fix } from './models';

/**
 * Where a live fix puts a vehicle. A fix that is not a real position now keeps the
 * position already shown (its time, speed and ignition still count):
 * - no GPS lock (or 0,0): the tracker's old position, not where it is;
 * - a stale repeat: the PT06 Lite resends its halt spot with a fresh time and live
 *   speed after it drives away -- the same coordinates as a fix from the last 30
 *   minutes, while moving or with the same fix time (the API's NOT_STALE_REPEAT_SQL);
 * - a repeat of a spot it has since left: parked at a new halt, the tracker can still
 *   send an earlier spot (the previous halt) at 0 km/h with a fresh time. A real fix
 *   never lands on the exact coordinates of a place the vehicle drove away from, so the
 *   coordinates of a fix from the last 30 minutes with a real position over
 *   LEFT_SPOT_M away seen after it are not where it is -- nor that spot again while
 *   those repeats keep coming.
 * Without this, Open in Maps, Directions and Share pointed at the old halt.
 * Twin of android-native FleetRepository.placed().
 */
export const STALE_LOOKBACK_MS = 30 * 60_000;
export const STALE_MIN_KMH = 5;
/** Farther than this from a spot, a real position means the vehicle left it (parked drift is far less). */
export const LEFT_SPOT_M = 100;

export interface SeenPosition {
  latitude: number;
  longitude: number;
  at: number;
  fixedAt: string | null;
  /** It was itself a stale repeat. */
  stale?: boolean;
}

function hasLock(fix: Fix): boolean {
  return hasGpsLock(fix) && !(fix.latitude === 0 && fix.longitude === 0);
}

export function isStaleRepeat(fix: Fix, seen: readonly SeenPosition[]): boolean {
  const at = parseTime(fix.received_at) ?? 0;
  const recent = seen.filter((p) => p.at <= at && p.at >= at - STALE_LOOKBACK_MS);
  return recent.some(
    (p) =>
      p.latitude === fix.latitude &&
      p.longitude === fix.longitude &&
      ((fix.speed_kmh ?? 0) >= STALE_MIN_KMH || p.fixedAt === fix.fixed_at || !!p.stale || leftSince(p, recent)),
  );
}

/** A real position far from `p`, seen after it: the vehicle drove away from that spot. */
function leftSince(p: SeenPosition, recent: readonly SeenPosition[]): boolean {
  return recent.some((q) => !q.stale && q.at > p.at && haversineMetres(q, p) > LEFT_SPOT_M);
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
  // The position stays the shown one, so its lock does too: one report without a lock
  // must not mark a good position as "No GPS lock - may be old".
  return {
    ...fix,
    latitude: current.latitude,
    longitude: current.longitude,
    course_deg: current.course_deg,
    gps_fixed: current.gps_fixed,
    satellites: current.satellites,
  };
}

/**
 * Where the server's latest puts a vehicle already shown at `current`. The server's
 * answer stands, except a stale repeat by what this browser saw (a repeat of a spot the
 * vehicle has left): the server only looks back 15 minutes, so during a long halt the
 * previous halt's repeats can win there. Twin of android-native placeServerFix.
 */
export function placeServerFix(current: Fix | undefined, fix: Fix, seen: readonly SeenPosition[]): Fix {
  if (!current || !hasLock(current) || !hasLock(fix)) {
    return fix;
  }
  // The same reading may already have come over the socket: it is not a repeat of itself.
  const at = parseTime(fix.received_at) ?? 0;
  const others = seen.filter(
    (p) => !(p.at === at && p.fixedAt === fix.fixed_at && p.latitude === fix.latitude && p.longitude === fix.longitude),
  );
  return isStaleRepeat(fix, others)
    ? { ...fix, latitude: current.latitude, longitude: current.longitude, course_deg: current.course_deg }
    : fix;
}

/** `seen` with `fix` added (a real position only, marked when a stale repeat), anything older than the look-back dropped. */
export function rememberPosition(seen: readonly SeenPosition[], fix: Fix): SeenPosition[] {
  const at = parseTime(fix.received_at) ?? 0;
  const kept = seen.filter((p) => p.at >= at - STALE_LOOKBACK_MS);
  if (hasLock(fix)) {
    kept.push({ latitude: fix.latitude, longitude: fix.longitude, at, fixedAt: fix.fixed_at, stale: isStaleRepeat(fix, kept) });
  }
  return kept;
}
