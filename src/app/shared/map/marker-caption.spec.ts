import { markerCaption } from './marker-caption';
import { MapMarker } from './map.types';

const base: MapMarker = { id: 'a', lat: 1, lng: 2, label: 'A', status: 'live' };
const halted = (m: number) => `halted ${m}`;

describe('markerCaption', () => {
  it('says how long a halted vehicle has been parked', () => {
    expect(markerCaption({ ...base, halted: true, haltedMinutes: 12 }, halted)).toEqual({
      text: 'halted 12',
      kind: 'halted',
    });
  });

  it('shows the speed of a moving vehicle', () => {
    const caption = markerCaption({ ...base, moving: true, speedKmh: 42 }, halted);
    expect(caption?.kind).toBe('speed');
    expect(caption?.text).toContain('42');
  });

  it('shows nothing without a speed, when stopped, or for a stale vehicle', () => {
    expect(markerCaption({ ...base, moving: true }, halted)).toBeNull();
    expect(markerCaption({ ...base, moving: true, speedKmh: 0 }, halted)).toBeNull();
    expect(markerCaption({ ...base, moving: false, speedKmh: 42 }, halted)).toBeNull();
  });

  it('prefers the halted caption over a speed', () => {
    expect(markerCaption({ ...base, halted: true, haltedMinutes: 3, moving: true, speedKmh: 5 }, halted)?.kind).toBe('halted');
  });
});
