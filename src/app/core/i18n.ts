/**
 * Translation dictionaries.
 *
 * Flat dot-notation keys rather than nested objects -- a lookup is
 * `DICTS[lang][key]`, no path-walking, and a missing translation falls back
 * to English (see language.service.ts) rather than crashing a template.
 *
 * Covers the app shell (nav, sign out), the login and settings pages, and
 * the shared status-badge label -- the screens every account sees regardless
 * of role, and the one component that already fans out to every device list
 * in the app. The rest of the dashboard (Devices, Dashboard, Reports, Live
 * map, Users, Device detail's own body) is not translated yet; extending
 * this file and threading `| translate` through those templates is the same
 * mechanical pattern used here.
 *
 * The Hindi, Kannada, Marathi, Tamil, Malayalam and Urdu strings are a
 * best-effort machine translation, not reviewed by a native speaker --
 * treat them as a starting draft, not production copy. Urdu is the one
 * right-to-left language here; language.service.ts sets the root
 * element's `dir` attribute alongside `lang` for it.
 */


import { EN, Lang } from './i18n-en';
import { HI } from './i18n-hi';
import { KN } from './i18n-kn';
import { MR } from './i18n-mr';
import { TA } from './i18n-ta';
import { ML } from './i18n-ml';
import { UR } from './i18n-ur';
import { TE } from './i18n-te';

export { EN, HI, KN, MR, TA, ML, UR, TE };
export type { Lang };

/** Every dictionary at once -- for tests and android-native/tools/export-i18n.mjs.
 * The app itself never imports this file: language.service.ts loads one
 * language's file on demand, so a visitor downloads only their own. */
export const DICTS: Record<Lang, Record<string, string>> = {
  en: EN,
  hi: HI,
  kn: KN,
  mr: MR,
  ta: TA,
  ml: ML,
  ur: UR,
  te: TE,
};
