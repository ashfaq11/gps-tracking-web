import { densify } from '../shared/ui/fixes-chart';
import {
  fixTime,
  formatDurationMin,
  formatNumber,
  formatTimestamp,
  parseTime,
  plausibleTopSpeed,
  relativeTime,
  setFormatLocale,
  statusOf,
  trackDistanceKm,
  trackSummary,
} from './format';
import { Fix } from './models';

const fix = (latitude: number, longitude: number): Fix => ({
  id: 1,
  device_id: 'd',
  latitude,
  longitude,
  speed_kmh: 0,
  course_deg: 0,
  gps_fixed: true,
  satellites: 8,
  fixed_at: null,
  received_at: '2026-09-06T00:00:00Z',
});

describe('fixTime', () => {
  const at = (fixed_at: string | null): Fix => ({ ...fix(0, 0), fixed_at });

  it("uses the device's clock, even for a backlog uploaded late", () => {
    expect(fixTime(at('2026-09-05T23:51:00Z'))).toBe('2026-09-05T23:51:00Z');
  });

  it('falls back to arrival time when there is no device time', () => {
    expect(fixTime(at(null))).toBe('2026-09-06T00:00:00Z');
  });

  it('ignores a device clock that cannot be right', () => {
    // A GT06 without a lock reports its reset date...
    expect(fixTime(at('2000-01-01T00:00:00Z'))).toBe('2026-09-06T00:00:00Z');
    // ...and a fix cannot arrive before it was taken.
    expect(fixTime(at('2026-09-07T00:00:00Z'))).toBe('2026-09-06T00:00:00Z');
  });
});

describe('parseTime', () => {
  it('reads a zoned timestamp as given', () => {
    expect(parseTime('2026-09-06T03:29:01Z')).toBe(Date.UTC(2026, 8, 6, 3, 29, 1));
  });

  it('treats a zoneless timestamp as UTC, not local time', () => {
    // The API stores UTC; reading it as local would show hours of drift for
    // anyone outside GMT.
    expect(parseTime('2026-09-06T03:29:01')).toBe(Date.UTC(2026, 8, 6, 3, 29, 1));
  });

  it('returns null for missing or unparseable input', () => {
    expect(parseTime(null)).toBeNull();
    expect(parseTime('not a date')).toBeNull();
  });
});

describe('statusOf', () => {
  const now = Date.UTC(2026, 8, 6, 12, 0, 0);
  const minutesAgo = (n: number) => new Date(now - n * 60_000).toISOString();

  it('buckets by how long ago the device reported', () => {
    expect(statusOf(minutesAgo(1), now)).toBe('live');
    expect(statusOf(minutesAgo(20), now)).toBe('idle');
    expect(statusOf(minutesAgo(45), now)).toBe('idle');
    expect(statusOf(minutesAgo(120), now)).toBe('stale');
    expect(statusOf(minutesAgo(60 * 48), now)).toBe('offline');
  });

  it('treats an unknown last-seen as offline', () => {
    expect(statusOf(null, now)).toBe('offline');
  });
});

describe('relativeTime', () => {
  const now = Date.UTC(2026, 8, 6, 12, 0, 0);

  it('describes recent times in the smallest useful unit', () => {
    expect(relativeTime(new Date(now - 2_000).toISOString(), now)).toBe('just now');
    expect(relativeTime(new Date(now - 120_000).toISOString(), now)).toBe('2m ago');
    expect(relativeTime(new Date(now - 7_200_000).toISOString(), now)).toBe('2h ago');
  });
});

describe('trackDistanceKm', () => {
  it('measures the path, not the straight line between endpoints', () => {
    // Three points forming an L: 0.01 deg north then 0.01 deg east.
    const km = trackDistanceKm([fix(0, 0), fix(0.01, 0), fix(0.01, 0.01)]);
    expect(km).toBeGreaterThan(2.1);
    expect(km).toBeLessThan(2.3);
  });

  it('is zero for a single fix', () => {
    expect(trackDistanceKm([fix(1, 1)])).toBe(0);
  });
});

describe('formatDurationMin', () => {
  it('shows plain minutes under an hour', () => {
    expect(formatDurationMin(0)).toBe('0m');
    expect(formatDurationMin(34)).toBe('34m');
  });

  it('breaks an hour-plus span into hours and minutes, not one rounded unit', () => {
    // 90 minutes used to round to "2 h" -- a wrong number, not just an
    // imprecise one.
    expect(formatDurationMin(90)).toBe('1h 30m');
    // 69 minutes used to round down to "1h", silently dropping 9 minutes.
    expect(formatDurationMin(69)).toBe('1h 9m');
  });

  it('omits a zero-valued unit rather than printing it', () => {
    expect(formatDurationMin(60)).toBe('1h');
    expect(formatDurationMin(1440)).toBe('1d');
  });

  it('breaks a multi-day span into days, hours and minutes', () => {
    expect(formatDurationMin(1500)).toBe('1d 1h');
    expect(formatDurationMin(1505)).toBe('1d 1h 5m');
  });
});

describe('trackSummary', () => {
  const withSpeed = (latitude: number, longitude: number, speed_kmh: number, gps_fixed = true): Fix => ({
    ...fix(latitude, longitude),
    speed_kmh,
    gps_fixed,
  });

  it('reports the same distance trackDistanceKm would, the fastest plausible fix, and the good-lock percentage', () => {
    const fixes = [
      withSpeed(0, 0, 20),
      withSpeed(0.01, 0, 65, false),
      withSpeed(0.01, 0.01, 40),
    ];
    const summary = trackSummary(fixes);
    expect(summary.distance).toBe(`${trackDistanceKm(fixes).toFixed(2)} km`);
    // 65 came from a fix without a GPS lock, so it is not believed; 40 is.
    expect(summary.topSpeed).toBe('40 km/h');
    expect(summary.gpsSignal).toBe('67%'); // 2 of 3 fixes had a good lock
  });

  it('reads -- for an empty window rather than dividing by zero', () => {
    expect(trackSummary([])).toEqual({ distance: '0 m', topSpeed: '--', gpsSignal: '--' });
  });
});

describe('densify', () => {
  const hourly = (hoursAgo: number, fixes: number, now: number) => ({
    bucket: new Date(Math.floor(now / 3_600_000) * 3_600_000 - hoursAgo * 3_600_000).toISOString(),
    fixes,
  });

  it('restores the empty buckets the API omits', () => {
    const now = Date.UTC(2026, 8, 6, 12, 0, 0);
    // Two buckets three hours apart: the gap between them is an outage and
    // must be drawn, not closed up.
    const points = densify([hourly(3, 5, now), hourly(0, 7, now)], 6, 60, now);

    expect(points.length).toBe(6);
    // The two reported buckets keep their counts and the three-hour gap
    // between them stays visible as zeros.
    expect(points.map((p) => p.fixes)).toEqual([0, 0, 5, 0, 0, 7]);
  });

  it('returns an empty series when nothing was reported', () => {
    const now = Date.UTC(2026, 8, 6, 12, 0, 0);
    const points = densify([], 3, 60, now);
    expect(points.every((p) => p.fixes === 0)).toBe(true);
  });
});

describe('formatTimestamp', () => {
  afterEach(() => setFormatLocale('en-IN'));

  it("always shows India time, regardless of the viewer's own timezone", () => {
    // 2026-09-06T00:00:00Z is 05:30 IST -- five and a half hours ahead, the
    // exact offset that would be wrong to get from a naive UTC-only display.
    expect(formatTimestamp('2026-09-06T00:00:00Z')).toContain('5:30:00');
  });

  it('still resolves to the same India instant under the Hindi locale', () => {
    setFormatLocale('hi-IN');
    expect(formatTimestamp('2026-09-06T00:00:00Z')).toContain('5:30:00');
  });

  it('returns the placeholder for a missing value', () => {
    expect(formatTimestamp(null)).toBe('--');
  });
});

describe('formatNumber', () => {
  afterEach(() => setFormatLocale('en-IN'));

  it('groups digits the Indian way, not the Western way', () => {
    // "1,00,000", not "100,000" -- lakh grouping, not thousands grouping.
    expect(formatNumber(100000)).toBe('1,00,000');
  });

  it('returns the placeholder for a missing value', () => {
    expect(formatNumber(null)).toBe('--');
    expect(formatNumber(undefined)).toBe('--');
  });
});

describe('plausibleTopSpeed', () => {
  const at = (speed_kmh: number | null, gps_fixed: boolean | null = true): Fix => ({
    ...fix(12.97, 77.59),
    speed_kmh,
    gps_fixed,
  });
  const top = (...fixes: Fix[]) => plausibleTopSpeed(fixes);

  it('ignores one-byte junk over the ceiling', () => {
    expect(top(at(60), at(240), at(238), at(62))).toBe(62);
  });

  it('ignores readings taken without a GPS lock', () => {
    expect(top(at(40), at(150, false), at(45))).toBe(45);
  });

  it('ignores an isolated spike above both neighbours', () => {
    expect(top(at(40), at(170), at(40))).toBe(40);
  });

  it('believes a real ramp up', () => {
    expect(top(at(60), at(110), at(150), at(140))).toBe(150);
  });

  it('judges an end fix by its one neighbour, and a lone fix as is', () => {
    expect(top(at(190), at(30), at(35))).toBe(35);
    expect(top(at(100))).toBe(100);
  });

  it('has nothing to report when nothing is plausible', () => {
    expect(top()).toBeNull();
    expect(top(at(null), at(250))).toBeNull();
  });

  it('feeds trackSummary, so the map popup agrees', () => {
    expect(trackSummary([at(60), at(240), at(62)]).topSpeed).toBe('62 km/h');
  });
});
