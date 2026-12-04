import type { Map as MlMap } from 'maplibre-gl';

/**
 * The vector base map's roads come out thinner than the Leaflet (OSM Carto)
 * tiles at the same ground scale. These factors, by MapLibre zoom, widen every
 * road line and its casing so roads read about 18% wider than Leaflet's.
 */
const ROAD_FACTORS: [number, number][] = [
  [10, 1.2],
  [13, 1.6],
  [15, 2.1],
  [16, 2.4],
];

/** Lines left as the style draws them: rail, ferries, lifts and footpaths. */
const SKIP = /rail|ferry|aerialway|cable|path|pier|transit/;

const widened = new WeakSet<object>();

export function roadFactor(zoom: number): number {
  const first = ROAD_FACTORS[0];
  const last = ROAD_FACTORS[ROAD_FACTORS.length - 1];
  if (zoom <= first[0]) {
    return first[1];
  }
  if (zoom >= last[0]) {
    return last[1];
  }
  for (let i = 1; i < ROAD_FACTORS.length; i++) {
    const [z1, f1] = ROAD_FACTORS[i];
    const [z0, f0] = ROAD_FACTORS[i - 1];
    if (zoom <= z1) {
      return f0 + ((f1 - f0) * (zoom - z0)) / (z1 - z0);
    }
  }
  return last[1];
}

function scaleValue(value: unknown, factor: number): unknown {
  if (typeof value === 'number') {
    return Math.round(value * factor * 100) / 100;
  }
  return ['*', value, factor];
}

/** Returns the widened width, or null when the width is not zoom-driven. */
export function widenWidth(width: unknown): unknown | null {
  if (Array.isArray(width) && width[0] === 'interpolate' && Array.isArray(width[2]) && width[2][0] === 'zoom') {
    const out = width.slice(0, 3);
    for (let i = 3; i + 1 < width.length; i += 2) {
      const zoom = width[i] as number;
      out.push(zoom, scaleValue(width[i + 1], roadFactor(zoom)));
    }
    return out;
  }
  if (width && typeof width === 'object' && Array.isArray((width as { stops?: unknown }).stops)) {
    const fn = width as { stops: [number, number][] };
    return {
      ...fn,
      stops: fn.stops.map(([zoom, value]) => [zoom, typeof value === 'number' ? Math.round(value * roadFactor(zoom) * 100) / 100 : value]),
    };
  }
  if (typeof width === 'number') {
    return ['interpolate', ['linear'], ['zoom'], ...ROAD_FACTORS.flatMap(([z, f]) => [z, width * f])];
  }
  return null;
}

/** Widens the road lines of the style that just loaded, once per style. */
export function widenRoads(map: MlMap): void {
  const style = (map as unknown as { style?: object }).style;
  if (!style || widened.has(style)) {
    return;
  }
  let layers: ReturnType<MlMap['getStyle']>['layers'] = [];
  try {
    layers = map.getStyle()?.layers ?? [];
  } catch {
    return;
  }
  if (!layers.length) {
    return; // Not parsed yet: 'style.load' will call again.
  }
  widened.add(style);
  for (const layer of layers) {
    if (layer.type !== 'line' || (layer as { 'source-layer'?: string })['source-layer'] !== 'transportation' || SKIP.test(layer.id)) {
      continue;
    }
    const next = widenWidth(map.getPaintProperty(layer.id, 'line-width'));
    if (next !== null) {
      try {
        map.setPaintProperty(layer.id, 'line-width', next as never);
      } catch {
        // One odd layer must not stop the rest, or the map.
      }
    }
  }
}
