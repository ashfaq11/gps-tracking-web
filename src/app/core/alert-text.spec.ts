import { alertGroup, describeAlert, GROUP_KINDS } from './alert-text';
import { ServerAlert, ServerAlertKind } from './models';

const t = (key: string, params?: Record<string, string | number>) =>
  `${key}${params ? ' ' + JSON.stringify(params) : ''}`;

const alert = (kind: ServerAlertKind, over: Partial<ServerAlert> = {}): ServerAlert => ({
  id: 1,
  device_id: 'dev-a',
  kind,
  occurred_at: '2026-10-22T04:30:00Z',
  latitude: null,
  longitude: null,
  speed_kmh: null,
  from_kmh: null,
  limit_kmh: null,
  geofence_id: null,
  geofence_name: null,
  ...over,
});

describe('alerts', () => {
  it('puts every kind under exactly one Settings switch', () => {
    const all: ServerAlertKind[] = [
      'moving', 'stopped', 'ignition_on', 'ignition_off', 'geofence_enter', 'geofence_exit',
      'overspeed', 'harsh_braking', 'harsh_acceleration',
      'power_cut', 'sos', 'tamper', 'low_battery', 'anti_theft', 'idle',
      'subscription_expiring', 'sim_expiring',
    ];
    for (const kind of all) {
      expect(GROUP_KINDS[alertGroup(kind)]).toContain(kind);
    }
    expect(Object.values(GROUP_KINDS).flat().length).toBe(all.length);
  });

  it('words a start with the speed when it is known', () => {
    expect(describeAlert(alert('moving', { speed_kmh: 18 }), 'Truck 1', t).text).toContain('alert.motion.startSpeed');
    expect(describeAlert(alert('moving'), 'Truck 1', t).text).toContain('alert.motion.start ');
  });

  it('tints starts green, stops and exits as ended, and speeding as a warning', () => {
    expect(describeAlert(alert('moving'), 'v', t).tone).toBe('on');
    expect(describeAlert(alert('stopped'), 'v', t).tone).toBe('off');
    expect(describeAlert(alert('geofence_exit'), 'v', t).tone).toBe('off');
    expect(describeAlert(alert('overspeed'), 'v', t).tone).toBe('warn');
    expect(describeAlert(alert('harsh_braking'), 'v', t).tone).toBe('warn');
  });

  it('words the 30-day renewal reminders', () => {
    expect(describeAlert(alert('subscription_expiring'), 'Car', t).text).toContain('alert.renewal.subscription');
    expect(describeAlert(alert('sim_expiring'), 'Car', t).text).toContain('alert.renewal.sim');
    expect(describeAlert(alert('sim_expiring'), 'Car', t).tone).toBe('warn');
  });

  it('carries the figures: limit, speeds, geofence name', () => {
    expect(describeAlert(alert('overspeed', { speed_kmh: 95, limit_kmh: 80 }), 'v', t).text).toContain('"limit":80');
    const harsh = describeAlert(alert('harsh_acceleration', { from_kmh: 20, speed_kmh: 70 }), 'v', t).text;
    expect(harsh).toContain('"from":20');
    expect(harsh).toContain('"to":70');
    expect(describeAlert(alert('geofence_enter', { geofence_name: 'Depot' }), 'v', t).text).toContain('Depot');
  });
});
