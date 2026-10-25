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

  it('lists short stops too when asked for every halt', () => {
    const fixes = [at(0, 40), at(5, 0), at(8, 0), at(10, 30), at(20, 0), at(35, 0), at(40, 25)];
    const halts = findHalts(fixes, t0, t0 + 3_600_000, 0);
    expect(halts.map((h) => h.minutes)).toEqual([3, 15]);
  });

  it('leaves out a stop shorter than the minimum', () => {
    const fixes = [at(0, 40), at(5, 0), at(5.5, 0), at(10, 30)];
    expect(findHalts(fixes, t0, t0 + 3_600_000, 1).length).toBe(0);
    expect(findHalts(fixes, t0, t0 + 3_600_000, 0).length).toBe(1);
  });

  it('measures a stop still going on to the end of the window', () => {
    const fixes = [at(0, 40), at(10, 0)];
    const halts = findHalts(fixes, t0, t0 + 30 * 60_000);
    expect(halts.length).toBe(1);
    expect(halts[0].minutes).toBe(20);
  });

  it('starts a halt that is there from the first fix at 12:00 am, and ends one that runs on at 11:59 pm', () => {
    // IST day: 00:00 IST = 18:30Z the evening before.
    const midnight = Date.parse('2026-10-21T18:30:00Z');
    const dayEnd = midnight + 24 * 3_600_000;
    const stamp = (minutes: number, speed: number): Fix => {
      const f = at(0, speed);
      const iso = new Date(midnight + minutes * 60_000).toISOString();
      return { ...f, fixed_at: iso, received_at: iso };
    };
    // Parked overnight: first fix 06:00 (stationary), off at 07:00; the day's last stop goes on past 22:10.
    const fixes = [stamp(360, 0), stamp(370, 0), stamp(420, 30), stamp(1320, 0), stamp(1330, 0)];
    const halts = findHalts(fixes, midnight, dayEnd);
    expect(halts.length).toBe(2);
    expect(halts[0].from).toBe(midnight); // 12:00 am, not 06:00
    expect(halts[0].minutes).toBe(370);
    expect(halts[1].to).toBe(dayEnd); // to the end of the day
    expect(halts[1].shownTo).toBe(dayEnd - 1000); // said as 11:59 pm
    expect(halts[0].shownTo).toBe(halts[0].to);
  });
});
