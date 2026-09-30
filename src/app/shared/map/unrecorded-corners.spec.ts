import { Fix } from '../../core/models';
import { unrecordedCorners } from './unrecorded-corners';

let id = 0;
function fix(lat: number, lng: number, seconds: number, course: number | null, speed = 30): Fix {
  id += 1;
  return {
    id,
    device_id: 'dev',
    latitude: lat,
    longitude: lng,
    speed_kmh: speed,
    course_deg: course,
    gps_fixed: true,
    satellites: 9,
    fixed_at: new Date(Date.UTC(2026, 8, 30, 6, 0, seconds)).toISOString(),
    received_at: new Date(Date.UTC(2026, 8, 30, 6, 0, seconds)).toISOString(),
  } as Fix;
}

// ~0.001 deg of latitude is ~110 m.
describe('unrecordedCorners', () => {
  it('flags an edge whose ends head in clearly different directions', () => {
    // Heading north, then east: the right turn happened between fixes 1 and 2.
    const fixes = [fix(12.97, 77.6, 0, 0), fix(12.971, 77.6, 10, 0), fix(12.9715, 77.6012, 20, 90)];
    expect(unrecordedCorners(fixes)).toEqual([2]);
  });

  it('leaves a straight road alone', () => {
    const fixes = [fix(12.97, 77.6, 0, 0), fix(12.971, 77.6, 10, 2), fix(12.972, 77.6, 20, 358)];
    expect(unrecordedCorners(fixes)).toEqual([]);
  });

  it('ignores short edges, where a corner cut is too small to see', () => {
    const fixes = [fix(12.97, 77.6, 0, 0), fix(12.9702, 77.6002, 10, 90)];
    expect(unrecordedCorners(fixes)).toEqual([]);
  });

  it('falls back to neighbouring edges when a fix has no usable course', () => {
    // Stationary-looking fixes (speed 0) report no meaningful course.
    const fixes = [
      fix(12.97, 77.6, 0, null, 0),
      fix(12.971, 77.6, 10, null, 0),
      fix(12.971, 77.6012, 20, null, 0),
      fix(12.971, 77.6024, 30, null, 0),
    ];
    // Fix 1 is the corner itself; edge 1->2 already runs along the new road.
    expect(unrecordedCorners(fixes)).toEqual([]);
    // Moved off the grid: now the edge from 1 cuts diagonally to the east road.
    const withCourse = [...fixes.slice(0, 2), fix(12.9715, 77.6012, 20, 90), fixes[3]];
    expect(unrecordedCorners(withCourse)).toEqual([2]);
  });

  it('never re-flags an existing gap or reads a heading across one', () => {
    const fixes = [fix(12.97, 77.6, 0, 0), fix(12.971, 77.6, 10, 0), fix(12.9715, 77.6012, 20, 90)];
    expect(unrecordedCorners(fixes, [2])).toEqual([]);
  });
});
