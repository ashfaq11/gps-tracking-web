import { Fix } from './models';
import { LOCK_CARRY_MS, SeenPosition, newestPosition, placeLiveFix, placeServerFix, rememberPosition } from './live-position';

const T0 = Date.parse('2026-12-08T05:00:00Z');

function fix(lat: number, minute: number, extra: Partial<Fix> = {}): Fix {
  const at = new Date(T0 + minute * 60_000).toISOString();
  return {
    id: minute,
    device_id: 'd1',
    latitude: lat,
    longitude: 77.6,
    speed_kmh: 40,
    course_deg: 10,
    gps_fixed: true,
    satellites: 9,
    fixed_at: at,
    received_at: at,
    ...extra,
  };
}

describe('placeLiveFix', () => {
  it('keeps the shown position for a stale repeat of the halt spot', () => {
    let seen: SeenPosition[] = [];
    const halt = fix(12.9, 0, { speed_kmh: 0 });
    seen = rememberPosition(seen, halt);
    const moved = fix(12.91, 1);
    seen = rememberPosition(seen, moved);
    const repeat = fix(12.9, 2);
    const placed = placeLiveFix(moved, repeat, seen);
    expect(placed.latitude).toBe(12.91);
    expect(placed.received_at).toBe(repeat.received_at);
  });

  it('keeps the shown position for a fix with no lock', () => {
    const shown = fix(12.91, 1);
    expect(placeLiveFix(shown, fix(12.5, 2, { gps_fixed: false }), []).latitude).toBe(12.91);
    expect(placeLiveFix(shown, fix(12.5, 2, { satellites: 0 }), []).latitude).toBe(12.91);
  });

  it('keeps the shown position lock with it, so one no-lock report does not mark it old', () => {
    const shown = fix(12.91, 1);
    const placed = placeLiveFix(shown, fix(12.5, 2, { gps_fixed: false, satellites: 0 }), []);
    expect(placed.gps_fixed).toBe(true);
    expect(placed.satellites).toBe(9);
    expect(placed.received_at).toBe(fix(12.5, 2).received_at);
  });

  it('still says no lock when the shown position had none either', () => {
    const shown = fix(12.91, 1, { gps_fixed: false, satellites: 0 });
    expect(placeLiveFix(shown, fix(12.5, 2, { gps_fixed: false, satellites: 0 }), []).gps_fixed).toBe(false);
  });

  it('takes a real new position, and a parked repeat with a new fix time', () => {
    const shown = fix(12.9, 0, { speed_kmh: 0 });
    const seen = rememberPosition([], shown);
    expect(placeLiveFix(shown, fix(12.92, 1), seen).latitude).toBe(12.92);
    expect(placeLiveFix(shown, fix(12.9, 1, { speed_kmh: 0 }), seen).latitude).toBe(12.9);
  });

  it('forgets positions older than 30 minutes', () => {
    const seen = rememberPosition(rememberPosition([], fix(12.9, 0)), fix(12.95, 31));
    expect(seen.map((p) => p.latitude)).toEqual([12.95]);
  });

  it('keeps the new halt when the tracker resends the previous halt at 0 km/h', () => {
    const p = fix(12.9, 0, { speed_kmh: 0 });
    const q = fix(12.92, 10, { speed_kmh: 0 });
    let seen = rememberPosition(rememberPosition([], p), q);
    const repeat = fix(12.9, 15, { speed_kmh: 0 });
    expect(placeLiveFix(q, repeat, seen).latitude).toBe(12.92);
    seen = rememberPosition(seen, repeat);
    expect(placeLiveFix(q, fix(12.9, 16, { speed_kmh: 0 }), seen).latitude).toBe(12.92);
  });

  it('takes back a spot after only parked drift', () => {
    const a = fix(12.9, 0, { speed_kmh: 0 });
    const drift = fix(12.90007, 1, { speed_kmh: 0 });
    const seen = rememberPosition(rememberPosition([], a), drift);
    expect(placeLiveFix(drift, fix(12.9, 2, { speed_kmh: 0 }), seen).latitude).toBe(12.9);
  });
});

describe('placeServerFix', () => {
  const p = fix(12.9, 0, { speed_kmh: 0 });
  const q = fix(12.92, 10, { speed_kmh: 0 });
  const seen = rememberPosition(rememberPosition([], p), q);

  it('does not move the vehicle back to a spot it left', () => {
    expect(placeServerFix(q, fix(12.9, 15, { speed_kmh: 0 }), seen).latitude).toBe(12.92);
  });

  it('takes the server answer otherwise', () => {
    expect(placeServerFix(p, q, seen).latitude).toBe(12.92);
    expect(placeServerFix(q, fix(12.9, 15, { speed_kmh: 0 }), []).latitude).toBe(12.9);
  });

  it('keeps a good shown position, and its lock, when the server has only a no-lock report', () => {
    const noLock = fix(12.9001, 20, { gps_fixed: false, satellites: null, speed_kmh: 0 });
    const placed = placeServerFix(q, noLock, seen);
    expect(placed.latitude).toBe(12.92);
    expect(placed.gps_fixed).toBe(true);
    expect(placed.satellites).toBe(9);
    expect(placed.received_at).toBe(noLock.received_at);
  });

  it('keeps it hours later at the same spot (parked under cover)', () => {
    const later = fix(12.92, 10 + 5 * 60, { gps_fixed: false, satellites: 0, speed_kmh: 0 });
    expect(placeServerFix(q, later, []).gps_fixed).toBe(true);
  });

  it('takes the server answer when the shown position is old and somewhere else', () => {
    const minutes = 10 + LOCK_CARRY_MS / 60_000 + 1;
    const elsewhere = fix(13.5, minutes, { gps_fixed: false, speed_kmh: 0 });
    expect(placeServerFix(q, elsewhere, []).latitude).toBe(13.5);
  });
});

describe('newestPosition', () => {
  it('is the newest fix when it has a lock', () => {
    expect(newestPosition([fix(12.9, 0), fix(12.91, 1)])?.latitude).toBe(12.91);
  });

  it('puts a newest fix with no lock at the last locked position', () => {
    const newest = fix(12.5, 2, { gps_fixed: false, satellites: 0 });
    const placed = newestPosition([fix(12.9, 0), fix(12.91, 1), newest]);
    expect(placed?.latitude).toBe(12.91);
    expect(placed?.gps_fixed).toBe(true);
    expect(placed?.id).toBe(newest.id);
  });

  it('keeps a no-lock fix when the window has no lock at all, and is null for none', () => {
    expect(newestPosition([fix(12.5, 2, { gps_fixed: false })])?.gps_fixed).toBe(false);
    expect(newestPosition([])).toBeNull();
  });
});
