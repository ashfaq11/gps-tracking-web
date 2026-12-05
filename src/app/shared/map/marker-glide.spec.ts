import { GLIDE_MAX_MS, GLIDE_MIN_MS, GlidePlanner } from './marker-glide';

describe('GlidePlanner', () => {
  it('glides over about the time between updates', () => {
    const glide = new GlidePlanner();
    glide.durationFor('a', 100, 0);
    expect(glide.durationFor('a', 100, 10_000)).toBe(10_000);
    expect(glide.durationFor('a', 100, 20_000)).toBe(10_000);
  });

  it('stays within its bounds, and one long stop does not make it crawl', () => {
    const glide = new GlidePlanner();
    glide.durationFor('a', 100, 0);
    expect(glide.durationFor('a', 100, 200)).toBe(GLIDE_MIN_MS);
    expect(glide.durationFor('a', 100, 600_000)).toBeLessThanOrEqual(GLIDE_MAX_MS);
    const settled = new GlidePlanner();
    settled.durationFor('b', 100, 0);
    settled.durationFor('b', 100, 10_000);
    expect(settled.durationFor('b', 100, 610_000)).toBe(15_000);
  });

  it('jumps across a signal gap instead of sliding over the map', () => {
    const glide = new GlidePlanner();
    glide.durationFor('a', 100, 0);
    expect(glide.durationFor('a', 50_000, 10_000)).toBe(0);
  });
});
