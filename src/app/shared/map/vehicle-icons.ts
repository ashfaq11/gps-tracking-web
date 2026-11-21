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

  // 2. BIKE: a motorcycle from directly above -- a narrow front wheel under
  // a pearl fairing with a dark screen and a warm headlight, bars and
  // mirrors, a rounded tank, a dark seat, a pointed tail with a red light
  // over the wider rear tyre. The Android app's veh_bike.png is this drawing, rendered.
  bike:
    '<rect class="wheel" x="11.1" y="1.1" width="1.8" height="5.6" rx="0.9" fill="#0b1120"/>' +
    '<rect class="wheel" x="10.5" y="15.6" width="3" height="6.8" rx="1.4" fill="#0b1120"/>' +
    '<rect x="6.6" y="7.5" width="10.8" height="0.9" rx="0.45" fill="#1f2937"/>' +
    '<circle cx="6.6" cy="7.95" r="0.6" fill="#1f2937"/>' +
    '<circle cx="17.4" cy="7.95" r="0.6" fill="#1f2937"/>' +
    '<path class="shell" d="M7.3 5.8l-1 0.2c-0.3 0.1-0.4 0.5-0.1 0.7l1.2 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M16.7 5.8l1 0.2c0.3 0.1 0.4 0.5 0.1 0.7l-1.2 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M12 2.5c1.6 0 2.6 1.4 2.9 3.8l0.3 2.4c0.1 0.7-0.4 1.2-1.1 1.2H9.9c-0.7 0-1.2-0.5-1.1-1.2l0.3-2.4C9.4 3.9 10.4 2.5 12 2.5z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.5"/>' +
    '<path class="glass" d="M10.5 6c0.9-0.4 2.1-0.4 3 0l0.3 2.2h-3.6z" fill="#0b1120"/>' +
    '<path d="M10.9 3.7h2.2" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path class="shell" d="M12 9.9c1.7 0 2.7 0.9 2.7 2.3v1.5c0 1-1 1.7-2.7 1.7s-2.7-0.7-2.7-1.7v-1.5c0-1.4 1-2.3 2.7-2.3z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.45"/>' +
    '<path d="M10.6 10.6c0.8-0.3 1.8-0.3 2.8 0" stroke="#ffffff" stroke-width="0.4" stroke-linecap="round" fill="none"/>' +
    '<rect x="10.3" y="15" width="3.4" height="3.4" rx="1.2" fill="#1f2937" stroke="#0f172a" stroke-width="0.3"/>' +
    '<path class="shell" d="M10.5 18.4h3l-0.5 2.6c-0.1 0.5-0.5 0.8-1 0.8s-0.9-0.3-1-0.8z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.45"/>' +
    '<path d="M11.1 21.4h1.8" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',

  // 3. AUTO: an auto-rickshaw from above -- one wheel at the nose under a
  // pearl canopy that tapers to it, two at the back under an amber passenger
  // hood (the one splash of colour, so it still reads as a rickshaw), a warm
  // headlight and two red tail lights. The Android app's veh_auto.png is this drawing, rendered.
  auto:
    '<rect class="wheel" x="10.9" y="1.4" width="2.2" height="4.8" rx="1" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.3" y="15.4" width="2.4" height="5.2" rx="1.1" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.3" y="15.4" width="2.4" height="5.2" rx="1.1" fill="#0b1120"/>' +
    '<path class="shell" d="M7.3 10.6h9.4c1.2 0 2.1 0.9 2.1 2.1v6.7c0 1.2-0.9 2.1-2.1 2.1H7.3c-1.2 0-2.1-0.9-2.1-2.1v-6.7c0-1.2 0.9-2.1 2.1-2.1z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path class="shell" d="M10.4 2.9h3.2c1.6 0 2.6 1 2.8 2.7l0.6 5H7l0.6-5c0.2-1.7 1.2-2.7 2.8-2.7z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.5"/>' +
    '<path class="glass" d="M9.6 5.2h4.8l0.4 3.4H9.2z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<rect x="7" y="11.4" width="10" height="7.6" rx="1.3" fill="#f59e0b" stroke="#b45309" stroke-width="0.35"/>' +
    '<path d="M8.2 13.2h7.6M8.2 15.2h7.6M8.2 17.2h7.6" stroke="#b45309" stroke-width="0.25"/>' +
    '<path d="M10.9 3.7h2.2" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path d="M6.9 20.9h2.2M14.9 20.9h2.2" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',

  // 4. VAN: a panel van from above -- pearl bodywork, a dark windscreen at
  // the front and a long pale roof behind it with ribs, mirrors, wheels at
  // the corners, warm headlights and red tail lights. The Android app's
  // veh_van.png is this drawing, rendered.
  van:
    '<rect class="wheel" x="4.4" y="4.2" width="2" height="4.2" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="4.2" width="2" height="4.2" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.4" y="15.6" width="2" height="4.4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="15.6" width="2" height="4.4" rx="0.7" fill="#0b1120"/>' +
    '<path class="shell" d="M5.4 5.6l-1.4 0.8c-0.3 0.2-0.3 0.6 0 0.8l1.4 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M18.6 5.6l1.4 0.8c0.3 0.2 0.3 0.6 0 0.8l-1.4 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M7.4 1.3h9.2c1.1 0 1.8 0.7 1.9 1.8l0.3 17.4c0 1.1-0.8 1.9-1.9 1.9H7.1c-1.1 0-1.9-0.8-1.9-1.9L5.5 3.1C5.6 2 6.3 1.3 7.4 1.3z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path class="glass" d="M7.2 4.3c3.2-0.8 6.4-0.8 9.6 0l-0.8 3.7H8z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<rect x="7" y="9.6" width="10" height="10.8" rx="0.7" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.3"/>' +
    '<path d="M7.2 12.2h9.6M7.2 14.8h9.6M7.2 17.4h9.6" stroke="#cbd5e1" stroke-width="0.25"/>' +
    '<path d="M7.2 2.9l2.2-0.5M16.8 2.9l-2.2-0.5" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path d="M7.8 21.4h2.2M16.2 21.4H14" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',

  // 5. TRUCK: a cab and a long cargo box from above -- a pearl cab with a
  // dark windscreen and a roof visor, a grey ribbed box behind it, a front
  // axle and two rear axles, mirrors, warm headlights and red tail lights.
  // The Android app's veh_truck.png is this drawing, rendered.
  truck:
    '<rect class="wheel" x="4.4" y="3.6" width="2" height="4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="3.6" width="2" height="4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.4" y="14.6" width="2" height="3.6" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="14.6" width="2" height="3.6" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.4" y="18.6" width="2" height="3.4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.6" y="18.6" width="2" height="3.4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="shell" x="6" y="9.4" width="12" height="13" rx="0.8" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path d="M6.3 12.2h11.4M6.3 14.8h11.4M6.3 17.4h11.4M6.3 20h11.4" stroke="#94a3b8" stroke-width="0.28"/>' +
    '<path class="shell" d="M5.4 5.4l-1.3 0.7c-0.3 0.2-0.3 0.6 0 0.8l1.3 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M18.6 5.4l1.3 0.7c0.3 0.2 0.3 0.6 0 0.8l-1.3 0.4z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M7.6 1.3h8.8c1 0 1.7 0.7 1.7 1.7v6.6H5.9V3c0-1 0.7-1.7 1.7-1.7z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path class="glass" d="M7.2 3.1c3.2-0.7 6.4-0.7 9.6 0l-0.6 2.9H7.8z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<rect x="7.4" y="6.9" width="9.2" height="1.8" rx="0.5" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.25"/>' +
    '<path d="M7.4 2.3l2.0-0.4M16.6 2.3l-2.0-0.4" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path d="M7 22.3h2.4M17 22.3h-2.4" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',

  // 6. BUS: a bus from above -- a pearl body with a rounded nose, a big
  // dark windscreen, a pale roof with three air-conditioning hatches and a
  // teal stripe above the tail, big mirrors, warm headlights and red tail
  // lights. The Android app's veh_bus.png is this drawing, rendered.
  bus:
    '<rect class="wheel" x="4.6" y="4.4" width="1.9" height="3.8" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.5" y="4.4" width="1.9" height="3.8" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="4.6" y="15.4" width="1.9" height="4" rx="0.7" fill="#0b1120"/>' +
    '<rect class="wheel" x="17.5" y="15.4" width="1.9" height="4" rx="0.7" fill="#0b1120"/>' +
    '<path class="shell" d="M5.2 6l-1.3 0.8c-0.3 0.2-0.3 0.6 0 0.8l1.3 0.3z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M18.8 6l1.3 0.8c0.3 0.2 0.3 0.6 0 0.8l-1.3 0.3z" fill="#cbd5e1" stroke="#0f172a" stroke-width="0.35"/>' +
    '<path class="shell" d="M12 0.9c3.2 0 5.5 0.6 5.9 2.2l0.3 17c0 1.5-1.2 2.3-3 2.5H8.8c-1.8-0.2-3-1-3-2.5l0.3-17C6.5 1.5 8.8 0.9 12 0.9z" fill="#e5e7eb" stroke="#0f172a" stroke-width="0.55"/>' +
    '<path class="glass" d="M7.2 2.7c3.2-0.7 6.4-0.7 9.6 0l-0.6 3.2H7.8z" fill="#0b1120" stroke="#0f172a" stroke-width="0.3"/>' +
    '<rect x="7.2" y="7.2" width="9.6" height="11.6" rx="0.9" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.3"/>' +
    '<rect x="8.2" y="8.3" width="7.6" height="2.4" rx="0.5" fill="#cbd5e1"/>' +
    '<rect x="8.2" y="11.5" width="7.6" height="2.4" rx="0.5" fill="#cbd5e1"/>' +
    '<rect x="8.2" y="14.7" width="7.6" height="2.4" rx="0.5" fill="#cbd5e1"/>' +
    '<rect x="7.2" y="18.8" width="9.6" height="0.9" fill="#0f766e"/>' +
    '<path d="M7.4 1.9l2.0-0.3M16.6 1.9l-2.0-0.3" stroke="#fde68a" stroke-width="0.8" stroke-linecap="round"/>' +
    '<path d="M7.6 21.3h2.2M16.4 21.3h-2.2" stroke="#dc2626" stroke-width="0.8" stroke-linecap="round"/>',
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
