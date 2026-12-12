import { SPEED_BAND_COLORS, joinRuns, simplifyPath, speedBand, speedLegend, speedRuns, trackSegments } from './speed-bands';

describe('speedBand', () => {
  it('splits at 40, 60 and above 80', () => {
    expect([0, 39, 40, 59, 60, 80, 81].map((s) => speedBand(s))).toEqual([0, 0, 1, 1, 2, 2, 3]);
  });

  it('starts red above the vehicle limit', () => {
    expect(speedBand(55, 50)).toBe(3);
    expect(speedBand(45, 50)).toBe(1);
    expect(speedBand(90, 100)).toBe(2);
  });
});

describe('speedLegend', () => {
  it('drops bands a low limit leaves empty', () => {
    expect(speedLegend().map((r) => r.label)).toEqual(['< 40', '40–60', '60–80', '> 80']);
    expect(speedLegend(50).map((r) => r.label)).toEqual(['< 40', '40–50', '> 50']);
  });
});

describe('speedRuns', () => {
  const line = (n: number) => Array.from({ length: n }, (_, i) => [17, 78 + i * 0.001] as const);

  it('groups consecutive edges of one band into one run', () => {
    const runs = speedRuns(line(6), [10, 10, 10, 90, 90, 90]);
    // The 10 -> 90 edge averages 50: amber.
    expect(runs.map((r) => r.color)).toEqual([SPEED_BAND_COLORS[0], SPEED_BAND_COLORS[1], SPEED_BAND_COLORS[3]]);
    // Runs share their boundary point, so the line stays joined.
    expect(runs[0].points.at(-1)).toEqual(runs[1].points[0]);
    expect(joinRuns(runs).length).toBe(4);
  });

  it('keeps the band through unknown speeds and draws plain without speeds', () => {
    expect(speedRuns(line(4), [90, null, null, null]).map((r) => r.color)).toEqual([SPEED_BAND_COLORS[3]]);
    expect(speedRuns(line(4)).map((r) => r.color)).toEqual([null]);
  });
});

describe('simplifyPath', () => {
  it('drops points on a straight road and keeps a corner', () => {
    const straight = Array.from({ length: 100 }, (_, i) => [17 + i * 0.0001, 78] as const);
    expect(simplifyPath(straight).length).toBe(2);
    const corner = [[17, 78], [17.01, 78], [17.01, 78.01]] as const;
    expect(simplifyPath(corner).length).toBe(3);
  });
});

describe('trackSegments', () => {
  it('splits at gaps', () => {
    expect(trackSegments(5)).toEqual([[0, 5]]);
    expect(trackSegments(5, [2])).toEqual([[0, 2], [2, 5]]);
  });
});
