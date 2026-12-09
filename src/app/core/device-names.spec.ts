import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from './api.service';
import { DeviceNames } from './device-names.service';
import { TrackingStore } from './tracking-store';
import { Device } from './models';

describe('DeviceNames', () => {
  let names: DeviceNames;
  let devices: ReturnType<typeof signal<Device[]>>;

  function device(id: string, extra: Partial<Device> = {}): Device {
    return { device_id: id, last_seen: '2026-09-09T10:00:00Z', fix_count: 1, ...extra };
  }

  beforeEach(() => {
    devices = signal<Device[]>([device('868120303372111'), device('d1')]);
    const fakeStore = {
      devices,
      applyDeviceProfile: (deviceId: string, patch: Partial<Device>) =>
        devices.update((current) =>
          current.map((d) => (d.device_id === deviceId ? { ...d, ...patch } : d)),
        ),
      confirmDeviceProfile: () => {},
    };
    // Echoes back what was actually sent, same as the real endpoint's
    // "blank clears it" rule -- DeviceNames.set() now trusts this response
    // over its own optimistic guess, so a fake that ignored the body (or
    // its blank-to-null rule) would silently undo the edit.
    const fakeApi = {
      updateDeviceProfile: (deviceId: string, body: { name?: string | null; icon?: string }) =>
        of({ device_id: deviceId, name: body.name || null, icon: body.icon ?? 'car' }),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: TrackingStore, useValue: fakeStore },
        { provide: ApiService, useValue: fakeApi },
      ],
    });
    names = TestBed.inject(DeviceNames);
  });

  it('falls back to the device id when unnamed', () => {
    expect(names.labelFor('868120303372111')).toBe('868120303372111');
    expect(names.hasName('868120303372111')).toBe(false);
  });

  it('shows the name once one is set', () => {
    names.set('868120303372111', 'Truck 12');
    expect(names.labelFor('868120303372111')).toBe('Truck 12');
    expect(names.hasName('868120303372111')).toBe(true);
  });

  it('trims, and treats a blank name as clearing it', () => {
    names.set('d1', '  Van 3  ');
    expect(names.nameFor('d1')).toBe('Van 3');

    names.set('d1', '   ');
    expect(names.nameFor('d1')).toBeNull();
    expect(names.labelFor('d1')).toBe('d1');
  });

  it('matches a search on the name as well as the id', () => {
    names.set('868120303372111', 'Chennai van');

    expect(names.matches('868120303372111', 'chennai')).toBe(true);
    expect(names.matches('868120303372111', '3721')).toBe(true);
    expect(names.matches('868120303372111', 'mumbai')).toBe(false);
    // An empty search matches everything, so the list is not emptied.
    expect(names.matches('868120303372111', '  ')).toBe(true);
  });

  it('ignores spaces and dashes, so a registration matches however it is typed', () => {
    names.set('868120303372111', 'KA 36 AB-1234');

    expect(names.matches('868120303372111', 'ka36ab1234')).toBe(true);
    expect(names.matches('868120303372111', 'AB 12')).toBe(true);
    expect(names.matches('868120303372111', 'ka37')).toBe(false);
  });
});
