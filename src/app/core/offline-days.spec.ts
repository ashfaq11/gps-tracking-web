import { clearDays, isSettled, loadDay, oldestKeptDay, pruneDays, saveDay } from './offline-days';

describe('offline days', () => {
  it('keeps 7 days, today included', () => {
    expect(oldestKeptDay('2026-12-12')).toBe('2026-12-06');
    expect(oldestKeptDay('2026-03-03')).toBe('2026-02-25');
  });

  it('treats a past day as settled an hour after it ended (IST)', () => {
    // 2026-12-10 ends at 18:30 UTC.
    expect(isSettled('2026-12-10', '2026-12-12', Date.parse('2026-12-10T19:30:00Z'))).toBe(true);
    expect(isSettled('2026-12-10', '2026-12-12', Date.parse('2026-12-10T19:00:00Z'))).toBe(false);
    expect(isSettled('2026-12-12', '2026-12-12', Date.parse('2026-12-13T00:00:00Z'))).toBe(false);
  });

  it('never throws when storage is unavailable', async () => {
    await saveDay('1|route|a|2026-12-12', '2026-12-12', '2026-12-12', [1, 2]);
    await pruneDays('2026-12-12');
    const loaded = await loadDay<number[]>('1|route|a|2026-12-12');
    expect(loaded === null || Array.isArray(loaded.value)).toBe(true);
    await clearDays();
  });
});
