import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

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

  private nextId = 1;
  private permissionAsked = false;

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

  async notify(title: string, body: string): Promise<void> {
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
      await LocalNotifications.schedule({
        notifications: [
          {
            id: this.nextId++,
            title,
            body,
            schedule: { at: new Date() },
          },
        ],
      });
    } catch {
      /* Best-effort, same reasoning as VehicleNotifications' push sends --
         a failed local notification must not surface as an app error. */
    }
  }
}
