import { Fix } from '../../core/models';
import { gapKey, gapQuery, roadGapIndices } from './road-gaps';

const fix = (latitude: number, longitude: number, at: string, speed = 40): Fix => ({
  id: 1,
  device_id: 'd',
  latitude,
  longitude,
  speed_kmh: speed,
  course_deg: 0,
  gps_fixed: true,
  satellites: 8,
  fixed_at: at,
  received_at: at,
});

describe('roadGapIndices', () => {
  it('finds a jump no vehicle could drive (the tracker repeated an old spot, then caught up)', () => {
    const fixes = [
      fix(17.3263, 76.8565, '2026-12-09T07:25:00Z'),
      fix(17.3264, 76.8566, '2026-12-09T07:25:10Z'),
      // 13.7 km in 10 s
      fix(17.29687, 76.98174, '2026-12-09T07:25:20Z'),
    ];
    expect(roadGapIndices(fixes)).toEqual([2]);
  });

  it('finds a long silence on the move, but not a halt or a short hop', () => {
    const moving = [fix(17.0, 76.0, '2026-12-09T07:00:00Z'), fix(17.05, 76.0, '2026-12-09T07:20:00Z')];
    expect(roadGapIndices(moving)).toEqual([1]);
    const parked = [fix(17.0, 76.0, '2026-12-09T07:00:00Z', 0), fix(17.01, 76.0, '2026-12-09T08:00:00Z')];
    expect(roadGapIndices(parked)).toEqual([]);
    const near = [fix(17.0, 76.0, '2026-12-09T07:00:00Z'), fix(17.001, 76.0, '2026-12-09T09:00:00Z')];
    expect(roadGapIndices(near)).toEqual([]);
  });
});

describe('gap keys', () => {
  it('keys a gap by its two ends and asks with its duration', () => {
    const a = fix(17.3263, 76.8565, '2026-12-09T07:25:00Z');
    const b = fix(17.29687, 76.98174, '2026-12-09T07:42:00Z');
    expect(gapKey([a.latitude, a.longitude], [b.latitude, b.longitude])).toBe('17.3263,76.8565>17.29687,76.98174');
    expect(gapQuery(a, b)).toBe('17.3263,76.8565,17.29687,76.98174,1020');
  });
});
