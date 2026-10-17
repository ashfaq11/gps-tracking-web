/**
 * Map tiles kept on the device, so an area already looked at loads from disk
 * instead of the network -- instantly, on a weak connection, or offline.
 *
 * The page's own Cache Storage, not a service worker: the app's worker is
 * only registered once someone turns push on, and the Android app has none
 * at all, while `caches` works in both (Capacitor serves the app from a
 * secure origin).
 *
 * Only tiles someone actually viewed are stored. Bulk pre-downloading an
 * area is against OpenStreetMap's tile policy and Esri's terms, and is not
 * what this does.
 *
 * Bounded: at most MAX_TILES (oldest dropped first) and none older than
 * MAX_AGE_MS; a tile past REFRESH_AFTER_MS is shown from the cache and
 * quietly re-fetched for next time. Cleared on sign-out.
 */

export const TILE_CACHE = 'map-tiles-v1';
const MAX_TILES = 2000;
const MAX_AGE_MS = 30 * 24 * 60 * 60_000;
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60_000;
/** Trimming lists every key, so it runs every so many writes, not each. */
const TRIM_EVERY = 50;
const STORED_AT = 'x-tile-stored-at';

let writesSinceTrim = 0;
/** Bumped by clearTileCache: a fetch that began before a clear must not
 * write its tile back afterwards and re-create what sign-out removed. */
let generation = 0;

export function tileCacheAvailable(): boolean {
  try {
    return typeof caches !== 'undefined' && globalThis.isSecureContext !== false;
  } catch {
    return false;
  }
}

/**
 * An object URL for the tile at `url`: from the cache when there, otherwise
 * fetched, stored, then returned. Rejects if the tile cannot be read (no
 * cache, a network error, or a tile server without CORS) -- the caller then
 * loads `url` the ordinary way, so a tile never goes missing because of this.
 * The caller revokes the URL once the image has loaded.
 */
export async function cachedTileUrl(url: string, now = Date.now()): Promise<string> {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(url);
  if (hit) {
    const age = now - Number(hit.headers.get(STORED_AT) ?? 0);
    if (age < MAX_AGE_MS) {
      if (age > REFRESH_AFTER_MS) {
        void store(cache, url, now).catch(() => undefined);
      }
      return URL.createObjectURL(await hit.blob());
    }
    // Expired: fetch a fresh copy, but an old tile still beats a blank
    // square when the network is not there to replace it.
    try {
      return URL.createObjectURL(await store(cache, url, now));
    } catch {
      return URL.createObjectURL(await hit.blob());
    }
  }
  const blob = await store(cache, url, now);
  return URL.createObjectURL(blob);
}

async function store(cache: Cache, url: string, now: number): Promise<Blob> {
  const startedIn = generation;
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!response.ok) {
    throw new Error(`Tile ${response.status}`);
  }
  const blob = await response.blob();
  if (startedIn !== generation) {
    return blob; // shown, but not kept: the cache was cleared meanwhile
  }
  // Saved in the background: the tile goes on screen the moment it has
  // downloaded, not after the disk write, which on a phone's WebView can
  // take longer than the download itself.
  void cache
    .put(
      url,
      new Response(blob, {
        headers: {
          'Content-Type': response.headers.get('Content-Type') ?? 'image/png',
          [STORED_AT]: String(now),
        },
      }),
    )
    .then(() => {
      if (++writesSinceTrim >= TRIM_EVERY) {
        writesSinceTrim = 0;
        void trimTileCache(cache).catch(() => undefined);
      }
    })
    .catch(() => undefined);
  return blob;
}

/**
 * Drop the oldest tiles beyond MAX_TILES. Cache Storage lists keys in the
 * order they were written, and a refreshed tile is re-written, so the front
 * of the list is what has gone longest unrefreshed.
 */
export async function trimTileCache(cache?: Cache, max = MAX_TILES): Promise<number> {
  const target = cache ?? (await caches.open(TILE_CACHE));
  const keys = await target.keys();
  const excess = keys.slice(0, Math.max(0, keys.length - max));
  await Promise.all(excess.map((request) => target.delete(request)));
  return excess.length;
}

export async function clearTileCache(): Promise<void> {
  generation++;
  if (tileCacheAvailable()) {
    await caches.delete(TILE_CACHE);
  }
}
