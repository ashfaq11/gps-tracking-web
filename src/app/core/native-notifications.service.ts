import { Injectable } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

/** Registered natively in MainActivity -- see NotificationSettingsPlugin.java. */
const NotificationSettings = registerPlugin<{ open(): Promise<void> }>('NotificationSettings');

/**
 * One channel for every alert. Android 8+ files each notification under a
 * channel, and the channel -- not the notification -- decides whether it
 * makes a sound and drops down over whatever is on screen. The plugin's
 * default channel is created at default importance, which only puts an
 * icon in the status bar; an alert about a vehicle is meant to be seen.
 */
const CHANNEL_ID = 'vehicle-alerts-v4';
/** Channels earlier builds created -- the quiet one, then the first loud
 * one with the old beep -- removed so the app's notification settings list
 * one channel. A channel's sound is fixed once created, so the new alarm
 * tone needed a new channel id. */
const OLD_CHANNEL_IDS = ['vehicle-alerts', 'vehicle-alerts-loud', 'vehicle-alerts-v2', 'vehicle-alerts-v3'];
/** iOS ios/App/App/vehicle_alert.wav -- the same tone the website plays
 * (public/sounds/alert.wav); on iOS a notification without a sound is silent.
 * The Android channel is created with no sound of its own, so it plays the
 * phone's default notification tone; its sound is fixed once created, hence
 * the new channel id rather than the old one. */
const ALERT_SOUND = 'vehicle_alert.wav';

/**
 * Real Android notification-tray alerts, for the app packaged as a native
 * APK -- separate from VehicleNotifications' Web Push (browser tabs only;
 * Android's WebView has no route to deliver a push unless the native app
 * itself registers with Firebase Cloud Messaging, which a plain service
 * worker cannot do). This uses @capacitor/local-notifications instead:
 * fired directly by this app's own code the moment it notices something
 * (the same motion-detection TrackingStore already does for the in-app
 * toast), not delivered by a server.
 *
 * The real limitation, and why this is not a full replacement for FCM: a
 * local notification can only fire while this app's JS is actually running
 * (open, or recently backgrounded) -- there is no way to wake up and alert
 * once Android has fully stopped the app. Good enough for "the app polls
 * and notices a change while someone has it open or in their recent apps";
 * not a substitute for "notify me even if I haven't opened this in hours",
 * which needs the fuller FCM setup (see the Firebase-project conversation
 * this replaces for now).
 *
 * A no-op everywhere else (web/dev): `supported` gates every call, so
 * callers do not need their own Capacitor.isNativePlatform() checks.
 */
@Injectable({ providedIn: 'root' })
export class NativeNotifications {
  readonly supported = Capacitor.isNativePlatform();
  /** Tray notifications carry the loud alert sound themselves (Android
   * res/raw, iOS app bundle) -- and play it in the foreground too -- so
   * the app does not play it a second time on top. */
  readonly loudTray = this.supported;

  private permissionAsked = false;
  private channelReady: Promise<void> | null = null;

  /** What the OS currently says, without prompting -- 'unsupported' off
   * native, so callers can treat it the same shape as the DOM's
   * Notification.permission. */
  async checkPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
    if (!this.supported) {
      return 'unsupported';
    }
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const status = await LocalNotifications.checkPermissions();
      return status.display === 'granted' ? 'granted' : status.display === 'denied' ? 'denied' : 'default';
    } catch {
      return 'default';
    }
  }

  /**
   * Prompt, if the OS has not already answered. Returns the resulting
   * state so a caller can decide whether its own switch may go on.
   *
   * Never throws -- a user who denies the prompt should not break anything
   * else, just get no local notifications.
   */
  async requestPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
    if (!this.supported) {
      return 'unsupported';
    }
    this.permissionAsked = true;
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const status = await LocalNotifications.requestPermissions();
      return status.display === 'granted' ? 'granted' : status.display === 'denied' ? 'denied' : 'default';
    } catch {
      return 'default';
    }
  }

  /**
   * Android's own notification settings for this app -- the only place the
   * permission can be turned back on once the prompt has been refused:
   * after that the OS answers every further request with "denied" without
   * showing anything.
   */
  async openSettings(): Promise<void> {
    if (!this.supported) {
      return;
    }
    try {
      await NotificationSettings.open();
    } catch {
      /* Nothing to fall back to; the in-app warning still says what to do. */
    }
  }

  /** Run `open` with the vehicle a tapped notification was about. */
  async onTap(open: (deviceId: string | null) => void): Promise<void> {
    if (!this.supported) {
      return;
    }
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const deviceId: unknown = action.notification.extra?.deviceId;
        open(typeof deviceId === 'string' ? deviceId : null);
      });
    } catch {
      /* Tapping then just brings the app forward, which is Android's default. */
    }
  }

  private ensureChannel(): Promise<void> {
    this.channelReady ??= import('@capacitor/local-notifications')
      .then(async ({ LocalNotifications }) => {
        await LocalNotifications.createChannel({
          id: CHANNEL_ID,
          name: 'Vehicle alerts',
          description: 'Ignition, movement and geofence alerts, with the default notification tone',
          // Max: sounds and pops up over whatever is on screen. No `sound`: the
          // channel plays the phone's default notification tone.
          importance: 5,
          visibility: 1,
          vibration: true,
        });
        for (const id of OLD_CHANNEL_IDS) {
          await LocalNotifications.deleteChannel({ id }).catch(() => undefined);
        }
      })
      .catch(() => {
        /* Falls back to the plugin's default channel. */
      });
    return this.channelReady;
  }

  async notify(title: string, body: string, deviceId?: string): Promise<void> {
    if (!this.supported) {
      return;
    }
    // Prompt only if nobody has yet -- the Settings switch normally does
    // that, so this is just the fallback for a notification that somehow
    // arrives before the switch was ever touched.
    if (!this.permissionAsked && (await this.checkPermission()) !== 'granted') {
      await this.requestPermission();
    }
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await this.ensureChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            // Unique across launches, not a counter from 1: Android replaces
            // a notification whose id is reused, so after a restart the
            // first new alert silently overwrote the oldest one in the tray.
            id: uniqueId(),
            title,
            body,
            channelId: CHANNEL_ID,
            // iOS, and Android 7 and older (no channels), take it from here.
            sound: ALERT_SOUND,
            extra: { deviceId: deviceId ?? null },
          },
        ],
      });
    } catch {
      /* Best-effort, same reasoning as VehicleNotifications' push sends --
         a failed local notification must not surface as an app error. */
    }
  }
}

let lastId = 0;

/** A positive 32-bit id (Android's limit) that keeps climbing across
 * launches and within one millisecond. */
function uniqueId(): number {
  lastId = Math.max(lastId + 1, Date.now() % 2_000_000_000);
  return lastId;
}
