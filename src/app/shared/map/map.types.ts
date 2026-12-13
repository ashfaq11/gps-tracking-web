import { DeviceStatus } from '../../core/models';
import { VehicleIcon } from './vehicle-icons';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  status: DeviceStatus;
  /**
   * 'current' draws the standard current-location puck -- the blue dot with
   * a white ring that every mapping app uses for "here". 'device' keeps the
   * same shape but takes its fill from `status`, which is what the fleet map
   * needs: with ten devices on screen, the colour has to say which of them
   * is still reporting.
   */
  kind?: 'device' | 'current';
  /** Heading in degrees, 0 = north. Null draws a plain dot instead of a cone. */
  courseDeg?: number | null;
  /**
   * Which glyph to draw inside the disc. Omitted means the generic default,
   * so a caller that does not care about vehicle types needs to pass
   * nothing.
   */
  icon?: VehicleIcon;
  /**
   * True once the vehicle has read 0 km/h for longer than
   * HALTED_THRESHOLD_MIN, independent of `status` -- a device can be Live
   * (reporting every few seconds) while parked for hours. Drawn as a small
   * badge rather than a recolour, so it never has to compete with status or
   * selection for the disc's own colour.
   */
  halted?: boolean;
  /** How long it has been halted, minutes -- shown as a permanent label
   * next to the marker (see map.ts's syncMarkers) so it reads at a glance
   * rather than only inside the popup. Ignored unless `halted` is true. */
  haltedMinutes?: number | null;
  /** Current speed, km/h. Set only where a small speed tag should show by a moving vehicle (the live map, the vehicle page and its replay). */
  speedKmh?: number | null;
  /** Reporting a speed above zero, and recently enough to believe it --
   * what a map asked to `focusMoving` frames. */
  moving?: boolean;
  /**
   * Pulse even when the heading caret is hidden (no course, or halted).
   * Set by the device page's own pin while it sits on the device's latest
   * fix and that fix is fresh, so "where it is right now" gets the same
   * live ring a moving vehicle -- or the trip-replay dot -- already gets,
   * the way a phone's location dot keeps pulsing while you stand still.
   * The caret stays gated on a real, current heading.
   */
  livePulse?: boolean;
  /** Rows rendered in the popup, in order. Values are escaped as text. */
  details?: readonly (readonly [string, string])[];
}

/** One historical fix, drawn as a small dot along the trail. */
export interface MapPoint {
  id: number;
  lat: number;
  lng: number;
  /** Shown on hover. */
  label?: string;
  /** True for a fix taken while the vehicle was stopped -- drawn in the
   * halted colour instead of the ordinary trail dot. */
  halted?: boolean;
  /** Set on exactly one point per stop (its middle fix) once the stop is
   * past HALTED_THRESHOLD_MIN, so a permanent "Halted 12 min" label is
   * drawn there -- every point in the stop is still coloured via `halted`
   * above, but only one of them carries the label. */
  haltedMinutes?: number | null;
  /** More than 1 when several halts close together are drawn as this one badge: `haltedMinutes` is
   * then their TOTAL, and the badge reads "P × N · total" (see halt-clusters.ts). */
  haltedCount?: number | null;
  /** Heading at this fix, degrees clockwise from north -- drawn as a small
   * arrow. Null/omitted falls back to the direction towards the next point. */
  courseDeg?: number | null;
}

/** A dropped pin -- the standard red teardrop for "this exact spot". */
export interface MapPin {
  id: number;
  lat: number;
  lng: number;
  label: string;
  details?: readonly (readonly [string, string])[];
}

/** A thin line behind the markers: where one vehicle has been since the map was opened (the live map). */
export interface MapTrail {
  id: string;
  points: readonly (readonly [number, number])[];
  color: string;
}

export interface MapTrack {
  points: readonly (readonly [number, number])[];
  /** Falls back to the accent colour. */
  color?: string;
  /**
   * Indices into `points` where the trail is not known to be continuous --
   * each one starts a new segment, and the edge into it is drawn as a
   * dashed connector rather than as trail.
   *
   * A tracker that loses signal in a tunnel or runs flat reappears somewhere
   * else entirely, and joining those two fixes with a solid line -- worse,
   * with a road-snapped one -- asserts a journey nobody observed. The dashed
   * connector says "it got from here to there somehow" without inventing
   * the route.
   */
  gaps?: readonly number[];
  /** The likely road across a gap, by `gapKey(from, to)` (road-gaps.ts): drawn
   * fainter along the road instead of the straight dashed connector. */
  gapPaths?: ReadonlyMap<string, readonly (readonly [number, number])[]>;
  /** Speed at each point, km/h, lined up with `points`. Set, the track is
   * drawn speed-coloured (see speed-bands.ts) instead of in `color`. */
  speeds?: readonly (number | null)[];
  /** The vehicle's overspeed limit, km/h: red starts above it. */
  speedLimitKmh?: number | null;
}
