import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

const STORAGE_KEY = 'gps.theme';

/** 'system' follows the OS setting and keeps following it as that changes. */
export type ThemePreference = 'light' | 'dark' | 'system';

/**
 * Light and dark, with 'system' as the default.
 *
 * The choice is written to the root element as `data-theme`, which the
 * stylesheet keys off. It is applied by an inline script in index.html
 * before the app boots as well -- Angular starts late enough that doing it
 * here alone would flash the wrong theme on every load.
 */
@Injectable({ providedIn: 'root' })
export class Theme {
  /**
   * Null where matchMedia is unavailable -- an old WebView, a test runner.
   * The theme still works there; it just cannot follow the OS, so 'system'
   * resolves to light rather than taking the whole app down with it.
   */
  private readonly media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  private readonly systemDark = signal(this.media?.matches ?? false);

  readonly preference = signal<ThemePreference>(restore());

  /** What is actually on screen, once 'system' is resolved. */
  readonly resolved = computed<'light' | 'dark'>(() => {
    const preference = this.preference();
    if (preference === 'system') {
      return this.systemDark() ? 'dark' : 'light';
    }
    return preference;
  });

  constructor() {
    const media = this.media;
    if (media) {
      const onChange = (event: MediaQueryListEvent) => this.systemDark.set(event.matches);
      media.addEventListener('change', onChange);
      inject(DestroyRef).onDestroy(() => media.removeEventListener('change', onChange));
    }

    effect(() => {
      const preference = this.preference();
      const root = document.documentElement;
      // 'system' removes the attribute rather than writing a resolved value,
      // so the stylesheet's prefers-color-scheme rules stay in charge.
      if (preference === 'system') {
        root.removeAttribute('data-theme');
      } else {
        root.setAttribute('data-theme', preference);
      }
      try {
        localStorage.setItem(STORAGE_KEY, preference);
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });
  }

  /** Cycles light → dark → system, which is the order the button shows. */
  next(): void {
    this.preference.update((current) =>
      current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light',
    );
  }
}

function restore(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
  } catch {
    return 'system';
  }
}
