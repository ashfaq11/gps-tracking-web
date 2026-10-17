import { routeTiles, tileUrl } from './route-tile-prefetch';

describe('routeTiles', () => {
  it('covers the tile under a point and its eight neighbours', () => {
    const tiles = routeTiles([[12.97, 77.59]], 16, 100);
    expect(tiles.length).toBe(9);
    const xs = new Set(tiles.map((t) => t.x));
    const ys = new Set(tiles.map((t) => t.y));
    expect(xs.size).toBe(3);
    expect(ys.size).toBe(3);
    expect(tiles.every((t) => t.z === 16)).toBe(true);
  });

  it('follows a long straight segment without gaps, in route order', () => {
    // ~11 km east along one latitude: ~19 tiles wide at zoom 16.
    const tiles = routeTiles(
      [
        [12.97, 77.5],
        [12.97, 77.6],
      ],
      16,
      1000,
    );
    const middleRow = tiles.filter((t) => t.y === tiles[4].y).map((t) => t.x);
    const span = Math.max(...middleRow) - Math.min(...middleRow) + 1;
    expect(new Set(middleRow).size).toBe(span); // no column skipped
    expect(tiles[0].x).toBeLessThan(tiles[tiles.length - 1].x); // starts at the start
  });

  it('stops at the cap', () => {
    const tiles = routeTiles(
      [
        [12.9, 77.5],
        [13.1, 77.7],
      ],
      16,
      50,
    );
    expect(tiles.length).toBe(50);
  });
});

describe('tileUrl', () => {
  it('fills the template the way Leaflet does', () => {
    expect(tileUrl('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { x: 5, y: 7, z: 16 })).toBe(
      'https://tile.openstreetmap.org/16/5/7.png',
    );
    expect(tileUrl('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { x: 5, y: 7, z: 16 })).toBe(
      'https://a.tile.opentopomap.org/16/5/7.png', // (5 + 7) % 3 = 0 -> 'a'
    );
    expect(tileUrl('https://x/tile/{z}/{y}/{x}', { x: 5, y: 7, z: 3 })).toBe('https://x/tile/3/7/5');
  });
});
