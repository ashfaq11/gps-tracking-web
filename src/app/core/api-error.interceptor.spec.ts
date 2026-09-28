import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { ApiFailure, apiErrorInterceptor } from './api-error.interceptor';
import { authInterceptor } from './auth.interceptor';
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

describe('apiErrorInterceptor, expired sessions', () => {
  let http: HttpTestingController;
  let httpClient: HttpClient;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'login', children: [] }]),
        provideHttpClient(withInterceptors([apiErrorInterceptor, authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    httpClient = TestBed.inject(HttpClient);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);

    auth.signOut().subscribe();
    http.match(() => true).forEach((r) => r.flush(null));
  });

  afterEach(() => http.verify());

  function signIn(): void {
    auth.signIn('admin', 'password').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ token: 'tok', expires_at: '2099-01-01T00:00:00Z', user: user() });
  }

  it('signs out and redirects to login on a 401 from an ordinary endpoint', () => {
    signIn();
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    httpClient.get(`${API}/devices`).subscribe({ error: () => {} });
    http.expectOne(`${API}/devices`).flush(null, { status: 401, statusText: 'Unauthorized' });
    // Signing out itself calls the API to drop the token server-side.
    http.expectOne(`${API}/auth/logout`).flush(null);

    expect(auth.isAuthenticated()).toBe(false);
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], expect.any(Object));
  });

  it('does not force a redirect on a failed sign-in attempt', () => {
    const navigateSpy = vi.spyOn(router, 'navigate');

    auth.signIn('admin', 'wrong').subscribe();
    http
      .expectOne(`${API}/auth/login`)
      .flush({ detail: 'Incorrect username or password' }, { status: 401, statusText: 'No' });

    // There was no session to invalidate in the first place.
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('does not force a redirect when a restored session fails verification', () => {
    signIn();
    const navigateSpy = vi.spyOn(router, 'navigate');

    auth.verify().subscribe();
    http.expectOne(`${API}/auth/me`).flush(null, { status: 401, statusText: 'No' });

    // verify() already clears the session itself; the route guards -- not a
    // manual navigate racing the router's own initial navigation -- are what
    // send an unauthenticated visitor to /login.
    expect(auth.isAuthenticated()).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('leaves an already-signed-out session alone', () => {
    const navigateSpy = vi.spyOn(router, 'navigate');

    httpClient.get(`${API}/devices`).subscribe({ error: () => {} });
    http.expectOne(`${API}/devices`).flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(navigateSpy).not.toHaveBeenCalled();
  });
});

describe('ApiFailure.isMissingEndpoint', () => {
  it('is true for a 404', () => {
    expect(new ApiFailure('Not Found', 404).isMissingEndpoint).toBe(true);
  });

  it('is true for a path validation 422 -- an older server matched /{id}', () => {
    const failure = new ApiFailure(
      'path.geofence_id: Input should be a valid integer, unable to parse string as an integer',
      422,
    );
    expect(failure.isMissingEndpoint).toBe(true);
  });

  it('is true for a 405 -- the path exists, but not for this method yet', () => {
    expect(new ApiFailure('Method Not Allowed', 405).isMissingEndpoint).toBe(true);
  });

  it('is false for a query validation 422 or any other error', () => {
    expect(new ApiFailure('query.since: Input should be a valid datetime', 422).isMissingEndpoint).toBe(false);
    expect(new ApiFailure('Internal Server Error', 500).isMissingEndpoint).toBe(false);
  });
});
