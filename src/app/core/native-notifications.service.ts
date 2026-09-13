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

  /** Best-effort: called once at app start (see app.ts), and again lazily
   * before the first actual notify() in case startup missed it. Never
   * throws -- a user who denies the OS prompt should not break anything
   * else, just get no local notifications. */
  async requestPermission(): Promise<void> {
    if (!this.supported || this.permissionAsked) {
      return;
    }
    this.permissionAsked = true;
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.requestPermissions();
    } catch {
      /* Denied, or the plugin genuinely isn't there -- nothing to recover. */
    }
  }

  async notify(title: string, body: string): Promise<void> {
    if (!this.supported) {
      return;
    }
    await this.requestPermission();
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
