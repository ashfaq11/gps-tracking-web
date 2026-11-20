import {
  HALT_CLUSTER_FAR_M,
  HALT_CLUSTER_NEAR_M,
  HaltInput,
  clusterHalts,
  haltBadgeText,
  haltClusterRadius,
} from './halt-clusters';

// About 11 m of latitude per 0.0001 degrees.
const halt = (id: number, lat: number, lng: number, minutes: number, from: number): HaltInput => ({
  id,
  lat,
  lng,
  minutes,
  from,
  to: from + minutes * 60_000,
});

describe('clusterHalts', () => {
  it('leaves a single halt alone', () => {
    const [one] = clusterHalts([halt(1, 12.9, 77.6, 30, 0)]);
    expect(one.count).toBe(1);
    expect(one.id).toBe(1);
    expect(one.totalMinutes).toBe(30);
  });

  it('merges halts within 35 m and sums their time', () => {
    const clusters = clusterHalts([
      halt(1, 12.9, 77.6, 151, 0),
      halt(2, 12.90010, 77.6, 77, 10_000_000), // ~11 m away
      halt(3, 12.90020, 77.6, 152, 20_000_000), // ~22 m away
    ]);
    expect(clusters.length).toBe(1);
    expect(clusters[0].count).toBe(3);
    expect(clusters[0].totalMinutes).toBe(380);
    expect(clusters[0].id).toBe(3); // the longest halt carries the badge
    expect(clusters[0].members.map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('keeps halts farther than the radius apart', () => {
    const clusters = clusterHalts([halt(1, 12.9, 77.6, 30, 0), halt(2, 12.9010, 77.6, 30, 1_000_000)]);
    expect(clusters.length).toBe(2);
  });

  it('measures from the first halt of a group, so a chain does not creep', () => {
    // 30 m steps: the second joins the first, the third (60 m from the first) does not.
    const clusters = clusterHalts([
      halt(1, 12.9, 77.6, 20, 0),
      halt(2, 12.90027, 77.6, 20, 1_000_000),
      halt(3, 12.90054, 77.6, 20, 2_000_000),
    ]);
    expect(clusters.map((c) => c.count)).toEqual([2, 1]);
  });

  it('uses a wider circle when zoomed out', () => {
    expect(haltClusterRadius(14)).toBe(HALT_CLUSTER_FAR_M);
    expect(haltClusterRadius(15)).toBe(HALT_CLUSTER_NEAR_M);
    const spread = [halt(1, 12.9, 77.6, 20, 0), halt(2, 12.90055, 77.6, 20, 1_000_000)]; // ~61 m
    expect(clusterHalts(spread, HALT_CLUSTER_NEAR_M).length).toBe(2);
    expect(clusterHalts(spread, HALT_CLUSTER_FAR_M).length).toBe(1);
  });

  it('orders by time and reports the span', () => {
    const [c] = clusterHalts([halt(2, 12.9, 77.6, 10, 5_000), halt(1, 12.9, 77.6, 10, 1_000)]);
    expect(c.members.map((m) => m.id)).toEqual([1, 2]);
    expect(c.from).toBe(1_000);
    expect(c.to).toBe(5_000 + 600_000);
  });
});

describe('haltBadgeText', () => {
  it('is the duration for one halt and "P × N · total" for a group', () => {
    expect(haltBadgeText('2h 31m', 1)).toBe('2h 31m');
    expect(haltBadgeText('2h 31m', null)).toBe('2h 31m');
    expect(haltBadgeText('6h 20m', 3)).toBe('P × 3 · 6h 20m');
  });
});
