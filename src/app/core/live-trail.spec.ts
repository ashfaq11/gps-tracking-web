import { Fix } from './models';
import { withLiveTrail } from './live-trail';

const T0 = Date.parse('2026-12-08T05:00:00Z');

function fix(id: number, minute: number, lat = 12.9, speed = 40): Fix {
  const at = new Date(T0 + minute * 60_000).toISOString();
  return {
    id,
    device_id: 'd1',
    latitude: lat,
    longitude: 77.6,
    speed_kmh: speed,
    course_deg: 10,
    gps_fixed: true,
    satellites: 9,
    fixed_at: at,
    received_at: at,
  };
}

const ids = (t: Record<string, Fix[]>) => (t['d1'] ?? []).map((f) => f.id);

describe('withLiveTrail', () => {
  it('joins positions in time order', () => {
    let t = withLiveTrail({}, [fix(1, 0)], 10);
    t = withLiveTrail(t, [fix(3, 2, 12.92)], 10);
    t = withLiveTrail(t, [fix(2, 1, 12.91)], 10);
    expect(ids(t)).toEqual([1, 2, 3]);
  });

  it('returns the same object for a fix already held', () => {
    const t = withLiveTrail({}, [fix(1, 0)], 10);
    expect(withLiveTrail(t, [fix(1, 0)], 10)).toBe(t);
  });

  it('starts again after a long silence, without the previous halt', () => {
    const t = withLiveTrail(withLiveTrail({}, [fix(1, 0, 12.9, 0)], 10), [fix(2, 16, 12.95)], 10);
    expect(ids(t)).toEqual([2]);
  });

  it('keeps a driving vehicle\'s line across lost signal', () => {
    const t = withLiveTrail(withLiveTrail({}, [fix(1, 0)], 10), [fix(2, 20, 12.95)], 10);
    expect(ids(t)).toEqual([1, 2]);
  });

  it('sorts a backlog after lost signal in', () => {
    let t = withLiveTrail({}, [fix(1, 0), fix(4, 10, 12.94)], 10);
    t = withLiveTrail(t, [fix(2, 3, 12.91), fix(3, 6, 12.92)], 10);
    expect(ids(t)).toEqual([1, 2, 3, 4]);
  });

  it('keeps each trail to its newest', () => {
    let t: Record<string, Fix[]> = {};
    for (let i = 1; i <= 5; i++) {
      t = withLiveTrail(t, [fix(i, i, 12.9 + i / 1000)], 3);
    }
    expect(ids(t)).toEqual([3, 4, 5]);
  });
});
