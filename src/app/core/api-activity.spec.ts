import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { ApiActivity, SHOW_AFTER_MS, apiActivityInterceptor } from './api-activity';

describe('ApiActivity', () => {
  let http: HttpTestingController;
  let client: HttpClient;
  let activity: ApiActivity;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiActivityInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    client = TestBed.inject(HttpClient);
    activity = TestBed.inject(ApiActivity);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  function wait(ms: number): void {
    TestBed.tick();
    vi.advanceTimersByTime(ms);
    TestBed.tick();
  }

  it('shows the bar once a request has been waiting a moment', () => {
    client.get('/api/v1/devices').subscribe();
    wait(SHOW_AFTER_MS - 50);
    expect(activity.visible()).toBe(false);
    wait(100);
    expect(activity.visible()).toBe(true);

    http.expectOne('/api/v1/devices').flush([]);
    wait(0);
    expect(activity.visible()).toBe(false);
  });

  it('never shows it for a quick answer', () => {
    client.get('/api/v1/devices').subscribe();
    wait(50);
    http.expectOne('/api/v1/devices').flush([]);
    wait(SHOW_AFTER_MS * 2);
    expect(activity.visible()).toBe(false);
  });

  it('stays up until the last of several requests answers, failed ones included', () => {
    client.get('/api/v1/a').subscribe({ error: () => undefined });
    client.get('/api/v1/b').subscribe();
    wait(SHOW_AFTER_MS + 10);
    expect(activity.visible()).toBe(true);

    http.expectOne('/api/v1/a').flush('no', { status: 500, statusText: 'Server Error' });
    wait(0);
    expect(activity.visible()).toBe(true);

    http.expectOne('/api/v1/b').flush({});
    wait(0);
    expect(activity.visible()).toBe(false);
  });

  it('counts a cancelled request as done', () => {
    const subscription = client.get('/api/v1/devices').subscribe();
    wait(SHOW_AFTER_MS + 10);
    expect(activity.visible()).toBe(true);
    subscription.unsubscribe();
    expect(http.expectOne('/api/v1/devices').cancelled).toBe(true);
    wait(0);
    expect(activity.visible()).toBe(false);
  });
});
