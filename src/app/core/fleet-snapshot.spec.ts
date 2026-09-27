import { clearFleetSnapshots, loadFleetSnapshot, saveFleetSnapshot } from './fleet-snapshot';
import { Device, Fix } from './models';

/** A Storage the specs control -- jsdom's is not usable here. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
}

const device: Device = { device_id: 'dev-a', last_seen: '2026-09-27T08:00:00Z', fix_count: 3 };
const fix = { id: 1, device_id: 'dev-a', latitude: 12.9, longitude: 77.5 } as Fix;
const NOW = Date.UTC(2026, 8, 27, 9);

describe('fleet snapshot', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal('localStorage', storage);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('round-trips the fleet for the same account', () => {
    saveFleetSnapshot(7, { savedAt: NOW, devices: [device], latest: { 'dev-a': fix } });
    const restored = loadFleetSnapshot(7, NOW + 60_000);
    expect(restored?.devices).toEqual([device]);
    expect(restored?.latest['dev-a'].latitude).toBe(12.9);
  });

  it('never hands one account another account\'s fleet', () => {
    saveFleetSnapshot(7, { savedAt: NOW, devices: [device], latest: {} });
    expect(loadFleetSnapshot(8, NOW)).toBeNull();
  });

  it('ignores a snapshot older than a week', () => {
    saveFleetSnapshot(7, { savedAt: NOW, devices: [device], latest: {} });
    expect(loadFleetSnapshot(7, NOW + 8 * 86_400_000)).toBeNull();
  });

  it('ignores anything unreadable instead of throwing', () => {
    storage.setItem('gps.fleetSnapshot.7', '{not json');
    expect(loadFleetSnapshot(7, NOW)).toBeNull();
    storage.setItem('gps.fleetSnapshot.7', JSON.stringify({ savedAt: NOW, devices: 'nope' }));
    expect(loadFleetSnapshot(7, NOW)).toBeNull();
  });

  it('clears every account\'s snapshot and nothing else', () => {
    saveFleetSnapshot(7, { savedAt: NOW, devices: [], latest: {} });
    saveFleetSnapshot(8, { savedAt: NOW, devices: [], latest: {} });
    storage.setItem('gps.session', 'keep me');
    clearFleetSnapshots();
    expect(storage.length).toBe(1);
    expect(storage.getItem('gps.session')).toBe('keep me');
  });

  it('keeps working with no storage at all', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(() => saveFleetSnapshot(7, { savedAt: NOW, devices: [], latest: {} })).not.toThrow();
    expect(loadFleetSnapshot(7, NOW)).toBeNull();
    expect(() => clearFleetSnapshots()).not.toThrow();
  });
});
