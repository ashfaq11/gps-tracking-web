/**
 * How big a vehicle marker is drawn at a zoom level, as a fraction of its
 * full size: full at street level (15 and closer), easing down to 55% at
 * city level (10 and out), linearly between -- the way navigation apps let
 * a fleet thin out as the view widens instead of piling full-size icons on
 * top of each other. Rounded to 0.05 so a fractional zoom (zoomSnap 0.25)
 * does not rebuild every icon for an invisible change.
 */
export function markerZoomScale(zoom: number): number {
  const safe = Number.isFinite(zoom) ? zoom : 15;
  const t = Math.min(1, Math.max(0, (safe - 10) / 5));
  return Math.round((0.55 + 0.45 * t) * 20) / 20;
}
