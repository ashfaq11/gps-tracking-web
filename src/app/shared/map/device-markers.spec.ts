import { toDeviceMarkers, PositionedDevice } from './device-markers';
import { HALTED_THRESHOLD_MIN } from '../../core/format';

function entry(overrides: Partial<PositionedDevice> = {}): PositionedDevice {
  return {
    device: { device_id: 'dev-a', last_seen: '2026-09-10T10:00:00Z', fix_count: 3 },
    latest: {
      id: 1,
      device_id: 'dev-a',
      latitude: 12.9,
      longitude: 77.6,
      speed_kmh: 10,
      course_deg: 90,
      gps_fixed: true,
      satellites: 8,
      fixed_at: null,
      received_at: '2026-09-10T10:00:00Z',
    },
    ...overrides,
  } as PositionedDevice;
}

describe('toDeviceMarkers', () => {
  it('includes the vehicle type in the popup details, matching the chosen icon', () => {
    const [marker] = toDeviceMarkers(
      [entry()],
      (id) => id,
      () => null,
      () => 'truck',
      (key) => key,
    );

    expect(marker.icon).toBe('truck');
    expect(marker.details).toContainEqual(['popup.type', 'marker.icon.truck']);
  });

  it('shows coordinates, heading and satellites only when asked to (admins)', () => {
    const labels = (show: boolean) =>
      toDeviceMarkers([entry()], (id) => id, undefined, undefined, (k) => k, undefined, show)[0]
        .details!.map(([label]) => label);

    for (const diagnostic of ['popup.position', 'popup.heading', 'popup.satellites']) {
      expect(labels(true)).toContain(diagnostic);
      expect(labels(false)).not.toContain(diagnostic);
    }
    // Speed stays for everyone.
    expect(labels(false)).toContain('popup.speed');
  });

  it('counts a vehicle as moving only while its speed is recent', () => {
    const now = new Date().toISOString();
    const fresh = entry();
    fresh.device.last_seen = now;
    const parked = entry();
    parked.device.last_seen = now;
    parked.latest.speed_kmh = 0;
    // Went silent mid-journey months ago: the last fix still says 10 km/h.
    const silent = entry();

    const [a, b, c] = toDeviceMarkers([fresh, parked, silent], (id) => id);

    expect(a.moving).toBe(true);
    expect(b.moving).toBe(false);
    expect(c.moving).toBe(false);
  });

  it('pulses every reporting vehicle, parked or moving, but not a silent one', () => {
    const now = new Date().toISOString();
    const fresh = entry();
    fresh.device.last_seen = now;
    const parked = entry();
    parked.device.last_seen = now;
    parked.latest.speed_kmh = 0;
    parked.latest.course_deg = null;
    const silent = entry();

    const [a, b, c] = toDeviceMarkers([fresh, parked, silent], (id) => id, () => 30);

    expect(a.livePulse).toBe(true);
    expect(b.livePulse).toBe(true);
    expect(c.livePulse).toBe(false);
  });

  it('defaults to a car when no icon has been chosen', () => {
    const [marker] = toDeviceMarkers([entry()], (id) => id);

    expect(marker.icon).toBe('car');
    expect(marker.details).toContainEqual(['popup.type', 'marker.icon.car']);
  });

  it('carries the halted duration onto the marker once past the threshold', () => {
    expect(HALTED_THRESHOLD_MIN).toBe(10);

    const [halted] = toDeviceMarkers([entry()], (id) => id, () => 12);
    expect(halted.halted).toBe(true);
    expect(halted.haltedMinutes).toBe(12);

    const [notYet] = toDeviceMarkers([entry()], (id) => id, () => 9);
    expect(notYet.halted).toBe(false);
  });

  it('adds distance/top-speed/GPS-signal rows once extra stats have loaded, not before', () => {
    const [before] = toDeviceMarkers([entry()], (id) => id, undefined, undefined, (key) => key);
    expect(before.details?.some(([label]) => label === 'popup.distance')).toBe(false);

    const [after] = toDeviceMarkers(
      [entry()],
      (id) => id,
      undefined,
      undefined,
      (key) => key,
      () => ({ distance: '12.3 km', topSpeed: '80 km/h', gpsSignal: '92%' }),
    );
    expect(after.details).toContainEqual(['popup.distance', '12.3 km']);
    expect(after.details).toContainEqual(['popup.topSpeed', '80 km/h']);
    expect(after.details).toContainEqual(['popup.gpsSignal', '92%']);
  });
});
