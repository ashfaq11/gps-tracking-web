import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { App } from './app';
import { DeviceNames } from './core/device-names.service';
import { AlertCenter } from './core/alert-center.service';
import { AlertSound } from './core/alert-sound.service';
import { NativeNotifications } from './core/native-notifications.service';
import { IgnitionEvent, MotionEvent, TrackingStore } from './core/tracking-store';
import { VehicleNotifications } from './core/vehicle-notifications.service';
import { AuthService } from './core/auth.service';
import { LiveSocket } from './core/live-socket.service';
import { Fix, User } from './core/models';
import { environment } from '../environments/environment';
import { routes } from './app.routes';

const API = `${environment.apiBaseUrl}/api/v1`;

function user(overrides: Partial<User> = {}): User {
  return {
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
    ...overrides,
  };
}

describe('App', () => {
  let http: HttpTestingController;
  let liveConnected: ReturnType<typeof signal<boolean>>;

  beforeEach(async () => {
    liveConnected = signal(false);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        // A fake, so this suite never opens a real WebSocket -- app.ts only
        // reads TrackingStore.live() for its badge, which forwards this.
        {
          provide: LiveSocket,
          useValue: { fixes$: new Subject<Fix>().asObservable(), connected: liveConnected },
        },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    // jsdom here has no usable localStorage; reset through the service.
    TestBed.inject(AuthService).signOut().subscribe();
    http.match(() => true).forEach((request) => request.flush(null));
  });

  function signIn(overrides: Partial<User> = {}): void {
    TestBed.inject(AuthService).signIn('admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token: 'tok', expires_at: '2099-01-01T00:00:00Z', user: user(overrides) });
  }

  it('creates the app', () => {
    expect(TestBed.createComponent(App).componentInstance).toBeTruthy();
  });

  it('hides the side panel until someone signs in', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('.panel')).toBeNull();
  });

  it('shows the monitoring links once signed in', async () => {
    signIn();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const panel = (fixture.nativeElement as HTMLElement).querySelector('.panel');
    expect(panel?.textContent).toContain('Vehicles');
    expect(panel?.textContent).toContain('Live map');
  });

  it('offers the admin section to an admin', async () => {
    signIn({ role: 'admin' });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('.panel')?.textContent).toContain(
      'Users',
    );
  });

  it('hides the admin section from a plain user', async () => {
    signIn({ id: 2, username: 'dispatcher', role: 'user', devices: ['dev-a'] });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    // Showing a link that answers 403 is worse than not showing it.
    const panel = (fixture.nativeElement as HTMLElement).querySelector('.panel');
    expect(panel?.textContent).toContain('Vehicles');
    expect(panel?.textContent).not.toContain('Users');
  });

  it('shows a Live badge only while the live socket is connected', async () => {
    signIn();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // Not '.panel' text as a whole -- the "Live map" nav label already
    // contains the word "Live", so the badge itself is the thing to check.
    const badge = () => (fixture.nativeElement as HTMLElement).querySelector('.badge.status-live');

    expect(badge()).toBeNull();

    liveConnected.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(badge()?.textContent).toContain('Live');
  });
});

/**
 * Motion announcements, isolated from the poll that normally produces them.
 *
 * The store, the names and both notification services are faked here so a
 * batch of motion events can be handed to the component directly -- what is
 * under test is what App does with a batch, not how one is detected (that
 * is tracking-store.spec.ts's job).
 */
describe('App motion announcements', () => {
  let motionEvents: ReturnType<typeof signal<MotionEvent[]>>;
  let ignitionEvents: ReturnType<typeof signal<IgnitionEvent[]>>;
  let deviceLabels: ReturnType<typeof signal<Record<string, string>>>;
  let notify: ReturnType<typeof vi.fn>;
  let playSound: ReturnType<typeof vi.fn>;
  let native: { loudTray: boolean };

  const batch = (moving: boolean): MotionEvent[] => [
    { deviceId: 'dev-a', moving, speedKmh: moving ? 18 : 0, at: Date.now() },
  ];

  beforeEach(async () => {
    motionEvents = signal<MotionEvent[]>([]);
    ignitionEvents = signal<IgnitionEvent[]>([]);
    // The alert panel's history and per-kind switches persist per browser.
    for (const key of ['gps.alerts.history', 'gps.alerts.kinds']) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* no storage in this environment -- nothing to reset */
      }
    }
    deviceLabels = signal<Record<string, string>>({ 'dev-a': 'Truck 1' });
    notify = vi.fn().mockResolvedValue(undefined);
    playSound = vi.fn();

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: LiveSocket,
          useValue: { fixes$: new Subject<Fix>().asObservable(), connected: signal(false) },
        },
        {
          provide: TrackingStore,
          useValue: {
            motionEvents,
            ignitionEvents,
            refreshIfStale: () => {},
            clear: () => {},
            error: signal(null),
            hasLoaded: signal(true),
            health: signal(null),
            live: signal(false),
          },
        },
        {
          // labelFor reads a signal, exactly as the real one reads
          // store.devices() -- which is what made this effect re-run.
          provide: DeviceNames,
          useValue: { labelFor: (id: string) => deviceLabels()[id] ?? id },
        },
        {
          provide: NativeNotifications,
          useValue: (native = {
            supported: true,
            loudTray: true,
            notify,
            onTap: vi.fn(),
            requestPermission: vi.fn().mockResolvedValue('granted'),
          } as { loudTray: boolean }),
        },
        { provide: AlertSound, useValue: { play: playSound } },
        {
          provide: VehicleNotifications,
          useValue: {
            active: () => true,
            blocked: () => false,
            onNative: true,
            supported: true,
            show: vi.fn(),
            refreshPermission: vi.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compileComponents();
  });

  it('announces a batch of motion events once', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1]).toContain('Truck 1');
  });

  it('leaves the alarm to a tray notification that plays it itself', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(playSound).not.toHaveBeenCalled();
  });

  it('sounds the alarm itself where the tray does not', async () => {
    native.loudTray = false;
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it('does not re-announce the same batch when the device list changes', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(notify).toHaveBeenCalledTimes(1);

    // What a poll does: the device list is rebuilt, so anything reading it
    // gets a fresh value. The motion batch has not changed, so nothing
    // should fire -- this used to replay the batch on every single refresh.
    deviceLabels.set({ 'dev-a': 'Truck 1' });
    fixture.detectChanges();
    await fixture.whenStable();
    deviceLabels.set({ 'dev-a': 'Truck 1 (renamed)' });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('still announces the next genuine batch', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();

    motionEvents.set(batch(false));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[1][0]).toBe('Vehicle stopped');
  });

  it('says when it happened, and which vehicle a tap should open', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    const at = Date.parse('2026-10-03T08:05:00Z'); // 1:35 pm IST
    motionEvents.set([{ deviceId: 'dev-a', moving: true, speedKmh: 18, at }]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify.mock.calls[0][1]).toMatch(/1:35/);
    expect(notify.mock.calls[0][2]).toBe('dev-a');
  });

  it('announces ignition switching on and off', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    ignitionEvents.set([{ deviceId: 'dev-a', on: true, at: Date.now() }]);
    fixture.detectChanges();
    await fixture.whenStable();
    ignitionEvents.set([{ deviceId: 'dev-a', on: false, at: Date.now() }]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify.mock.calls.map((call) => call[0])).toEqual(['Ignition ON', 'Ignition OFF']);
    expect(notify.mock.calls[0][1]).toContain('Truck 1');
  });

  it('stays silent for a kind of alert that is switched off', async () => {
    TestBed.inject(AlertCenter).setWanted('ignition', false);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    ignitionEvents.set([{ deviceId: 'dev-a', on: true, at: Date.now() }]);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(notify).not.toHaveBeenCalled();
    expect(TestBed.inject(AlertCenter).history().length).toBe(0);
  });

  it('keeps what it announced in the notification panel', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    motionEvents.set(batch(true));
    fixture.detectChanges();
    await fixture.whenStable();

    const alerts = TestBed.inject(AlertCenter);
    expect(alerts.unread()).toBe(1);
    expect(alerts.history()[0].text).toContain('Truck 1');
  });
});
