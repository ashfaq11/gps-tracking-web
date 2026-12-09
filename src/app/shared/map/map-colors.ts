/* Colours shared by both map engines (map-maplibre.ts and map-leaflet.ts). */

/**
 * Traffic-light-style status colours, one shade more saturated than the
 * previous set so the disc reads clearly at 24px against either basemap.
 * Offline is lightened rather than darkened -- a dark grey on the Dark
 * basemap nearly disappeared.
 */
export const STATUS_COLORS: Record<string, string> = {
  live: '#22c55e',
  idle: '#f59e0b',
  stale: '#f97316',
  offline: '#94a3b8',
};

/**
 * The two conventional map colours, kept as they are recognised elsewhere:
 * blue for "you are here", red for a dropped pin. Using anything else here
 * costs the reader the one thing they already know how to read on a map.
 */
export const CURRENT_BLUE = '#4285f4';

/** The red the geofence editor draws with, so a fence reads the same on the live map as where it was drawn. */
export const GEOFENCE_COLOR = '#dc2626';
export const PIN_RED = '#ea4335';

/**
 * The selected vehicle follows the user's active accent preference.
 * Status colors remain semantic; the selected row and marker are updated
 * together so the focused vehicle remains easy to identify.
 */
export const SELECTED_ACCENT_FALLBACK = '#0f766e';

export function selectedAccentColor(): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return SELECTED_ACCENT_FALLBACK;
  }
  return (
    getComputedStyle(document.documentElement).getPropertyValue('--selection').trim() ||
    SELECTED_ACCENT_FALLBACK
  );
}

/**
 * A halted vehicle's disc colour -- same amber as the corner pause-badge
 * (see .halted-badge below), so the two read as one fact instead of two.
 * Below selection in priority (a selected device still shows the accent, its
 * own more deliberate, temporary signal) but above ordinary status: the
 * whole point is that "parked" should be visible without having to spot a
 * small badge first.
 */
export const HALTED_AMBER = '#f59e0b';

/**
 * Trail colours per theme. A pale cyan that glows on Dark Matter is washed
 * out on Positron's near-white, so the light theme takes a darker, denser
 * blue and outlines marks in white instead of near-black.
 */
export const TRAIL = {
  dark: { line: '#38bdf8', dot: '#7dd3fc', arrow: '#7dd3fc', outline: '#0b1017' },
  light: { line: '#0369a1', dot: '#0284c7', arrow: '#0369a1', outline: '#ffffff' },
} as const;
