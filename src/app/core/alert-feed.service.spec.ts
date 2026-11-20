import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';

import { environment } from '../../environments/environment';
import { AlertFeed } from './alert-feed.service';
import { AuthService } from './auth.service';
import { LiveSocket } from './live-socket.service';
import { Fix, ServerAlert } from './models';

const API = `${environment.apiBaseUrl}/api/v1`;

const alert = (id: number): ServerAlert => ({
  id,
  device_id: 'dev-a',
  kind: 'stopped',
  occurred_at: '2026-10-22T04:30:00Z',
  latitude: null,
  longitude: null,
  speed_kmh: null,
  from_kmh: null,
  limit_kmh: null,
  geofence_id: null,
  geofence_name: null,
});

const page = (entries: ServerAlert[]) => ({ page: 1, size: 50, total: entries.length, pages: 1, entries });

describe('AlertFeed', () => {
  let http: HttpTestingController;
  let signedIn: ReturnType<typeof signal<boolean>>;

  beforeEach(() => {
    try {
      localStorage.removeItem('gps.alerts.cursor');
    } catch {
      /* no storage here */
    }
    signedIn = signal(false);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isAuthenticated: signedIn, current: () => null } },
        { provide: LiveSocket, useValue: { fixes$: new Subject<Fix>().asObservable(), connected: signal(false) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const answer = (matcher: (url: string) => boolean, body: object) =>
    http.expectOne((r) => matcher(r.urlWithParams)).flush(body);
  const settle = () => TestBed.tick();

  it('only notes where the history stands on its first look, then announces what is new, oldest first', () => {
    const feed = TestBed.inject(AlertFeed);
    signedIn.set(true);
    settle();
    answer((u) => u.startsWith(`${API}/alerts?`) && u.includes('size=1'), page([alert(7)]));
    http.match(() => true).forEach((r) => r.flush({ unread: 0, seen_id: 0, ...page([]) }));
    expect(feed.batch()).toEqual([]);

    // A later check (the timer) is not run here; call the private one the way it does.
    (feed as unknown as { check(): void }).check();
    answer((u) => u.includes('after_id=7'), page([alert(9), alert(8)]));
    expect(feed.batch().map((a) => a.id)).toEqual([8, 9]);
    http.match(() => true).forEach((r) => r.flush({ unread: 2, seen_id: 0, ...page([]) }));
  });

  it('announces at most three after a long gap, the newest', () => {
    const feed = TestBed.inject(AlertFeed);
    signedIn.set(true);
    settle();
    answer((u) => u.includes('size=1'), page([alert(1)]));
    http.match(() => true).forEach((r) => r.flush({ unread: 0, seen_id: 0, ...page([]) }));
    (feed as unknown as { check(): void }).check();
    answer((u) => u.includes('after_id=1'), page([alert(6), alert(5), alert(4), alert(3), alert(2)]));
    expect(feed.batch().map((a) => a.id)).toEqual([4, 5, 6]);
    http.match(() => true).forEach((r) => r.flush({ unread: 5, seen_id: 0, ...page([]) }));
  });
});
