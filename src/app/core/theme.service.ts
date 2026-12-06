import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

const STORAGE_KEY = 'gps.theme';
const ACCENT_STORAGE_KEY = 'gps.accent';

export const ACCENT_OPTIONS = [
  { value: 'forest', label: 'Lagoon teal' },
  { value: 'ocean', label: 'Cobalt blue' },
  { value: 'violet', label: 'Amethyst' },
  { value: 'rose', label: 'Coral' },
  { value: 'amber', label: 'Saffron' },
  { value: 'teal', label: 'Jade' },
  { value: 'slate', label: 'Graphite' },
  { value: 'indigo', label: 'Iris' },
] as const;
export type AccentPreference = (typeof ACCENT_OPTIONS)[number]['value'];

/** 'system' follows the OS setting and keeps following it as that changes. */
export type ThemePreference = 'light' | 'dark' | 'system';

export const THEME_PRESETS = [
  { value: 'gps-default', label: 'GPS Default · Adaptive', mode: 'system' },
  { value: 'ocean-blue', label: 'Ocean Blue', mode: 'light' },
  { value: 'nord', label: 'Nord', mode: 'light' },
  { value: 'dracula', label: 'Dracula', mode: 'dark' },
  { value: 'tokyo-night', label: 'Tokyo Night', mode: 'dark' },
  { value: 'one-dark', label: 'One Dark', mode: 'dark' },
  { value: 'solarized-light', label: 'Solarized Light', mode: 'light' },
  { value: 'solarized-dark', label: 'Solarized Dark', mode: 'dark' },
  { value: 'github-light', label: 'GitHub Light', mode: 'light' },
  { value: 'catppuccin-mocha', label: 'Catppuccin Mocha', mode: 'dark' },
] as const;
export type ThemePresetId = (typeof THEME_PRESETS)[number]['value'];
const PRESET_STORAGE_KEY = 'gps.theme.preset';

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

  readonly presets = THEME_PRESETS;
  readonly preset = signal<ThemePresetId>(restorePreset());
  readonly preference = signal<ThemePreference>(restore());
  readonly accentOptions = ACCENT_OPTIONS;
  readonly accent = signal<AccentPreference>(restoreAccent());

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
      const preset = this.preset();
      document.documentElement.setAttribute('data-theme-preset', preset);
      try {
        localStorage.setItem(PRESET_STORAGE_KEY, preset);
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });

    effect(() => {
      const accent = this.accent();
      document.documentElement.setAttribute('data-accent', accent);
      try {
        localStorage.setItem(ACCENT_STORAGE_KEY, accent);
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });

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

  setPreset(value: string): void {
    const selected = THEME_PRESETS.find((option) => option.value === value);
    if (!selected) return;
    this.preset.set(selected.value);
    this.preference.set(selected.mode);
  }

  setAccent(value: string): void {
    if (ACCENT_OPTIONS.some((option) => option.value === value)) {
      this.accent.set(value as AccentPreference);
    }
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

function restoreAccent(): AccentPreference {
  try {
    const stored = localStorage.getItem(ACCENT_STORAGE_KEY);
    return ACCENT_OPTIONS.some((option) => option.value === stored)
      ? (stored as AccentPreference)
      : 'forest';
  } catch {
    return 'forest';
  }
}

function restorePreset(): ThemePresetId {
  try {
    const stored = localStorage.getItem(PRESET_STORAGE_KEY);
    return THEME_PRESETS.some((option) => option.value === stored)
      ? (stored as ThemePresetId)
      : 'gps-default';
  } catch {
    return 'gps-default';
  }
}
