import { Fix } from '../../core/models';
import { findHalts } from './halts-report';

const t0 = Date.parse('2026-10-22T00:00:00Z');
let nextId = 1;
const at = (minutes: number, speed: number): Fix =>
  ({
    id: nextId++,
    device_id: 'dev-a',
    latitude: 12.9,
    longitude: 77.6,
    speed_kmh: speed,
    gps_fixed: true,
    fixed_at: new Date(t0 + minutes * 60_000).toISOString(),
    received_at: new Date(t0 + minutes * 60_000).toISOString(),
  }) as Fix;

describe('findHalts', () => {
  it('lists stops of 10 minutes or more, as the app does', () => {
    const fixes = [at(0, 40), at(5, 0), at(8, 0), at(10, 30), at(20, 0), at(35, 0), at(40, 25)];
    const halts = findHalts(fixes, t0, t0 + 3_600_000);
    expect(halts.length).toBe(1); // the 3-minute pause is not a halt
    expect(halts[0].minutes).toBe(15);
  });

  it('measures a stop still going on to the end of the window', () => {
    const fixes = [at(0, 40), at(10, 0)];
    const halts = findHalts(fixes, t0, t0 + 30 * 60_000);
    expect(halts.length).toBe(1);
    expect(halts[0].minutes).toBe(20);
  });
});
