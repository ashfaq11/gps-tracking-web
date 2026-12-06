import { TILE_CACHE, cachedTileUrl, clearTileCache, trimTileCache } from './tile-cache';

/** Just enough of Cache Storage for the tile cache, in memory. */
class MemoryCache {
  readonly entries = new Map<string, Response>();
  async match(url: string) {
    return this.entries.get(url)?.clone();
  }
  async put(url: string, response: Response) {
    this.entries.delete(url); // re-writing moves a key to the end, as real caches do
    this.entries.set(url, response);
  }
  async keys() {
    return [...this.entries.keys()].map((url) => new Request(url));
  }
  async delete(request: Request | string) {
    return this.entries.delete(typeof request === 'string' ? request : request.url);
  }
}

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 27);
const URL_A = 'https://tiles.example/1/2/3.png';

describe('tile cache', () => {
  let cache: MemoryCache;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    cache = new MemoryCache();
    vi.stubGlobal('caches', {
      open: async (name: string) => {
        expect(name).toBe(TILE_CACHE);
        return cache;
      },
      delete: async () => cache.entries.clear() ?? true,
    });
    fetchMock = vi.fn(async () => new Response(new Uint8Array([112, 110, 103]), { headers: { 'Content-Type': 'image/png' } }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:tile');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches and stores a tile the first time', async () => {
    expect(await cachedTileUrl(URL_A, NOW)).toBe('blob:tile');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Written in the background, after the tile is already on screen.
    await vi.waitFor(() => expect(cache.entries.has(URL_A)).toBe(true));
  });

  it('serves a stored tile without the network', async () => {
    await cachedTileUrl(URL_A, NOW);
    await cachedTileUrl(URL_A, NOW + DAY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a week-old tile at once and refreshes it for next time', async () => {
    await cachedTileUrl(URL_A, NOW);
    await cachedTileUrl(URL_A, NOW + 8 * DAY);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('falls back to an expired tile when the network is down', async () => {
    await cachedTileUrl(URL_A, NOW);
    fetchMock.mockRejectedValue(new TypeError('offline'));
    expect(await cachedTileUrl(URL_A, NOW + 40 * DAY)).toBe('blob:tile');
  });

  it('rejects when a tile cannot be read, so the layer loads it plainly', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 404 }));
    await expect(cachedTileUrl(URL_A, NOW)).rejects.toThrow();
    expect(cache.entries.size).toBe(0);
  });

  it('drops the oldest tiles past the cap', async () => {
    for (const n of [1, 2, 3, 4]) {
      await cache.put(`https://tiles.example/${n}.png`, new Response('x'));
    }
    expect(await trimTileCache(cache as unknown as Cache, 2)).toBe(2);
    expect([...cache.entries.keys()]).toEqual(['https://tiles.example/3.png', 'https://tiles.example/4.png']);
  });

  it('does not write back a tile that was still downloading when cleared', async () => {
    let release!: () => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(new Response(new Uint8Array([112, 110, 103])));
        }),
    );
    const pending = cachedTileUrl(URL_A, NOW);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await clearTileCache();
    release();
    expect(await pending).toBe('blob:tile');
    expect(cache.entries.size).toBe(0);
  });

  it('empties on clear', async () => {
    await cachedTileUrl(URL_A, NOW);
    await clearTileCache();
    expect(cache.entries.size).toBe(0);
  });
});
