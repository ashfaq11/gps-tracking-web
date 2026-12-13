/**
 * The History map's marks, drawn the way the Android app draws them
 * (android-native ui/map/MapLayers.kt), so both web map engines and the
 * phone show the same route: white arrowheads along the line, a small blue P pin on
 * every halt (long and merged ones too), and green and red teardrops on the
 * trip's two ends.
 */

export type HistoryMarkName = 'chevron' | 'start' | 'end' | 'park';

/** Size in CSS pixels; drawn at twice that for sharp screens. */
export const HISTORY_MARK_SIZE: Record<HistoryMarkName, readonly [number, number]> = {
  chevron: [12, 12],
  start: [24, 32],
  end: [24, 32],
  park: [36, 46],
};

export const HISTORY_MARK_RATIO = 2;

/** The route as the app draws it: a thin dark outline under a solid line, so it reads on light maps and satellite. */
export const ROUTE_WIDTH = 6;
export const ROUTE_CASING_WIDTH = 8;
export const ROUTE_CASING_COLOR = 'rgba(15, 23, 42, 0.6)';
export const GAP_COLOR = '#64748b';
export const GAP_WIDTH = 3;
/** A gap drawn along the likely road (road-gaps.ts): the route's solid blue, thin, so it reads as a guess. */
export const ROAD_GAP_COLOR = '#1a73e8';
export const ROAD_GAP_OPACITY = 1;
export const ROAD_GAP_WIDTH = 3;
/** Chevrons this far apart along the line, in screen pixels, and only from this (MapLibre) zoom in. */
export const ARROW_SPACING_PX = 110;
export const ARROW_MIN_ZOOM = 11;

/**
 * The P pin's scale at a MapLibre zoom (512px tiles; Leaflet's zoom is one
 * higher for the same view): kept small so it marks the spot without covering
 * the road, growing a little as the map zooms in.
 */
export function parkPinScale(maplibreZoom: number): number {
  const stops: [number, number][] = [
    [10, 0.25],
    [14, 0.32],
    [17, 0.42],
  ];
  if (maplibreZoom <= stops[0][0]) {
    return stops[0][1];
  }
  for (let i = 1; i < stops.length; i++) {
    const [z0, s0] = stops[i - 1];
    const [z1, s1] = stops[i];
    if (maplibreZoom <= z1) {
      return s0 + ((s1 - s0) * (maplibreZoom - z0)) / (z1 - z0);
    }
  }
  return stops[stops.length - 1][1];
}

const cache = new Map<HistoryMarkName, HTMLCanvasElement>();
const urls = new Map<HistoryMarkName, string>();

/** The mark drawn on a canvas, HISTORY_MARK_RATIO times its CSS size. */
export function historyMarkCanvas(name: HistoryMarkName): HTMLCanvasElement | null {
  const cached = cache.get(name);
  if (cached) {
    return cached;
  }
  const [w, h] = HISTORY_MARK_SIZE[name];
  const canvas = document.createElement('canvas');
  canvas.width = w * HISTORY_MARK_RATIO;
  canvas.height = h * HISTORY_MARK_RATIO;
  const c = canvas.getContext('2d');
  if (!c) {
    return null;
  }
  c.scale(HISTORY_MARK_RATIO, HISTORY_MARK_RATIO);
  if (name === 'chevron') {
    chevron(c);
  } else if (name === 'park') {
    park(c, w, h);
  } else {
    teardrop(c, w, h, name === 'start' ? '#34a853' : '#ea4335');
  }
  cache.set(name, canvas);
  return canvas;
}

/** The mark as an image address, for an <img>. */
export function historyMarkUrl(name: HistoryMarkName): string {
  let url = urls.get(name);
  if (!url) {
    url = historyMarkCanvas(name)?.toDataURL('image/png') ?? '';
    urls.set(name, url);
  }
  return url;
}

/**
 * One halt's mark as DOM: the P pin with its duration above it, clear of the
 * pin -- "45m", or "× 3 · 6h 20m" for several merged halts. Every halt gets
 * the same pin, however long; the anchor is the pin's tip, on the spot.
 */
export function haltMarkElement(duration: string, count: number | null | undefined): {
  element: HTMLElement;
  anchor: 'bottom';
} {
  const element = document.createElement('div');
  element.className = 'halt-mark halt-mark-pin';
  const caption = document.createElement('span');
  caption.className = 'halt-mark-caption';
  caption.textContent = haltPinCaption(duration, count);
  const pin = document.createElement('img');
  pin.className = 'halt-mark-icon';
  pin.alt = '';
  pin.src = historyMarkUrl('park');
  element.append(caption, pin);
  return { element, anchor: 'bottom' };
}

/** The caption over a halt's pin: its duration, or "× 3 · 6h 20m" for a merged group (the pin says P). */
export function haltPinCaption(duration: string, count: number | null | undefined): string {
  return count != null && count > 1 ? `× ${count} · ${duration}` : duration;
}

/**
 * The direction mark: a small filled white arrowhead with a dark blue edge, pointing along the
 * line. White on the blue route reads at a glance; the old blue outline chevron vanished into it.
 */
function chevron(c: CanvasRenderingContext2D): void {
  c.beginPath();
  c.moveTo(3, 2.5);
  c.lineTo(9.5, 6);
  c.lineTo(3, 9.5);
  c.lineTo(4.8, 6);
  c.closePath();
  c.lineJoin = 'round';
  c.fillStyle = '#ffffff';
  c.fill();
  c.strokeStyle = '#0c4a6e';
  c.lineWidth = 1;
  c.stroke();
}

/** The drop shape the pins share: a circle of radius r whose lower sides run to a point at the bottom centre. */
function drop(c: CanvasRenderingContext2D, w: number, h: number, r: number): { cx: number; cy: number } {
  const cx = w / 2;
  const cy = r + 1.5;
  c.beginPath();
  c.moveTo(cx, h - 1);
  c.lineTo(cx - r * 0.87, cy + r * 0.5);
  c.arc(cx, cy, r, (150 * Math.PI) / 180, (30 * Math.PI) / 180);
  c.closePath();
  return { cx, cy };
}

function teardrop(c: CanvasRenderingContext2D, w: number, h: number, fill: string): void {
  const { cx, cy } = drop(c, w, h, 10);
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = '#ffffff';
  c.lineWidth = 1.6;
  c.lineJoin = 'round';
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, 3.6, 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();
}

function park(c: CanvasRenderingContext2D, w: number, h: number): void {
  const { cx, cy } = drop(c, w, h, 16);
  const gradient = c.createLinearGradient(0, 0, 0, h);
  gradient.addColorStop(0, '#00c2ff');
  gradient.addColorStop(1, '#0a5cff');
  c.fillStyle = gradient;
  c.fill();
  c.strokeStyle = '#e5e7eb';
  c.lineWidth = 1.2;
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, 11, 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();
  c.beginPath();
  c.arc(cx, cy, 8.6, 0, Math.PI * 2);
  c.fillStyle = '#34699a';
  c.fill();
  c.fillStyle = '#ffffff';
  c.font = 'bold 14px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('P', cx, cy + 0.5);
}
