/**
 * The glyph drawn inside a device's map marker.
 *
 * Every shape is a 24x24 silhouette pointing north, built from the same
 * three classes -- `shell` (body), `glass` (windows) and `wheel` -- so the
 * marker CSS colours them without knowing which vehicle it drew. They render
 * at about 18px, so simple silhouettes read better than detail.
 *
 * `car` is the default for a device nobody has chosen a shape for -- a fleet
 * is overwhelmingly cars and vans, so an unconfigured device reads as "a
 * vehicle is here" rather than a shape-less dot. Mirrors the API's
 * DEFAULT_VEHICLE_ICON (see api/schemas.py) -- the two must agree, since the
 * choice is stored server-side now, not per-browser.
 */

export const VEHICLE_ICONS = ['car', 'bike', 'auto', 'van', 'truck', 'bus'] as const;

export type VehicleIcon = (typeof VEHICLE_ICONS)[number];

export const DEFAULT_VEHICLE_ICON: VehicleIcon = 'car';

/** Translation key for each icon's name, for the Settings picker. */
export const VEHICLE_ICON_LABEL_KEYS: Record<VehicleIcon, string> = {
  car: 'marker.icon.car',
  bike: 'marker.icon.bike',
  auto: 'marker.icon.auto',
  van: 'marker.icon.van',
  truck: 'marker.icon.truck',
  bus: 'marker.icon.bus',
};

export function isVehicleIcon(value: unknown): value is VehicleIcon {
  return typeof value === 'string' && (VEHICLE_ICONS as readonly string[]).includes(value);
}

const SHAPES: Record<VehicleIcon, string> = {
  // 1. CAR: top-down sedan -- rounded body, windshield/rear-glass marking
  // front/back, wheel bumps at the four corners, LED-style head/taillights.
  car:
    '<rect class="wheel" x="3.2" y="5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.4" y="5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="3.2" y="14" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.4" y="14" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="shell" x="6.5" y="1.6" width="11" height="20.8" rx="4" fill="#0284c7"/>' +
    '<path class="glass" d="M8.3 5.2c0-1 .8-1.8 1.8-1.8h3.8c1 0 1.8.8 1.8 1.8v2.6H8.3V5.2z" fill="#7dd3fc" opacity="0.9"/>' +
    '<path class="glass" d="M8.3 18.6h7.4v1.2c0 1-.8 1.8-1.8 1.8H10.1c-1 0-1.8-.8-1.8-1.8v-1.2z" fill="#38bdf8" opacity="0.55"/>' +
    '<rect x="8.6" y="8.4" width="6.8" height="9.6" rx="2" fill="#0369a1"/>' +
    '<circle cx="9" cy="3.3" r="0.85" fill="#fde047"/>' +
    '<circle cx="15" cy="3.3" r="0.85" fill="#fde047"/>' +
    '<circle cx="9" cy="20.7" r="0.75" fill="#ef4444"/>' +
    '<circle cx="15" cy="20.7" r="0.75" fill="#ef4444"/>',

  // 2. BIKE: top-down motorcycle -- front wheel/handlebar at the top, tank
  // and seat down the middle, rear wheel at the bottom.
  bike:
    '<rect class="wheel" x="10.6" y="16.5" width="2.8" height="6" rx="1.3" fill="#0f172a"/>' +
    '<rect x="11.1" y="17" width="1.8" height="5" rx="0.9" fill="#334155"/>' +
    '<rect class="wheel" x="10.6" y="1.5" width="2.8" height="6" rx="1.3" fill="#0f172a"/>' +
    '<rect x="11.1" y="2" width="1.8" height="5" rx="0.9" fill="#334155"/>' +
    '<path class="shell" d="M10.3 8.2c0-.9.7-1.6 1.7-1.6s1.7.7 1.7 1.6v6.6c0 1-.8 1.8-1.7 1.8s-1.7-.8-1.7-1.8V8.2z" fill="#dc2626"/>' +
    '<rect x="10.7" y="9.5" width="2.6" height="3.4" rx="1" fill="#ef4444"/>' +
    '<rect x="8.3" y="6.6" width="7.4" height="1.1" rx="0.55" fill="#475569"/>' +
    '<circle cx="12" cy="2.3" r="0.9" fill="#fde047"/>' +
    '<circle cx="12" cy="21.7" r="0.7" fill="#ef4444"/>',

  // 3. AUTO: top-down auto-rickshaw -- single front wheel under a tapering
  // yellow canopy, green rear body on two wheels.
  auto:
    '<rect class="wheel" x="4.2" y="16" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="17.4" y="16" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="10.7" y="1.6" width="2.6" height="5" rx="1.2" fill="#0f172a"/>' +
    '<rect class="shell" x="5.4" y="13" width="13.2" height="9.2" rx="2.2" fill="#15803d"/>' +
    '<rect x="6.6" y="14.4" width="10.8" height="4.4" rx="1.2" fill="#16a34a"/>' +
    '<path d="M8.4 6.4c0-1.2 1-2.2 2.2-2.2h2.8c1.2 0 2.2 1 2.2 2.2v7.2H8.4V6.4z" fill="#eab308"/>' +
    '<path d="M9.3 4.6h5.4c.8 0 1.5.6 1.6 1.4l.3 2H8.8v-2c0-.8.2-1.2.5-1.4z" fill="#fde047"/>' +
    '<rect class="glass" x="9.3" y="8.4" width="5.4" height="4" rx="0.6" fill="#7dd3fc" opacity="0.85"/>' +
    '<circle cx="12" cy="2.4" r="0.85" fill="#fde047"/>' +
    '<circle cx="7.6" cy="21.2" r="0.7" fill="#ef4444"/>' +
    '<circle cx="16.4" cy="21.2" r="0.7" fill="#ef4444"/>',

  // 4. VAN: top-down delivery van -- boxy uniform-width body, white cargo
  // roof behind the windshield.
  van:
    '<rect class="wheel" x="3" y="5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.6" y="5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="3" y="14.5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.6" y="14.5" width="2.4" height="5" rx="1.1" fill="#0f172a"/>' +
    '<rect class="shell" x="6" y="1.6" width="12" height="20.8" rx="3" fill="#ea580c"/>' +
    '<rect class="glass" x="7.4" y="3.6" width="9.2" height="3" rx="0.8" fill="#7dd3fc" opacity="0.9"/>' +
    '<rect x="7.2" y="7.4" width="9.6" height="12.6" rx="1.2" fill="#f8fafc"/>' +
    '<line x1="12" y1="7.4" x2="12" y2="20" stroke="#cbd5e1" stroke-width="0.5"/>' +
    '<rect x="7.4" y="19.4" width="9.2" height="1.6" fill="#fb923c"/>' +
    '<circle cx="8.2" cy="2.9" r="0.8" fill="#fde047"/>' +
    '<circle cx="15.8" cy="2.9" r="0.8" fill="#fde047"/>' +
    '<circle cx="8.2" cy="21.1" r="0.7" fill="#ef4444"/>' +
    '<circle cx="15.8" cy="21.1" r="0.7" fill="#ef4444"/>',

  // 5. TRUCK: top-down freight truck -- narrower indigo cab at the front,
  // three-axle wheelbase, long white cargo box behind.
  truck:
    '<rect class="wheel" x="3" y="3.6" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.8" y="3.6" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="3" y="10.5" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.8" y="10.5" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="3" y="16.5" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="18.8" y="16.5" width="2.2" height="4.4" rx="1" fill="#0f172a"/>' +
    '<rect class="shell" x="7.2" y="1.6" width="9.6" height="6.2" rx="2.2" fill="#4338ca"/>' +
    '<rect class="glass" x="8.4" y="3" width="7.2" height="3" rx="0.8" fill="#7dd3fc" opacity="0.9"/>' +
    '<rect x="6" y="8.2" width="12" height="13.6" rx="1.4" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.6"/>' +
    '<line x1="6" y1="12.4" x2="18" y2="12.4" stroke="#e2e8f0" stroke-width="0.6"/>' +
    '<line x1="6" y1="16.6" x2="18" y2="16.6" stroke="#e2e8f0" stroke-width="0.6"/>' +
    '<circle cx="8.4" cy="2.6" r="0.8" fill="#fde047"/>' +
    '<circle cx="15.6" cy="2.6" r="0.8" fill="#fde047"/>' +
    '<circle cx="7.2" cy="21" r="0.7" fill="#ef4444"/>' +
    '<circle cx="16.8" cy="21" r="0.7" fill="#ef4444"/>',

  // 6. BUS: top-down transit coach -- long teal body, windshield at the
  // front, window strips running the length of the roof.
  bus:
    '<rect class="wheel" x="2.8" y="3.5" width="2.2" height="4.2" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="19" y="3.5" width="2.2" height="4.2" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="2.8" y="16.3" width="2.2" height="4.2" rx="1" fill="#0f172a"/>' +
    '<rect class="wheel" x="19" y="16.3" width="2.2" height="4.2" rx="1" fill="#0f172a"/>' +
    '<rect class="shell" x="5.4" y="1.6" width="13.2" height="20.8" rx="2.6" fill="#0d9488"/>' +
    '<rect class="glass" x="6.8" y="3.2" width="10.4" height="2.6" rx="0.7" fill="#7dd3fc" opacity="0.9"/>' +
    '<rect x="6.6" y="6.6" width="4.2" height="12.4" rx="0.8" fill="#0f172a"/>' +
    '<rect x="13.2" y="6.6" width="4.2" height="12.4" rx="0.8" fill="#0f172a"/>' +
    '<line x1="6.6" y1="10" x2="17.4" y2="10" stroke="#14b8a6" stroke-width="0.6"/>' +
    '<line x1="6.6" y1="13.4" x2="17.4" y2="13.4" stroke="#14b8a6" stroke-width="0.6"/>' +
    '<line x1="6.6" y1="16.8" x2="17.4" y2="16.8" stroke="#14b8a6" stroke-width="0.6"/>' +
    '<circle cx="7.6" cy="2.7" r="0.8" fill="#fde047"/>' +
    '<circle cx="16.4" cy="2.7" r="0.8" fill="#fde047"/>' +
    '<circle cx="7.6" cy="21.3" r="0.7" fill="#ef4444"/>' +
    '<circle cx="16.4" cy="21.3" r="0.7" fill="#ef4444"/>',
};

/**
 * The marker glyph as an SVG string.
 *
 * Rotates with `course` when `rotate` is true (map.ts's `iconFor` gates
 * this on the fix being recent/trustworthy -- see `showHeading` there) so
 * the vehicle itself visibly faces the way it is heading, the way a real
 * vehicle on a real road does. Drawn top-down, nose at the top (north) at
 * rest, the same convention every navigation app uses -- course_deg is
 * already "degrees clockwise from north", so it applies directly with no
 * correction: heading 0 (north) needs no rotation, heading 90 (east) turns
 * the nose to the right, and so on.
 *
 * `rotate` alone gates this, not `course`'s truthiness -- a heading of
 * exactly due north is `course === 0`, which must still be applied (as a
 * literal 0deg rotation, a no-op that still counts as "facing north")
 * rather than being mistaken for "no course data".
 */
export function vehicleSvg(icon: VehicleIcon, course = 0, rotate = false): string {
  const shape = SHAPES[icon] ?? SHAPES[DEFAULT_VEHICLE_ICON];
  return (
    `<svg class="veh veh-${icon}" viewBox="0 0 24 24" aria-hidden="true"` +
    `${rotate ? ` style="rotate:${course}deg"` : ''}>` +
    shape +
    '</svg>'
  );
}
