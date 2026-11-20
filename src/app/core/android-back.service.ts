import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';

/**
 * What the Back handling needs from the outside: whether this is the APK, and how to load the Android-only
 * @capacitor/app plugin (dynamically -- the web build should not carry it). A token so a test can supply both
 * without mocking modules, whose mocks do not hold across spec files bundled together.
 */
export interface BackPlatform {
  native: boolean;
  loadApp: () => Promise<{ App: { addListener: (event: string, handler: () => void) => unknown; exitApp: () => unknown } }>;
}

export const BACK_PLATFORM = new InjectionToken<BackPlatform>('BACK_PLATFORM', {
  providedIn: 'root',
  factory: () => ({
    native: Capacitor.isNativePlatform(),
    loadApp: () => import('@capacitor/app') as unknown as ReturnType<BackPlatform['loadApp']>,
  }),
});

/** How long the second press has to arrive to confirm leaving the app. */
const CONFIRM_EXIT_MS = 2500;

/**
 * Android's system Back gesture, wired to the router instead of the door.
 *
 * Capacitor 8's core Android has no back handling of its own -- it lives
 * entirely in the @capacitor/app plugin -- so with nothing listening, Back
 * fell through to Android's default of finishing the activity. Every press,
 * anywhere in the app, closed it: from a device's history, from Settings,
 * from halfway through a trip replay. There is no way for a user to read
 * that as anything but the app crashing.
 *
 * A WebView's own back/forward list is not the answer here either. This is a
 * single page that never navigates in the browser sense; the router pushes
 * history entries, so what "back" means is a question only the router can
 * answer, which is why this lives in TypeScript rather than in MainActivity.
 *
 * Three behaviours, in order:
 *   1. anything covering the screen (the drawer on a phone) closes first;
 *   2. otherwise go back a screen, while there is a screen to go back to;
 *   3. at the first screen, confirm before leaving -- one press arms, a
 *      second within CONFIRM_EXIT_MS exits. Android's convention, and it
 *      stops a stray gesture from throwing away what is on screen.
 *
 * A no-op off native: the browser's own Back already does all of this.
 */
@Injectable({ providedIn: 'root' })
export class AndroidBack {
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  private readonly platform = inject(BACK_PLATFORM);
  readonly supported = this.platform.native;

  /**
   * True while a second Back would leave the app, so the shell can say so.
   * Clears itself when the window passes.
   */
  readonly confirmingExit = signal(false);

  /**
   * Screens deep, counted from the first one this session.
   *
   * Router history, not `window.history.length`: the latter counts entries
   * from before the app was loaded and never shrinks, so it cannot answer
   * "is there one of *ours* to go back to". A popstate is the only kind of
   * navigation that makes this shallower -- every other kind is a step
   * further in.
   */
  private depth = 0;

  /**
   * Given a chance to swallow the press before anything else happens, for
   * whatever is currently covering the screen. Returns true if it did.
   *
   * Set by the shell component, which is the only thing that knows what is
   * open. A single hook rather than a list: there is one shell, it outlives
   * the app, and a list would need unregistering that nothing would ever do.
   */
  private dismissOverlay: (() => boolean) | null = null;

  private lastPressAt = 0;
  private started = false;

  /** Called once by the shell, and only does anything inside the APK. */
  start(dismissOverlay: () => boolean): void {
    this.dismissOverlay = dismissOverlay;
    if (!this.supported || this.started) {
      return;
    }
    this.started = true;
    this.trackDepth();

    // Dynamically imported, exactly as NativeNotifications does: the plugin
    // is Android-only, and the web build should not carry it.
    void this.platform
      .loadApp()
      .then(({ App }) => App.addListener('backButton', () => this.onBack()))
      .catch(() => {
        /* No plugin, no handler -- Back keeps Android's own behaviour
           rather than the app breaking on startup. */
      });
  }

  private trackDepth(): void {
    let trigger: string | null = null;
    let replaced = false;
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        trigger = event.navigationTrigger ?? 'imperative';
        // A replaceUrl navigation (a report's filters, a Settings section
        // settling on its default) rewrites the current entry instead of
        // adding one. Counted as a step in, each filter change left Back
        // believing there was a screen to return to: at the first screen it
        // called location.back() into nothing, depth never came down, and
        // the app could not be left with Back at all.
        replaced = !!this.router.currentNavigation()?.extras.replaceUrl;
      } else if (event instanceof NavigationEnd) {
        if (trigger === 'popstate') {
          this.depth = Math.max(0, this.depth - 1);
        } else if (!replaced || this.depth === 0) {
          this.depth++;
        }
      }
    });
  }

  private onBack(): void {
    if (this.dismissOverlay?.()) {
      return;
    }

    // > 1, not > 0: the first screen is itself a navigation, and going
    // "back" from it would leave the router with nothing to show.
    if (this.depth > 1) {
      this.confirmingExit.set(false);
      this.location.back();
      return;
    }

    const now = Date.now();
    if (this.confirmingExit() && now - this.lastPressAt < CONFIRM_EXIT_MS) {
      void this.platform.loadApp().then(({ App }) => App.exitApp());
      return;
    }

    this.lastPressAt = now;
    this.confirmingExit.set(true);
    setTimeout(() => this.confirmingExit.set(false), CONFIRM_EXIT_MS);
  }
}
