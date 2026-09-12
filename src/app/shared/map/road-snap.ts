/**
 * Snap a sequence of raw GPS fixes onto the actual road network, via
 * OSRM's public Map Matching API -- the same free, no-key server
 * scripts/seed-demo-data.mjs already uses for routing.
 *
 * Without this, a trail is just its fixes connected by straight lines: on
 * anything but a dead-straight road, the line cuts across curves, corners
 * and bends instead of following the carriageway -- obviously wrong the
 * moment anyone looks closely, the same reasoning that made the seeder walk
 * real OSRM routes rather than drift in straight lines between waypoints.
 *
 * Best-effort like the seeder's own OSRM use: any failure (offline, the
 * public server rate-limiting or blocking, too few points to match) returns
 * null so the caller can fall back to the raw straight-line points rather
 * than showing nothing.
 */

const OSRM = 'https://router.project-osrm.org';
/** The public Match API accepts up to ~100 coordinates comfortably; beyond
 * that, downsample rather than risk a request it rejects outright. */
const MAX_WAYPOINTS = 100;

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
 * route along real roads, or null if it couldn't be matched.
 */
export async function snapToRoad(
  points: readonly (readonly [number, number])[],
): Promise<[number, number][] | null> {
  // Nothing to snap a single point to, and OSRM's Match API itself
  // requires at least two.
  if (points.length < 2) {
    return null;
  }

  const sampled = downsample(points, MAX_WAYPOINTS);
  const coords = sampled.map(([lat, lon]) => `${lon},${lat}`).join(';');
  const url = `${OSRM}/match/v1/driving/${coords}?overview=full&geometries=geojson`;

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    const geometry = body?.matchings?.[0]?.geometry?.coordinates;
    if (!Array.isArray(geometry) || geometry.length < 2) {
      return null;
    }
    // GeoJSON is [lon, lat]; this app is [lat, lon] everywhere else.
    return geometry.map(([lon, lat]: [number, number]) => [lat, lon]);
  } catch {
    return null;
  }
}
