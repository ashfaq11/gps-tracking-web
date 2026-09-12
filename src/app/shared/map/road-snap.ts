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
/**
 * The public Match server rejects a request outright (`code: "TooBig"`)
 * past a small coordinate count -- confirmed by hand against this exact
 * server: 10 succeeds, 11 already fails. Not documented anywhere, and not
 * the "~100" a naive reading of OSRM's own docs would suggest; a private
 * OSRM instance would likely allow far more, but this app targets the free
 * public one. Long trails are therefore walked in overlapping batches of
 * this size rather than sent as one request.
 */
const MAX_PER_REQUEST = 10;
/** Hard cap on total waypoints handed to matching at all, applied by
 * downsampling before batching -- bounds a long trail (hundreds of fixes
 * over a multi-day window) to a sane number of sequential requests rather
 * than one per ~9 fixes, which would both be slow and risk the public
 * server rate-limiting or blocking this app the way the tile server
 * already has (see [[vercel-deployment-setup]]/map.ts's Streets fallback). */
const MAX_TOTAL_WAYPOINTS = 120;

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

async function matchBatch(
  points: readonly (readonly [number, number])[],
): Promise<[number, number][] | null> {
  const coords = points.map(([lat, lon]) => `${lon},${lat}`).join(';');
  const url = `${OSRM}/match/v1/driving/${coords}?overview=full&geometries=geojson`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    if (body?.code !== 'Ok') {
      return null;
    }
    // A match can split into more than one matching when the fixes don't
    // form one confident path (a gap too large to bridge) -- concatenating
    // every leg still draws something road-following for each one, rather
    // than discarding the whole batch over one weak segment.
    const matchings = body?.matchings;
    if (!Array.isArray(matchings) || matchings.length === 0) {
      return null;
    }
    const out: [number, number][] = [];
    for (const matching of matchings) {
      const coordinates = matching?.geometry?.coordinates;
      if (Array.isArray(coordinates)) {
        // GeoJSON is [lon, lat]; this app is [lat, lon] everywhere else.
        for (const [lon, lat] of coordinates) {
          out.push([lat, lon]);
        }
      }
    }
    return out.length >= 2 ? out : null;
  } catch {
    return null;
  }
}

/**
 * `points` as [lat, lon] pairs, oldest first. Returns a denser [lat, lon]
 * route along real roads, or null if none of it could be matched.
 */
export async function snapToRoad(
  points: readonly (readonly [number, number])[],
): Promise<[number, number][] | null> {
  if (points.length < 2) {
    return null;
  }

  const capped = downsample(points, MAX_TOTAL_WAYPOINTS);

  // Overlapping by one point at each batch boundary keeps the road
  // geometry continuous there instead of a small gap or jump between two
  // independently-matched batches.
  const starts: number[] = [];
  for (let start = 0; start < capped.length - 1; start += MAX_PER_REQUEST - 1) {
    starts.push(start);
  }
  // A trailing batch left with only a couple of points (whenever the total
  // doesn't divide evenly by the stride) gives OSRM too little signal to
  // confidently match -- it fails with "NoMatch" far more often than a
  // full-size batch would, which is exactly what left 868120303372074's
  // trail with an unsnapped straight stretch at its very end. Folding it
  // into a full-size final batch (more overlap with the previous one, which
  // is harmless -- concatenated geometries just repeat a few points) gives
  // it the same context a normal batch gets instead.
  const MIN_BATCH = Math.ceil(MAX_PER_REQUEST / 2);
  if (starts.length > 1 && capped.length - starts[starts.length - 1] < MIN_BATCH) {
    starts[starts.length - 1] = Math.max(0, capped.length - MAX_PER_REQUEST);
  }

  const out: [number, number][] = [];
  let anySucceeded = false;

  for (const start of starts) {
    const batch = capped.slice(start, start + MAX_PER_REQUEST);
    if (batch.length < 2) {
      continue;
    }
    const snapped = await matchBatch(batch);
    if (snapped) {
      out.push(...snapped);
      anySucceeded = true;
    } else {
      // This stretch couldn't be matched -- fall back to its own straight
      // line rather than dropping it (and the geometry after it) entirely.
      out.push(...batch.map(([lat, lon]): [number, number] => [lat, lon]));
    }
  }

  return anySucceeded ? out : null;
}
