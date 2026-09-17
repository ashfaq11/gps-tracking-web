import { Injectable } from '@angular/core';

/**
 * Connect a sequence of raw GPS fixes with the real driving route between
 * them, via OSRM's public Route API -- the same free, no-key server
 * scripts/seed-demo-data.mjs already uses for routing.
 *
 * Without this, a trail is just its fixes connected by straight lines: on
 * anything but a dead-straight road, the line cuts across curves, corners
 * and bends instead of following the carriageway -- obviously wrong the
 * moment anyone looks closely.
 *
 * This is Route, not Match. Match (OSRM's other routing service, tried
 * first) assumes the input is one continuous, temporally-close GPS trace --
 * exactly wrong for a downsampled multi-day history, where the seeded data
 * itself drives back and forth along its corridor repeatedly (see
 * scripts/seed-demo-data.mjs's positionAt: "at the far end the vehicle
 * turns around and drives back"), so two downsampled points next to each
 * other can be from opposite ends of the route. Match rejected most such
 * pairs outright ("NoMatch"), and the straight-line fallback for a failed
 * pair drew a line clear across the state. Route has no such assumption:
 * given any two points it finds the real drivable path between them,
 * however far apart, the same way it finds one between any two waypoints
 * for the seeder itself.
 *
 * Best-effort like the seeder's own OSRM use: any failure (offline, the
 * public server rate-limiting or blocking, too few points) returns null so
 * the caller can fall back to the raw straight-line points rather than
 * showing nothing.
 */

const OSRM = 'https://router.project-osrm.org';
/** Confirmed by hand against the live server: 120 waypoints in one Route
 * request succeeds (a few seconds slower, still well inside the timeout
 * below) -- unlike Match, Route has no small per-request waypoint cap, so
 * this exists only to keep one request from ranging over an unreasonable
 * number of points and getting slow, not to dodge a hard rejection. */
const MAX_WAYPOINTS = 120;

/** Flat-earth metres, accurate enough at the scale of one turn or one
 * simplification pass (a few km at most) -- RDP only ever compares these
 * distances against each other, so the small error the projection carries
 * at longer range never has to be exact, only consistent. */
function projectMetres(point: readonly [number, number], refLat: number): [number, number] {
  const [lat, lon] = point;
  const x = lon * 111_320 * Math.cos((refLat * Math.PI) / 180);
  const y = lat * 110_540;
  return [x, y];
}

function perpendicularDistanceMetres(
  point: readonly [number, number],
  lineStart: readonly [number, number],
  lineEnd: readonly [number, number],
): number {
  const [px, py] = projectMetres(point, point[0]);
  const [ax, ay] = projectMetres(lineStart, point[0]);
  const [bx, by] = projectMetres(lineEnd, point[0]);
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  // Distance from the point to the infinite line through start/end, via the
  // area of the triangle they form -- the standard RDP formula.
  const numerator = Math.abs(dy * px - dx * py + bx * ay - by * ax);
  return numerator / Math.hypot(dx, dy);
}

/**
 * Ramer-Douglas-Peucker: drop points that sit within `epsilonMetres` of the
 * straight line between their neighbours, keep everything that marks an
 * actual turn. Always keeps the first and last point.
 */
function rdpSimplify(
  points: readonly (readonly [number, number])[],
  epsilonMetres: number,
): (readonly [number, number])[] {
  if (points.length < 3) {
    return [...points];
  }
  let maxDistance = 0;
  let maxIndex = 0;
  const first = points[0];
  const last = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const distance = perpendicularDistanceMetres(points[i], first, last);
    if (distance > maxDistance) {
      maxDistance = distance;
      maxIndex = i;
    }
  }
  if (maxDistance <= epsilonMetres) {
    return [first, last];
  }
  const left = rdpSimplify(points.slice(0, maxIndex + 1), epsilonMetres);
  const right = rdpSimplify(points.slice(maxIndex), epsilonMetres);
  return [...left.slice(0, -1), ...right];
}

/**
 * Reduce to at most `max` points for one Route request, preferring to drop
 * the points a turn-preserving simplification finds redundant rather than
 * every Nth point regardless of shape.
 *
 * The previous approach -- an even stride through the list -- is blind to
 * the road: on a long trail (the common case; a day's history at a normal
 * reporting interval is already past MAX_WAYPOINTS) it can stride straight
 * past a real turn and keep two points that are actually several turns
 * apart. Asked to connect those, OSRM does not fail -- it finds *a* real,
 * driveable route between them, which on a network with more than one way
 * to get from A to B is not guaranteed to be the road this vehicle actually
 * used. That is what "the route took an alternate road" was: not a bug in
 * which route came back, but too few waypoints constraining which route
 * *could* come back.
 *
 * RDP keeps every point that marks a turn and drops only what a straight
 * line already explains within `epsilonMetres`, so consecutive kept points
 * are always close to collinear with the real path between them -- OSRM has
 * little room left to choose a materially different road. Epsilon starts
 * tight and relaxes only as far as needed to fit the budget, so a trail
 * that fits in `max` points without losing a single turn keeps all of them.
 */
export function simplify(
  points: readonly (readonly [number, number])[],
  max: number,
): (readonly [number, number])[] {
  if (points.length <= max) {
    return [...points];
  }
  let epsilon = 8;
  let simplified = rdpSimplify(points, epsilon);
  // Doubling converges in a handful of steps even for a trail orders of
  // magnitude over budget, and each step is one pass over the points.
  for (let i = 0; simplified.length > max && i < 20; i++) {
    epsilon *= 2;
    simplified = rdpSimplify(points, epsilon);
  }
  // Degenerate case (e.g. a trail that is one long, uniformly gentle curve,
  // never within epsilon of dead straight): fall back to an even stride
  // over the RDP result so a request is still sent rather than none at all.
  if (simplified.length > max) {
    const step = (simplified.length - 1) / (max - 1);
    const out: (readonly [number, number])[] = [];
    for (let i = 0; i < max; i++) {
      out.push(simplified[Math.round(i * step)]);
    }
    return out;
  }
  return simplified;
}

/**
 * How far past the straight line a snapped leg may go before it is treated
 * as invented rather than driven.
 *
 * Measured against this device's own history around Domlur and Whitefield,
 * where the trail drew a rectangular lap and a triangular spur through
 * streets the replay never visits. Every genuine leg came back at most 1.6x
 * its straight line, so the bar sits at 2x: an earlier 4x let a whole band
 * of real artifacts through at 2.1x-4.0x (163 m of ground, 647 m of
 * routing), which is exactly the Whitefield spur.
 *
 * This is now a backstop rather than the main defence -- see
 * worthSnapping, which keeps dense trails away from the router entirely.
 *
 * The cause is a divided carriageway. A fix on one side snaps to one
 * direction of travel and the next fix to the other, so the only *legal*
 * driving route between them runs to the next U-turn and back -- OSRM is
 * answering the question correctly; the question is wrong. A vehicle that
 * moved 71 m in ten seconds did not drive 2.4 km, so the straight line is
 * the honest shape for that leg.
 *
 * The absolute floor keeps short legs out of it: a 5 m GPS wobble outside a
 * building can legitimately route 40 m around it, which is a large ratio and
 * a perfectly real path.
 */
const MAX_LEG_DETOUR_RATIO = 2;
const MIN_LEG_DETOUR_METRES = 200;

/**
 * Below this spacing, consecutive fixes are already on the road and the
 * straight line between them is the road -- there is no corner left between
 * them for a router to recover.
 *
 * Measured on device 866104051234004: reporting every 10 s at city speeds
 * puts fixes a median 115 m apart (90th percentile 165 m). Snapping that
 * trail did not improve it, it wrecked it -- 57% of legs came back as
 * invented geometry, because on a divided carriageway OSRM's one-way
 * routing sends a westbound van out to a median break and back. One
 * measured leg: 152 m of ground, 3,897 m of routing, as two U-turns of
 * 2,020 m and 1,226 m along Varthur Road, with both fixes snapping to that
 * road with 0 m error.
 *
 * Snapping earns its place on a sparse trail -- a fix every few minutes,
 * where the straight line really does cut across bends. So it is gated on
 * the data being that sparse, rather than run always and then policed.
 */
const MIN_SNAP_SPACING_METRES = 250;

/**
 * Whether these fixes are sparse enough that connecting them with straight
 * lines would visibly cut corners.
 *
 * Uses the median gap, not the mean: one long pause in an otherwise dense
 * trail should not drag the whole trail into being snapped.
 */
export function worthSnapping(points: readonly (readonly [number, number])[]): boolean {
  if (points.length < 2) {
    return false;
  }
  const gaps: number[] = [];
  for (let i = 1; i < points.length; i++) {
    gaps.push(metresBetween(points[i - 1], points[i]));
  }
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];
  return median >= MIN_SNAP_SPACING_METRES;
}

/** Metres between two [lat, lon] points. */
function metresBetween(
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

/**
 * Whether a snapped leg claims a journey far longer than the distance
 * actually covered between the two fixes it connects.
 */
export function implausibleLeg(
  from: readonly [number, number],
  to: readonly [number, number],
  roadMetres: number,
): boolean {
  const straight = metresBetween(from, to);
  if (roadMetres <= MIN_LEG_DETOUR_METRES) {
    return false;
  }
  if (straight < 1) {
    // Two fixes at the same spot: any road distance at all is invented.
    return true;
  }
  return roadMetres / straight > MAX_LEG_DETOUR_RATIO;
}

/**
 * Stitch per-leg geometry into one route, replacing any leg that reads as
 * invented with the straight line between its own two fixes.
 */
function assembleRoute(
  waypoints: readonly (readonly [number, number])[],
  legs: readonly { distance?: number; steps?: { geometry?: { coordinates?: [number, number][] } }[] }[],
): [number, number][] | null {
  const route: [number, number][] = [];
  const push = (point: [number, number]) => {
    const last = route[route.length - 1];
    // OSRM repeats the shared point between consecutive steps and legs.
    if (!last || last[0] !== point[0] || last[1] !== point[1]) {
      route.push(point);
    }
  };

  legs.forEach((leg, index) => {
    const from = waypoints[index];
    const to = waypoints[index + 1];
    // GeoJSON is [lon, lat]; this app is [lat, lon] everywhere else.
    const geometry = (leg.steps ?? [])
      .flatMap((step) => step.geometry?.coordinates ?? [])
      .map(([lon, lat]) => [lat, lon] as [number, number]);

    if (!geometry.length || implausibleLeg(from, to, leg.distance ?? 0)) {
      push([from[0], from[1]]);
      push([to[0], to[1]]);
      return;
    }
    for (const point of geometry) {
      push(point);
    }
  });

  return route.length >= 2 ? route : null;
}

/**
 * `points` as [lat, lon] pairs, oldest first. Returns a denser [lat, lon]
 * route along real roads connecting every one of them in order, or null if
 * it couldn't be routed at all.
 */
export async function snapToRoad(
  points: readonly (readonly [number, number])[],
): Promise<[number, number][] | null> {
  if (points.length < 2) {
    return null;
  }
  if (!worthSnapping(points)) {
    return null;
  }

  const sampled = simplify(points, MAX_WAYPOINTS);
  const coords = sampled.map(([lat, lon]) => `${lon},${lat}`).join(';');
  // Per-leg geometry, not one flat overview: a leg whose snapped route is
  // wildly longer than the straight line between its own two fixes is
  // dropped on its own (see implausibleLeg), and the rest of the route is
  // kept. `overview=full` gives no way to tell which stretch of geometry
  // belonged to which pair of fixes.
  const url =
    `${OSRM}/route/v1/driving/${coords}` +
    `?overview=false&geometries=geojson&steps=true`;

  try {
    // A full-length route over many waypoints genuinely takes several
    // seconds on the public server (confirmed: ~7-14s at 100-120 points) --
    // a much longer budget than a single short request would need.
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    if (body?.code !== 'Ok') {
      return null;
    }
    const legs = body?.routes?.[0]?.legs;
    if (!Array.isArray(legs) || legs.length !== sampled.length - 1) {
      return null;
    }
    return assembleRoute(sampled, legs);
  } catch {
    return null;
  }
}

/**
 * Thin DI wrapper around {@link snapToRoad}, so a caller can inject and
 * replace it with a TestBed provider. Angular's Vitest builder does not
 * support `vi.mock` on relative imports (it throws at collection time,
 * failing the whole spec file, tests included) -- a plain exported function
 * has no other seam a test can swap out.
 */
@Injectable({ providedIn: 'root' })
export class RoadSnap {
  snap(points: readonly (readonly [number, number])[]): Promise<[number, number][] | null> {
    return snapToRoad(points);
  }
}
