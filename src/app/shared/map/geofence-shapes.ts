import type { Feature, FeatureCollection } from 'geojson';

import { Geofence } from '../../core/models';

/** [lng, lat] ring for a circle -- map-maplibre.ts's geodesicCircle. */
export type CircleRing = (lat: number, lng: number, metres: number) => [number, number][];

/**
 * Geofences as GeoJSON polygons, one feature each, named for the popup.
 *
 * GeoJSON wants [lng, lat] and a closed ring (first point repeated last);
 * the API stores polygons as an open list of {lat, lng}. A fence missing
 * what its kind needs -- a circle with no centre, a polygon of fewer than
 * three corners -- is skipped rather than drawn as a sliver.
 */
export function geofenceFeatures(
  fences: readonly Geofence[],
  circleRing: CircleRing,
): FeatureCollection {
  const features: Feature[] = [];
  for (const fence of fences) {
    let ring: [number, number][] | null = null;
    if (fence.kind === 'circle') {
      if (fence.center && fence.radius_m) {
        ring = circleRing(fence.center.lat, fence.center.lng, fence.radius_m);
      }
    } else if (fence.vertices && fence.vertices.length >= 3) {
      ring = fence.vertices.map((p) => [p.lng, p.lat] as [number, number]);
      ring.push(ring[0]);
    }
    if (ring) {
      features.push({
        type: 'Feature',
        properties: { id: fence.id, name: fence.name },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
