import { haltLabelFontSize } from './halt-label-size';

describe('haltLabelFontSize', () => {
  it('expands when zooming in and contracts when zooming out', () => {
    const base = haltLabelFontSize(13);
    expect(base).toBeGreaterThan(0);
    expect(haltLabelFontSize(10)).toBeLessThan(base);
    expect(haltLabelFontSize(16)).toBeGreaterThan(base);
  });

  it('shrinks long duration text so it can fit beside the marker', () => {
    expect(haltLabelFontSize(13, '2 d 13 h 25 min'.length)).toBeLessThan(baseFontSize());
  });
});

function baseFontSize(): number {
  return haltLabelFontSize(13);
}
