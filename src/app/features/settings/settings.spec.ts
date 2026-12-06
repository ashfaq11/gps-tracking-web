import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { Settings } from './settings';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { TrackingStore } from '../../core/tracking-store';
import { VehicleNotifications } from '../../core/vehicle-notifications.service';
import { DeviceIcons } from '../../core/device-icons.service';
import { Device } from '../../core/models';

function device(id: string, icon?: Device['icon']): Device {
  return { device_id: id, last_seen: '2026-09-09T10:00:00Z', fix_count: 3, icon };
}

/** The providers every test here shares, over a given device list. */
function setup(devices: ReturnType<typeof signal<Device[]>>) {
  const fakeStore = {
    devices,
    hasLoaded: () => true,
    refresh: () => {}, refreshIfStale: () => {},
    applyDeviceProfile: (deviceId: string, patch: Partial<Device>) =>
      devices.update((current) =>
        current.map((d) => (d.device_id === deviceId ? { ...d, ...patch } : d)),
      ),
    confirmDeviceProfile: () => {},
  };
  // Echoes back what was actually sent, same as the real endpoint --
  // DeviceIcons.set() now trusts this response over its own optimistic
  // guess, so a fake that ignored the body would silently undo the pick.
  const fakeApi = {
    mapSettings: () => of({ maps_enabled: ['maplibre'] }),
    speedLimits: () => of([]),
    updateDeviceProfile: (deviceId: string, body: { name?: string | null; icon?: string }) =>
      of({ device_id: deviceId, name: body.name ?? null, icon: body.icon ?? 'car' }),
    me: () =>
      of({
        id: 1,
        username: 'admin',
        full_name: null,
        email: null,
        mobile: null,
        role: 'admin',
        is_active: true,
        devices: [],
        created_at: '2026-09-08T09:00:00Z',
        last_login_at: null,
      }),
  };
  // AlertCenter (built by the page) reads the signed-in user's id to restore its saved alerts.
  const fakeAuth = { applyUser: () => {}, signOut: () => of(undefined), current: () => null, username: () => 'admin', isReadOnly: () => false, isAdmin: () => true, viewing: () => false };
  const fakeNotifications = {
    supported: false,
    busy: () => false,
    active: () => false,
    permission: () => 'unsupported',
    error: () => null,
    enabled: () => false,
    setEnabled: async () => {},
  };
  return TestBed.configureTestingModule({
    imports: [Settings],
    providers: [
      { provide: TrackingStore, useValue: fakeStore },
      { provide: ApiService, useValue: fakeApi },
      { provide: AuthService, useValue: fakeAuth },
      { provide: VehicleNotifications, useValue: fakeNotifications },
    ],
  }).compileComponents();
}

describe('Settings — my account', () => {
  it('saves profile changes through PATCH /auth/me', async () => {
    const devices = signal<Device[]>([]);
    let sentBody: unknown;
    const fakeStore = { devices, hasLoaded: () => true, refresh: () => {}, refreshIfStale: () => {} };
    const fakeApi = {
      mapSettings: () => of({ maps_enabled: ['maplibre'] }),
      speedLimits: () => of([]),
      me: () =>
        of({
          id: 1,
          username: 'priya',
          full_name: null,
          email: null,
          mobile: null,
          role: 'user',
          is_active: true,
          devices: [],
          created_at: '2026-09-08T09:00:00Z',
          last_login_at: null,
        }),
      updateMe: (body: unknown) => {
        sentBody = body;
        return of({
          id: 1,
          username: 'priya',
          full_name: 'Priya Sharma',
          email: 'priya@example.com',
          mobile: '+919876543210',
          role: 'user',
          is_active: true,
          devices: [],
          created_at: '2026-09-08T09:00:00Z',
          last_login_at: null,
        });
      },
    };
    let appliedUser: unknown;
    const fakeAuth = {
      applyUser: (u: unknown) => (appliedUser = u),
      signOut: () => of(undefined),
      current: () => null,
      isReadOnly: () => false,
      isAdmin: () => false,
      viewing: () => false,
      username: () => 'priya',
    };
    const fakeNotifications = {
      supported: false,
      busy: () => false,
      active: () => false,
      permission: () => 'unsupported',
      error: () => null,
      enabled: () => false,
      setEnabled: async () => {},
    };

    await TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        { provide: TrackingStore, useValue: fakeStore },
        { provide: ApiService, useValue: fakeApi },
        { provide: AuthService, useValue: fakeAuth },
        { provide: VehicleNotifications, useValue: fakeNotifications },
        provideRouter([]),
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(Settings);
    fixture.componentRef.setInput('section', 'account');
    fixture.detectChanges();
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    const emailInput = el.querySelector('input[name="profileEmail"]') as HTMLInputElement;
    emailInput.value = 'priya@example.com';
    emailInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = el.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(sentBody).toEqual({
      full_name: null,
      email: 'priya@example.com',
      mobile: null,
    });
    expect((appliedUser as { email: string }).email).toBe('priya@example.com');
  });
});

describe('Settings — marker picker', () => {
  function selectEl(fixture: { nativeElement: HTMLElement }): HTMLSelectElement {
    return fixture.nativeElement.querySelector('select') as HTMLSelectElement;
  }

  it('shows the icon the server already has selected on first render', async () => {
    // The regression this guards: a plain [value] binding on a <select> is
    // undone when @for attaches the <option> children (the browser falls back
    // to the first one, "car") and Angular's dirty check then sees nothing to
    // re-apply -- so a truck device rendered as "Car" while its map marker
    // correctly drew a truck.
    await setup(signal<Device[]>([device('868120303372333', 'truck')]));

    const fixture = TestBed.createComponent(Settings);
    fixture.componentRef.setInput('section', 'deviceNames');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(selectEl(fixture).value).toBe('truck');
  });

  it('persists the chosen vehicle icon and reflects it back in the select', async () => {
    const devices = signal<Device[]>([device('868120303372333')]);
    await setup(devices);

    const fixture = TestBed.createComponent(Settings);
    fixture.componentRef.setInput('section', 'deviceNames');
    fixture.detectChanges();
    await fixture.whenStable();

    const select = selectEl(fixture);
    expect(select).not.toBeNull();
    expect(select.value).toBe('car');

    select.value = 'truck';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const icons = TestBed.inject(DeviceIcons);
    expect(icons.iconFor('868120303372333')).toBe('truck');
    expect(select.value).toBe('truck');
    expect(fixture.nativeElement.querySelector('.saved-tag')?.textContent).toContain('Saved');
  });
});
