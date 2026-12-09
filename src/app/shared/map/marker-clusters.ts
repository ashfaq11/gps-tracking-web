import { DeviceStatus } from '../../core/models';
import { MapMarker } from './map.types';

/** Below this many vehicles nothing is grouped: every vehicle stays readable on its own. */
export const CLUSTER_MIN_MARKERS = 20;
/** The fleet's extent is cut into this many cells across its longer side. */
const GRID_CELLS = 10;
/** A cell needs at least this many vehicles to become one group marker. */
const MIN_GROUP = 3;
/** Group marker ids start with this, so a click on one is told apart from a vehicle. */
export const CLUSTER_PREFIX = 'cluster:';

const STATUS_RANK: Record<DeviceStatus, number> = { live: 0, idle: 1, stale: 2, offline: 3 };

export interface ClusterResult {
  markers: MapMarker[];
  /** Group marker id -> the vehicle ids inside it. */
  members: Record<string, string[]>;
}

/**
 * Groups crowded vehicles of a big fleet into one counted marker per grid cell.
 *
 * The grid comes from the fleet's own extent, not from the map's zoom, on purpose: the map
 * frames its markers by itself, so a zoom-based grid would change the markers, which would
 * change the framing, which would change the zoom again. Showing only one group's vehicles
 * shrinks the extent, so they then separate. `keep` (the selected vehicle) is never grouped.
 */
export function clusterMarkers(markers: readonly MapMarker[], keep: string | null, groupLabel: (count: number) => string): ClusterResult {
  if (markers.length < CLUSTER_MIN_MARKERS) {
    return { markers: [...markers], members: {} };
  }
  const lats = markers.map((m) => m.lat);
  const lngs = markers.map((m) => m.lng);
  const minLat = Math.min(...lats);
  const minLng = Math.min(...lngs);
  const span = Math.max(Math.max(...lats) - minLat, Math.max(...lngs) - minLng);
  if (span <= 0) {
    return { markers: [...markers], members: {} };
  }
  const cell = span / GRID_CELLS;
  const cells = new Map<string, MapMarker[]>();
  const out: MapMarker[] = [];
  for (const marker of markers) {
    if (marker.id === keep) {
      out.push(marker);
      continue;
    }
    const key = `${Math.floor((marker.lat - minLat) / cell)}_${Math.floor((marker.lng - minLng) / cell)}`;
    const list = cells.get(key);
    if (list) list.push(marker);
    else cells.set(key, [marker]);
  }
  const members: Record<string, string[]> = {};
  for (const [key, list] of cells) {
    if (list.length < MIN_GROUP) {
      out.push(...list);
      continue;
    }
    const id = CLUSTER_PREFIX + key;
    members[id] = list.map((m) => m.id);
    const best = list.reduce((a, b) => (STATUS_RANK[b.status] < STATUS_RANK[a.status] ? b : a));
    out.push({
      id,
      lat: list.reduce((sum, m) => sum + m.lat, 0) / list.length,
      lng: list.reduce((sum, m) => sum + m.lng, 0) / list.length,
      label: groupLabel(list.length),
      status: best.status,
      kind: 'device',
      courseDeg: null,
    });
  }
  return { markers: out, members };
}
