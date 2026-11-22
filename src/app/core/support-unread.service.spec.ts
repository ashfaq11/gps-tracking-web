import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { SupportUnread } from './support-unread.service';

function setup(api: Partial<ApiService>, signedIn = true) {
  TestBed.configureTestingModule({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { current: () => (signedIn ? { username: 'a' } : null) } },
    ],
  });
  return TestBed.inject(SupportUnread);
}

describe('SupportUnread', () => {
  it('reads the count of tickets with something unread', () => {
    const service = setup({ supportUnread: () => of({ unread: 3 }) });
    expect(service.unread()).toBe(3);
    expect(service.available()).toBe(true);
  });

  it('hides the feature on an older server (404) and keeps the count at zero', () => {
    const service = setup({ supportUnread: () => throwError(() => ({ status: 404 })) });
    expect(service.available()).toBe(false);
    expect(service.unread()).toBe(0);
  });

  it('shows nothing while signed out and does not call the server', () => {
    let calls = 0;
    const service = setup({ supportUnread: () => { calls++; return of({ unread: 5 }); } }, false);
    expect(service.unread()).toBe(0);
    expect(calls).toBe(0);
  });

  it('other errors leave the badge and the feature alone', () => {
    const service = setup({ supportUnread: () => throwError(() => ({ status: 500 })) });
    expect(service.available()).toBe(true);
    expect(service.unread()).toBe(0);
  });
});
