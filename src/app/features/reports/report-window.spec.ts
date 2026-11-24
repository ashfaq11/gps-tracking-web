import { clampedRangeEnd, pickableDays, pickedDayWindow, reportWindow } from './report-window';

describe('reportWindow', () => {
  // 3:30 pm IST on 27 Sept 2026. Instants are UTC throughout, so the
  // result does not depend on the zone of the machine running the test.
  const now = new Date('2026-09-27T10:00:00Z');

  it('today runs from IST midnight to now', () => {
    const { since, until } = reportWindow('today', now);
    expect(since.toISOString()).toBe('2026-09-26T18:30:00.000Z');
    expect(until).toBe(now);
  });

  it('yesterday is the whole previous IST day', () => {
    const { since, until } = reportWindow('yesterday', now);
    expect(since.toISOString()).toBe('2026-09-25T18:30:00.000Z');
    expect(until.toISOString()).toBe('2026-09-26T18:30:00.000Z');
  });

  it('just after IST midnight is already the new day, though UTC is still on the old one', () => {
    // 1:30 am IST on the 27th is 8 pm on the 26th in UTC.
    const early = new Date('2026-09-26T20:00:00Z');
    expect(reportWindow('today', early).since.toISOString()).toBe('2026-09-26T18:30:00.000Z');
  });

  it('7 and 30 days are calendar days including today', () => {
    expect(reportWindow('7d', now).since.toISOString()).toBe('2026-09-20T18:30:00.000Z');
    expect(reportWindow('30d', now).since.toISOString()).toBe('2026-08-28T18:30:00.000Z');
  });

  it('crosses a month boundary', () => {
    const october = new Date('2026-10-01T03:30:00Z'); // 9 am IST, 1 Oct
    expect(reportWindow('yesterday', october).since.toISOString()).toBe('2026-09-29T18:30:00.000Z');
  });

  it('never exceeds the API cap of 31 days', () => {
    const { since, until } = reportWindow('30d', now);
    expect(until.getTime() - since.getTime()).toBeLessThanOrEqual(31 * 86_400_000);
  });
});

describe('pickedDayWindow', () => {
  // 4 Oct 2026, 3:00 pm IST.
  const now = new Date('2026-10-04T09:30:00Z');

  it('covers a finished day from its IST midnight to the next', () => {
    const window = pickedDayWindow('2026-09-27', now)!;
    expect(window.since.toISOString()).toBe('2026-09-26T18:30:00.000Z');
    expect(window.until.toISOString()).toBe('2026-09-27T18:30:00.000Z');
  });

  it('ends a day still in progress at now', () => {
    expect(pickedDayWindow('2026-10-04', now)!.until).toEqual(now);
  });

  it('refuses a day more than 90 days back, in the future, or not a date', () => {
    const { earliest, today } = pickableDays(now);
    expect([earliest, today]).toEqual(['2026-07-06', '2026-10-04']);
    expect(pickedDayWindow('2026-07-06', now)).not.toBeNull();
    expect(pickedDayWindow('2026-07-05', now)).toBeNull();
    expect(pickedDayWindow('2026-10-05', now)).toBeNull();
    expect(pickedDayWindow('2026-02-31', now)).toBeNull();
    expect(pickedDayWindow('', now)).toBeNull();
  });
});

describe('clampedRangeEnd', () => {
  it('pulls an over-long range in to the longest allowed, counting both ends', () => {
    // 31 days from 2026-10-01 is 2026-10-01 .. 2026-10-31.
    expect(clampedRangeEnd('2026-10-01', '2026-11-20', '2026-11-24', 31)).toBe('2026-10-31');
  });

  it('never goes past today', () => {
    expect(clampedRangeEnd('2026-11-10', '2026-12-30', '2026-11-24', 31)).toBe('2026-11-24');
  });

  it('keeps a range that is already fine', () => {
    expect(clampedRangeEnd('2026-11-01', '2026-11-05', '2026-11-24', 31)).toBe('2026-11-05');
  });

  it('turns an end before the start into a single day', () => {
    expect(clampedRangeEnd('2026-11-10', '2026-11-02', '2026-11-24', 31)).toBe('2026-11-10');
  });

  it('allows the engine-hours report its longer 92 days', () => {
    expect(clampedRangeEnd('2026-08-20', '2026-11-24', '2026-11-24', 92)).toBe('2026-11-19');
  });
});
