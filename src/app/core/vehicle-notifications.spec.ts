import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { PushSubscribeBody, VapidKey } from './models';
import { VehicleNotifications } from './vehicle-notifications.service';

const VAPID_KEY: VapidKey = { public_key: 'BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' };

function fakeSubscription(endpoint = 'https://push.example.com/send/abc') {
  return {
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-secret' } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

describe('VehicleNotifications', () => {
  let subscribeCalls: PushSubscribeBody[];
  let unsubscribeCalls: string[];
  let getSubscription: ReturnType<typeof vi.fn>;
  let pushManagerSubscribe: ReturnType<typeof vi.fn>;
  let registerSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    TestBed.resetTestingModule();
    subscribeCalls = [];
    unsubscribeCalls = [];

    class FakeNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = vi.fn().mockImplementation(async () => FakeNotification.permission);
    }
    (globalThis as unknown as { Notification: unknown }).Notification = FakeNotification;
    (window as unknown as { PushManager: unknown }).PushManager = class {};

    getSubscription = vi.fn().mockResolvedValue(null);
    pushManagerSubscribe = vi.fn().mockImplementation(async () => fakeSubscription());

    const registration = {
      pushManager: { getSubscription, subscribe: pushManagerSubscribe },
    };
    registerSpy = vi.fn().mockResolvedValue(registration);
    (navigator as unknown as { serviceWorker: unknown }).serviceWorker = {
      register: registerSpy,
      getRegistration: vi.fn().mockResolvedValue(registration),
      ready: Promise.resolve(registration),
    };

    const api = {
      vapidPublicKey: () => of(VAPID_KEY),
      pushSubscribe: (body: PushSubscribeBody) => {
        subscribeCalls.push(body);
        return of(undefined);
      },
      pushUnsubscribe: (endpoint: string) => {
        unsubscribeCalls.push(endpoint);
        return of(undefined);
      },
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api as unknown as ApiService },
        {
          provide: AuthService,
          useValue: { isAuthenticated: () => true } as unknown as AuthService,
        },
      ],
    });
  });

  function setPermission(value: NotificationPermission): void {
    (Notification as unknown as { permission: NotificationPermission }).permission = value;
  }

  it('registers the service worker and posts the subscription once permission is granted', async () => {
    setPermission('granted');
    const service = TestBed.inject(VehicleNotifications);

    await service.setEnabled(true);

    expect(registerSpy).toHaveBeenCalledWith('/sw.js');
    expect(pushManagerSubscribe).toHaveBeenCalled();
    expect(subscribeCalls).toEqual([
      {
        endpoint: 'https://push.example.com/send/abc',
        keys: { p256dh: 'p256dh-key', auth: 'auth-secret' },
      },
    ]);
    expect(service.enabled()).toBe(true);
    expect(service.active()).toBe(true);
  });

  it('reuses an existing browser subscription instead of creating a second one', async () => {
    setPermission('granted');
    getSubscription.mockResolvedValue(fakeSubscription('https://push.example.com/send/existing'));
    const service = TestBed.inject(VehicleNotifications);

    await service.setEnabled(true);

    expect(pushManagerSubscribe).not.toHaveBeenCalled();
    expect(subscribeCalls[0].endpoint).toBe('https://push.example.com/send/existing');
  });

  it('surfaces an error and does not subscribe when permission is refused', async () => {
    setPermission('denied');
    const service = TestBed.inject(VehicleNotifications);

    await service.setEnabled(true);

    expect(subscribeCalls.length).toBe(0);
    expect(service.enabled()).toBe(false);
    expect(service.error()).toContain('not allowed');
  });

  it('tells both the server and the browser when turned off', async () => {
    setPermission('granted');
    getSubscription.mockResolvedValue(fakeSubscription('https://push.example.com/send/mine'));
    const service = TestBed.inject(VehicleNotifications);
    await service.setEnabled(true);

    await service.setEnabled(false);

    expect(unsubscribeCalls).toEqual(['https://push.example.com/send/mine']);
    expect(service.enabled()).toBe(false);
  });

  it('does not touch the browser at all when unsupported', async () => {
    delete (window as unknown as { PushManager?: unknown }).PushManager;
    const service = TestBed.inject(VehicleNotifications);

    await service.setEnabled(true);

    expect(service.supported).toBe(false);
    expect(service.error()).toContain('does not support');
    expect(subscribeCalls.length).toBe(0);
  });
});
