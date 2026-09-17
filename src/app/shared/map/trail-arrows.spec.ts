import { metresBetween, trailArrows } from './trail-arrows';

/** A straight eastward run of `count` points, `stepDeg` apart. */
function leg(
  startLat: number,
  startLng: number,
  count: number,
  stepDeg: number,
): [number, number][] {
  return Array.from({ length: count }, (_, i) => [startLat, startLng + i * stepDeg]);
}

describe('trailArrows', () => {
  it('spaces arrows by distance, not by how many fixes there are', () => {
    // 60 heartbeats from one parking space, then a real drive. Striding the
    // fix index put two of three arrows on the parked spot -- stacked on
    // each other, pointing nowhere -- and one on the drive.
    const parked: [number, number][] = Array.from({ length: 60 }, () => [12.9716, 77.5946]);
    const driving = leg(12.98, 77.6, 20, 0.01);

    const arrows = trailArrows([[...parked, ...driving]], 3);

    expect(arrows).toHaveLength(3);
    // Every arrow sits on the driving leg, none on the parked coordinate.
    for (const arrow of arrows) {
      expect(arrow.at[0]).not.toBe(12.9716);
    }
  });

  it('never places an arrow on the connector between two segments', () => {
    // Two separated stretches: the dashed line bridging them is a journey
    // nobody observed, so no arrow may claim a direction along it.
    const first = leg(12.9, 77.5, 10, 0.01);
    const second = leg(20.0, 85.0, 10, 0.01); // hundreds of km away

    const arrows = trailArrows([first, second], 4);

    const onASegment = (point: readonly [number, number]) =>
      [...first, ...second].some((p) => p[0] === point[0] && p[1] === point[1]);
    for (const arrow of arrows) {
      expect(onASegment(arrow.at)).toBe(true);
      expect(onASegment(arrow.from)).toBe(true);
    }
  });

  it('points each arrow along the leg it sits at the end of', () => {
    const points = leg(12.9, 77.5, 21, 0.01);

    const arrows = trailArrows([points], 2);

    for (const arrow of arrows) {
      // `from` is the immediately preceding point, so the heading drawn from
      // it is the direction actually travelled into `at`.
      const index = points.findIndex((p) => p[0] === arrow.at[0] && p[1] === arrow.at[1]);
      expect(index).toBeGreaterThan(0);
      expect(arrow.from).toEqual(points[index - 1]);
    }
  });

  it('returns nothing for a trail that covers no ground', () => {
    const parked: [number, number][] = Array.from({ length: 30 }, () => [12.9716, 77.5946]);
    expect(trailArrows([parked], 5)).toEqual([]);
  });

  it('returns nothing when there is no trail at all', () => {
    expect(trailArrows([], 3)).toEqual([]);
    expect(trailArrows([[[12.9, 77.5]]], 3)).toEqual([]);
  });
});

describe('metresBetween', () => {
  it('measures a known distance', () => {
    // Bengaluru to Chennai, ~290 km great-circle.
    const km = metresBetween([12.9716, 77.5946], [13.0827, 80.2707]) / 1000;
    expect(km).toBeGreaterThan(280);
    expect(km).toBeLessThan(300);
  });

  it('is zero for a point against itself', () => {
    expect(metresBetween([12.9716, 77.5946], [12.9716, 77.5946])).toBe(0);
  });
});
