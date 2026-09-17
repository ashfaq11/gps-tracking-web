/**
 * Where to put the direction arrows along a drawn trail.
 *
 * Pure geometry, kept out of map.ts so it can be tested without a Leaflet
 * instance -- the same reasoning as device-markers.ts.
 */

/** Metres between two [lat, lng] points.
 *
 * core/format.ts has the same haversine over `Fix` objects; trails work in
 * bare tuples (a snapped route's points are road geometry, not fixes, and
 * have no id/timestamp to make a Fix out of), so this takes tuples. */
export function metresBetween(
  a: readonly [number, number],
  b: readonly [number, number],
): number {
  const R = 6371000;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** One arrow: where it sits, and the leg whose heading it points along. */
export interface TrailArrow {
  at: readonly [number, number];
  from: readonly [number, number];
}

/**
 * Space `arrowCount` arrows along `routes` by distance travelled.
 *
 * Striding the fix index instead put arrows wherever the *fixes* were dense
 * rather than wherever the *trail* was long: a vehicle parked overnight
 * emits heartbeats from one spot, so a day of 60 parked pings plus a 20-fix
 * drive spent two of its three arrows stacked on the parking space --
 * pointing nowhere, on top of each other -- and gave the drive one.
 *
 * Each segment is walked on its own, so the running distance never carries
 * across a gap and plants an arrow on the dashed connector between two
 * segments: that edge is a journey nobody observed, and an arrow would claim
 * a direction along it. A zero-length leg (a parked cluster's heartbeats)
 * contributes no distance and so never earns an arrow.
 */
export function trailArrows(
  routes: readonly (readonly (readonly [number, number])[])[],
  arrowCount: number,
): TrailArrow[] {
  const totalMetres = routes.reduce(
    (sum, segment) =>
      sum +
      segment.reduce(
        (legs, point, index) =>
          index === 0 ? legs : legs + metresBetween(segment[index - 1], point),
        0,
      ),
    0,
  );
  const interval = totalMetres / (arrowCount + 1);
  if (interval <= 0) {
    return [];
  }

  const arrows: TrailArrow[] = [];
  let untilNext = interval;
  for (const segment of routes) {
    for (let i = 1; i < segment.length; i++) {
      const from = segment[i - 1];
      const to = segment[i];
      const legMetres = metresBetween(from, to);
      if (legMetres === 0) {
        continue;
      }
      untilNext -= legMetres;
      if (untilNext > 0) {
        continue;
      }
      untilNext = interval;
      arrows.push({ at: to, from });
    }
  }
  return arrows;
}
