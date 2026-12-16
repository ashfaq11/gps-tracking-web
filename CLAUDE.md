# CLAUDE.md

Working notes for this repo, so a new session can act without re-exploring.
The backend lives in the sibling repo `../gps-tracking` (its CLAUDE.md
covers the API, gateway, schema and deploy).

## What is here

| Path | What |
|---|---|
| `src/app/` | Angular dashboard (standalone components, signals). Web only; the old Capacitor `android/` and `ios/` shells were removed. |
| `src/app/core/` | `api.service.ts` (every API call), `auth.service.ts` + `session.ts` (role, feature switches), `format.ts` (IST time, `istDayStart`), `models.ts` (API types), `i18n-en.ts` (English, built in) + `i18n-xx.ts` (one lazy chunk per language; `i18n.ts` gathers them for tests and the Android export) |
| `src/app/features/<page>/` | One folder per page; routes in `app.routes.ts`, side nav in `app.ts` (`NAV`) |
| `gps-ios-native/` | Native SwiftUI iOS app (XcodeGen `project.yml`); parity target is `android-native/` |
| `android-native/` | Native Kotlin/Compose Android app. `core/` = models + `ApiClient.kt` + `Time.kt`; `app/.../ui/` screens (`AppRoot.kt` routes and tabs, `MoreScreen.kt` menu); `app/.../data/` (`FleetRepository`, `Session`) |
| `android-native/tools/export-i18n.mjs` | Copies the web translations into the app's `assets/i18n/*.json`. Run after any i18n change, and do not hide its output (it fails on a syntax error). |
| `worker/index.ts` | Cloudflare Worker: serves `dist/web/browser`, forwards `/api/*` to the API server. |
| `.github/workflows/` | `android-native.yml`: builds and commits the APK on every push to main that changes `android-native/` or `package.json` (or by hand). versionCode comes from the version (1.2.179 -> 1020179); a run whose version is already published raises the patch itself and commits it with the APK. `android-native-pr.yml` compiles the Android app and runs its core tests on PRs that change `android-native/`. No other automatic workflows, to save Actions minutes: no web PR checks (web tests run locally); `ios-native.yml` runs only by hand. |

## Commands

```bash
# Web build: the Angular CLI needs Node >= 22.22.3; this machine has 22.22.0.
npx -y node@24 node_modules/@angular/cli/bin/ng.js build
node android-native/tools/export-i18n.mjs     # after editing any i18n-*.ts
npx -y npm@11 audit                           # npm 10's audit fix crashes on this lockfile
npm run lint                                  # eslint: TypeScript and templates (accessibility too)
npm run lint:css                              # stylelint
```

The Android app is not built locally; CI builds it on merge.

## Conventions for every change

- Bump `version` in `package.json` (1.2.x) with each user-visible change; the app's update prompt reads it.
- Do a feature in the web app and in `android-native/` together; `gps-ios-native/` should follow (see its README for gaps).
- New UI text goes in `i18n-en.ts`; other languages fall back to English until translated.
- Map sources are free, key-less providers (OpenFreeMap, Esri, OpenTopoMap, OpenStreetMap's own tiles),
  and any of them can start refusing us (OSM already blocks traffic it flags). The app switches by
  itself: `src/app/shared/map/tile-fallback.ts` (web) and `core/.../TileFallback.kt` (Android) hold the
  one rule -- 8 failed tiles in 10 s with no success, or a style that will not load, moves to the next
  source in the chain; the chain only moves forward, the last source stays, and the switch is
  remembered for 30 minutes without touching the saved choice. When you add a provider, add it to the
  chains in both files and LOOK at its tiles, not only the status code: a provider can answer 200 with a
  placeholder image ("API KEY REQUIRED", "Map data not yet available"), which no failure rule sees.
- Per-account switches: `auth.hasFeature(name)` / `User.hasFeature(name)` for everyday features
  (trend, reports, history, shop, share; on by default); `canUseGeofences/Driving/EngineHours/Halts`
  (off by default); `isReadOnly` for the `viewer` role. Admins always have everything.
- Times are UTC from the API and shown in IST; "today" means since midnight IST (`istDayStart`, `todayIst()`).

## Session workflow (the owner's preferences)

- Develop on branch `claude/gps-device-sample-data-tw1vve` in both repos; open a PR to `main` and
  merge only when the owner says "merge".
- No co-author or model lines in commits. Keep replies short.
- When a PR is ready, ask with a Merge / Not now button (AskUserQuestion) instead of asking the owner to type "merge".
- Build the web app to check it compiles. CI runs no tests (to save Actions minutes): run the affected unit tests locally before opening a PR (`npx -y node@24 node_modules/@angular/cli/bin/ng.js test --watch=false`).
- Use only free services and APIs.
- Follow standard practice on every build (the owner's standing rule): before opening a PR run `npm run lint`
  (angular-eslint, templates and accessibility included) and `npm run lint:css` for web changes, keep new code
  clean under them, and for Android changes run the manual "Android lint" workflow (Actions tab) and read its
  report. Existing findings are a baseline to shrink, not to ignore; do not add new ones.
