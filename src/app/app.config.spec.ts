import { skipsTransition } from './app.config';

describe('skipsTransition', () => {
  it('skips the map screens, so a snapshot never wraps a map canvas', () => {
    expect(skipsTransition('map')).toBe(true);
    expect(skipsTransition('history')).toBe(true);
    expect(skipsTransition('track/:code')).toBe(true);
    expect(skipsTransition('geofences')).toBe(true);
  });

  it('lets every other screen fade between', () => {
    expect(skipsTransition('devices')).toBe(false);
    expect(skipsTransition('reports')).toBe(false);
    expect(skipsTransition('dashboard')).toBe(false);
  });

  it('has nothing to say about a route without a path', () => {
    expect(skipsTransition(undefined)).toBe(false);
    expect(skipsTransition('')).toBe(false);
  });
});
