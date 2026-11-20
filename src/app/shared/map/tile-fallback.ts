/**
 * Automatic fallback for map sources.
 *
 * Every basemap here is a free, key-less provider (OpenStreetMap's own tile server, Esri's public
 * tiles, OpenTopoMap, OpenFreeMap). Any of them can start refusing us -- OpenStreetMap already blocks
 * traffic it flags. This module decides, from a stream of "a tile loaded / a tile failed" events,
 * when to give up on the source on screen and move to the next one in a fixed chain; the map
 * components only report events and act on the answer.
 *
 * Rules (kept here, pure, so they are unit-tested and the same on Android -- TileFallback.kt):
 * - Switch when, within a rolling 10 s window, there are at least 8 failures and no success since
 *   the first of them. One blip, or a few slow tiles among good ones, never switches.
 * - A 'fatal' event (the style or a whole source would not load at all) switches at once.
 * - The chain only moves forward, so a session never flips back and forth between two sources.
 * - The last source stays when everything has failed: nothing more is shown or tried.
 * - The source that worked is remembered for 30 minutes (per preferred source), so the next page
 *   load does not hit the failing one first; after that the preferred source is tried again.
 */

export type TileEvent = 'ok' | 'fail' | 'fatal';

/** The rolling window, the failures that fill it, and how long a switch is remembered. */
export const FAIL_WINDOW_MS = 10_000;
export const FAIL_LIMIT = 8;
export const REMEMBER_MS = 30 * 60_000;

export class TileFallback {
  private index: number;
  private failures: number[] = [];

  constructor(
    readonly chain: readonly string[],
    startAt = 0,
  ) {
    this.index = Math.min(Math.max(startAt, 0), Math.max(chain.length - 1, 0));
  }

  /** The source in use now. */
  get current(): string {
    return this.chain[this.index];
  }

  /** Nothing left to fall back to. */
  get exhausted(): boolean {
    return this.index >= this.chain.length - 1;
  }

  /** Feed one event; returns the source to switch to now, or null to stay. */
  report(event: TileEvent, at: number): string | null {
    if (event === 'ok') {
      this.failures = [];
      return null;
    }
    if (event === 'fail') {
      this.failures = this.failures.filter((t) => at - t <= FAIL_WINDOW_MS);
      this.failures.push(at);
      if (this.failures.length < FAIL_LIMIT) {
        return null;
      }
    }
    return this.advance();
  }

  private advance(): string | null {
    this.failures = [];
    if (this.exhausted) {
      return null;
    }
    this.index += 1;
    return this.chain[this.index];
  }
}

/**
 * Leaflet's basemaps, preferred first. All key-less, and each chain ends on something different
 * from where it starts, so one provider being blocked never takes the whole chain with it.
 */
const LEAFLET_CHAINS: Record<string, readonly string[]> = {
  Streets: ['Streets', 'Light', 'Satellite', 'Terrain'],
  Light: ['Light', 'Streets', 'Satellite'],
  Dark: ['Dark', 'Streets', 'Satellite'],
  Satellite: ['Satellite', 'Streets', 'Light'],
  Terrain: ['Terrain', 'Streets', 'Light'],
};

/** The chain for the basemap on screen; a configured custom provider falls back to Streets, then Light. */
export function leafletChain(preferred: string, custom: string | null = null): string[] {
  const chain = preferred === custom ? [preferred, 'Streets', 'Light'] : (LEAFLET_CHAINS[preferred] ?? [preferred, 'Streets', 'Light']);
  return [...new Set(chain)];
}

/** The two renderers as a chain: MapLibre's vector tiles, then Leaflet's raster ones. */
export const ENGINE_CHAIN = ['maplibre', 'leaflet'] as const;

/** Where a switch is remembered: sessionStorage in the browser, anything with these in a test. */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const MEMORY_KEY = 'gps.mapSource.v1';

type Memory = Record<string, { source: string; at: number }>;

function read(store: KeyValueStore): Memory {
  try {
    const parsed: unknown = JSON.parse(store.get(MEMORY_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Memory) : {};
  } catch {
    return {};
  }
}

/** Note that `preferred` failed and `source` is what worked instead. */
export function rememberSource(store: KeyValueStore, preferred: string, source: string, at: number): void {
  try {
    store.set(MEMORY_KEY, JSON.stringify({ ...read(store), [preferred]: { source, at } }));
  } catch {
    /* private browsing: the fallback lasts for this page only */
  }
}

/** What worked instead of `preferred` in the last 30 minutes, if it is still one of `chain`. */
export function rememberedSource(
  store: KeyValueStore,
  preferred: string,
  at: number,
  chain: readonly string[] = [],
): string | null {
  const entry = read(store)[preferred];
  if (!entry || typeof entry.at !== 'number' || at - entry.at > REMEMBER_MS || at < entry.at) {
    return null;
  }
  return chain.includes(entry.source) && entry.source !== preferred ? entry.source : null;
}

/** Forget it, e.g. because the person chose a source themselves. */
export function forgetSource(store: KeyValueStore, preferred: string): void {
  try {
    const memory = read(store);
    delete memory[preferred];
    store.set(MEMORY_KEY, JSON.stringify(memory));
  } catch {
    /* nothing to forget */
  }
}

/** sessionStorage as a KeyValueStore; every call is safe when storage is blocked. */
export function browserStore(): KeyValueStore {
  return {
    get: (key) => {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        /* blocked */
      }
    },
    remove: (key) => {
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* blocked */
      }
    },
  };
}
