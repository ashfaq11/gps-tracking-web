import { simplify } from './road-snap';

/**
 * The waypoint-reduction step feeding OSRM's Route request -- see
 * road-snap.ts's `simplify` doc comment for why an even stride through a
 * long trail let OSRM pick an alternate road between two points that were
 * actually several turns apart.
 */
describe('road-snap — simplify', () => {
  it('keeps every point when already within budget', () => {
    const points: [number, number][] = [
      [12.97, 77.59],
      [12.971, 77.591],
      [12.972, 77.592],
    ];
    expect(simplify(points, 10)).toEqual(points);
  });

  it('keeps a real turn rather than striding past it', () => {
    // A long straight run north, then a sharp turn east. An even stride
    // over this many points would very likely land its few kept samples
    // on the straight run and miss the corner entirely; RDP must not.
    const points: [number, number][] = [];
    for (let i = 0; i < 200; i++) {
      points.push([12.9 + i * 0.0005, 77.59]);
    }
    const corner: [number, number] = [12.9 + 199 * 0.0005, 77.59];
    for (let i = 1; i <= 50; i++) {
      points.push([corner[0], 77.59 + i * 0.0005]);
    }

    const result = simplify(points, 20);
    expect(result.length).toBeLessThanOrEqual(20);
    expect(result[0]).toEqual(points[0]);
    expect(result[result.length - 1]).toEqual(points[points.length - 1]);

    // Some kept point should sit right at (or immediately next to) the
    // corner -- proof the turn survived simplification instead of being
    // strided past.
    const nearCorner = result.some(
      ([lat, lon]) => Math.abs(lat - corner[0]) < 0.0006 && Math.abs(lon - corner[1]) < 0.0006,
    );
    expect(nearCorner).toBe(true);
  });

  it('always returns at most max points, even on a degenerate curve', () => {
    // A gentle, uniform curve: never far enough from any chord to clear a
    // reasonable epsilon quickly, the case the even-stride fallback exists
    // for.
    const points: [number, number][] = [];
    for (let i = 0; i < 500; i++) {
      const t = i / 499;
      points.push([12.9 + Math.sin(t * Math.PI) * 0.01, 77.59 + t * 0.05]);
    }

    const result = simplify(points, 30);
    expect(result.length).toBeLessThanOrEqual(30);
    expect(result[0]).toEqual(points[0]);
    expect(result[result.length - 1]).toEqual(points[points.length - 1]);
  });
});
