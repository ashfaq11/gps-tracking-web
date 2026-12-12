import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { PRESENCE_EVERY_MS, Presence } from './presence.service';

describe('Presence (tells the server the dashboard is open)', () => {
  let markActive: ReturnType<typeof vi.fn>;
  let signedIn: ReturnType<typeof signal<boolean>>;
  let viewing: ReturnType<typeof signal<boolean>>;
  let visibility: 'visible' | 'hidden';

  function start(): Presence {
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { markActive } },
        { provide: AuthService, useValue: { isAuthenticated: signedIn, viewing } },
      ],
    });
    const presence = TestBed.inject(Presence);
    TestBed.tick(); // runs the effect that starts it
    return presence;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    markActive = vi.fn(() => of(undefined));
    signedIn = signal(true);
    viewing = signal(false);
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('says so once when signed in and then every five minutes while visible', () => {
    start();
    expect(markActive).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PRESENCE_EVERY_MS);
    expect(markActive).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(PRESENCE_EVERY_MS * 2);
    expect(markActive).toHaveBeenCalledTimes(4);
  });

  it('says nothing while the tab is hidden, and again when it comes back', () => {
    start();
    markActive.mockClear();
    visibility = 'hidden';
    vi.advanceTimersByTime(PRESENCE_EVERY_MS * 3);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(markActive).not.toHaveBeenCalled();
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(markActive).toHaveBeenCalledTimes(1);
    // Focus fires along with it on the way back: one ping covers both.
    window.dispatchEvent(new Event('focus'));
    expect(markActive).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60 * 1000);
    window.dispatchEvent(new Event('focus'));
    expect(markActive).toHaveBeenCalledTimes(2);
  });

  it('stays silent when signed out and inside an admin view-as session', () => {
    signedIn.set(false);
    start();
    vi.advanceTimersByTime(PRESENCE_EVERY_MS * 2);
    expect(markActive).not.toHaveBeenCalled();
    signedIn.set(true);
    viewing.set(true);
    TestBed.tick();
    vi.advanceTimersByTime(PRESENCE_EVERY_MS * 2);
    expect(markActive).not.toHaveBeenCalled();
  });

  it('stops when the account signs out', () => {
    start();
    markActive.mockClear();
    signedIn.set(false);
    TestBed.tick();
    vi.advanceTimersByTime(PRESENCE_EVERY_MS * 2);
    window.dispatchEvent(new Event('focus'));
    expect(markActive).not.toHaveBeenCalled();
  });

  it('ignores every failure and tries once per trigger', () => {
    markActive = vi.fn(() => throwError(() => new Error('down')));
    start();
    expect(markActive).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PRESENCE_EVERY_MS);
    expect(markActive).toHaveBeenCalledTimes(2);
  });
});
