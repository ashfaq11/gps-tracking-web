/**
 * Speed-coloured history tracks: the route drawn green, amber, orange or red
 * by how fast the vehicle was going, so speeding stands out at a glance.
 *
 * Bands, km/h: green under 40, amber 40-60, orange 60-80, red above 80. When
 * the vehicle's own overspeed limit is known, red starts above that limit
 * instead (and the lower bands stop there).
 *
 * Consecutive edges in the same band are one run (one line), not one line
 * per fix, and each run is thinned with Douglas-Peucker first: a 500 km day
 * can carry tens of thousands of fixes, most of them on a straight road.
 */

export type SpeedBand = 0 | 1 | 2 | 3;

/** green, amber, orange, red -- the same order as SpeedBand. */
export const SPEED_BAND_COLORS: readonly string[] = ['#16a34a', '#eab308', '#f97316', '#dc2626'];

export const SPEED_BAND_LIMITS: readonly number[] = [40, 60, 80];

/** Douglas-Peucker tolerance, metres: well under a lane's width. */
export const SIMPLIFY_TOLERANCE_M = 4;

export function speedBand(kmh: number, limitKmh?: number | null): SpeedBand {
  const redAbove = limitKmh && limitKmh > 0 ? limitKmh : SPEED_BAND_LIMITS[2];
  if (kmh > redAbove) {
    return 3;
  }
  if (kmh >= SPEED_BAND_LIMITS[1]) {
    return 2;
  }
  return kmh >= SPEED_BAND_LIMITS[0] ? 1 : 0;
}

/** Legend rows: the band colour and its range, in km/h. */
export function speedLegend(limitKmh?: number | null): { color: string; label: string }[] {
  const red = limitKmh && limitKmh > 0 ? limitKmh : SPEED_BAND_LIMITS[2];
  const [a, b] = SPEED_BAND_LIMITS;
  const rows = [
    { color: SPEED_BAND_COLORS[0], label: `< ${Math.min(a, red)}` },
    { color: SPEED_BAND_COLORS[1], label: `${a}–${Math.min(b, red)}` },
    { color: SPEED_BAND_COLORS[2], label: `${b}–${red}` },
    { color: SPEED_BAND_COLORS[3], label: `> ${red}` },
  ];
  // A limit under a band's start leaves that band empty: drop it.
  return rows.filter((_, i) => i === 0 || i === 3 || (i === 1 ? red > a : red > b));
}

export interface TrackRun {
  points: [number, number][];
  /** Null when the track has no speeds: draw it in the plain track colour. */
  color: string | null;
}

/**
 * One continuous stretch of track as coloured runs. `speeds` lines up with
 * `points`; an edge takes the mean of its two ends' known speeds, and an edge
 * with neither known keeps the band before it.
 */
export function speedRuns(
  points: readonly (readonly [number, number])[],
  speeds?: readonly (number | null | undefined)[] | null,
  limitKmh?: number | null,
  toleranceM = SIMPLIFY_TOLERANCE_M,
): TrackRun[] {
  if (points.length < 2) {
    return [];
  }
  if (!speeds || speeds.length !== points.length) {
    return [{ points: simplifyPath(points, toleranceM), color: null }];
  }
  const runs: TrackRun[] = [];
  let band: SpeedBand = 0;
  let start = 0;
  let runBand: SpeedBand | null = null;
  for (let i = 1; i < points.length; i++) {
    const known = [speeds[i - 1], speeds[i]].filter((s): s is number => typeof s === 'number' && s >= 0);
    if (known.length) {
      band = speedBand(known.reduce((sum, s) => sum + s, 0) / known.length, limitKmh);
    }
    if (runBand === null) {
      runBand = band;
    } else if (band !== runBand) {
      runs.push({ points: simplifyPath(points.slice(start, i), toleranceM), color: SPEED_BAND_COLORS[runBand] });
      start = i - 1;
      runBand = band;
    }
  }
  runs.push({ points: simplifyPath(points.slice(start), toleranceM), color: SPEED_BAND_COLORS[runBand ?? 0] });
  return runs;
}

/** Douglas-Peucker on lat/lng, tolerance in metres; the ends always stay. */
export function simplifyPath(
  points: readonly (readonly [number, number])[],
  toleranceM = SIMPLIFY_TOLERANCE_M,
): [number, number][] {
  const n = points.length;
  if (n < 3 || toleranceM <= 0) {
    return points.map((p) => [p[0], p[1]]);
  }
  // Local equirectangular metres: plenty for a vehicle's day.
  const lat0 = (points[0][0] * Math.PI) / 180;
  const kx = 111_320 * Math.cos(lat0);
  const ky = 110_540;
  const x = (i: number) => points[i][1] * kx;
  const y = (i: number) => points[i][0] * ky;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const tol2 = toleranceM * toleranceM;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = x(a), ay = y(a);
    const dx = x(b) - ax, dy = y(b) - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let worstD = tol2;
    for (let i = a + 1; i < b; i++) {
      let px = x(i) - ax, py = y(i) - ay;
      if (len2 > 0) {
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
        px -= t * dx;
        py -= t * dy;
      }
      const d = px * px + py * py;
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) {
      out.push([points[i][0], points[i][1]]);
    }
  }
  return out;
}

/** [start, end) index ranges of a track's continuous stretches, split at `gaps`. */
export function trackSegments(length: number, gaps?: readonly number[] | null): [number, number][] {
  const cuts = [...new Set(gaps ?? [])].filter((i) => i > 0 && i < length).sort((a, b) => a - b);
  const out: [number, number][] = [];
  let start = 0;
  for (const cut of [...cuts, length]) {
    if (cut > start) {
      out.push([start, cut]);
    }
    start = cut;
  }
  return out;
}

/** A stretch's runs back as one line (they share their boundary points). */
export function joinRuns(runs: readonly TrackRun[]): [number, number][] {
  const out: [number, number][] = [];
  runs.forEach((run, i) => out.push(...(i ? run.points.slice(1) : run.points)));
  return out;
}
