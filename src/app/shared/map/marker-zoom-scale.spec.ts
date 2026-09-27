import { markerZoomScale } from './marker-zoom-scale';

describe('markerZoomScale', () => {
  it('draws full size at street level and closer', () => {
    expect(markerZoomScale(15)).toBe(1);
    expect(markerZoomScale(18)).toBe(1);
  });

  it('shrinks to 55% at city level and further out', () => {
    expect(markerZoomScale(10)).toBe(0.55);
    expect(markerZoomScale(4)).toBe(0.55);
  });

  it('eases between, in 0.05 steps', () => {
    expect(markerZoomScale(12.5)).toBe(0.8);
    expect(markerZoomScale(12.6)).toBe(0.8);
    expect(markerZoomScale(13)).toBeGreaterThan(markerZoomScale(12));
  });

  it('falls back to full size for a zoom it cannot read', () => {
    expect(markerZoomScale(Number.NaN)).toBe(1);
  });
});
