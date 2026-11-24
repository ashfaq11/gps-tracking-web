import { cardState } from './card-state';

describe('cardState', () => {
  const now = Date.parse('2026-11-24T10:00:00Z');
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

  it('is moving for a vehicle reporting now that is not halted', () => {
    expect(cardState(ago(1), null, now)).toBe('moving');
  });

  it('is halted for a vehicle reporting now that has been stopped', () => {
    expect(cardState(ago(1), ago(30), now)).toBe('halted');
  });

  it('follows the status badge for a vehicle that is not reporting now', () => {
    expect(cardState(ago(20), null, now)).toBe('idle');
    expect(cardState(ago(300), ago(30), now)).toBe('stale');
    expect(cardState(ago(60 * 48), null, now)).toBe('offline');
  });

  it('is offline for a vehicle that never reported', () => {
    expect(cardState(null, null, now)).toBe('offline');
  });
});
