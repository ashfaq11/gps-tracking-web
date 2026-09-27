import type { Polygon } from 'geojson';

import { Geofence } from '../../core/models';
import { geofenceFeatures } from './geofence-shapes';

function fence(overrides: Partial<Geofence>): Geofence {
  return {
    id: 1,
    name: 'Depot',
    kind: 'polygon',
    vertices: null,
    center: null,
    radius_m: null,
    device_ids: [],
    alert_on_exit: true,
    alert_on_enter: false,
    owner_id: 1,
    owner_username: null,
    created_at: '2026-09-27T00:00:00Z',
    updated_at: '2026-09-27T00:00:00Z',
    ...overrides,
  };
}

const square = [
  { lat: 12.9, lng: 77.5 },
  { lat: 12.9, lng: 77.6 },
  { lat: 13.0, lng: 77.6 },
  { lat: 13.0, lng: 77.5 },
];

describe('geofenceFeatures', () => {
  const noCircle = () => {
    throw new Error('circleRing should not be called');
  };

  it('turns a polygon into a closed [lng, lat] ring named after the fence', () => {
    const { features } = geofenceFeatures([fence({ vertices: square })], noCircle);

    expect(features).toHaveLength(1);
    expect(features[0].properties).toEqual({ id: 1, name: 'Depot' });
    const ring = (features[0].geometry as Polygon).coordinates[0];
    expect(ring[0]).toEqual([77.5, 12.9]);
    expect(ring).toHaveLength(5);
    expect(ring[4]).toEqual(ring[0]);
  });

  it('builds a circle from its centre and radius', () => {
    const calls: [number, number, number][] = [];
    const ring: [number, number][] = [[1, 2], [3, 4], [1, 2]];
    const { features } = geofenceFeatures(
      [fence({ kind: 'circle', center: { lat: 12.97, lng: 77.59 }, radius_m: 500 })],
      (lat, lng, metres) => {
        calls.push([lat, lng, metres]);
        return ring;
      },
    );

    expect(calls).toEqual([[12.97, 77.59, 500]]);
    expect((features[0].geometry as Polygon).coordinates[0]).toBe(ring);
  });

  it('skips fences that lack what their kind needs', () => {
    const { features } = geofenceFeatures(
      [
        fence({ vertices: square.slice(0, 2) }),
        fence({ vertices: null }),
        fence({ kind: 'circle', center: null, radius_m: 500 }),
        fence({ kind: 'circle', center: { lat: 1, lng: 2 }, radius_m: null }),
      ],
      noCircle,
    );

    expect(features).toEqual([]);
  });
});
