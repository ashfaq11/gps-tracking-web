import { byFixTime, fixTime, parseTime } from './format';
import { Fix } from './models';

import { STALE_MIN_KMH } from './live-position';

/** A position this long after the trail's last one starts the trail again. Same as gapIndices' silence. */
export const TRAIL_SILENCE_MS = 15 * 60_000;
/** The longest silence a moving vehicle's trail is kept across (lost signal while driving). */
export const TRAIL_KEEP_ACROSS_MS = 60 * 60_000;

function startsAgain(last: Fix, lastAt: number, at: number): boolean {
  const silence = at - lastAt;
  if (silence <= TRAIL_SILENCE_MS) {
    return false;
  }
  const driving = (last.speed_kmh ?? 0) >= STALE_MIN_KMH;
  return !driving || silence > TRAIL_KEEP_ACROSS_MS;
}

/**
 * The live map's trails: each vehicle's positions while the map is watched, oldest first.
 *
 * `fixes` are real positions only: the store's placed positions and the socket's isLivePosition fixes,
 * never a raw stale repeat -- a PT06 Lite resends its halt spot with a fresh time and live speed after
 * driving away, and that drew the trail back to the old halt.
 *
 * A fix already held is dropped (so is 0,0), a late one (a backlog after lost signal) is sorted in, and
 * each trail keeps its newest `max`. After more than TRAIL_SILENCE_MS without a position the trail starts
 * again, unless the vehicle was driving into the silence (lost signal: the line keeps going and the gap
 * draws dashed) and it lasted under TRAIL_KEEP_ACROSS_MS -- a parked vehicle's old spot, or hours in
 * the background, would otherwise draw a line from a previous halt.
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
    const line = !last ? [fix] : startsAgain(last, lastAt, at) ? [fix] : byFixTime([...have, fix]);
    next = { ...next, [fix.device_id]: line.slice(-max) };
  }
  return next;
}
