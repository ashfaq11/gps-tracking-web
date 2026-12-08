import { Injectable, effect, signal } from '@angular/core';

import { EN, Lang } from './i18n-en';
import { setFormatLocale } from './format';

const STORAGE_KEY = 'gps.lang';

/**
 * Dates and numbers stay in English/Western digits no matter which UI
 * language is active -- fixed to en-IN (DD/MM/YYYY, Indian digit grouping)
 * for everyone, not one Intl locale per language. Several of the scripts
 * this app offers have their own native numeral systems (Urdu's Eastern
 * Arabic-Indic digits chief among them), and `Intl` will render digits and
 * date punctuation in the target language's own convention if asked to --
 * exactly what a fleet-tracking dashboard does not want for an IMEI,
 * a speed, or a timestamp someone might read out over the phone. Only the
 * UI's own text (via `t()`, below) actually translates; see format.ts's
 * TIMEZONE for why the timezone itself never varies either.
 */
const FORMAT_LOCALE = 'en-IN';

/** Urdu is the one language here written right-to-left; every other
 * language (including the Indic scripts) reads left-to-right. */
const RTL_LANGS: ReadonlySet<Lang> = new Set(['ur']);

type Dict = Record<string, string>;

/** One lazily loaded chunk per language: picking Kannada downloads Kannada,
 * not all seven. English is built in. */
const LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<Dict>> = {
  hi: () => import('./i18n-hi').then((m) => m.HI),
  kn: () => import('./i18n-kn').then((m) => m.KN),
  mr: () => import('./i18n-mr').then((m) => m.MR),
  ta: () => import('./i18n-ta').then((m) => m.TA),
  ml: () => import('./i18n-ml').then((m) => m.ML),
  ur: () => import('./i18n-ur').then((m) => m.UR),
  te: () => import('./i18n-te').then((m) => m.TE),
};

function loadDict(lang: Lang): Promise<Dict> {
  return lang === 'en' ? Promise.resolve(EN) : LOADERS[lang]();
}

/**
 * UI language, same pattern as theme.service.ts: a signal, written to
 * localStorage and to the root element's `lang` attribute, so a screen
 * reader and the browser both know what is on screen.
 */
@Injectable({ providedIn: 'root' })
export class Language {
  readonly lang = signal<Lang>(restore());
  /** The active dictionary. English is built in; every other language is
   * its own lazily loaded chunk (see LOADERS), fetched the first time it is
   * picked. Until it arrives, English shows. */
  private readonly dict = signal<Record<string, string>>(preloaded ?? EN);

  constructor() {
    effect(() => {
      const lang = this.lang();
      if (lang === 'en') {
        this.dict.set(EN);
      } else {
        void loadDict(lang).then((dict) => {
          if (this.lang() === lang) this.dict.set(dict);
        });
      }
      setFormatLocale(FORMAT_LOCALE);
      document.documentElement.setAttribute('lang', lang);
      document.documentElement.setAttribute('dir', RTL_LANGS.has(lang) ? 'rtl' : 'ltr');
      try {
        localStorage.setItem(STORAGE_KEY, lang);
      } catch {
        /* private browsing; the choice lasts for this tab */
      }
    });
  }

  set(lang: Lang): void {
    this.lang.set(lang);
  }

  /** Looks a key up in the active dictionary. Falls back to English, then to
   * the key itself, so a missing translation shows as visibly-wrong text
   * rather than a blank space or a thrown error.
   *
   * `params` fill `{name}` placeholders. Counts and usernames have to sit
   * inside the sentence because word order differs per language -- Kannada
   * and Hindi both put the total before the subset, so splitting the string
   * around the numbers would not translate. */
  t(key: string, params?: Record<string, string | number>): string {
    const template = this.dict()[key] ?? EN[key] ?? key;
    if (!params) {
      return template;
    }
    return template.replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
  }
}

/** The saved language's dictionary, fetched before the app boots (main.ts) so
 * the first screen is already in it rather than flashing English. */
let preloaded: Record<string, string> | null = null;

export async function preloadSavedLanguage(): Promise<void> {
  const lang = restore();
  if (lang === 'en') return;
  try {
    preloaded = await loadDict(lang);
  } catch {
    /* offline or a stale chunk: the app starts in English and loads it later */
  }
}

/** Every language the UI ships, and the single source of truth for the
 * settings switcher -- adding a language means its i18n-xx.ts file, a LOADERS entry and
 * this list, not in each place that enumerates languages. */
export const LANGS: readonly Lang[] = ['en', 'hi', 'kn', 'mr', 'ta', 'ml', 'ur', 'te'];

function restore(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return LANGS.includes(stored as Lang) ? (stored as Lang) : 'en';
  } catch {
    return 'en';
  }
}
