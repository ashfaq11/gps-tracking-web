import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { PushSubscribeBody, VapidKey } from './models';
import { NativeNotifications } from './native-notifications.service';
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
    // "On" is remembered in localStorage; a test that turned it on must not decide the next one's start.
    try {
      localStorage.removeItem('gps.notifications.startStop');
    } catch {
      /* no usable storage here: nothing is remembered either */
    }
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

  /**
   * Inside the packaged Android app there is no PushManager at all, which
   * used to leave the switch permanently disabled ("this browser does not
   * support push notifications") even though the app can show a real
   * notification through the local-notifications plugin.
   */
  describe('on Android (native)', () => {
    function nativeService(permission: 'granted' | 'denied' = 'granted') {
      delete (window as unknown as { PushManager?: unknown }).PushManager;
      const native = {
        supported: true,
        checkPermission: vi.fn().mockResolvedValue(permission),
        requestPermission: vi.fn().mockResolvedValue(permission),
        notify: vi.fn().mockResolvedValue(undefined),
        openSettings: vi.fn().mockResolvedValue(undefined),
      };
      TestBed.overrideProvider(NativeNotifications, {
        useValue: native as unknown as NativeNotifications,
      });
      return { native, service: TestBed.inject(VehicleNotifications) };
    }

    it('is supported even though the WebView has no PushManager', () => {
      const { service } = nativeService();

      expect(service.supported).toBe(true);
      expect(service.onNative).toBe(true);
    });

    it('constructs in a WebView that has no Notification global at all', () => {
      // The real regression this guards: Android's WebView ships neither
      // PushManager nor Notification, and `supported` is true on native, so
      // a bare `Notification.permission` threw a ReferenceError out of a
      // field initializer -- during the shell's construction, which meant a
      // blank app and an empty console. Deleting the global here is what
      // makes this test a WebView rather than a desktop browser.
      delete (globalThis as unknown as { Notification?: unknown }).Notification;

      const { service } = nativeService();

      expect(service.permission()).toBe('default');
      expect(service.active()).toBe(false);
    });

    it('turns on via the OS prompt, without touching service workers or the server', async () => {
      const { native, service } = nativeService('granted');

      await service.setEnabled(true);

      expect(native.requestPermission).toHaveBeenCalled();
      expect(service.enabled()).toBe(true);
      expect(service.active()).toBe(true);
      // No Web Push anywhere on this path.
      expect(registerSpy).not.toHaveBeenCalled();
      expect(subscribeCalls.length).toBe(0);
    });

    it('stays off when the OS prompt is refused, and says it is blocked', async () => {
      const { service } = nativeService('denied');

      await service.setEnabled(true);

      expect(service.active()).toBe(false);
      expect(service.blocked()).toBe(true);
      expect(service.error()).toContain('not allowed');
    });

    it('is on by default, so a fresh install alerts once the OS allows it', async () => {
      try {
        localStorage.removeItem('gps.notifications.startStop');
      } catch {
        /* no storage in this environment -- already a fresh install */
      }
      const { service } = nativeService('granted');
      await Promise.resolve();

      expect(service.enabled()).toBe(true);
      expect(service.active()).toBe(true);
      expect(service.blocked()).toBe(false);
    });

    it('opens the system settings when the OS will no longer prompt', async () => {
      const { native, service } = nativeService('denied');

      await service.allow();

      expect(native.openSettings).toHaveBeenCalled();
    });

    it('notices the permission being granted in system settings', async () => {
      const { native, service } = nativeService('denied');
      await service.setEnabled(true);

      native.checkPermission.mockResolvedValue('granted');
      await service.refreshPermission();

      expect(service.active()).toBe(true);
      expect(service.blocked()).toBe(false);
    });

    it('turns back off without calling the server', async () => {
      const { service } = nativeService('granted');
      await service.setEnabled(true);

      await service.setEnabled(false);

      expect(service.enabled()).toBe(false);
      expect(service.active()).toBe(false);
      expect(unsubscribeCalls.length).toBe(0);
    });
  });
});
