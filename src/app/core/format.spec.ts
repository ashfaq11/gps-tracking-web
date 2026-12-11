import { densify } from '../shared/ui/fixes-chart';
import {
  byFixTime,
  isoFromIstInput,
  istInputFromIso,
  cleanRoute,
  drawingRoute,
  fixTime,
  formatDurationMin,
  formatNumber,
  formatTimestamp,
  parseTime,
  plausibleTopSpeed,
  positionMayBeOld,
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

  it('measures distance in fix order, so a buffered burst does not zig-zag it', () => {
    // Newest received first, as the API returns it: the 10:02 fix was
    // buffered and uploaded after the live 10:03 one.
    const at = (id: number, lat: number, fixed: string, received: string): Fix => ({
      ...withSpeed(lat, 0, 40),
      id,
      fixed_at: fixed,
      received_at: received,
    });
    const history = [
      at(2, 0.02, '2026-09-06T10:02:00Z', '2026-09-06T10:04:00Z'),
      at(3, 0.03, '2026-09-06T10:03:00Z', '2026-09-06T10:03:05Z'),
      at(1, 0.01, '2026-09-06T10:01:00Z', '2026-09-06T10:01:05Z'),
    ];
    // Straight north 0.01 -> 0.03 degrees: ~2.22 km, not the ~4.4 km that
    // arrival order (0.02 -> 0.03 -> 0.01) would add up.
    expect(trackSummary(history).distance).toBe('2.22 km');
  });
});

describe('byFixTime', () => {
  const at = (id: number, fixed_at: string | null, received_at: string): Fix => ({
    ...fix(0, 0),
    id,
    fixed_at,
    received_at,
  });

  it('orders by when the device took the fix, not when it arrived', () => {
    const history = [
      at(3, '2026-09-06T10:01:00Z', '2026-09-06T10:05:00Z'), // backlog, uploaded late
      at(2, '2026-09-06T10:04:00Z', '2026-09-06T10:04:01Z'),
      at(1, '2026-09-06T10:00:00Z', '2026-09-06T10:00:01Z'),
    ];
    expect(byFixTime(history).map((f) => f.id)).toEqual([1, 3, 2]);
  });

  it('breaks ties on arrival, then id, and leaves the input alone', () => {
    const history = [
      at(3, null, '2026-09-06T10:00:00Z'),
      at(2, null, '2026-09-06T10:00:00Z'),
      at(1, null, '2026-09-06T09:59:00Z'),
    ];
    expect(byFixTime(history).map((f) => f.id)).toEqual([1, 2, 3]);
    expect(history.map((f) => f.id)).toEqual([3, 2, 1]);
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

describe('cleanRoute', () => {
  // ~111 m per 0.001 degree of latitude.
  let id = 0;
  const at = (seconds: number, lat: number, speed = 40, extra: Partial<Fix> = {}): Fix => ({
    id: ++id,
    device_id: 'd',
    latitude: lat,
    longitude: 77.59,
    speed_kmh: speed,
    course_deg: 0,
    gps_fixed: true,
    satellites: 8,
    fixed_at: new Date(Date.UTC(2026, 8, 28, 10, 0, seconds)).toISOString(),
    received_at: new Date(Date.UTC(2026, 8, 28, 10, 0, seconds)).toISOString(),
    ...extra,
  });
  const lats = (fixes: Fix[]) => cleanRoute(fixes).map((f) => f.latitude);

  it('drops a dirty point: one far jump out and straight back', () => {
    // Driving north at 40 km/h (~110 m per 10 s); one fix lands ~2 km away.
    const route = [at(0, 12.97), at(10, 12.971), at(20, 12.99), at(30, 12.973), at(40, 12.974)];
    expect(lats(route)).toEqual([12.97, 12.971, 12.973, 12.974]);
  });

  it('drops a jump while parked, minutes apart', () => {
    const route = [at(0, 12.97, 0), at(60, 12.98, 0), at(120, 12.97, 0)];
    expect(lats(route)).toEqual([12.97, 12.97]);
  });

  it('keeps a real errand from a parked spot hours apart', () => {
    const route = [at(0, 12.97, 0), at(3600, 12.98, 0), at(7200, 12.97, 0)];
    expect(lats(route)).toHaveLength(3);
  });

  it('keeps a real U-turn: the jump matches the reported speed', () => {
    // 60 km/h: ~500 m out in 30 s, and back.
    const route = [at(0, 12.97, 60), at(30, 12.9745, 60), at(60, 12.9702, 60)];
    expect(lats(route)).toHaveLength(3);
  });

  it('drops a small dirty point a few hundred metres off at city speed', () => {
    // 12:06:17 at 32 km/h, 12:06:27 reads 44 km/h but sits ~250 m off to the
    // side, 12:06:43 back on the road at 13 km/h. 44 km/h covers ~120 m in
    // 10 s, so ~250 m in 10 s is not where the vehicle was.
    const side = (seconds: number, lat: number, lon: number, speed: number) =>
      at(seconds, lat, speed, { longitude: lon });
    const route = [
      side(0, 12.97, 77.59, 32),
      side(10, 12.9705, 77.5923, 44), // ~250 m east of the road
      side(26, 12.9711, 77.59, 13),
      side(36, 12.9714, 77.59, 11),
    ];
    expect(cleanRoute(route).map((f) => f.longitude)).toEqual([77.59, 77.59, 77.59]);
  });

  it('keeps hard acceleration: the distance matches the speed', () => {
    const route = [at(0, 12.97, 10), at(10, 12.9708, 45), at(20, 12.972, 45)];
    expect(lats(route)).toHaveLength(3);
  });

  it('keeps a parked tracker wandering a few metres', () => {
    const route = [at(0, 12.97, 0), at(30, 12.9702, 0), at(60, 12.97, 0)];
    expect(lats(route)).toHaveLength(3);
  });

  it('keeps ordinary driving and small jitter untouched', () => {
    const route = [at(0, 12.97), at(10, 12.971), at(20, 12.9712), at(30, 12.972)];
    expect(lats(route)).toHaveLength(4);
  });

  it('leaves out a position from 0 satellites even when flagged fixed', () => {
    // A tracker powering up sends its last saved spot, 40 min before the trip.
    const route = [at(0, 12.95, 0, { satellites: 0 }), at(2400, 12.97), at(2410, 12.971)];
    expect(lats(route)).toEqual([12.97, 12.971]);
  });

  it('does not hold an unknown satellite count against a fix', () => {
    const route = [at(0, 12.97, 40, { satellites: null }), at(10, 12.971)];
    expect(lats(route)).toHaveLength(2);
  });

  it('leaves out fixes without a GPS lock, and 0,0', () => {
    const route = [
      at(0, 12.97),
      at(10, 12.95, 40, { gps_fixed: false }),
      at(20, 0, 40, { longitude: 0 }),
      at(30, 12.971),
    ];
    expect(lats(route)).toEqual([12.97, 12.971]);
  });

  it('does not drop the first or last fix of a window', () => {
    const route = [at(0, 12.99), at(10, 12.971), at(20, 12.972), at(30, 12.99)];
    expect(lats(route)).toHaveLength(4);
  });

  it('shortens the distance a dirty point used to add', () => {
    const route = [at(0, 12.97), at(10, 12.971), at(20, 12.99), at(30, 12.973), at(40, 12.974)];
    expect(trackDistanceKm(route)).toBeGreaterThan(4);
    expect(trackDistanceKm(cleanRoute(route))).toBeLessThan(0.5);
  });
});

describe('IST date/time pickers', () => {
  it('reads a datetime-local value as IST, whatever the browser zone', () => {
    // 08:30 IST is 03:00 UTC.
    expect(isoFromIstInput('2026-10-02T08:30')).toBe('2026-10-02T03:00:00.000Z');
    // Just after IST midnight is still the previous day in UTC.
    expect(isoFromIstInput('2026-10-02T00:10')).toBe('2026-10-01T18:40:00.000Z');
    expect(isoFromIstInput('')).toBeUndefined();
    expect(isoFromIstInput(null)).toBeUndefined();
  });

  it('shows an instant as IST wall-clock, and round-trips', () => {
    expect(istInputFromIso('2026-10-01T18:40:00Z')).toBe('2026-10-02T00:10');
    expect(istInputFromIso(isoFromIstInput('2026-12-31T23:59'))).toBe('2026-12-31T23:59');
    expect(istInputFromIso(null)).toBe('');
    expect(istInputFromIso('not a date')).toBe('');
  });
});

describe('drawingRoute', () => {
  // ~1 m is 0.000009 degree.
  let id = 0;
  const at = (seconds: number, north: number, speed = 30, east = 0): Fix => ({
    id: ++id,
    device_id: 'd',
    latitude: 12.97 + north * 0.000009,
    longitude: 77.59 + east * 0.0000092,
    speed_kmh: speed,
    course_deg: 0,
    gps_fixed: true,
    satellites: 8,
    fixed_at: new Date(Date.UTC(2026, 8, 28, 10, 0, seconds)).toISOString(),
    received_at: new Date(Date.UTC(2026, 8, 28, 10, 0, seconds)).toISOString(),
  });
  const kept = (route: Fix[]) => drawingRoute(route).map((f) => route.indexOf(f));

  it('drops the drift around a halt', () => {
    const route = [
      at(0, 0), at(10, 110),
      at(70, 115, 0), at(130, 105, 0), at(190, 118, 1),
      at(250, 200), at(260, 310),
    ];
    expect(kept(route)).toEqual([0, 1, 5, 6]);
  });

  it('keeps slow fixes through a turn', () => {
    const route = [at(0, 0), at(10, 80), at(20, 90, 2), at(30, 92, 2, 8), at(40, 92, 30, 60), at(50, 92, 30, 140)];
    expect(kept(route)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('positionMayBeOld', () => {
  const at = '2026-12-11T18:00:00Z';
  const f = (extra: Partial<Fix>): Fix =>
    ({ id: 1, device_id: 'd1', latitude: 16.2, longitude: 77.35, speed_kmh: 0, course_deg: 0, gps_fixed: true, satellites: 9, fixed_at: at, received_at: at, ...extra }) as Fix;

  it('is false for a fix with a lock', () => {
    expect(positionMayBeOld(f({}))).toBe(false);
  });

  it('is false when the flag is cleared but 4 or more satellites were in use', () => {
    expect(positionMayBeOld(f({ gps_fixed: false, satellites: 15 }))).toBe(false);
    expect(positionMayBeOld(f({ gps_fixed: false, satellites: 4 }))).toBe(false);
  });

  it('is true with no lock and too few or unknown satellites', () => {
    expect(positionMayBeOld(f({ gps_fixed: false, satellites: 3 }))).toBe(true);
    expect(positionMayBeOld(f({ gps_fixed: false, satellites: null }))).toBe(true);
  });

  it('is true for 0 satellites, whatever the flag says', () => {
    expect(positionMayBeOld(f({ gps_fixed: true, satellites: 0 }))).toBe(true);
  });
});
