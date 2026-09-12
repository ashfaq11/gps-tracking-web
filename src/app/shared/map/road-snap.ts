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

/** Evenly downsample to at most `max` points, always keeping the first and
 * last -- losing the endpoints would clip the trail's start/end. */
function downsample<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max) {
    return [...points];
  }
  const step = (points.length - 1) / (max - 1);
  const out: T[] = [];
  for (let i = 0; i < max; i++) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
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

  const sampled = downsample(points, MAX_WAYPOINTS);
  const coords = sampled.map(([lat, lon]) => `${lon},${lat}`).join(';');
  const url = `${OSRM}/route/v1/driving/${coords}?overview=full&geometries=geojson`;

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
    const coordinates = body?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      return null;
    }
    // GeoJSON is [lon, lat]; this app is [lat, lon] everywhere else.
    return coordinates.map(([lon, lat]: [number, number]) => [lat, lon]);
  } catch {
    return null;
  }
}
