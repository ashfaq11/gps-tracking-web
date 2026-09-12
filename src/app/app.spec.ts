import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { App } from './app';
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
    expect(panel?.textContent).toContain('Devices');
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
    expect(panel?.textContent).toContain('Devices');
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
