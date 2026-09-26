import { Injectable, effect, inject } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, Router } from '@angular/router';
import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';
import { filter, take } from 'rxjs';

import { Theme } from './theme.service';

/** Longest the launch screen may stay up if the first navigation never
 * settles -- a stuck splash is indistinguishable from a hung app. */
const SPLASH_FALLBACK_MS = 6000;

/** Registered natively in MainActivity -- see SystemBarColorPlugin.java. */
const SystemBarColor = registerPlugin<{ set(options: { color: string }): Promise<void> }>(
  'SystemBarColor',
);

/**
 * The Android launch screen and system bars, kept in step with the app.
 *
 * The launch screen is held (capacitor.config.ts: launchAutoHide false)
 * until the first navigation has settled and painted, so opening the app
 * goes icon → first screen with no blank WebView in between.
 *
 * The bars follow the app's own theme rather than the phone's: someone who
 * picked dark in Settings on a light-mode phone would otherwise get a white
 * strip with dark icons over a dark app. The strip takes --bg-raised, the
 * colour of the header and side panel it sits against.
 *
 * A no-op off native.
 */
@Injectable({ providedIn: 'root' })
export class NativeChrome {
  private readonly router = inject(Router);
  private readonly theme = inject(Theme);

  readonly supported = Capacitor.isNativePlatform();
  private started = false;

  constructor() {
    if (!this.supported) {
      return;
    }
    effect(() => {
      const dark = this.theme.resolved() === 'dark';
      // Read after the theme attribute is written; Theme's own effect was
      // created first, so by now the root carries the new tokens.
      queueMicrotask(() => void this.paintBars(dark));
    });
  }

  /** Called once by the shell; releases the launch screen. */
  start(): void {
    if (!this.supported || this.started) {
      return;
    }
    this.started = true;

    this.router.events
      .pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError,
        ),
        take(1),
      )
      // One frame later, so what is revealed is the rendered screen.
      .subscribe(() => requestAnimationFrame(() => void this.hideSplash()));
    setTimeout(() => void this.hideSplash(), SPLASH_FALLBACK_MS);

  }

  private async hideSplash(): Promise<void> {
    try {
      const { SplashScreen } = await import('@capacitor/splash-screen');
      await SplashScreen.hide({ fadeOutDuration: 200 });
    } catch {
      /* already hidden */
    }
  }

  private async paintBars(dark: boolean): Promise<void> {
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue('--bg-raised')
      .trim();
    try {
      // Dark style = light glyphs, for a dark background.
      await SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
      if (color) {
        await SystemBarColor.set({ color });
      }
    } catch {
      /* cosmetic only -- never worth breaking the app over */
    }
  }
}
