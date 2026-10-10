import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { NativeNotifications } from './native-notifications.service';

const STORAGE_KEY = 'gps.notifications.startStop';

/** Mirrors the DOM's Notification.permission, plus a state for a browser
 * (or an embedded WebView) with no Push API at all -- the setting must
 * still be togglable there, it just can never turn on. */
export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

/**
 * Real push notifications for "this vehicle started/stopped moving".
 *
 * "Moving" is `speed_kmh > 0` on a fix -- the only start/stop signal this
 * system has. A real ignition line would be exact; a GPS speed reading can
 * dither around zero at rest, so read this as "notify me about movement",
 * not as ignition telemetry.
 *
 * Detection itself does not live here, or even in this app: two independent
 * processes write positions (this API's ingest endpoint and the TCP
 * gateway), so a Postgres trigger on `device_locations` is the only place
 * that sees every insert from both and cannot drift (see sql/schema.sql's
 * `notify_vehicle_motion`). A listener in the API process turns that into an
 * actual push. What this service does is entirely client-side plumbing:
 * register the service worker that can receive one, and tell the server
 * which browsers to send them to.
 *
 * That split is also why this keeps working when the tab is closed or the
 * phone is asleep -- a page's own script cannot receive a push; only a
 * service worker can (see public/sw.js).
 *
 * The on/off preference is a personal, per-browser setting like the theme
 * choice, so it lives in localStorage rather than the API -- but the
 * *subscription* itself is server data (push.py needs somewhere to send to),
 * which is the one way this differs from theme.service.ts's pattern.
 */
@Injectable({ providedIn: 'root' })
export class VehicleNotifications {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  private readonly native = inject(NativeNotifications);

  /**
   * Whether the switch can do anything at all here.
   *
   * Two entirely different delivery mechanisms sit behind it. In a browser
   * that is Web Push (service worker + PushManager + VAPID, below). Inside
   * the Android app it is `NativeNotifications`' local notifications --
   * Android's WebView has no PushManager at all, so the old check left the
   * switch permanently disabled on mobile with "this browser does not
   * support push notifications", even though the packaged app can in fact
   * show a real notification.
   */
  readonly onNative = this.native.supported;

  readonly supported =
    this.onNative ||
    (typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof window !== 'undefined' &&
      'PushManager' in window &&
      'Notification' in window);

  /**
   * On unless switched off inside the Android app, where a tracking app
   * that stays silent until someone finds a switch in Settings is not what
   * anyone installed it for. Off until asked for in a browser, which will
   * not show its permission prompt without a click anyway.
   */
  readonly enabled = signal(restore(this.onNative));
  readonly permission = signal<PermissionState>(this.currentPermission());
  /** True while turning the switch on -- registering the worker and the
   * subscription is a handful of round trips, not instant. */
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  /** Effectively on: the switch is flipped AND the browser will actually
   * deliver one. */
  readonly active = computed(() => this.enabled() && this.permission() === 'granted');

  /**
   * Alerts are wanted and the phone or browser will not show them -- what
   * the in-app warning is about. In the Android app that is any state but
   * "allowed"; in a browser only once it has been asked for or refused, so
   * a visitor who never wanted notifications is not nagged about them.
   */
  readonly blocked = computed(
    () =>
      this.supported &&
      this.permission() !== 'granted' &&
      (this.onNative ? this.enabled() : this.enabled() || this.permission() === 'denied'),
  );

  constructor() {
    if (this.onNative) {
      // The DOM's Notification.permission is not the source of truth in the
      // packaged app -- ask the OS through the plugin instead. Async, so the
      // signal starts at whatever currentPermission() guessed and corrects
      // itself a tick later.
      void this.native.checkPermission().then((state) => this.permission.set(state));
      return;
    }

    // A preference already on from a previous session should take effect on
    // this sign-in too -- the server-side subscription is tied to the
    // account, and it should exist whenever the account is. Web only: there
    // is no server-side subscription behind the native path, since those
    // notifications are fired by this app itself (see NativeNotifications).
    effect(() => {
      if (this.enabled() && this.permission() === 'granted' && this.auth.isAuthenticated()) {
        void this.subscribe().catch(() => {
          /* best-effort background refresh; setEnabled's own flow surfaces errors */
        });
      }
    });
  }

  /**
   * Ask the OS again. The permission can change behind the app's back --
   * someone following the warning into Android's settings and coming back
   * is the whole point -- and nothing tells a WebView when it does.
   */
  async refreshPermission(): Promise<void> {
    if (this.onNative) {
      this.permission.set(await this.native.checkPermission());
    } else {
      this.permission.set(this.currentPermission());
    }
  }

  /**
   * The warning's button: get notifications allowed by whatever route is
   * left. The prompt first; if the OS will no longer show one (refused
   * before), its settings screen, which is the only place left to do it.
   * From a click handler, like setEnabled.
   */
  async allow(): Promise<void> {
    await this.setEnabled(true);
    if (this.onNative && this.permission() !== 'granted') {
      this.error.set(null);
      await this.native.openSettings();
    }
  }

  /**
   * Turning this on must be called from a click handler, never from a
   * constructor or an effect -- `Notification.requestPermission()` only
   * shows the browser's prompt in direct response to user activation.
   */
  async setEnabled(value: boolean): Promise<void> {
    this.error.set(null);
    if (!value) {
      this.enabled.set(false);
      persist(false);
      // Nothing server-side to unsubscribe from on native -- turning the
      // preference off is enough, since app.ts gates every local
      // notification on `active()`.
      if (!this.onNative) {
        await this.unsubscribe();
      }
      return;
    }

    if (!this.supported) {
      this.error.set('This browser does not support push notifications.');
      return;
    }

    if (this.onNative) {
      this.busy.set(true);
      try {
        // The preference is recorded whatever the OS answers: it is what
        // the user asked for, and it is what lets the in-app warning keep
        // saying so until the permission is actually granted.
        this.enabled.set(true);
        persist(true);
        const permission = await this.native.requestPermission();
        this.permission.set(permission === 'unsupported' ? 'denied' : permission);
        if (permission !== 'granted') {
          this.error.set('Notifications were not allowed.');
        }
      } finally {
        this.busy.set(false);
      }
      return;
    }

    this.busy.set(true);
    try {
      const permission = await Notification.requestPermission();
      this.permission.set(permission);
      if (permission !== 'granted') {
        this.error.set('Notifications were not allowed.');
        return;
      }
      await this.subscribe();
      this.enabled.set(true);
      persist(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not turn on notifications.';
      // The browser said yes and the push service still refused. On macOS
      // that is nearly always Chrome itself not being allowed to post
      // notifications at the OS level -- the site permission and the OS
      // permission are two separate switches, and the browser's own error
      // ("Registration failed - permission denied") never mentions the
      // second one. Anything else is passed through as-is.
      this.error.set(
        /permission denied|registration failed/i.test(message)
          ? `${message}. The site is allowed, so this is usually the browser itself not being ` +
            `allowed to show notifications: check your operating system's notification settings ` +
            `for this browser, then quit and reopen it.`
          : message,
      );
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * A notification raised by the open page itself, for an alert the server
   * does not push (ignition). Through the worker's registration rather
   * than `new Notification()`, which Android's Chrome refuses outright.
   * Browser only -- the packaged app has NativeNotifications for this.
   */
  async show(title: string, body: string, deviceId: string): Promise<void> {
    if (this.onNative || !this.active()) {
      return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration('/sw.js');
      // `vibrate` is real (Chrome on Android) but missing from TS's DOM types.
      const options: NotificationOptions & { vibrate?: number[] } = {
        body,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        tag: `ignition-${deviceId}`,
        // Same as public/sw.js's pushes: never silent, long vibration, on
        // screen until dismissed.
        silent: false,
        requireInteraction: true,
        vibrate: [500, 150, 500, 150, 500, 150, 500],
        data: { deviceId },
      };
      await registration?.showNotification(title, options);
    } catch {
      /* Best-effort; the in-app pop-up has already said it. */
    }
  }

  private async subscribe(): Promise<void> {
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const vapidKey = await firstValueFrom(this.api.vapidPublicKey());
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey.public_key),
      });
    }

    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.['p256dh'] || !json.keys?.['auth']) {
      throw new Error('The browser returned an incomplete push subscription.');
    }
    await firstValueFrom(
      this.api.pushSubscribe({
        endpoint: json.endpoint,
        keys: { p256dh: json.keys['p256dh'], auth: json.keys['auth'] },
      }),
    );
  }

  private async unsubscribe(): Promise<void> {
    // `supported` alone is not enough to reach for `navigator.serviceWorker`
    // -- it is true in the packaged app, which has no service worker either.
    // setEnabled already skips this on native; this is the belt to that
    // braces, since the same confusion between "the switch works" and "the
    // browser APIs exist" is what blanked the app once already.
    if (!this.supported || this.onNative) {
      return;
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration('/sw.js');
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        return;
      }
      // Tell the server first: if the browser-side unsubscribe below throws,
      // the row is still gone rather than left pointing at a dead endpoint.
      await firstValueFrom(this.api.pushUnsubscribe(subscription.endpoint));
      await subscription.unsubscribe();
    } catch {
      /* Turning notifications off must not surface an error either way. */
    }
  }

  private currentPermission(): PermissionState {
    // Android's WebView has no `Notification` global whatsoever -- not a
    // denied permission, the constructor simply does not exist. `supported`
    // is deliberately true there (the native path can show a real
    // notification), so this must not reach for the DOM API on the strength
    // of that flag: bare `Notification.permission` throws a ReferenceError,
    // and since this runs in a field initializer of a root service built
    // during the shell's construction, that ReferenceError takes the whole
    // bootstrap with it -- a blank app with nothing in the console.
    //
    // 'default' is the honest answer for the packaged app: the constructor
    // asks the OS through the plugin and corrects this a tick later.
    if (this.onNative) {
      return 'default';
    }
    return this.supported && typeof Notification !== 'undefined'
      ? Notification.permission
      : 'unsupported';
  }
}

/**
 * `PushManager.subscribe` wants the VAPID key as raw bytes, not base64.
 *
 * Built on an explicit `ArrayBuffer` rather than `Uint8Array.from(...)`:
 * TypeScript's DOM types now distinguish a plain `ArrayBuffer` from the
 * wider `ArrayBufferLike` (which also covers `SharedArrayBuffer`), and
 * `applicationServerKey` only accepts the former.
 */
function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function restore(fallback: boolean): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? fallback : stored === '1';
  } catch {
    return fallback;
  }
}

function persist(value: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    /* private browsing; the choice lasts for this tab */
  }
}
