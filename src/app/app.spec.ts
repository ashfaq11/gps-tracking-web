import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { App } from './app';
import { DeviceNames } from './core/device-names.service';
import { AlertCenter } from './core/alert-center.service';
import { AlertFeed } from './core/alert-feed.service';
import { AlertSound } from './core/alert-sound.service';
import { NativeNotifications } from './core/native-notifications.service';
import { TrackingStore } from './core/tracking-store';
import { VehicleNotifications } from './core/vehicle-notifications.service';
import { AuthService } from './core/auth.service';
import { LiveSocket } from './core/live-socket.service';
import { Fix, ServerAlert, User } from './core/models';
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

  it('has a phone bottom bar with the four main screens and More', async () => {
    signIn();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const bar = root.querySelector('nav.bottom-nav');
    expect(bar?.getAttribute('aria-label')).toBeTruthy();
    const links = Array.from(bar!.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/dashboard', '/devices', '/map', '/history']);
    // Every item has an accessible name.
    bar!.querySelectorAll('a, button').forEach((item) => expect(item.getAttribute('aria-label')).toBeTruthy());
  });

  it('opens the More sheet from the bottom bar, without the bar\'s own screens', async () => {
    signIn();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const more = root.querySelector('nav.bottom-nav button.bottom-more') as HTMLButtonElement;
    expect(more.getAttribute('aria-controls')).toBe('more-sheet');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(root.querySelector('#more-sheet')).toBeNull();
    more.click();
    fixture.detectChanges();
    const sheet = root.querySelector('#more-sheet') as HTMLElement;
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.classList.contains('active')).toBe(true);
    // The side panel stays shut: More is its own sheet now.
    expect(root.querySelector('.panel')?.classList.contains('open')).toBe(false);
    const links = Array.from(sheet.querySelectorAll('.more-grid a')).map((a) => a.getAttribute('href'));
    expect(links).toContain('/settings');
    expect(links).not.toContain('/dashboard');
    expect(links).not.toContain('/map');
    // An admin's long menu gets a search box that narrows the tiles.
    const search = sheet.querySelector('input.more-search') as HTMLInputElement;
    expect(search).toBeTruthy();
    search.value = 'users';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const found = Array.from(root.querySelectorAll('#more-sheet .more-grid a')).map((a) => a.getAttribute('href'));
    expect(found).toContain('/users');
    expect(found).not.toContain('/settings');
    // Closing it takes the sheet away.
    (root.querySelector('#more-sheet .more-close') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(root.querySelector('#more-sheet')).toBeNull();
  });

  it('leaves out a bottom bar item the account may not reach', async () => {
    signIn({ role: 'user', disabled_features: ['history'] } as Partial<User>);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('nav.bottom-nav a')).map((a) =>
      a.getAttribute('href'),
    );
    expect(links).not.toContain('/history');
    expect(links).toContain('/devices');
  });

  it('uses Material buttons in the shell, keeping their labels and test hooks', async () => {
    signIn();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    // The menu and theme buttons are Material icon buttons; sign-out is a Material outlined button.
    const menu = root.querySelector('.topbar button[aria-controls="side-panel"]');
    expect(menu?.classList.contains('mat-mdc-icon-button')).toBe(true);
    expect(menu?.getAttribute('aria-label')).toBeTruthy();
    const theme = root.querySelector('.top-actions button.shell-icon');
    expect(theme?.classList.contains('mat-mdc-icon-button')).toBe(true);
    expect(theme?.getAttribute('aria-label')).toContain('click to change');
    const signOut = root.querySelector('button.sign-out');
    expect(signOut?.classList.contains('mat-mdc-outlined-button')).toBe(true);
    // Every navigation row carries the Material ripple host class.
    const links = root.querySelectorAll('.panel nav a');
    expect(links.length).toBeGreaterThan(0);
    links.forEach((a) => expect(a.classList.contains('mat-ripple')).toBe(true));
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
 * Alert announcements, isolated from the feed that normally produces them.
 *
 * The feed, the store, the names and both notification services are faked
 * here so a batch of server alerts can be handed to the component directly
 * -- what is under test is what App does with a batch, not how one is found
 * (the server's triggers do that) or fetched (AlertFeed).
 */
describe('App alert announcements', () => {
  let feedBatch: ReturnType<typeof signal<readonly ServerAlert[]>>;
  let deviceLabels: ReturnType<typeof signal<Record<string, string>>>;
  let notify: ReturnType<typeof vi.fn>;
  let playSound: ReturnType<typeof vi.fn>;
  let native: { loudTray: boolean };
  let wanted: (kind: string) => boolean;
  let seq = 0;

  const alert = (kind: ServerAlert['kind'], over: Partial<ServerAlert> = {}): ServerAlert => ({
    id: ++seq,
    device_id: 'dev-a',
    kind,
    occurred_at: new Date().toISOString(),
    latitude: null,
    longitude: null,
    speed_kmh: kind === 'moving' ? 18 : null,
    from_kmh: null,
    limit_kmh: null,
    geofence_id: null,
    geofence_name: null,
    ...over,
  });

  beforeEach(async () => {
    feedBatch = signal<readonly ServerAlert[]>([]);
    wanted = () => true;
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
        { provide: AlertFeed, useValue: { batch: feedBatch } },
        {
          provide: AlertCenter,
          useValue: {
            wants: (kind: string) => wanted(kind),
            latest: signal([]),
            seen: signal(0),
            unread: signal(0),
            refresh: () => {},
            markAllRead: () => {},
            reset: () => {},
          },
        },
        {
          provide: TrackingStore,
          useValue: {
            refreshIfStale: () => {},
            clear: () => {},
            error: signal(null),
            hasLoaded: signal(true),
            health: signal(null),
            live: signal(false),
            // The offline banner reads it.
            offline: signal(false),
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

  async function announce(fixture: ReturnType<typeof TestBed.createComponent<App>>, batch: ServerAlert[]) {
    feedBatch.set(batch);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('announces a batch of alerts once', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('moving')]);

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1]).toContain('Truck 1');
  });

  it('leaves the alarm to a tray notification that plays it itself', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('moving')]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(playSound).not.toHaveBeenCalled();
  });

  it('sounds the alarm itself where the tray does not', async () => {
    native.loudTray = false;
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('moving')]);
    expect(playSound).toHaveBeenCalledTimes(1);
  });

  it('does not re-announce the same batch when the device list changes', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('moving')]);
    expect(notify).toHaveBeenCalledTimes(1);

    // What a poll does: the device list is rebuilt, so anything reading it
    // gets a fresh value. The batch has not changed, so nothing should fire
    // -- this used to replay the batch on every single refresh.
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
    await announce(fixture, [alert('moving')]);
    await announce(fixture, [alert('stopped')]);

    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls[1][0]).toBe('Vehicle stopped');
  });

  it('says when it happened, and which vehicle a tap should open', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // 1:35 pm IST
    await announce(fixture, [alert('moving', { occurred_at: '2026-10-03T08:05:00Z' })]);

    expect(notify.mock.calls[0][1]).toMatch(/1:35/);
    expect(notify.mock.calls[0][2]).toBe('dev-a');
  });

  it('announces ignition switching on and off', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('ignition_on')]);
    await announce(fixture, [alert('ignition_off')]);

    expect(notify.mock.calls.map((call) => call[0])).toEqual(['Ignition ON', 'Ignition OFF']);
    expect(notify.mock.calls[0][1]).toContain('Truck 1');
  });

  it('announces overspeed and harsh driving, with the figures', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [
      alert('overspeed', { speed_kmh: 95, limit_kmh: 80 }),
      alert('harsh_braking', { from_kmh: 96, speed_kmh: 20 }),
    ]);

    expect(notify.mock.calls.map((call) => call[0])).toEqual(['Overspeed', 'Harsh braking']);
    expect(notify.mock.calls[0][1]).toContain('95');
    expect(notify.mock.calls[0][1]).toContain('80');
    expect(notify.mock.calls[1][1]).toContain('96 → 20');
  });

  it('stays silent for a kind of alert that is switched off', async () => {
    wanted = (kind) => kind !== 'ignition';
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await announce(fixture, [alert('ignition_on')]);

    expect(notify).not.toHaveBeenCalled();
  });
});
