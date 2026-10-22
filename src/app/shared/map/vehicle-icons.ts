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
  // 1. CAR: a Tesla-style electric saloon seen from directly above -- a
  // smooth pearl-white teardrop body with a dark outline (clear on light and
  // dark basemaps alike), one continuous black glass roof from windscreen to
  // tail, slim swept headlights and a full-width red tail-light bar, so the
  // nose and tail read even when rotated. The Android app's veh_car.png is
  // this drawing, rendered.
  car:
    '<ellipse cx="5.5" cy="8.4" rx="1.05" ry="0.62" fill="#e5e9ee" stroke="#0f172a" stroke-width="0.4"/>' +
    '<ellipse cx="18.5" cy="8.4" rx="1.05" ry="0.62" fill="#e5e9ee" stroke="#0f172a" stroke-width="0.4"/>' +
    '<path class="shell" d="M12 1.2C15.1 1.2 17.2 2.4 17.6 5L18 8.5C18.25 10.6 18.25 15 18.05 17.6 17.85 21 15.85 22.8 12 22.8S6.15 21 5.95 17.6C5.75 15 5.75 10.6 6 8.5L6.4 5C6.8 2.4 8.9 1.2 12 1.2Z" fill="#f8fafc" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path d="M9.2 2.9C10.8 3.9 13.2 3.9 14.8 2.9" fill="none" stroke="#cbd2db" stroke-width="0.35"/>' +
    '<path class="glass" d="M8.15 7.5C10.6 6.5 13.4 6.5 15.85 7.5L16.35 10.6C16.5 13.1 16.5 15.5 16.3 17.6 15.9 19 14.2 19.65 12 19.65S8.1 19 7.7 17.6C7.5 15.5 7.5 13.1 7.65 10.6Z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<path d="M9.1 8.3C10.9 7.8 13.1 7.8 14.9 8.3" fill="none" stroke="#64748b" stroke-width="0.35" opacity="0.8"/>' +
    '<path d="M7.2 3.6C7.9 2.7 9 2.3 10.1 2.25" fill="none" stroke="#bae6fd" stroke-width="0.65" stroke-linecap="round"/>' +
    '<path d="M16.8 3.6C16.1 2.7 15 2.3 13.9 2.25" fill="none" stroke="#bae6fd" stroke-width="0.65" stroke-linecap="round"/>' +
    '<path d="M7.5 21.2C10.4 22.05 13.6 22.05 16.5 21.2" fill="none" stroke="#dc2626" stroke-width="0.7" stroke-linecap="round"/>',

  // 2. BIKE: a motorcycle from above -- narrow front wheel under a faired
  // nose, handlebars crossing the frame, tank, then the seat and rear
  // wheel. Deep crimson over gunmetal rather than a flat primary red.
  bike:
    '<rect class="wheel" x="11" y="1.4" width="2" height="5.4" rx="1" fill="#0b1120"/>' +
    '<rect class="wheel" x="11" y="17.2" width="2" height="5.4" rx="1" fill="#0b1120"/>' +
    '<rect x="11.4" y="6.2" width="1.2" height="11.6" rx="0.6" fill="#334155"/>' +
    '<rect x="8.1" y="7.1" width="7.8" height="1" rx="0.5" fill="#475569"/>' +
    '<circle cx="8.3" cy="7.6" r="0.7" fill="#334155"/>' +
    '<circle cx="15.7" cy="7.6" r="0.7" fill="#334155"/>' +
    '<path class="shell" d="M12 4.3c1.6 0 2.6 1.1 2.8 2.8l.3 2.1H8.9l.3-2.1c.2-1.7 1.2-2.8 2.8-2.8z" fill="#991b1b" stroke="#0f172a" stroke-width="0.45"/>' +
    '<path class="shell" d="M10.1 9.5h3.8c.5 0 .9.4.9.9v2.4c0 .9-.7 1.6-1.6 1.6h-2.4c-.9 0-1.6-.7-1.6-1.6v-2.4c0-.5.4-.9.9-.9z" fill="#b91c1c"/>' +
    '<path d="M10.6 14.9h2.8c.6 0 1.1.5 1.1 1.1v1.5c0 .6-.5 1.1-1.1 1.1h-2.8c-.6 0-1.1-.5-1.1-1.1v-1.5c0-.6.5-1.1 1.1-1.1z" fill="#1e293b"/>' +
    '<path class="glass" d="M10.5 5.5h3l.3 1.7h-3.6z" fill="#0b1120" opacity="0.85"/>' +
    '<rect x="11" y="4" width="2" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="11.2" y="18.7" width="1.6" height="0.8" rx="0.4" fill="#dc2626"/>',

  // 3. AUTO: an auto-rickshaw from above -- one wheel at the nose under a
  // canopy that tapers to it, two at the back under the passenger cabin.
  // The livery is the Indian yellow-and-green, taken down to amber over
  // deep teal so it reads as a vehicle rather than as a toy.
  auto:
    '<rect class="wheel" x="10.9" y="1.5" width="2.2" height="4.8" rx="1" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.1" y="15.2" width="2.4" height="5.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.5" y="15.2" width="2.4" height="5.2" rx="1.1" fill="#0b1120"/>' +
    '<path class="shell" d="M7 10.8h10c1.1 0 2 .9 2 2v6.5c0 1.1-.9 2-2 2H7c-1.1 0-2-.9-2-2v-6.5c0-1.1.9-2 2-2z" fill="#115e59" stroke="#0f172a" stroke-width="0.55"/>' +
    '<rect x="6.5" y="12.3" width="11" height="3.6" rx="1.1" fill="#0f766e"/>' +
    '<path d="M10.3 3.4h3.4c1.5 0 2.5 1 2.7 2.6l.6 4.8H7l.6-4.8c.2-1.6 1.2-2.6 2.7-2.6z" fill="#b45309" stroke="#0f172a" stroke-width="0.5"/>' +
    '<path d="M10.6 4.7h2.8c1 0 1.7.7 1.8 1.8l.4 3H8.4l.4-3c.1-1.1.8-1.8 1.8-1.8z" fill="#d97706"/>' +
    '<path class="glass" d="M10 5.6h4l.3 2.2H9.7z" fill="#0b1120" opacity="0.85"/>' +
    '<rect x="11.1" y="3.8" width="1.8" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="6.4" y="19.5" width="2.1" height="0.9" rx="0.45" fill="#dc2626"/>' +
    '<rect x="15.5" y="19.5" width="2.1" height="0.9" rx="0.45" fill="#dc2626"/>',

  // 4. VAN: a panel van from above -- pearl bodywork with a softened nose,
  // a dark glasshouse at the front and a long blank roof behind it, which
  // is what distinguishes it from the car at a glance.
  van:
    '<rect class="wheel" x="4.2" y="4.8" width="2.6" height="4.6" rx="1.2" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.2" y="4.8" width="2.6" height="4.6" rx="1.2" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.2" y="15" width="2.6" height="4.6" rx="1.2" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.2" y="15" width="2.6" height="4.6" rx="1.2" fill="#0b1120"/>' +
    '<path class="shell" d="M12 1.3c-2.6 0-4.2.6-4.9 1.9-.4.8-.6 2-.6 3.8v12.1c0 1.5.2 2.5.6 3.1.6.9 2.2 1.4 4.9 1.4s4.3-.5 4.9-1.4c.4-.6.6-1.6.6-3.1V7c0-1.8-.2-3-.6-3.8-.7-1.3-2.3-1.9-4.9-1.9z" fill="#94a3b8" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path d="M12 2.6c-2 0-3.2.4-3.7 1.4-.3.6-.4 1.5-.4 2.9v11.8c0 1.2.1 2 .4 2.4.5.7 1.7 1.1 3.7 1.1s3.2-.4 3.7-1.1c.3-.4.4-1.2.4-2.4V6.9c0-1.4-.1-2.3-.4-2.9-.5-1-1.7-1.4-3.7-1.4z" fill="#cbd5e1"/>' +
    '<path class="glass" d="M8.4 6.4c.1-1.5.3-2.4.6-2.8h6c.3.4.5 1.3.6 2.8z" fill="#0b1120" opacity="0.9"/>' +
    '<rect x="8.2" y="8" width="7.6" height="11.2" rx="1.1" fill="#e2e8f0"/>' +
    '<line x1="12" y1="8.4" x2="12" y2="18.8" stroke="#94a3b8" stroke-width="0.5"/>' +
    '<rect x="6.6" y="8.4" width="1.4" height="1" rx="0.5" fill="#475569"/>' +
    '<rect x="16" y="8.4" width="1.4" height="1" rx="0.5" fill="#475569"/>' +
    '<rect x="7.6" y="2.3" width="2.2" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="14.2" y="2.3" width="2.2" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="7.6" y="20.6" width="2.3" height="0.9" rx="0.45" fill="#dc2626"/>' +
    '<rect x="14.1" y="20.6" width="2.3" height="0.9" rx="0.45" fill="#dc2626"/>',

  // 5. TRUCK: a rigid lorry from above -- a short navy cab, a visible gap
  // at the chassis break, then a long silver body on a three-axle
  // wheelbase. The break is the detail that says "truck" and not "van".
  truck:
    '<rect class="wheel" x="4" y="3.3" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="3.3" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="4" y="11.4" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="11.4" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="4" y="16.4" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="16.4" width="2.4" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect x="10.6" y="7.4" width="2.8" height="2.4" fill="#334155"/>' +
    '<path class="shell" d="M12 1.2c-2.4 0-3.9.4-4.5 1.3-.4.6-.6 1.6-.6 3v2.9h10.2V5.5c0-1.4-.2-2.4-.6-3-.6-.9-2.1-1.3-4.5-1.3z" fill="#1e3a8a"/>' +
    '<path class="glass" d="M8.5 5.6c.1-1.4.3-2.2.5-2.5h6c.2.3.4 1.1.5 2.5z" fill="#0b1120" opacity="0.9"/>' +
    '<rect x="6.3" y="9.4" width="11.4" height="12.6" rx="1.2" fill="#94a3b8" stroke="#0f172a" stroke-width="0.55"/>' +
    '<rect x="7.1" y="10.2" width="9.8" height="11" rx="0.8" fill="#cbd5e1"/>' +
    '<line x1="7.1" y1="14" x2="16.9" y2="14" stroke="#94a3b8" stroke-width="0.55"/>' +
    '<line x1="7.1" y1="17.6" x2="16.9" y2="17.6" stroke="#94a3b8" stroke-width="0.55"/>' +
    '<rect x="7.6" y="1.9" width="2.2" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="14.2" y="1.9" width="2.2" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="7" y="21.3" width="2.2" height="0.8" rx="0.4" fill="#dc2626"/>' +
    '<rect x="14.8" y="21.3" width="2.2" height="0.8" rx="0.4" fill="#dc2626"/>',

  // 6. BUS: a coach from above -- full-length body, raked windscreen, and
  // glazing running the whole side in one dark band each way. Deep ink
  // teal, with the roof hatches breaking up what would otherwise be a
  // featureless slab at marker size.
  bus:
    '<rect class="wheel" x="3.9" y="3.4" width="2.3" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.8" y="3.4" width="2.3" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="3.9" y="16.2" width="2.3" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.8" y="16.2" width="2.3" height="4.2" rx="1.1" fill="#0b1120"/>' +
    '<path class="shell" d="M12 1.2c-2.9 0-4.7.5-5.4 1.6-.4.6-.6 1.7-.6 3.3v11.8c0 1.6.2 2.7.6 3.3.7 1.1 2.5 1.6 5.4 1.6s4.7-.5 5.4-1.6c.4-.6.6-1.7.6-3.3V6.1c0-1.6-.2-2.7-.6-3.3-.7-1.1-2.5-1.6-5.4-1.6z" fill="#0f766e" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path class="glass" d="M7.4 5.6c.1-1.6.3-2.5.6-2.8h8c.3.3.5 1.2.6 2.8z" fill="#0b1120" opacity="0.9"/>' +
    '<rect class="glass" x="6.6" y="7" width="3.4" height="12.4" rx="0.8" fill="#0b1120" opacity="0.85"/>' +
    '<rect class="glass" x="14" y="7" width="3.4" height="12.4" rx="0.8" fill="#0b1120" opacity="0.85"/>' +
    '<rect x="10.6" y="7" width="2.8" height="12.4" rx="0.8" fill="#115e59"/>' +
    '<rect x="10.9" y="9.2" width="2.2" height="2.4" rx="0.5" fill="#0f766e"/>' +
    '<rect x="10.9" y="14.6" width="2.2" height="2.4" rx="0.5" fill="#0f766e"/>' +
    '<rect x="7" y="2" width="2.4" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="14.6" y="2" width="2.4" height="0.9" rx="0.45" fill="#f1f5f9"/>' +
    '<rect x="7" y="21" width="2.4" height="0.9" rx="0.45" fill="#dc2626"/>' +
    '<rect x="14.6" y="21" width="2.4" height="0.9" rx="0.45" fill="#dc2626"/>',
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
