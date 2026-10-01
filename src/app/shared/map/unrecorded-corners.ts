import { fixTime, haversineMetres, parseTime } from '../../core/format';
import { Fix } from '../../core/models';

/**
 * Where the trail turns a corner the tracker never reported.
 *
 * The trail joins fixes with straight lines. If the heading on arriving at
 * one fix and leaving towards the next differ a lot, the vehicle turned
 * somewhere in between -- and the straight line between them is a diagonal
 * across the corner, through whatever stands there. Drawing that edge
 * dashed (as a MapTrack gap) says "went from here to there, path not
 * recorded" instead of asserting a road that isn't there.
 *
 * Nothing is guessed and nothing is sent anywhere: the fix is to report
 * more often (the Tracker reporting panel, TIMER), which puts real fixes
 * inside the corners and makes these edges disappear on their own.
 */

/** Heading change between the two ends that means a corner was skipped. */
export const CORNER_MIN_DEG = 45;
/** How far the edge itself must point away from both headings to cut across. */
export const CHORD_OFF_DEG = 15;
/** A shorter edge can't cut across a corner by enough to matter. */
export const CORNER_MIN_METRES = 60;
/** Below this, a reported course is noise (GT06 reports 0 when parked). */
const MOVING_KMH = 3;
/** Past this, the edge isn't one manoeuvre any more -- gapIndices' job. */
const MAX_EDGE_S = 15 * 60;

function bearing(a: Fix, b: Fix): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLon = rad(b.longitude - a.longitude);
  const y = Math.sin(dLon) * Math.cos(rad(b.latitude));
  const x =
    Math.cos(rad(a.latitude)) * Math.sin(rad(b.latitude)) -
    Math.sin(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleBetween(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function reportedCourse(fix: Fix): number | null {
  return fix.course_deg !== null &&
    fix.course_deg !== undefined &&
    (fix.speed_kmh ?? 0) >= MOVING_KMH
    ? fix.course_deg
    : null;
}

/**
 * Indices i (into `fixes`, oldest first) where the edge fixes[i - 1] ->
 * fixes[i] cuts an unreported corner. `gaps` are the trail's existing
 * breaks: never counted twice, and a neighbouring edge across one is not
 * used to infer a heading.
 */
export function unrecordedCorners(fixes: readonly Fix[], gaps: readonly number[] = []): number[] {
  const breaks = new Set(gaps);
  const corners: number[] = [];
  for (let i = 1; i < fixes.length; i++) {
    if (breaks.has(i)) {
      continue;
    }
    const a = fixes[i - 1];
    const b = fixes[i];
    if (haversineMetres(a, b) < CORNER_MIN_METRES) {
      continue;
    }
    const before = parseTime(fixTime(a));
    const after = parseTime(fixTime(b));
    if (before === null || after === null || after - before > MAX_EDGE_S * 1000) {
      continue;
    }
    // Heading arriving at `a` and leaving `b`: the fix's own course when it
    // was moving, otherwise the direction of the neighbouring edge.
    const inCourse =
      reportedCourse(a) ?? (i >= 2 && !breaks.has(i - 1) ? bearing(fixes[i - 2], a) : null);
    const outCourse =
      reportedCourse(b) ??
      (i + 1 < fixes.length && !breaks.has(i + 1) ? bearing(b, fixes[i + 1]) : null);
    if (
      inCourse === null ||
      outCourse === null ||
      angleBetween(inCourse, outCourse) < CORNER_MIN_DEG
    ) {
      continue;
    }
    // The turn must lie *between* the two fixes: an edge that already runs
    // along the outgoing (or incoming) heading starts (or ends) right at
    // the corner, and follows the road.
    const chord = bearing(a, b);
    if (Math.min(angleBetween(chord, inCourse), angleBetween(chord, outCourse)) >= CHORD_OFF_DEG) {
      corners.push(i);
    }
  }
  return corners;
}
