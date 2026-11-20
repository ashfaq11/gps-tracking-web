import {
  FAIL_LIMIT,
  FAIL_WINDOW_MS,
  KeyValueStore,
  REMEMBER_MS,
  TileFallback,
  forgetSource,
  leafletChain,
  rememberSource,
  rememberedSource,
} from './tile-fallback';

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    get: (k) => data.get(k) ?? null,
    set: (k, v) => void data.set(k, v),
    remove: (k) => void data.delete(k),
  };
}

describe('TileFallback', () => {
  it('stays put on a few failed tiles', () => {
    const fb = new TileFallback(['a', 'b', 'c']);
    for (let i = 0; i < FAIL_LIMIT - 1; i++) {
      expect(fb.report('fail', 1000 + i)).toBeNull();
    }
    expect(fb.current).toBe('a');
  });

  it('switches on the eighth failure inside the window', () => {
    const fb = new TileFallback(['a', 'b', 'c']);
    let switched: string | null = null;
    for (let i = 0; i < FAIL_LIMIT; i++) {
      switched = fb.report('fail', 1000 + i * 100);
    }
    expect(switched).toBe('b');
    expect(fb.current).toBe('b');
  });

  it('a success clears the count, so mixed good and bad tiles never switch', () => {
    const fb = new TileFallback(['a', 'b']);
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < FAIL_LIMIT - 1; i++) {
        expect(fb.report('fail', round * 1000 + i)).toBeNull();
      }
      expect(fb.report('ok', round * 1000 + 500)).toBeNull();
    }
    expect(fb.current).toBe('a');
  });

  it('failures older than the window do not count', () => {
    const fb = new TileFallback(['a', 'b']);
    for (let i = 0; i < FAIL_LIMIT - 1; i++) {
      fb.report('fail', i);
    }
    expect(fb.report('fail', FAIL_WINDOW_MS + 5000)).toBeNull();
    expect(fb.current).toBe('a');
  });

  it('a fatal event switches at once', () => {
    const fb = new TileFallback(['maplibre', 'leaflet']);
    expect(fb.report('fatal', 0)).toBe('leaflet');
  });

  it('only moves forward and stays on the last source when everything has failed', () => {
    const fb = new TileFallback(['a', 'b']);
    expect(fb.report('fatal', 0)).toBe('b');
    expect(fb.exhausted).toBe(true);
    expect(fb.report('fatal', 10)).toBeNull();
    for (let i = 0; i < FAIL_LIMIT * 2; i++) {
      expect(fb.report('fail', 20 + i)).toBeNull();
    }
    expect(fb.current).toBe('b');
  });

  it('can start part-way along the chain', () => {
    const fb = new TileFallback(['a', 'b', 'c'], 1);
    expect(fb.current).toBe('b');
    expect(fb.report('fatal', 0)).toBe('c');
  });
});

describe('leafletChain', () => {
  it('starts with the preferred source and never repeats one', () => {
    for (const name of ['Streets', 'Light', 'Dark', 'Satellite', 'Terrain', 'Anything']) {
      const chain = leafletChain(name);
      expect(chain[0]).toBe(name);
      expect(new Set(chain).size).toBe(chain.length);
      expect(chain.length).toBeGreaterThan(1);
    }
  });

  it('puts Streets first behind Esri and ends on something that is not OpenStreetMap', () => {
    expect(leafletChain('Streets')).toEqual(['Streets', 'Light', 'Satellite', 'Terrain']);
  });

  it('a configured provider falls back to Streets, then Light', () => {
    expect(leafletChain('MapTiler', 'MapTiler')).toEqual(['MapTiler', 'Streets', 'Light']);
  });
});

describe('remembering a switch', () => {
  const chain = ['Streets', 'Light', 'Satellite'];

  it('remembers what worked for 30 minutes, then tries the preferred source again', () => {
    const store = memoryStore();
    rememberSource(store, 'Streets', 'Light', 1_000);
    expect(rememberedSource(store, 'Streets', 1_000 + REMEMBER_MS - 1, chain)).toBe('Light');
    expect(rememberedSource(store, 'Streets', 1_000 + REMEMBER_MS + 1, chain)).toBeNull();
  });

  it('is kept per preferred source', () => {
    const store = memoryStore();
    rememberSource(store, 'Streets', 'Light', 0);
    expect(rememberedSource(store, 'Dark', 10, ['Dark', 'Streets'])).toBeNull();
  });

  it('ignores a remembered source that is not in the chain, and a corrupt store', () => {
    const store = memoryStore();
    rememberSource(store, 'Streets', 'Gone', 0);
    expect(rememberedSource(store, 'Streets', 10, chain)).toBeNull();
    store.set('gps.mapSource.v1', '{not json');
    expect(rememberedSource(store, 'Streets', 10, chain)).toBeNull();
  });

  it('can be forgotten', () => {
    const store = memoryStore();
    rememberSource(store, 'Streets', 'Light', 0);
    forgetSource(store, 'Streets');
    expect(rememberedSource(store, 'Streets', 10, chain)).toBeNull();
  });
});
