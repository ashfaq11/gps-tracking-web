import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';

import { AuthService } from './auth.service';
import { LiveSocket } from './live-socket.service';
import { Device, Fix, User } from './models';
import { PARKED_DRIFT_KMH, TrackingStore, haltAfter, haltedMinutesOf } from './tracking-store';
import { environment } from '../../environments/environment';

const API = `${environment.apiBaseUrl}/api/v1`;
/** TrackingStore's live batch window (LIVE_BATCH_MS, not exported). */
const LIVE_BATCH_MS = 250;

function fix(overrides: Partial<Fix> = {}): Fix {
  return {
    id: 1,
    device_id: 'dev-a',
    latitude: 1,
    longitude: 2,
    speed_kmh: 0,
    course_deg: 0,
    gps_fixed: true,
    satellites: 5,
    fixed_at: null,
    received_at: '2026-09-09T00:00:00Z',
    ...overrides,
  };
}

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

describe('TrackingStore, live fixes', () => {
  let store: TrackingStore;
  let http: HttpTestingController;
  let auth: AuthService;
  let liveFixes: Subject<Fix>;

  beforeEach(() => {
    // The store applies live fixes in 250 ms batches (queueLiveFix), so each `emit` below moves the clock
    // past one batch; a test then sees the fix applied, one fix per batch like the socket delivers them.
    vi.useFakeTimers();
    liveFixes = new Subject<Fix>();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        // A fake with no real WebSocket -- what TrackingStore does with an
        // arriving fix is the thing under test here, not the socket itself
        // (see live-socket.service.ts's own responsibility instead).
        { provide: LiveSocket, useValue: { fixes$: liveFixes.asObservable(), connected: signal(false) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    // jsdom here has no usable localStorage; reset through the service, the
    // same way auth.spec.ts does.
    auth.signOut().subscribe();
    http.match(() => true).forEach((request) => request.flush(null));
    store = TestBed.inject(TrackingStore);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  function emit(next: Fix): void {
    liveFixes.next(next);
    vi.advanceTimersByTime(LIVE_BATCH_MS + 50);
  }

  function signIn(overrides: Partial<User> = {}): void {
    auth.signIn('admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token: 'tok', expires_at: '2099-01-01T00:00:00Z', user: user(overrides) });
  }

  it('adds a device that has never been polled', () => {
    signIn();
    emit(fix({ device_id: 'brand-new' }));

    const entry = store.fleet().find((e) => e.device.device_id === 'brand-new');
    expect(entry?.latest?.device_id).toBe('brand-new');
    expect(entry?.device.fix_count).toBe(1);
  });

  it('bumps fix_count and replaces the position for a device seen again', () => {
    signIn();
    emit(fix({ device_id: 'dev-a', received_at: '2026-09-09T00:00:00Z', latitude: 1 }));
    emit(fix({ device_id: 'dev-a', received_at: '2026-09-09T00:01:00Z', latitude: 5 }));

    const entry = store.fleet().find((e) => e.device.device_id === 'dev-a');
    expect(entry?.device.fix_count).toBe(2);
    expect(entry?.device.last_seen).toBe('2026-09-09T00:01:00Z');
    expect(entry?.latest?.latitude).toBe(5);
  });

  it('never shows a scoped account a device outside its assignment', () => {
    signIn({ id: 2, username: 'dispatcher', role: 'user', devices: ['mine'] });

    emit(fix({ device_id: 'mine' }));
    emit(fix({ device_id: 'not-mine' }));

    const ids = store.fleet().map((entry) => entry.device.device_id);
    expect(ids).toContain('mine');
    expect(ids).not.toContain('not-mine');
  });

  it('takes ignition from a live fix, moving the timestamp only when it flips', () => {
    signIn();
    const device = () => store.fleet().find((e) => e.device.device_id === 'dev-a')?.device;

    emit(fix({ ignition: true, received_at: '2026-09-09T00:00:00Z' }));
    expect(device()?.ignition).toBe(true);
    expect(device()?.ignition_changed_at).toBe('2026-09-09T00:00:00Z');

    emit(fix({ ignition: true, received_at: '2026-09-09T00:01:00Z' }));
    expect(device()?.ignition_changed_at).toBe('2026-09-09T00:00:00Z');

    emit(fix({ ignition: false, received_at: '2026-09-09T00:02:00Z' }));
    expect(device()?.ignition).toBe(false);
    expect(device()?.ignition_changed_at).toBe('2026-09-09T00:02:00Z');
  });

  it('announces a start off a live fix, once, without waiting for a poll', () => {
    signIn();
    emit(fix({ speed_kmh: 0, received_at: '2026-09-09T00:00:00Z' }));
    expect(store.motionEvents()).toEqual([]);

    emit(fix({ speed_kmh: 22, received_at: '2026-09-09T00:00:10Z' }));
    expect(store.motionEvents().map((e) => e.moving)).toEqual([true]);
    const announced = store.motionEvents();

    // Speed dithering at a junction ten seconds later is not a new alert.
    emit(fix({ speed_kmh: 0, received_at: '2026-09-09T00:00:20Z' }));
    expect(store.motionEvents()).toBe(announced);
  });

  it('announces ignition only when it actually switches', () => {
    signIn();
    emit(fix({ ignition: true, received_at: '2026-09-09T00:00:00Z' }));
    // Unknown to on is the tracker's first report, not a switch.
    expect(store.ignitionEvents()).toEqual([]);

    emit(fix({ ignition: true, received_at: '2026-09-09T00:01:00Z' }));
    expect(store.ignitionEvents()).toEqual([]);

    emit(fix({ ignition: false, received_at: '2026-09-09T00:02:00Z' }));
    expect(store.ignitionEvents()).toEqual([
      { deviceId: fix({}).device_id, on: false, at: Date.parse('2026-09-09T00:02:00Z') },
    ]);
  });

  it('leaves ignition alone when a live fix does not report it', () => {
    // Most GT06 fixes carry no ignition; "not reported" must never read as off.
    signIn();
    emit(fix({ ignition: true, received_at: '2026-09-09T00:00:00Z' }));
    emit(fix({ ignition: null, received_at: '2026-09-09T00:05:00Z' }));
    emit(fix({ received_at: '2026-09-09T00:06:00Z' }));

    const device = store.fleet().find((e) => e.device.device_id === 'dev-a')?.device;
    expect(device?.ignition).toBe(true);
    expect(device?.ignition_changed_at).toBe('2026-09-09T00:00:00Z');
  });

  it('treats a moving fix as not halted, even if halted_since is stale from before it moved', () => {
    signIn();
    emit(fix({ device_id: 'dev-a', speed_kmh: 40 }));

    expect(store.haltedMinutes('dev-a')).toBeNull();
  });

  it('has nothing to report for a device this browser has only seen live, never polled', () => {
    // halted_since comes from the API's own history, not from watching a
    // live fix arrive -- a push alone cannot know it. This is the deliberate
    // trade for correctness elsewhere: unlike the old session-local guess,
    // once a refresh does answer, it is right even for a device nobody has
    // had this tab open to watch, or after a reload.
    signIn();
    emit(fix({ device_id: 'dev-a', speed_kmh: 0 }));

    expect(store.haltedMinutes('dev-a')).toBeNull();
  });

  it('keeps a late backlog fix out of "latest", so its old speed cannot blank the halt', () => {
    signIn();
    emit(
      fix({ speed_kmh: 0, fixed_at: '2026-09-09T00:10:00Z', received_at: '2026-09-09T00:10:00Z' }),
    );
    // Taken at 00:02 while still driving, uploaded after the stop.
    emit(
      fix({ speed_kmh: 35, fixed_at: '2026-09-09T00:02:00Z', received_at: '2026-09-09T00:11:00Z' }),
    );
    expect(store.latestFor('dev-a')?.speed_kmh).toBe(0);
    // ...but it does tell us when the vehicle was last moving.
    const device = store.fleet().find((e) => e.device.device_id === 'dev-a')?.device;
    expect(device?.halted_since).toBe('2026-09-09T00:02:00Z');
  });

  it('reports minutes elapsed since the API\'s own halted_since, once a refresh supplies it', () => {
    signIn();
    const twentyMinAgo = new Date(Date.now() - 20 * 60_000).toISOString();

    store.refresh();
    http
      .expectOne((r) => r.url === `${API}/devices`)
      .flush([
        { device_id: 'dev-a', last_seen: '2026-09-09T00:00:00Z', fix_count: 5, halted_since: twentyMinAgo },
      ]);
    http.expectOne((r) => r.url === `${API}/health`).flush(null);
    http
      .expectOne((r) => r.url === `${API}/devices/latest`)
      .flush({ 'dev-a': fix({ speed_kmh: 0 }) });

    const minutes = store.haltedMinutes('dev-a');
    expect(minutes).not.toBeNull();
    expect(minutes as number).toBeGreaterThan(19);
    expect(minutes as number).toBeLessThan(21);
  });
});

describe('TrackingStore, device profile writes racing a refresh', () => {
  let store: TrackingStore;
  let http: HttpTestingController;
  let auth: AuthService;

  function device(overrides: Partial<Device> = {}): Device {
    return { device_id: 'dev-a', last_seen: '2026-09-09T00:00:00Z', fix_count: 1, icon: 'car', ...overrides };
  }

  /** Answers every request `refresh()` fires, with the given device list.
   * Health goes out on the first refresh only (see HEALTH_EVERY_MS). */
  function flushRefresh(devices: Device[]): void {
    http.expectOne((r) => r.url === `${API}/devices`).flush(devices);
    http.match((r) => r.url === `${API}/health`).forEach((request) => request.flush(null));
    http.expectOne((r) => r.url === `${API}/devices/latest`).flush({});
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LiveSocket, useValue: { fixes$: new Subject<Fix>().asObservable(), connected: signal(false) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    auth.signOut().subscribe();
    http.match(() => true).forEach((request) => request.flush(null));
    store = TestBed.inject(TrackingStore);

    auth.signIn('admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token: 'tok', expires_at: '2099-01-01T00:00:00Z', user: user() });
  });

  afterEach(() => http.verify());

  it('does not let a refresh that lands mid-write flicker the UI back to the pre-write value', () => {
    store.refresh();
    flushRefresh([device({ icon: 'car' })]);

    // The picker's write is applied optimistically; the PATCH it started is
    // still in flight (applyDeviceProfile, not confirmDeviceProfile yet).
    store.applyDeviceProfile('dev-a', { icon: 'bike' });

    // A refresh -- another screen's poll, or this one re-mounting -- races
    // ahead of that PATCH and fetches the server's still-stale answer.
    store.refresh();
    flushRefresh([device({ icon: 'car' })]);

    expect(store.devices()[0].icon).toBe('bike');

    // Once the write settles, a further refresh trusts the server again.
    store.confirmDeviceProfile('dev-a');
    store.refresh();
    flushRefresh([device({ icon: 'bike' })]);

    expect(store.devices()[0].icon).toBe('bike');
  });

  it('lets the next refresh correct a write that failed', () => {
    store.refresh();
    flushRefresh([device({ icon: 'car' })]);

    store.applyDeviceProfile('dev-a', { icon: 'bike' });
    store.confirmDeviceProfile('dev-a'); // the PATCH errored -- the write never landed

    store.refresh();
    flushRefresh([device({ icon: 'car' })]);

    expect(store.devices()[0].icon).toBe('car');
  });
});

describe('TrackingStore, keeping API calls to a minimum', () => {
  let store: TrackingStore;
  let http: HttpTestingController;
  const connected = signal(false);

  beforeEach(() => {
    TestBed.resetTestingModule();
    connected.set(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LiveSocket, useValue: { fixes$: new Subject<Fix>().asObservable(), connected } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthService);
    auth.signOut().subscribe();
    http.match(() => true).forEach((request) => request.flush(null));
    store = TestBed.inject(TrackingStore);
    auth.signIn('admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token: 'tok', expires_at: '2099-01-01T00:00:00Z', user: user() });
  });

  afterEach(() => http.verify());

  /** The URLs of every request now pending, answered so they complete. */
  function answer(): string[] {
    const requests = http.match(() => true);
    for (const request of requests) {
      const url = request.request.url;
      request.flush(url.endsWith('/devices') ? [] : url.endsWith('/devices/latest') ? {} : null);
    }
    return requests.map((request) => request.request.url.replace(API, '')).sort();
  }

  it('fetches devices and positions, with health only the first time and no summary', () => {
    store.refresh();
    expect(answer()).toEqual(['/devices', '/health']);
    store.refresh();
    expect(answer()).toEqual(['/devices']);
  });

  it('opening another page right after a refresh costs no request', () => {
    store.refresh();
    answer();
    store.refreshIfStale();
    expect(answer()).toEqual([]);
  });

  it('the dashboard asks for its summary; a fresh fleet then fetches only that', () => {
    store.refresh();
    answer();
    store.refreshIfStale({ summary: true });
    expect(answer()).toEqual(['/stats/summary']);
    store.refreshIfStale({ summary: true });
    expect(answer()).toEqual([]);
  });

  it('a stale fleet is fetched again', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-09-28T10:00:00Z'));
      store.refresh();
      answer();
      vi.setSystemTime(new Date('2026-09-28T10:01:01Z'));
      store.refreshIfStale();
      expect(answer()).toEqual(['/devices']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('while the live socket pushes positions, waits two minutes instead of one', () => {
    vi.useFakeTimers();
    try {
      connected.set(true);
      vi.setSystemTime(new Date('2026-09-28T10:00:00Z'));
      store.refresh();
      answer();
      vi.setSystemTime(new Date('2026-09-28T10:01:30Z'));
      store.refreshIfStale();
      expect(answer()).toEqual([]);
      // Two minutes, not five: this fetch is the only way an ignition
      // reported by heartbeat reaches the app, and so its alert.
      vi.setSystemTime(new Date('2026-09-28T10:02:01Z'));
      store.refreshIfStale();
      expect(answer()).toEqual(['/devices']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('haltedMinutesOf', () => {
  const now = Date.parse('2026-09-09T01:00:00Z');
  const stopped = fix({ speed_kmh: 0 });

  it('counts from halted_since while the latest fix reads 0 km/h, for any stop length', () => {
    expect(haltedMinutesOf({ halted_since: '2026-09-09T00:56:00Z' }, stopped, now)).toBe(4);
    expect(haltedMinutesOf({ halted_since: '2026-09-09T00:20:00Z' }, stopped, now)).toBe(40);
  });

  it('is null while moving, with no position, or with no halted_since yet', () => {
    expect(haltedMinutesOf({ halted_since: '2026-09-09T00:20:00Z' }, fix({ speed_kmh: 40 }), now)).toBeNull();
    expect(haltedMinutesOf({ halted_since: '2026-09-09T00:20:00Z' }, null, now)).toBeNull();
    expect(haltedMinutesOf({}, stopped, now)).toBeNull();
  });

  it('treats GPS drift with the ignition off as parked since the ignition went off', () => {
    const drifting = fix({ speed_kmh: PARKED_DRIFT_KMH - 7 });
    const parked = { ignition: false, ignition_changed_at: '2026-09-09T00:30:00Z' };
    expect(haltedMinutesOf(parked, drifting, now)).toBe(30);
    // Ignition on, or unknown: a reading above 0 is movement.
    expect(haltedMinutesOf({ ...parked, ignition: true }, drifting, now)).toBeNull();
    expect(haltedMinutesOf({ ...parked, ignition: null }, drifting, now)).toBeNull();
    // Too fast to be drift, whatever the ignition says.
    expect(haltedMinutesOf(parked, fix({ speed_kmh: PARKED_DRIFT_KMH + 5 }), now)).toBeNull();
  });

  it('never goes negative when a tracker clock runs slightly ahead', () => {
    expect(haltedMinutesOf({ halted_since: '2026-09-09T01:03:00Z' }, stopped, now)).toBe(0);
  });

  it('accepts a timestamp without a zone as UTC', () => {
    expect(haltedMinutesOf({ halted_since: '2026-09-09T00:50:00' }, stopped, now)).toBe(10);
  });
});

describe('haltAfter', () => {
  it('moves halted_since to a newer moving fix, and ignores stationary or older ones', () => {
    const device = { halted_since: '2026-09-09T00:05:00Z' };
    expect(haltAfter(device, fix({ speed_kmh: 30, fixed_at: '2026-09-09T00:09:00Z', received_at: '2026-09-09T00:09:00Z' }))).toEqual({
      halted_since: '2026-09-09T00:09:00Z',
    });
    expect(haltAfter(device, fix({ speed_kmh: 0, received_at: '2026-09-09T00:09:00Z' }))).toEqual({});
    expect(haltAfter(device, fix({ speed_kmh: 30, fixed_at: '2026-09-09T00:01:00Z', received_at: '2026-09-09T00:09:00Z' }))).toEqual({});
  });
});
