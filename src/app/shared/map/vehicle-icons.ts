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
  // 1. CAR: a modern sedan from directly above -- a pearl body with a
  // rounded, tapered nose and tail and a dark outline (clear on light and
  // dark basemaps), a dark windscreen, a pale roof panel and a rear window,
  // two side mirrors, wheels peeking out at the corners, warm headlights at
  // the nose and red tail lights at the back, so the front and rear read
  // when it rotates. The Android app's veh_car.png is this drawing, rendered.
  car:
    '<rect class="wheel" x="4.5" y="4.4" width="2" height="4.2" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.5" y="4.4" width="2" height="4.2" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.5" y="14.8" width="2" height="4.4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.5" y="14.8" width="2" height="4.4" rx="0.7" fill="#0b1120"/>' +
    '<path class="shell" d="M5.5 8.2l-1.5 0.9c-0.3 0.2-0.3 0.7 0.1 0.8l1.5 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.4"/>' +
    '<path class="shell" d="M18.5 8.2l1.5 0.9c0.3 0.2 0.3 0.7-0.1 0.8l-1.5 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.4"/>' +
    '<path class="shell" d="M12 1.1c3 0 5 0.9 5.5 3.3l0.7 5.1 0.2 8.3c0 2.9-1.9 4.9-6.4 4.9s-6.4-2-6.4-4.9l0.2-8.3 0.7-5.1C7 2 9 1.1 12 1.1z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path d="M9.3 2.6c1.8-0.5 3.6-0.5 5.4 0" fill="none" stroke="#ffffff" stroke-width="0.5" stroke-linecap="round"/>' +
    '<path class="glass" d="M8.1 7.4c2.6-0.7 5.2-0.7 7.8 0l-0.9 3.5H9z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<path d="M9 10.9h6l0.4 3.4H8.6z" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.3"/>' +
    '<path class="glass" d="M8.6 14.3h6.8l0.7 2.6c-2.6 0.8-5.6 0.8-8.2 0z" fill="#1e293b" stroke="#0f172a" stroke-width="0.3"/>' +
    '<path d="M7.2 3.9l2.3-0.9M16.8 3.9l-2.3-0.9" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path d="M7.9 21l2.4 0.3M16.1 21l-2.4 0.3" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',

  // 2. BIKE: a Ducati-style superbike from directly above -- narrow front
  // wheel under a pointed red fairing with twin headlight slits and a
  // smoked screen, clip-on bars, a red tank with a white centre stripe, a
  // black seat, the exhaust beside it, and a pointed tail over the wider
  // rear tyre. The Android app's veh_bike.png is this drawing, rendered.
  bike:
    '<rect class="wheel" x="11.05" y="0.9" width="1.9" height="5.6" rx="0.95" fill="#0b1120"/>' +
    '<rect class="wheel" x="10.6" y="16.4" width="2.8" height="6.4" rx="1.3" fill="#0b1120"/>' +
    '<rect x="8.2" y="8.1" width="7.6" height="0.8" rx="0.4" fill="#1f2937"/>' +
    '<circle cx="8.1" cy="8.5" r="0.55" fill="#1f2937"/>' +
    '<circle cx="15.9" cy="8.5" r="0.55" fill="#1f2937"/>' +
    '<path d="M9.1 6.4l-1.3-0.4 0.1 0.8 1.1 0.2zM14.9 6.4l1.3-0.4-0.1 0.8-1.1 0.2z" fill="#111827"/>' +
    '<path class="shell" d="M12 3.1c1.3 0 2.6 1.6 3 4.1l0.3 2.3c0.1 0.8-0.4 1.3-1.1 1.3H9.8c-0.7 0-1.2-0.5-1.1-1.3l0.3-2.3c0.4-2.5 1.7-4.1 3-4.1z" fill="#c8102e" stroke="#0f172a" stroke-width="0.45"/>' +
    '<path class="glass" d="M10.7 5.6c0.8-0.4 1.8-0.4 2.6 0l0.4 2.2h-3.4z" fill="#0b1120" opacity="0.9"/>' +
    '<path d="M10.3 4.6l0.9 0.5M13.7 4.6l-0.9 0.5" stroke="#f8fafc" stroke-width="0.45" stroke-linecap="round"/>' +
    '<path class="shell" d="M12 9.6c1.7 0 2.7 0.8 2.7 2.2v1.6c0 1-1 1.7-2.7 1.7s-2.7-0.7-2.7-1.7v-1.6c0-1.4 1-2.2 2.7-2.2z" fill="#c8102e" stroke="#0f172a" stroke-width="0.4"/>' +
    '<path d="M12 9.9v4.9" stroke="#f8fafc" stroke-width="0.35" opacity="0.85"/>' +
    '<path d="M10.4 14.8h3.2c0.5 0 0.8 0.3 0.8 0.8v1.6c0 0.4-0.3 0.7-0.7 0.7h-3.4c-0.4 0-0.7-0.3-0.7-0.7v-1.6c0-0.5 0.3-0.8 0.8-0.8z" fill="#111827"/>' +
    '<path class="shell" d="M10.2 17.6h3.6l-0.6 3.2c-0.1 0.5-0.6 0.8-1.2 0.8s-1.1-0.3-1.2-0.8z" fill="#c8102e" stroke="#0f172a" stroke-width="0.4"/>' +
    '<path d="M11.3 21.2h1.4" stroke="#ef4444" stroke-width="0.5" stroke-linecap="round"/>' +
    '<path d="M14.4 15.4l1.1 2.6" stroke="#9ca3af" stroke-width="0.7" stroke-linecap="round"/>',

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
