import { MIN_MARKER_SCALE, effectiveMarkerScale, markerZoomScale } from './marker-zoom-scale';

describe('markerZoomScale', () => {
  it('draws full size at street level and closer', () => {
    expect(markerZoomScale(16)).toBe(1);
    expect(markerZoomScale(18)).toBe(1);
  });

  it('is noticeably smaller at city level', () => {
    expect(markerZoomScale(12)).toBe(0.6);
    expect(markerZoomScale(10)).toBe(0.5);
  });

  it('bottoms out at 35% for a regional or country view', () => {
    expect(markerZoomScale(8)).toBe(0.35);
    expect(markerZoomScale(4)).toBe(0.35);
  });

  it('only ever shrinks as the view widens, in 0.05 steps', () => {
    for (let z = 4; z < 18; z += 0.25) {
      expect(markerZoomScale(z)).toBeLessThanOrEqual(markerZoomScale(z + 0.25));
      expect(Math.round(markerZoomScale(z) * 20)).toBeCloseTo(markerZoomScale(z) * 20, 6);
    }
  });

  it('falls back to full size for a zoom it cannot read', () => {
    expect(markerZoomScale(Number.NaN)).toBe(1);
  });
});

describe('effectiveMarkerScale', () => {
  it('multiplies the page scale by the zoom scale', () => {
    expect(effectiveMarkerScale(1, 16)).toBe(1);
    expect(effectiveMarkerScale(0.65, 16)).toBe(0.65);
    expect(effectiveMarkerScale(1, 12)).toBe(0.6);
  });

  it('never goes below the floor, however small the page scale and zoom', () => {
    expect(effectiveMarkerScale(0.65, 5)).toBe(MIN_MARKER_SCALE);
    expect(effectiveMarkerScale(1, 5)).toBe(MIN_MARKER_SCALE);
  });
});
