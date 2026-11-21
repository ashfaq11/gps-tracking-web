import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { apiErrorInterceptor } from './api-error.interceptor';
import { authInterceptor } from './auth.interceptor';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { User } from './models';
import { environment } from '../../environments/environment';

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

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        // The same interceptor chain as app.config, so the messages these
        // tests assert on are the ones a component would really receive.
        provideHttpClient(withInterceptors([apiErrorInterceptor, authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    auth.signOut().subscribe();
    http.match(() => true).forEach((r) => r.flush(null));
  });

  afterEach(() => http.verify());

  /** Sign in and flush a successful response. */
  function signIn(overrides: Partial<User> = {}, token = 'tok'): void {
    auth.signIn(overrides.username ?? 'admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token, expires_at: '2099-01-01T00:00:00Z', user: user(overrides) });
  }

  it('lets an admin, or an account an admin switched geofences on for, use them', () => {
    signIn();
    expect(auth.canUseGeofences()).toBe(true);

    signIn({ id: 2, username: 'plain', role: 'user', devices: ['dev-a'] });
    expect(auth.canUseGeofences()).toBe(false);

    signIn({ id: 3, username: 'fencer', role: 'user', devices: ['dev-a'], geofence_enabled: true });
    expect(auth.canUseGeofences()).toBe(true);

    // Switched off later: the startup refresh (or an edit) brings it in.
    auth.applyUser(user({ id: 3, username: 'fencer', role: 'user', devices: ['dev-a'], geofence_enabled: false }));
    expect(auth.canUseGeofences()).toBe(false);
  });

  it('signs an admin in with the whole fleet', () => {
    signIn();
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.isAdmin()).toBe(true);
    expect(auth.current()?.scope).toBe('all');
  });

  it('scopes a user to the devices the API returned', () => {
    signIn({ id: 2, username: 'dispatcher', role: 'user', devices: ['dev-a'] });

    expect(auth.isAdmin()).toBe(false);
    expect(auth.current()?.scope).toEqual(['dev-a']);
    expect(auth.canSee('dev-a')).toBe(true);
    expect(auth.canSee('dev-b')).toBe(false);
  });

  it('reports the API message when sign-in is refused', () => {
    let result: string | null | undefined;
    auth.signIn('admin', 'wrong').subscribe((message) => (result = message));

    http
      .expectOne(`${API}/auth/login`)
      .flush({ detail: 'Incorrect username or password' }, { status: 401, statusText: 'No' });

    expect(result).toBe('Incorrect username or password');
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('sends the token back to the API on sign-out', () => {
    signIn();
    auth.signOut().subscribe();

    http.expectOne(`${API}/auth/logout`).flush(null);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('signs out locally even when the API call fails', () => {
    signIn();
    auth.signOut().subscribe();

    // Someone pressing "sign out" on a flaky connection must still end up
    // signed out on this machine.
    http.expectOne(`${API}/auth/logout`).error(new ProgressEvent('offline'));
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('drops a restored session the API no longer accepts', () => {
    signIn();
    let valid: boolean | undefined;
    auth.verify().subscribe((result) => (valid = result));

    http.expectOne(`${API}/auth/me`).flush(null, { status: 401, statusText: 'No' });

    expect(valid).toBe(false);
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('keeps the session when the API cannot be reached, to open offline', () => {
    signIn();
    let valid: boolean | undefined;
    auth.verify().subscribe((result) => (valid = result));

    http.expectOne(`${API}/auth/me`).error(new ProgressEvent('offline'));

    expect(valid).toBe(true);
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('keeps the session through a server error too', () => {
    signIn();
    auth.verify().subscribe();

    http.expectOne(`${API}/auth/me`).flush(null, { status: 503, statusText: 'Unavailable' });

    expect(auth.isAuthenticated()).toBe(true);
  });

  it('refreshes the cached scope from a verify', () => {
    signIn({ id: 2, username: 'dispatcher', role: 'user', devices: ['dev-a'] });
    auth.verify().subscribe();

    http
      .expectOne(`${API}/auth/me`)
      .flush(user({ id: 2, username: 'dispatcher', role: 'user', devices: ['dev-a', 'dev-b'] }));

    expect(auth.canSee('dev-b')).toBe(true);
  });

  it('shows an admin every device', () => {
    signIn();
    expect(auth.visible([{ device_id: 'a' }, { device_id: 'b' }]).length).toBe(2);
    expect(auth.canSee('anything')).toBe(true);
  });

  it('hides devices a scoped user was not assigned', () => {
    signIn({ id: 2, username: 'dispatcher', role: 'user', devices: ['mine'] });

    const filtered = auth.visible([{ device_id: 'mine' }, { device_id: 'not-mine' }]);
    expect(filtered.map((d) => d.device_id)).toEqual(['mine']);
  });

  it('shows nobody anything once signed out', () => {
    signIn();
    auth.signOut().subscribe();
    http.expectOne(`${API}/auth/logout`).flush(null);

    // Fail closed: no session sees nothing, rather than everything.
    expect(auth.visible([{ device_id: 'a' }])).toEqual([]);
    expect(auth.canSee('a')).toBe(false);
  });

  describe('viewing as another account', () => {
    const viewResponse = (): { token: string; expires_at: string; user: User } => ({
      token: 'view-tok',
      expires_at: '2099-01-01T00:00:00Z',
      user: user({ id: 7, username: 'cust', role: 'viewer', devices: ['dev-a'] }),
    });

    it('swaps in the view without saving it, and puts the admin back on exit', () => {
      signIn({}, 'admin-tok');
      const saved = localStorage.getItem('gps.session');
      expect(saved).toContain('admin-tok');

      auth.startView(viewResponse());
      expect(auth.viewing()).toBe(true);
      expect(auth.token()).toBe('view-tok');
      expect(auth.isAdmin()).toBe(false);
      // Never saved: a reload would bring the admin's own session back, not the view.
      expect(localStorage.getItem('gps.session')).toBe(saved);
      // A refreshed account while viewing is not written to storage either.
      auth.applyUser(user({ id: 7, username: 'cust', role: 'viewer', devices: ['dev-a', 'dev-b'] }));
      expect(localStorage.getItem('gps.session')).toBe(saved);

      auth.endView().subscribe();
      http.expectOne(`${API}/auth/logout`).flush(null);
      expect(auth.viewing()).toBe(false);
      expect(auth.token()).toBe('admin-tok');
      expect(auth.isAdmin()).toBe(true);
    });

    it('signing out of a view only ends the view', () => {
      signIn({}, 'admin-tok');
      auth.startView(viewResponse());
      auth.signOut().subscribe();
      http.expectOne(`${API}/auth/logout`).flush(null);
      expect(auth.isAuthenticated()).toBe(true);
      expect(auth.token()).toBe('admin-tok');
    });

    it('answers a write refused in a view with a friendly read-only message', () => {
      signIn({}, 'admin-tok');
      auth.startView(viewResponse());
      let message = '';
      const api = TestBed.inject(ApiService);
      api.viewAs(9).subscribe({ error: (e: Error) => (message = e.message) });
      http
        .expectOne(`${API}/users/9/view-as`)
        .flush({ detail: 'Viewing as another account is read-only' }, { status: 403, statusText: 'Forbidden' });
      expect(message).not.toBe('');
      expect(message).not.toContain('Forbidden');
    });
  });
});

