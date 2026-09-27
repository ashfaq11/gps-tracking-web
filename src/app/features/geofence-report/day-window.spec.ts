import { dayWindow, shiftDate, toDateInput } from './day-window';

describe('day window (display time zone, India)', () => {
  it('runs from India midnight to the next, as instants', () => {
    const window = dayWindow('2026-09-27');
    // 00:00 IST is 18:30 UTC the evening before.
    expect(window?.since.toISOString()).toBe('2026-09-26T18:30:00.000Z');
    expect(window?.until.toISOString()).toBe('2026-09-27T18:30:00.000Z');
  });

  it('follows another zone when given one', () => {
    expect(dayWindow('2026-09-27', 'UTC')?.since.toISOString()).toBe('2026-09-27T00:00:00.000Z');
  });

  it('rejects text that is not a real date', () => {
    expect(dayWindow('2026-02-31')).toBeNull();
    expect(dayWindow('27/09/2026')).toBeNull();
    expect(dayWindow('')).toBeNull();
  });

  it('steps across month and year ends', () => {
    expect(shiftDate('2026-09-30', 1)).toBe('2026-10-01');
    expect(shiftDate('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('names the India date of an instant, even late in the UTC evening', () => {
    // 20:00 UTC on the 26th is already 01:30 IST on the 27th.
    expect(toDateInput(new Date('2026-09-26T20:00:00Z'))).toBe('2026-09-27');
    expect(toDateInput(new Date('2026-09-26T18:00:00Z'))).toBe('2026-09-26');
  });
});
