/**
 * Gaps in a route that are drawn along the road. A tracker that loses
 * signal, or keeps repeating an old spot while it drives, leaves stretches
 * with no usable position: two real fixes far apart. The server routes the
 * road between them (GET /road-paths, free OpenStreetMap routing) and the
 * map draws that road, fainter than the recorded route, since it is the
 * likely road rather than one the tracker reported. Where no plausible road
 * is found the stretch stays a straight dashed connector.
 *
 * The rule for a gap is the Android app's `gapIndices` (core/Route.kt).
 */
import { Fix } from '../../core/models';
import { fixTime, haversineMetres, parseTime } from '../../core/format';

/** A silence this long, with the vehicle somewhere else afterwards, is missing fixes. */
export const GAP_SILENCE_S = 15 * 60;
export const GAP_MIN_METRES = 500;
export const IMPLAUSIBLE_KMH = 150;
/** Leaving a halt, a first fix on the move can come this far down the road. */
export const GAP_PARKED_MIN_METRES = 3000;

/** Indices i where fixes[i - 1] -> fixes[i] is a gap (same rule as Android's gapIndices). */
export function roadGapIndices(fixes: readonly Fix[]): number[] {
  const gaps: number[] = [];
  for (let i = 1; i < fixes.length; i++) {
    const metres = haversineMetres(fixes[i - 1], fixes[i]);
    if (metres < GAP_MIN_METRES) {
      continue;
    }
    const seconds = secondsBetween(fixes[i - 1], fixes[i]);
    const impliedKmh = seconds > 0 ? (metres / seconds) * 3.6 : Infinity;
    // A silence that starts parked is the halt itself, not missing fixes.
    const parked = (fixes[i - 1].speed_kmh ?? 0) === 0 && metres < GAP_PARKED_MIN_METRES;
    if (impliedKmh > IMPLAUSIBLE_KMH || (seconds > GAP_SILENCE_S && !parked)) {
      gaps.push(i);
    }
  }
  return gaps;
}

export function secondsBetween(a: Fix, b: Fix): number {
  const from = parseTime(fixTime(a));
  const to = parseTime(fixTime(b));
  return from === null || to === null ? 0 : (to - from) / 1000;
}

/** How the map finds a gap's road: by its two ends, exactly as drawn. */
export function gapKey(from: readonly [number, number], to: readonly [number, number]): string {
  return `${from[0]},${from[1]}>${to[0]},${to[1]}`;
}

/** The query for one gap: `from_lat,from_lng,to_lat,to_lng,seconds`. */
export function gapQuery(a: Fix, b: Fix): string {
  return `${a.latitude},${a.longitude},${b.latitude},${b.longitude},${Math.round(secondsBetween(a, b))}`;
}
