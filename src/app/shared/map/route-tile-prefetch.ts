import { cachedTileUrl, tileCacheAvailable } from '../../core/tile-cache';

export interface TileCoord {
  x: number;
  y: number;
  z: number;
}

/**
 * The tiles at `zoom` that a camera following this route will show: every
 * tile the route passes through plus one on each side, in route order (so
 * the start of a replay is covered first), at most `max` of them.
 */
export function routeTiles(
  points: readonly (readonly [number, number])[],
  zoom: number,
  max: number,
): TileCoord[] {
  const n = 2 ** zoom;
  const seen = new Set<string>();
  const out: TileCoord[] = [];
  const toTile = ([lat, lng]: readonly [number, number]): [number, number] => {
    const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
    return [
      ((lng + 180) / 360) * n,
      ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
    ];
  };
  const add = (fx: number, fy: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = (((Math.floor(fx) + dx) % n) + n) % n;
        const y = Math.floor(fy) + dy;
        const key = `${x}/${y}`;
        if (y < 0 || y >= n || seen.has(key)) {
          continue;
        }
        seen.add(key);
        out.push({ x, y, z: zoom });
        if (out.length >= max) {
          return true;
        }
      }
    }
    return false;
  };
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = toTile(points[i]);
    if (i === 0) {
      if (add(x1, y1)) return out;
      continue;
    }
    const [x0, y0] = toTile(points[i - 1]);
    // Sample the segment at least twice per tile it crosses, so a long
    // straight stretch between two fixes is not skipped over.
    const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2);
    for (let s = 1; s <= steps; s++) {
      if (add(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps)) return out;
    }
    if (steps === 0 && add(x1, y1)) return out;
  }
  return out;
}

/** A tile URL exactly as Leaflet's TileLayer builds it, so a prefetched
 * tile is the same cache entry the layer later asks for. */
export function tileUrl(template: string, tile: TileCoord, subdomains = 'abc'): string {
  const s = subdomains[Math.abs(tile.x + tile.y) % subdomains.length];
  return template
    .replace('{s}', s)
    .replace('{z}', String(tile.z))
    .replace('{x}', String(tile.x))
    .replace('{y}', String(tile.y))
    .replace('{r}', '');
}

/**
 * Put these tiles into the device's tile cache (core/tile-cache.ts) a few
 * at a time, skipping any already there. Stops early once `cancelled()`
 * says so -- a different route or page. Failures are ignored: the layer
 * simply loads that tile itself when it gets there.
 */
export async function prefetchTiles(
  urls: readonly string[],
  cancelled: () => boolean,
  concurrency = 4,
): Promise<void> {
  if (!tileCacheAvailable()) {
    return;
  }
  let next = 0;
  const worker = async () => {
    while (next < urls.length && !cancelled()) {
      const url = urls[next++];
      try {
        URL.revokeObjectURL(await cachedTileUrl(url));
      } catch {
        /* the layer will try this one itself */
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}
