import { implausibleLeg, simplify, worthSnapping } from './road-snap';

/**
 * The gate that keeps a dense trail away from the router entirely. Numbers
 * are the measured ones from device 866104051234004 -- see road-snap.ts's
 * MIN_SNAP_SPACING_METRES comment.
 */
describe('road-snap — worthSnapping', () => {
  /** A straight run of `count` fixes, `metres` apart, as 10 s reporting gives. */
  function trail(count: number, metres: number): [number, number][] {
    const degPerMetre = 1 / 111_320;
    return Array.from({ length: count }, (_, i) => [12.956, 77.71 + i * metres * degPerMetre]);
  }

  it('declines a trail already reporting every ~115 m', () => {
    // The real density: every 10 s at city speed. The straight line between
    // two such fixes IS the road, and snapping it produced 57% invented legs.
    expect(worthSnapping(trail(50, 115))).toBe(false);
  });

  it('declines even at the 90th-percentile spacing of that trail', () => {
    expect(worthSnapping(trail(50, 165))).toBe(false);
  });

  it('accepts a sparse trail, where straight lines really would cut corners', () => {
    // A fix every few minutes: the case snapping exists for.
    expect(worthSnapping(trail(20, 900))).toBe(true);
  });

  it('is not dragged over the line by one long pause in a dense trail', () => {
    // Median, not mean: a single 5 km gap in an otherwise 115 m trail must
    // not send the whole thing to the router.
    const points = trail(40, 115);
    points.push([13.0, 77.8]);
    expect(worthSnapping(points)).toBe(false);
  });

  it('has nothing to say about fewer than two points', () => {
    expect(worthSnapping([])).toBe(false);
    expect(worthSnapping([[12.9, 77.6]])).toBe(false);
  });
});

/**
 * The per-leg sanity check on what OSRM routes back. Numbers here are the
 * real ones measured against device 866104051234004's history around Domlur,
 * where the trail drew a rectangular lap through streets the replay never
 * visits -- see road-snap.ts's MAX_LEG_DETOUR_RATIO comment.
 */
describe('road-snap — implausibleLeg', () => {
  it('rejects a U-turn-and-back route between two fixes metres apart', () => {
    // Measured: 71 m of ground, 2436 m of routing, because the two fixes
    // snapped to opposite carriageways of HAL Old Airport Road.
    expect(implausibleLeg([12.960765, 77.641155], [12.96139, 77.641295], 2436)).toBe(true);
  });

  it('accepts a leg that simply follows the road', () => {
    // Measured: 225 m of ground, 224 m of routing, on the same stretch.
    expect(implausibleLeg([12.955738, 77.641343], [12.957764, 77.641308], 224)).toBe(false);
  });

  it('accepts ordinary road curvature well above the straight line', () => {
    // 137 m straight, 215 m by road (x1.6) -- a real bend, measured on the
    // same device. The threshold must sit clear of this.
    expect(implausibleLeg([12.961387, 77.641156], [12.960676, 77.642187], 215)).toBe(false);
  });

  it('rejects the mid-ratio band that drew the Whitefield spur', () => {
    // 163 m of ground, 647 m of routing (x4.0). An earlier 4x bar let this
    // whole band through, and it is the same U-turn artifact as the rest.
    expect(implausibleLeg([12.9569, 77.7004], [12.9571, 77.6991], 647)).toBe(true);
  });

  it('leaves short legs alone however large the ratio', () => {
    // A few metres of GPS wobble outside a building can legitimately route
    // tens of metres around it; that is a real path, not an invented one.
    expect(implausibleLeg([12.96, 77.64], [12.960045, 77.64], 40)).toBe(false);
  });

  it('rejects any distance routed between two fixes at the same spot', () => {
    // A parked cluster that still got routed somewhere: there is no ground
    // covered at all, so every metre of it is invented.
    expect(implausibleLeg([12.96, 77.64], [12.96, 77.64], 468)).toBe(true);
  });
});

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
