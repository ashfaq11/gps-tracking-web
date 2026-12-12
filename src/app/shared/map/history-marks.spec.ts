import { haltMarkElement, haltPinCaption, parkPinScale } from './history-marks';

describe('history marks', () => {
  it('draws every halt as the same P pin, a long one too, with its duration above', () => {
    for (const [duration, count] of [['2m', 1], ['3h 10m', 1], ['6h 20m', 3]] as const) {
      const { element, anchor } = haltMarkElement(duration, count);
      expect(anchor).toBe('bottom');
      expect(element.classList).toContain('halt-mark-pin');
      expect(element.querySelector('img.halt-mark-icon')).not.toBeNull();
    }
  });

  it('captions a merged group with its count and total', () => {
    expect(haltPinCaption('45m', 1)).toBe('45m');
    expect(haltPinCaption('6h 20m', 3)).toBe('× 3 · 6h 20m');
  });

  it('keeps the pin small', () => {
    expect(parkPinScale(8)).toBeLessThanOrEqual(0.25);
    expect(parkPinScale(18)).toBeLessThanOrEqual(0.42);
  });
});
