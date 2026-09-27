import type { Coords, DoneCallback, TileLayer, TileLayerOptions } from 'leaflet';

import { cachedTileUrl, tileCacheAvailable } from '../../core/tile-cache';

type LeafletModule = typeof import('leaflet');

/**
 * L.tileLayer, but each tile comes from the on-device cache when it has one
 * (see core/tile-cache.ts) and is stored there the first time it loads.
 *
 * createTile mirrors Leaflet's own -- same load/error wiring, so fading,
 * `tileload`/`tileerror` and errorTileUrl all behave as before -- except
 * that the image's src is set once the cache has answered. If it cannot
 * (no Cache Storage, a network error, a tile server that sends no CORS
 * headers) the tile falls back to the plain URL, exactly as without this.
 */
export function cachedTileLayer(L: LeafletModule, url: string, options: TileLayerOptions = {}): TileLayer {
  if (!tileCacheAvailable()) {
    return L.tileLayer(url, options);
  }
  // extend()'s typings describe a no-argument constructor; the class it
  // returns takes TileLayer's own (url, options).
  const CachedTileLayer = L.TileLayer.extend({
    createTile(this: CachedLayerInternals, coords: Coords, done: DoneCallback): HTMLElement {
      const tile = document.createElement('img');
      L.DomEvent.on(tile, 'load', L.Util.bind(this._tileOnLoad, this, done, tile));
      L.DomEvent.on(tile, 'error', L.Util.bind(this._tileOnError, this, done, tile));
      tile.alt = '';
      tile.setAttribute('role', 'presentation');

      const src = this.getTileUrl(coords);
      cachedTileUrl(src).then(
        (objectUrl) => {
          // Leaflet gives a tile it abandoned (zoomed past before it
          // loaded) a blank src; one that already has a src is not ours to
          // fill any more.
          if (tile.getAttribute('src')) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          const revoke = () => URL.revokeObjectURL(objectUrl);
          tile.addEventListener('load', revoke, { once: true });
          tile.addEventListener('error', revoke, { once: true });
          tile.src = objectUrl;
        },
        () => {
          if (!tile.getAttribute('src')) {
            tile.src = src;
          }
        },
      );
      return tile;
    },
  }) as unknown as new (url: string, options?: TileLayerOptions) => TileLayer;
  return new CachedTileLayer(url, options);
}

/** The parts of L.TileLayer createTile needs that its public typings omit. */
interface CachedLayerInternals {
  getTileUrl(coords: Coords): string;
  _tileOnLoad(done: DoneCallback, tile: HTMLElement): void;
  _tileOnError(done: DoneCallback, tile: HTMLElement, error: Event): void;
}
