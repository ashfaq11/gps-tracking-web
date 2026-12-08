import { withCount } from './page-title.strategy';

describe('withCount', () => {
  it('puts the unread count in front of the title', () => {
    expect(withCount('Live map - GPS Tracking', 0)).toBe('Live map - GPS Tracking');
    expect(withCount('Live map - GPS Tracking', 3)).toBe('(3) Live map - GPS Tracking');
    expect(withCount('Dashboard', 250)).toBe('(99+) Dashboard');
  });
});
