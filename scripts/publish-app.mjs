#!/usr/bin/env node
/**
 * Puts the Android app where phones can download it: public/app/gps-tracking.apk and
 * public/app/latest.json, which Cloudflare then serves from the site's own domain (free,
 * and not through the API server). The app reads latest.json to offer "New version
 * available".
 *
 * The files come from android-native/, where the Android workflow commits them after each
 * build (the APK, and latest.json with the version and build number). Nothing here when
 * they are absent -- a checkout that never built the app still builds the site.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const apk = path.join(root, 'android-native', 'gps-tracking-native.apk');
const latest = path.join(root, 'android-native', 'latest.json');
const out = path.join(root, 'public', 'app');

if (!fs.existsSync(apk) || !fs.existsSync(latest)) {
  console.log('[publish-app] no built APK / latest.json in android-native/: skipped');
  process.exit(0);
}
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(apk, path.join(out, 'gps-tracking.apk'));
fs.copyFileSync(latest, path.join(out, 'latest.json'));
console.log(`[publish-app] public/app/ updated from android-native/ (${fs.readFileSync(latest, 'utf8').trim()})`);
