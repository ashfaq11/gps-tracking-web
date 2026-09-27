/**
 * How big a vehicle marker is drawn at a (Leaflet-scale) zoom level, as a
 * fraction of its full size -- the way navigation apps let a fleet thin out
 * as the view widens instead of piling full-size icons on top of each other:
 * - street level (16 and closer): full size
 * - 16 -> 12 (neighbourhood to city): eases down to 60%
 * - 12 -> 8 (city to region): on down to 35%
 * - 8 and out: stays at 35%
 * Rounded to 0.05 so a fractional zoom (zoomSnap 0.25) does not rebuild
 * every icon for an invisible change.
 *
 * The first version stopped at 55% from zoom 10 outwards, which still left
 * a ~36px marker on a state-wide view.
 */
export function markerZoomScale(zoom: number): number {
  const z = Number.isFinite(zoom) ? zoom : 16;
  let scale: number;
  if (z >= 16) {
    scale = 1;
  } else if (z >= 12) {
    scale = 0.6 + 0.4 * ((z - 12) / 4);
  } else if (z >= 8) {
    scale = 0.35 + 0.25 * ((z - 8) / 4);
  } else {
    scale = 0.35;
  }
  return Math.round(scale * 20) / 20;
}

/**
 * The smallest a marker is ever drawn, after a page's own `markerScale`
 * (the dashboard's is 0.65) and the zoom scale are multiplied together --
 * about a 12px vehicle, still recognisable and tappable.
 */
export const MIN_MARKER_SCALE = 0.38;

/** A page's own marker scale combined with the zoom's, floored. */
export function effectiveMarkerScale(pageScale: number, zoom: number): number {
  return Math.max(MIN_MARKER_SCALE, Math.round(pageScale * markerZoomScale(zoom) * 100) / 100);
}

/** At or below this size a vehicle marker drops its moving-pulse halo:
 * zoomed out, a ring twice the vehicle's width is what makes the fleet look
 * crowded, and the heading caret already says it is moving. */
export const COMPACT_SCALE = 0.6;
