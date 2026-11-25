import {
  HALTED_THRESHOLD_MIN,
  formatCoords,
  formatCourse,
  formatDurationMin,
  formatSpeed,
  relativeTime,
  statusOf,
} from '../../core/format';
import { DeviceWithFix, Fix } from '../../core/models';
import { MapMarker } from './map.types';
import { DEFAULT_VEHICLE_ICON, VEHICLE_ICON_LABEL_KEYS, VehicleIcon } from './vehicle-icons';

/** A fleet entry that is known to have a position, so it can be plotted. */
export type PositionedDevice = DeviceWithFix & { latest: Fix };

/**
 * Turn devices into map markers.
 *
 * Shared by the dashboard and the live map so the two cannot drift: a device
 * that reads "Idle" with a popup showing its speed on one screen must read
 * exactly the same on the other.
 */
/** Distance/top-speed/GPS-signal over whatever window the caller loaded --
 * the same three facts device-detail's stat grid shows, just for a device
 * the fleet map hasn't fetched full history for yet. `null` while that
 * history is still loading (or hasn't been requested at all), so those
 * rows only appear once there is something real to say. */
export type ExtraStats = { distance: string; topSpeed: string; gpsSignal: string };

/** The longest stop that still gets a caption on the map: two days. */
const HALT_LABEL_MAX_MIN = 2 * 24 * 60;

export function toDeviceMarkers(
  entries: readonly PositionedDevice[],
  labelFor: (deviceId: string) => string,
  haltedMinutesFor?: (deviceId: string) => number | null,
  iconFor?: (deviceId: string) => VehicleIcon,
  /** Popup row labels are user-visible, so they come from the caller's
   * dictionary rather than being baked in English. */
  translate: (key: string) => string = (key) => key,
  /** Lazy: a fleet-wide poll fetches only each device's latest fix, not its
   * whole history, so these three are unknown until the caller has fetched
   * that device's history separately (e.g. once its popup is opened). */
  extraStatsFor?: (deviceId: string) => ExtraStats | null,
  /** Tracker diagnostics -- raw coordinates, heading, satellite count --
   * are for admins; an ordinary account sees the vehicle on the map. */
  showDiagnostics = true,
  /** The live map: carry the current speed so a moving vehicle gets a small speed tag. */
  withSpeed = false,
): MapMarker[] {
  return entries.map(({ device, latest }) => {
    const haltedMinutes = haltedMinutesFor?.(device.device_id) ?? null;
    const halted = haltedMinutes !== null && haltedMinutes >= HALTED_THRESHOLD_MIN;
    const icon = iconFor?.(device.device_id) ?? DEFAULT_VEHICLE_ICON;
    const extra = extraStatsFor?.(device.device_id) ?? null;

    const details: (readonly [string, string])[] = [
      [translate('popup.device'), device.device_id],
      [translate('popup.type'), translate(VEHICLE_ICON_LABEL_KEYS[icon])],
      [translate('popup.lastSeen'), relativeTime(device.last_seen)],
      [translate('popup.speed'), formatSpeed(latest.speed_kmh)],
      ...(showDiagnostics
        ? ([
            [translate('popup.heading'), formatCourse(latest.course_deg)],
            [translate('popup.satellites'), latest.satellites?.toString() ?? '--'],
            [translate('popup.position'), formatCoords(latest.latitude, latest.longitude)],
          ] as const)
        : []),
    ];
    if (extra) {
      details.push(
        [translate('popup.distance'), extra.distance],
        [translate('popup.topSpeed'), extra.topSpeed],
        [translate('popup.gpsSignal'), extra.gpsSignal],
      );
    }
    if (halted) {
      details.push([translate('popup.halted'), formatDurationMin(haltedMinutes)]);
    }

    const status = statusOf(device.last_seen);
    return {
      id: device.device_id,
      lat: latest.latitude,
      lng: latest.longitude,
      label: labelFor(device.device_id),
      status,
      // A tracker that went silent mid-journey still has a speed on its
      // last fix; hours later that is not a vehicle on the move.
      moving: (latest.speed_kmh ?? 0) > 0 && (status === 'live' || status === 'idle'),
      courseDeg: latest.course_deg,
      ...(withSpeed ? { speedKmh: latest.speed_kmh ?? null } : {}),
      // Reporting now: pulse like the device page's current-location pin,
      // parked or not. A stale/offline device's position is history, not
      // "where it is", so it stays still.
      livePulse: status === 'live' || status === 'idle',
      icon,
      halted,
      // The permanent caption is for a stop someone may be waiting out. A
      // vehicle parked for weeks keeps its halted badge and the popup's
      // duration; captioned as well, a fleet of them buried the map under
      // overlapping "Halted for 21d" labels.
      haltedMinutes:
        haltedMinutes !== null && haltedMinutes <= HALT_LABEL_MAX_MIN ? haltedMinutes : null,
      details,
    };
  });
}
