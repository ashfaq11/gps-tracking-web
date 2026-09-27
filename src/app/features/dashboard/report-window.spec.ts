import { reportWindow } from './report-window';

describe('reportWindow', () => {
  // Local time throughout -- the window follows the viewer's own midnight.
  const now = new Date(2026, 8, 27, 15, 30);

  it('today runs from local midnight to now', () => {
    const { since, until } = reportWindow('today', now);
    expect(since).toEqual(new Date(2026, 8, 27));
    expect(until).toBe(now);
  });

  it('yesterday is the whole previous local day', () => {
    const { since, until } = reportWindow('yesterday', now);
    expect(since).toEqual(new Date(2026, 8, 26));
    expect(until).toEqual(new Date(2026, 8, 27));
  });

  it('7 and 30 days are calendar days including today', () => {
    expect(reportWindow('7d', now).since).toEqual(new Date(2026, 8, 21));
    expect(reportWindow('30d', now).since).toEqual(new Date(2026, 7, 29));
  });

  it('crosses a month boundary', () => {
    expect(reportWindow('yesterday', new Date(2026, 9, 1, 9)).since).toEqual(new Date(2026, 8, 30));
  });

  it('never exceeds the API cap of 31 days', () => {
    const { since, until } = reportWindow('30d', now);
    expect(until.getTime() - since.getTime()).toBeLessThanOrEqual(31 * 86_400_000);
  });
});
