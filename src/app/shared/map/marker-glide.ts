/**
 * How long a vehicle takes to glide to its newest position on a live map.
 *
 * A glide that settles in one second and then waits for the next fix (ten,
 * thirty seconds later) still reads as a hop: the vehicle darts, then sits.
 * Moving it at an even pace over about the time between its own updates
 * keeps it travelling the whole way, the way ride-hailing apps draw a car.
 * The price is that the marker trails the newest fix by up to one update,
 * which is what makes the motion continuous.
 *
 * The same rule as the Android app's core/MarkerGlide.kt; keep them in step.
 */

/** Never quicker than this, so a burst of fixes still reads as travel. */
export const GLIDE_MIN_MS = 1000;
/** Never slower: a tracker that went quiet for minutes should not crawl. */
export const GLIDE_MAX_MS = 30_000;
/** Farther than this in one update is a signal gap or a fix far off, not a drive: jump. */
export const GLIDE_JUMP_M = 3000;

export class GlidePlanner {
  /** Wall-clock time each vehicle last moved to a new position. */
  private readonly lastMoveAt = new Map<string, number>();
  /** Smoothed time between those moves, per vehicle. */
  private readonly interval = new Map<string, number>();

  /**
   * Milliseconds to glide `id` over `metres` to the position that arrived at
   * `now`; 0 means jump straight there.
   */
  durationFor(id: string, metres: number, now: number): number {
    const previous = this.lastMoveAt.get(id);
    this.lastMoveAt.set(id, now);
    if (previous === undefined) {
      return GLIDE_MIN_MS;
    }
    const smoothed = this.interval.get(id);
    // A first move after a long stop would otherwise teach it a crawl:
    // one long gap counts for at most twice the pace it had.
    const gap = Math.max(0, now - previous);
    const next =
      smoothed === undefined ? gap : smoothed * 0.5 + Math.min(gap, smoothed * 2) * 0.5;
    const clamped = Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, next));
    this.interval.set(id, clamped);
    return metres > GLIDE_JUMP_M ? 0 : clamped;
  }

  forget(id: string): void {
    this.lastMoveAt.delete(id);
    this.interval.delete(id);
  }
}

/** Great-circle distance in metres. */
export function metresBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
