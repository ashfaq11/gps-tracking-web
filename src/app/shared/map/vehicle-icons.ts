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
  // 1. CAR: Modern Electric Sedan (Electric Azure Blue, Tinted Glass, LED Headlight, Alloy Wheels)
  car:
    '<circle cx="6.5" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="6.5" cy="17" r="1.3" fill="#94a3b8"/>' +
    '<circle cx="17.5" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="17.5" cy="17" r="1.3" fill="#94a3b8"/>' +
    '<rect x="2" y="15" width="20" height="2" rx="1" fill="#0369a1"/>' +
    '<path d="M1.5 13.2c0-.7.5-1.2 1.2-1.2h1.5l2.2-4.4c.4-.7 1.1-1.1 1.9-1.1h6.8c.8 0 1.5.4 1.9 1.1l2.4 4.4h1.8c.7 0 1.3.5 1.3 1.2v2c0 .6-.4 1-1 1h-1.2a3.5 3.5 0 0 0-6.6 0H9.8a3.5 3.5 0 0 0-6.6 0H2c-.6 0-1-.4-1-1v-1.8z" fill="#0284c7"/>' +
    '<path d="M8.3 6.5h6.8c.6 0 1.1.3 1.4.8l2 3.7H7L9 7.3c.3-.5.7-.8 1.3-.8z" fill="#38bdf8"/>' +
    '<path d="M8.2 8H6.5l-1.5 3.5h3.2V8z" fill="#0f172a"/>' +
    '<path d="M9.4 8v3.5h5.5L13.1 8H9.4z" fill="#0f172a"/>' +
    '<polygon points="10,8.5 12,8.5 11,11 9.6,11" fill="#38bdf8" opacity="0.45"/>' +
    '<path d="M21.5 12.5h-1.2v2h1.5c.3 0 .5-.2.5-.5v-.7c0-.4-.4-.8-.8-.8z" fill="#fde047"/>' +
    '<path d="M1.5 12.5h1.2v2H1.8c-.3 0-.5-.2-.5-.5v-.7c0-.4.3-.8.7-.8z" fill="#ef4444"/>',

  // 2. BIKE: Sport Motorcycle (Racing Crimson Red, Black Frame, Silver Fork, Spoke Wheels)
  bike:
    '<circle cx="5.2" cy="16" r="3.4" fill="#0f172a"/>' +
    '<circle cx="5.2" cy="16" r="2.1" fill="#e2e8f0"/>' +
    '<circle cx="5.2" cy="16" r="0.8" fill="#475569"/>' +
    '<circle cx="18.8" cy="16" r="3.4" fill="#0f172a"/>' +
    '<circle cx="18.8" cy="16" r="2.1" fill="#e2e8f0"/>' +
    '<circle cx="18.8" cy="16" r="0.8" fill="#475569"/>' +
    '<path d="M5.2 16l4-4h3l-1.5 4h-2l-.5-1.5H6.5L5.2 16z" fill="#334155"/>' +
    '<rect x="9.5" y="13" width="3.2" height="3" rx="0.5" fill="#475569"/>' +
    '<line x1="18.8" y1="16" x2="15.8" y2="7.5" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="round"/>' +
    '<path d="M14.5 6.5h2.2l.8 1.8" stroke="#cbd5e1" stroke-width="1.2" stroke-linecap="round" fill="none"/>' +
    '<circle cx="14.5" cy="6.5" r="0.8" fill="#1e293b"/>' +
    '<path d="M11 9.5c.5-.8 1.4-1.3 2.4-1.3h2.4l1.2 2.8h-4.5L11 9.5z" fill="#ef4444"/>' +
    '<path d="M12.2 8.5h2.8l.8 1.8h-3z" fill="#f87171"/>' +
    '<path d="M7.8 11.2c.4-.7 1.2-1.2 2-1.2h2l-.8 1.8H8.2c-.3 0-.5-.3-.4-.6z" fill="#1e293b"/>' +
    '<path d="M6 12.5l2.2-2.2h1.5l-1 2.2H6z" fill="#dc2626"/>' +
    '<circle cx="18" cy="8.2" r="1.1" fill="#fde047"/>' +
    '<path d="M9 16.2l3.5-1.2h3.5" stroke="#64748b" stroke-width="1" stroke-linecap="round"/>',

  // 3. AUTO: Iconic Indian Auto-Rickshaw / Tuk-Tuk (Signature Taxi Yellow Canopy + Forest Green Body)
  auto:
    '<circle cx="5.5" cy="17.2" r="2.5" fill="#0f172a"/>' +
    '<circle cx="5.5" cy="17.2" r="1.1" fill="#94a3b8"/>' +
    '<circle cx="17.5" cy="17" r="3.2" fill="#0f172a"/>' +
    '<circle cx="17.5" cy="17" r="1.4" fill="#94a3b8"/>' +
    '<path d="M3.2 14.5l1.6-4.5h2.5v5.5H3.6c-.3 0-.5-.4-.4-1z" fill="#15803d"/>' +
    '<path d="M9.5 13.5h7.8c.8 0 1.5.6 1.7 1.4l.4 1.8c.1.4-.2.8-.7.8H8.5v-3.2c0-.5.4-.8 1-.8z" fill="#16a34a"/>' +
    '<path d="M5.5 8.2l1.6-3.8c.4-.9 1.3-1.4 2.2-1.4h6.5c1.8 0 3.2 1.3 3.5 3l.6 4.5c.1.7-.4 1.3-1.1 1.3H17l-.8-4.2c-.2-.9-.9-1.6-1.8-1.6H9.5c-.8 0-1.5.5-1.8 1.3L6.8 9.5H5.5c-.4 0-.6-.6-.4-.9l.4-.4z" fill="#eab308"/>' +
    '<path d="M8.5 3.5h6.5c1.4 0 2.5.8 2.9 2l.3 2.2H9.2L8.5 3.5z" fill="#fde047"/>' +
    '<path d="M6 7.5l1 3.5h2.2L8 7.5H6z" fill="#0f172a"/>' +
    '<polygon points="6.3,8 7.8,8 8.4,10.5 6.9,10.5" fill="#94a3b8" opacity="0.7"/>' +
    '<rect x="9.5" y="6.8" width="6.2" height="6.5" rx="0.5" fill="#0f172a"/>' +
    '<rect x="13.2" y="11" width="2.2" height="2" rx="0.4" fill="#eab308"/>' +
    '<line x1="9.5" y1="11.5" x2="13.2" y2="11.5" stroke="#cbd5e1" stroke-width="0.8"/>' +
    '<circle cx="3.2" cy="12.2" r="1" fill="#fde047"/>',

  // 4. VAN: Modern Delivery Van (Courier Amber/Orange, Polar White Roof, Tinted Glass)
  van:
    '<circle cx="6.5" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="6.5" cy="17" r="1.3" fill="#cbd5e1"/>' +
    '<circle cx="17.5" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="17.5" cy="17" r="1.3" fill="#cbd5e1"/>' +
    '<path d="M1.5 7.5c0-1.1.9-2 2-2h11.2c.8 0 1.5.4 1.9 1.1l2.8 4.6c.3.5.5 1.1.5 1.7v3.6c0 .6-.4 1-1 1h-1.4a3.5 3.5 0 0 0-6.4 0H9.4a3.5 3.5 0 0 0-6.4 0H1.5c-.6 0-1-.4-1-1v-9z" fill="#ea580c"/>' +
    '<path d="M3.5 5.5h11c.6 0 1.2.3 1.5.8l1 1.7H3.5c-1.1 0-2 .9-2 2v-2.5c0-1.1.9-2 2-2z" fill="#f8fafc"/>' +
    '<rect x="1.5" y="12" width="13.5" height="1.8" fill="#fb923c"/>' +
    '<path d="M14.5 6.8h-4v4.5h5.8l-1.8-4.5z" fill="#0f172a"/>' +
    '<polygon points="12.5,7.5 14,7.5 15.2,10.5 13.5,10.5" fill="#38bdf8" opacity="0.35"/>' +
    '<line x1="9" y1="6.8" x2="9" y2="16.5" stroke="#9a3412" stroke-width="0.7"/>' +
    '<path d="M19.8 12.8h1.2v1.8h-1.5c-.2 0-.4-.2-.4-.4v-1c0-.2.3-.4.7-.4z" fill="#fef08a"/>',

  // 5. TRUCK: Heavy Freight Logistics Truck (Industrial Indigo Cab, Crisp White Cargo Box)
  truck:
    '<circle cx="6.5" cy="17.2" r="2.8" fill="#0f172a"/>' +
    '<circle cx="6.5" cy="17.2" r="1.3" fill="#94a3b8"/>' +
    '<circle cx="18" cy="17.2" r="2.8" fill="#0f172a"/>' +
    '<circle cx="18" cy="17.2" r="1.3" fill="#94a3b8"/>' +
    '<rect x="5" y="15" width="14" height="2" fill="#334155"/>' +
    '<rect x="10.5" y="14" width="3.5" height="2" rx="0.4" fill="#64748b"/>' +
    '<rect x="1.5" y="4.5" width="12.5" height="11.5" rx="1.2" fill="#f8fafc"/>' +
    '<rect x="1.5" y="4.5" width="12.5" height="11.5" rx="1.2" stroke="#cbd5e1" stroke-width="0.8" fill="none"/>' +
    '<line x1="4.5" y1="5.5" x2="4.5" y2="15" stroke="#e2e8f0" stroke-width="1"/>' +
    '<line x1="7.7" y1="5.5" x2="7.7" y2="15" stroke="#e2e8f0" stroke-width="1"/>' +
    '<line x1="10.9" y1="5.5" x2="10.9" y2="15" stroke="#e2e8f0" stroke-width="1"/>' +
    '<path d="M15 9h3.5c.8 0 1.5.4 1.9 1.1l1.8 3c.2.4.3.8.3 1.3v2.1c0 .6-.4 1-1 1h-1a3.5 3.5 0 0 0-6.5 0H15V9z" fill="#4338ca"/>' +
    '<path d="M15 8.5h3.5c.9 0 1.6.4 2.1 1.2l1.6 2.6H15V8.5z" fill="#6366f1"/>' +
    '<path d="M16 10h2.8l1.4 2.6H16V10z" fill="#0f172a"/>' +
    '<rect x="21" y="14.5" width="1.2" height="2" fill="#e2e8f0"/>' +
    '<circle cx="21" cy="13.5" r="0.9" fill="#fde047"/>',

  // 6. BUS: Modern City Transit Coach (Metro Teal, Panoramic Tinted Windows, Amber Header)
  bus:
    '<circle cx="6" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="6" cy="17" r="1.3" fill="#cbd5e1"/>' +
    '<circle cx="18" cy="17" r="2.8" fill="#1e293b"/>' +
    '<circle cx="18" cy="17" r="1.3" fill="#cbd5e1"/>' +
    '<path d="M1.5 6c0-1.1.9-2 2-2h17c1.1 0 2 .9 2 2v10c0 .6-.4 1-1 1h-1.4a3.5 3.5 0 0 0-6.4 0H9.8a3.5 3.5 0 0 0-6.4 0H1.5c-.6 0-1-.4-1-1V6z" fill="#0d9488"/>' +
    '<path d="M3.5 4h17c.8 0 1.5.7 1.5 1.5v1.2H2V5.5C2 4.7 2.7 4 3.5 4z" fill="#f8fafc"/>' +
    '<rect x="1.5" y="14" width="21" height="1.2" fill="#14b8a6"/>' +
    '<rect x="3.2" y="6.2" width="3.4" height="5" rx="0.5" fill="#0f172a"/>' +
    '<rect x="7.4" y="6.2" width="3.4" height="5" rx="0.5" fill="#0f172a"/>' +
    '<rect x="11.6" y="6.2" width="3.4" height="5" rx="0.5" fill="#0f172a"/>' +
    '<path d="M15.8 6.2h3.5c.6 0 1.1.4 1.3 1l.8 3.5c.1.4 0 .8-.3 1.1-.2.2-.5.4-.8.4h-4.5V6.2z" fill="#0f172a"/>' +
    '<rect x="17" y="4.5" width="4" height="1.2" rx="0.3" fill="#f59e0b"/>' +
    '<circle cx="21.5" cy="13.5" r="0.9" fill="#fde047"/>',
};

/**
 * The marker glyph as an SVG string.
 *
 * Rotates with `course` when `rotate` is true (map.ts's `iconFor` gates
 * this on the fix being recent/trustworthy -- see `showHeading` there) so
 * the vehicle itself visibly faces the way it is heading, the way a real
 * vehicle on a real road does. Drawn side-on, front to the east at rest
 * (see the wheel/light coordinates in SHAPES), not top-down facing north,
 * so a compass course needs a -90 correction before it's applied.
 */
export function vehicleSvg(icon: VehicleIcon, course = 0, rotate = false): string {
  const shape = SHAPES[icon] ?? SHAPES[DEFAULT_VEHICLE_ICON];
  // The artwork is drawn side-on, front to the east (see the wheel/light
  // coordinates in SHAPES) -- not top-down facing north the way the outer
  // directional arrow is. Rotating it by the raw compass course would turn
  // its roofline toward the heading, not its actual front; -90 corrects for
  // that fixed rest pose before the compass rotation is applied.
  //
  // `rotate` alone gates this, not `course`'s truthiness -- a heading of
  // exactly due north is `course === 0`, which must still rotate (to -90,
  // facing the silhouette north) rather than being mistaken for "no course
  // data" and left in its unrotated, east-facing rest pose.
  const facing = course - 90;
  return (
    `<svg class="veh veh-${icon}" viewBox="0 0 24 24" aria-hidden="true"` +
    `${rotate ? ` style="rotate:${facing}deg"` : ''}>` +
    shape +
    '</svg>'
  );
}
