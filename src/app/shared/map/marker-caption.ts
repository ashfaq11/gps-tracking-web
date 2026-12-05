import { formatSpeed } from '../../core/format';
import { MapMarker } from './map.types';

/**
 * The small permanent caption by a marker: how long a halted vehicle has been parked, or the speed of
 * a moving one (only where the caller set `speedKmh`: the live map, the vehicle page and its replay). Null: no caption.
 */
export function markerCaption(
  marker: MapMarker,
  haltedText: (minutes: number) => string,
): { text: string; kind: 'halted' | 'speed' } | null {
  if (marker.halted && marker.haltedMinutes != null) {
    return { text: haltedText(marker.haltedMinutes), kind: 'halted' };
  }
  if (!marker.halted && marker.moving && (marker.speedKmh ?? 0) > 0) {
    return { text: formatSpeed(marker.speedKmh), kind: 'speed' };
  }
  return null;
}
