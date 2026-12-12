import { ServerAlert } from './models';

/** The switches in Settings: several kinds of alert go together. */
export type AlertKind = 'motion' | 'ignition' | 'geofence' | 'overspeed' | 'harsh' | 'power';

/** How an alert is tinted: something began, something ended, something to look at. */
export type AlertTone = 'on' | 'off' | 'warn';

export interface AlertView {
  group: AlertKind;
  tone: AlertTone;
  title: string;
  text: string;
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Which Settings switch an alert kind belongs to. */
export function alertGroup(kind: ServerAlert['kind']): AlertKind {
  switch (kind) {
    case 'moving':
    case 'stopped':
      return 'motion';
    case 'ignition_on':
    case 'ignition_off':
    case 'idle':
      return 'ignition';
    case 'geofence_enter':
    case 'geofence_exit':
      return 'geofence';
    case 'overspeed':
      return 'overspeed';
    case 'power_cut':
    case 'sos':
    case 'tamper':
    case 'low_battery':
    case 'anti_theft':
    case 'subscription_expiring':
    case 'sim_expiring':
      return 'power';
    default:
      return 'harsh';
  }
}

/**
 * The words for one alert -- the same on the pop-up, the panel, the tray and
 * the history page, so a notification looks the same wherever it is read.
 */
export function describeAlert(alert: ServerAlert, vehicle: string, t: Translate): AlertView {
  const group = alertGroup(alert.kind);
  switch (alert.kind) {
    case 'moving':
      return {
        group,
        tone: 'on',
        title: t('alert.motion.startTitle'),
        text: alert.speed_kmh
          ? t('alert.motion.startSpeed', { vehicle, speed: alert.speed_kmh })
          : t('alert.motion.start', { vehicle }),
      };
    case 'stopped':
      return {
        group,
        tone: 'off',
        title: t('alert.motion.stopTitle'),
        text: t('alert.motion.stop', { vehicle }),
      };
    case 'ignition_on':
    case 'ignition_off': {
      const on = alert.kind === 'ignition_on';
      return {
        group,
        tone: on ? 'on' : 'off',
        title: t(on ? 'alert.ignition.onTitle' : 'alert.ignition.offTitle'),
        text: t(on ? 'alert.ignition.on' : 'alert.ignition.off', { vehicle }),
      };
    }
    case 'geofence_enter':
    case 'geofence_exit': {
      const entered = alert.kind === 'geofence_enter';
      return {
        group,
        tone: entered ? 'on' : 'off',
        title: t('geofence.alert.title'),
        text: t(entered ? 'geofence.alert.enter' : 'geofence.alert.exit', {
          vehicle,
          fence: alert.geofence_name ?? '',
        }),
      };
    }
    case 'overspeed':
      return {
        group,
        tone: 'warn',
        title: t('alert.overspeed.title'),
        text: t('alert.overspeed.text', {
          vehicle,
          speed: alert.speed_kmh ?? 0,
          limit: alert.limit_kmh ?? 0,
        }),
      };
    case 'power_cut':
      // The tracker's external power was cut: often the first step of a theft.
      return {
        group,
        tone: 'warn',
        title: t('alert.power.title'),
        text: t('alert.power.text', { vehicle }),
      };
    case 'sos':
      return { group, tone: 'warn', title: t('alert.sos.title'), text: t('alert.sos.text', { vehicle }) };
    case 'tamper':
      return { group, tone: 'warn', title: t('alert.tamper.title'), text: t('alert.tamper.text', { vehicle }) };
    case 'anti_theft':
      return { group, tone: 'warn', title: t('alert.antiTheft.title'), text: t('alert.antiTheft.text', { vehicle }) };
    case 'low_battery':
      return { group, tone: 'warn', title: t('alert.lowBattery.title'), text: t('alert.lowBattery.text', { vehicle }) };
    case 'idle':
      return { group, tone: 'warn', title: t('alert.idle.title'), text: t('alert.idle.text', { vehicle }) };
    case 'subscription_expiring':
      return { group, tone: 'warn', title: t('alert.renewal.title'), text: t('alert.renewal.subscription', { vehicle }) };
    case 'sim_expiring':
      return { group, tone: 'warn', title: t('alert.renewal.title'), text: t('alert.renewal.sim', { vehicle }) };
    default: {
      const braking = alert.kind === 'harsh_braking';
      return {
        group,
        tone: 'warn',
        title: t(braking ? 'alert.harsh.brakingTitle' : 'alert.harsh.accelerationTitle'),
        text: t(braking ? 'alert.harsh.braking' : 'alert.harsh.acceleration', {
          vehicle,
          from: alert.from_kmh ?? 0,
          to: alert.speed_kmh ?? 0,
        }),
      };
    }
  }
}

/** The alert kinds each Settings switch covers -- what the history page filters by. */
export const GROUP_KINDS: Record<AlertKind, readonly ServerAlert['kind'][]> = {
  motion: ['moving', 'stopped'],
  ignition: ['ignition_on', 'ignition_off', 'idle'],
  geofence: ['geofence_enter', 'geofence_exit'],
  overspeed: ['overspeed'],
  harsh: ['harsh_braking', 'harsh_acceleration'],
  power: ['power_cut', 'sos', 'tamper', 'low_battery', 'anti_theft', 'subscription_expiring', 'sim_expiring'],
};
