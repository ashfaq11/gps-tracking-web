import { CLUSTER_MIN_MARKERS, CLUSTER_PREFIX, clusterMarkers } from './marker-clusters';
import { MapMarker } from './map.types';

const at = (id: string, lat: number, lng: number, status: MapMarker['status'] = 'offline'): MapMarker => ({ id, lat, lng, label: id, status });
const label = (n: number) => `${n} vehicles`;

/** `count` vehicles packed in one corner plus two far apart, so the extent is wide. */
function fleet(count: number): MapMarker[] {
  const packed = Array.from({ length: count }, (_, i) => at(`v${i}`, 17.0 + i * 0.0001, 78.0 + i * 0.0001));
  return [...packed, at('far1', 18.0, 79.0), at('far2', 17.5, 79.0)];
}

describe('clusterMarkers', () => {
  it('leaves a small fleet alone', () => {
    const small = fleet(CLUSTER_MIN_MARKERS - 5);
    const result = clusterMarkers(small, null, label);
    expect(result.markers.length).toBe(small.length);
    expect(result.members).toEqual({});
  });

  it('groups crowded vehicles of a big fleet into one counted marker', () => {
    const result = clusterMarkers(fleet(25), null, label);
    const groups = result.markers.filter((m) => m.id.startsWith(CLUSTER_PREFIX));
    expect(groups.length).toBe(1);
    expect(groups[0].label).toBe('25 vehicles');
    expect(result.members[groups[0].id].length).toBe(25);
    expect(result.markers.map((m) => m.id)).toContain('far1');
  });

  it('never groups the kept vehicle', () => {
    const result = clusterMarkers(fleet(25), 'v3', label);
    expect(result.markers.map((m) => m.id)).toContain('v3');
    expect(Object.values(result.members)[0]).not.toContain('v3');
  });

  it('takes the best status of its members', () => {
    const vehicles = fleet(25);
    vehicles[4] = { ...vehicles[4], status: 'live' };
    const group = clusterMarkers(vehicles, null, label).markers.find((m) => m.id.startsWith(CLUSTER_PREFIX));
    expect(group?.status).toBe('live');
  });
});
