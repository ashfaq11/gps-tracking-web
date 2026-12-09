import { byFixTime, fixTime, parseTime } from './format';
import { Fix } from './models';

/** A position this long after the trail's last one starts the trail again. Same as gapIndices' silence. */
export const TRAIL_SILENCE_MS = 15 * 60_000;

/**
 * The live map's trails: each vehicle's positions while the map is watched, oldest first.
 *
 * `fixes` must be the positions the map shows (TrackingStore, already placed by live-position.ts),
 * never the socket's raw fixes: a PT06 Lite resends its halt spot with a fresh time and live speed
 * after driving away, and a raw repeat drew the trail back to that old halt.
 *
 * A fix already held is dropped (so is 0,0), a late one is sorted in, and each trail keeps its newest
 * `max`. A position after more than TRAIL_SILENCE_MS without one starts the trail again: what happened
 * in the silence (a tab left in the background, last session's saved position) is History's, and
 * joining it drew a line from the previous halt to where the vehicle is now.
 * Returns the same object when nothing was new. Twin of android-native core/LiveTrail.kt.
 */
export function withLiveTrail(
  trails: Record<string, Fix[]>,
  fixes: readonly Fix[],
  max: number,
): Record<string, Fix[]> {
  let next = trails;
  for (const fix of fixes) {
    if (fix.latitude === 0 && fix.longitude === 0) {
      continue;
    }
    const have = next[fix.device_id] ?? [];
    if (have.some((f) => f.id === fix.id)) {
      continue;
    }
    const last = have[have.length - 1];
    const at = parseTime(fixTime(fix)) ?? 0;
    const lastAt = last ? (parseTime(fixTime(last)) ?? 0) : 0;
    const line = !last ? [fix] : at - lastAt > TRAIL_SILENCE_MS ? [fix] : byFixTime([...have, fix]);
    next = { ...next, [fix.device_id]: line.slice(-max) };
  }
  return next;
}
