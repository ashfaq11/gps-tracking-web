import { Observable, Subject, firstValueFrom, of, throwError } from 'rxjs';

import { ApiCache } from './api-cache';

describe('ApiCache', () => {
  function counting<T>(value: T) {
    let calls = 0;
    const request = () => {
      calls++;
      return of(value);
    };
    return { request, calls: () => calls };
  }

  it('answers a repeat question from memory while it is fresh', async () => {
    const cache = new ApiCache();
    const api = counting([1, 2]);
    expect(await firstValueFrom(cache.get('k', 60_000, api.request))).toEqual([1, 2]);
    expect(await firstValueFrom(cache.get('k', 60_000, api.request))).toEqual([1, 2]);
    expect(api.calls()).toBe(1);
  });

  it('asks again once the answer is older than its time to live', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-09-28T10:00:00Z'));
      const cache = new ApiCache();
      const api = counting('x');
      await firstValueFrom(cache.get('k', 60_000, api.request));
      vi.setSystemTime(new Date('2026-09-28T10:01:01Z'));
      await firstValueFrom(cache.get('k', 60_000, api.request));
      expect(api.calls()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares one request between two screens asking at the same moment', async () => {
    const cache = new ApiCache();
    const pending = new Subject<string>();
    let calls = 0;
    const request = (): Observable<string> => {
      calls++;
      return pending;
    };
    const a = firstValueFrom(cache.get('k', 60_000, request));
    const b = firstValueFrom(cache.get('k', 60_000, request));
    pending.next('answer');
    pending.complete();
    expect([await a, await b]).toEqual(['answer', 'answer']);
    expect(calls).toBe(1);
  });

  it('never remembers a failure', async () => {
    const cache = new ApiCache();
    await expect(
      firstValueFrom(cache.get('k', 60_000, () => throwError(() => new Error('down')))),
    ).rejects.toThrow('down');
    const api = counting('ok');
    expect(await firstValueFrom(cache.get('k', 60_000, api.request))).toBe('ok');
    expect(api.calls()).toBe(1);
  });

  it('forgets by prefix after a write, and everything on clear', async () => {
    const cache = new ApiCache();
    const fences = counting('f');
    const other = counting('o');
    await firstValueFrom(cache.get('geofences', 60_000, fences.request));
    await firstValueFrom(cache.get('trip-report:today', 60_000, other.request));

    cache.invalidate('geofence');
    await firstValueFrom(cache.get('geofences', 60_000, fences.request));
    await firstValueFrom(cache.get('trip-report:today', 60_000, other.request));
    expect([fences.calls(), other.calls()]).toEqual([2, 1]);

    cache.clear();
    await firstValueFrom(cache.get('trip-report:today', 60_000, other.request));
    expect(other.calls()).toBe(2);
  });

  it('forgets answers too old to reuse, so a long session does not pile them up', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-09-28T10:00:00Z'));
      const cache = new ApiCache();
      const size = () => (cache as unknown as { entries: Map<string, unknown> }).entries.size;
      for (let day = 1; day <= 20; day++) {
        await firstValueFrom(cache.get(`trip-report:2026-09-${day}`, 600_000, () => of(day)));
      }
      expect(size()).toBe(20);
      vi.setSystemTime(new Date('2026-09-28T11:00:00Z'));
      await firstValueFrom(cache.get('trip-report:today', 60_000, () => of(0)));
      expect(size()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
