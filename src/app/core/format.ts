import { DeviceStatus, Fix } from './models';

/**
 * Fixed to IST regardless of the viewer's own timezone or the browser's
 * default locale -- the fleet operates in India, so "3:00 PM" should mean
 * the same instant on screen whether the person looking is in Mumbai or
 * checking in from abroad. `_locale` governs digit grouping and date order
 * (en-IN: DD/MM/YYYY; hi-IN: same, Hindi day/month names) and follows the
 * selected UI language -- see language.service.ts.
 *
 * A plain module-level variable, not a signal: these functions are called as
 * ordinary JS (e.g. `protected formatSpeed = formatSpeed`, assigned straight
 * onto components for templates to call), often outside any Angular
 * injection context, so they cannot inject the language signal directly.
 * The app already re-renders every few seconds via its pollers, so a
 * language switch is reflected within one refresh even without a signal.
 */
const TIMEZONE = 'Asia/Kolkata';
let _locale = 'en-IN';

export function setFormatLocale(locale: string): void {
  _locale = locale;
}

/**
 * The same zone and locale, for the few places that format dates without
 * going through the helpers below (the fixes chart builds its own axis
 * labels). Without these they fall back to the browser's zone, which puts
 * the chart hours out of step with every timestamp beside it.
 */
export const DISPLAY_TIMEZONE = TIMEZONE;

/**
 * Every timestamp in this app is shown in IST regardless of the viewer's own
 * machine, so a date/time picker has to agree: "8:30" typed into one means
 * 8:30 IST, not 8:30 in whatever zone the browser's OS is set to.
 *
 * `new Date(datetimeLocalValue)` is wrong for exactly that reason: it reads
 * the string in the BROWSER's zone -- invisible on a machine set to IST,
 * silently off by that zone's offset anywhere else. India has no daylight
 * saving, so a fixed offset is exact.
 */
export const IST_OFFSET_MINUTES = 5 * 60 + 30;

/** Midnight IST at the start of the day `now` falls in -- "today" for every
 * summary the dashboard shows (from 00:00 IST until now, not a rolling 24 h). */
export function istDayStart(now = new Date()): Date {
  const offset = IST_OFFSET_MINUTES * 60_000;
  return new Date(Math.floor((now.getTime() + offset) / 86_400_000) * 86_400_000 - offset);
}

/** "19 Nov" for today in IST, for a "Today, 19 Nov" heading. */
export function istTodayLabel(now = new Date()): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(now);
}

/** A `datetime-local` value ("2026-09-08T14:30") read as IST wall-clock,
 * as an ISO instant; undefined if it is not one. */
export function isoFromIstInput(value: string | null | undefined): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value ?? '');
  if (!match) {
    return undefined;
  }
  const [, year, month, day, hour, minute] = match.map(Number);
  const utcMs = Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET_MINUTES * 60_000;
  return new Date(utcMs).toISOString();
}

/** The inverse: an instant as an IST `datetime-local` value ('' if none). */
export function istInputFromIso(iso: string | null | undefined): string {
  const at = new Date(iso ?? '');
  if (!iso || Number.isNaN(at.getTime())) {
    return '';
  }
  // Shift forward by the IST offset, then read UTC fields: IST wall-clock
  // whatever zone this browser's Date would otherwise apply.
  const ist = new Date(at.getTime() + IST_OFFSET_MINUTES * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}` +
    `T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`
  );
}
export function displayLocale(): string {
  return _locale;
}

/** Minutes since last_seen that separate the status buckets. */
export const STATUS_THRESHOLDS_MIN = { live: 5, idle: 60, stale: 24 * 60 } as const;

/**
 * Minutes at 0 km/h before a still-reporting vehicle is called "Halted"
 * rather than just "Live" -- a device can be perfectly live (reporting every
 * few seconds) while the vehicle itself has been parked for hours, and that
 * is a different fact than whether it is still switched on.
 */
export const HALTED_THRESHOLD_MIN = 10;

/**
 * A stop of at least this many minutes is a halt on a day's history: marked on
 * the map, counted and listed -- the app's `isHalt`. (A vehicle's live "Halted"
 * badge still waits for HALTED_THRESHOLD_MIN.)
 */
export const HISTORY_HALT_MIN = 1;

/**
 * How close the fix after a stop must be for the vehicle to count as having
 * stood until then -- the trip report's parked radius. A tracker parked on
 * sparse reporting sends one fix as the engine goes off and then nothing, so
 * the stop lasts until it was next seen, not just to its last stationary fix.
 */
export const STOP_ENDS_WITHIN_M = 200;

export function minutesSince(iso: string | null | undefined, now = Date.now()): number | null {
  const ms = parseTime(iso);
  return ms === null ? null : (now - ms) / 60000;
}

/**
 * Timestamps come back as ISO strings. Postgres/asyncpg values serialised by
 * pydantic can arrive without a zone designator, which `Date` would read as
 * local time and show as hours of drift -- the API stores UTC, so assume it.
 */
export function parseTime(iso: string | null | undefined): number | null {
  if (!iso) {
    return null;
  }
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const value = Date.parse(hasZone ? iso : `${iso}Z`);
  return Number.isNaN(value) ? null : value;
}

export function toDate(iso: string | null | undefined): Date | null {
  const ms = parseTime(iso);
  return ms === null ? null : new Date(ms);
}

export function statusOf(lastSeen: string | null | undefined, now = Date.now()): DeviceStatus {
  const minutes = minutesSince(lastSeen, now);
  if (minutes === null) {
    return 'offline';
  }
  if (minutes <= STATUS_THRESHOLDS_MIN.live) {
    return 'live';
  }
  if (minutes <= STATUS_THRESHOLDS_MIN.idle) {
    return 'idle';
  }
  if (minutes <= STATUS_THRESHOLDS_MIN.stale) {
    return 'stale';
  }
  return 'offline';
}

export const STATUS_LABELS: Record<DeviceStatus, string> = {
  live: 'Live',
  idle: 'Idle',
  stale: 'Stale',
  offline: 'Offline',
};

/** "3m ago" / "in 2h". The standard compact units (s/m/h/d), short
 * enough for a table cell or a phone-width header. */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  const ms = parseTime(iso);
  if (ms === null) {
    return '--';
  }
  const seconds = Math.round((now - ms) / 1000);
  const ago = seconds >= 0;
  const abs = Math.abs(seconds);

  const unit =
    abs < 45 ? `${abs}s` :
    abs < 3600 ? `${Math.round(abs / 60)}m` :
    abs < 86400 ? `${Math.round(abs / 3600)}h` :
    `${Math.round(abs / 86400)}d`;

  if (abs < 5) {
    return 'just now';
  }
  return ago ? `${unit} ago` : `in ${unit}`;
}

/** A bare span -- "12m", "1h 30m", "2d 3h" -- for when the
 * direction is already implied by the label ("Halted for …"), so "… ago"
 * would be redundant. Breaks down into days/hours/minutes rather than
 * rounding to the single largest unit: rounding a 90-minute stop to "2 h"
 * (or a 69-minute one down to "1 h") throws away real precision on exactly
 * the number people check this for. Zero-valued units are simply omitted,
 * not printed as "0 h". */
export function formatDurationMin(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const days = Math.floor(abs / 1440);
  const hours = Math.floor((abs % 1440) / 60);
  const mins = abs % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (mins || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(' ');
}

/** A whole number of seconds as people say it: 10 -> "10 s", 300 -> "5 min", 3600 -> "1 h",
 * 5400 -> "1 h 30 min". Zero-valued units are left out. */
export function formatInterval(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (s || parts.length === 0) parts.push(`${s} s`);
  return parts.join(' ');
}

/** Strips everything but digits, live as someone types an IMEI -- these
 * fields are never anything else, and rejecting a pasted dash or space
 * beats a claim/signup round-trip failing on it later. */
export function digitsOnly(value: string): string {
  return value.replace(/\D+/g, '');
}

/**
 * One Intl.DateTimeFormat per locale and style, made once and reused.
 *
 * `date.toLocaleString(locale, options)` builds a fresh formatter on every
 * call, and building one is slow -- the vehicle page's history table
 * formats a time per row and is re-rendered on every replay frame, so a
 * day of 700 fixes spent most of each frame constructing formatters and
 * replay crawled on phones. Same output, made once.
 */
const dateFormats = new Map<string, Intl.DateTimeFormat>();
function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, options);
    dateFormats.set(key, format);
  }
  return format;
}

const numberFormats = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string): Intl.NumberFormat {
  let format = numberFormats.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale);
    numberFormats.set(locale, format);
  }
  return format;
}

export function formatTimestamp(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date
    ? dateFormat(_locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone: TIMEZONE }).format(date)
    : '--';
}

/** "21/09/26, 1:21 pm" -- for a compact card, where the full form's month
 * name and seconds cost width the reading does not need. */
export function formatShortTimestamp(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date
    ? dateFormat(_locale, { dateStyle: 'short', timeStyle: 'short', timeZone: TIMEZONE }).format(date)
    : '--';
}

export function formatClock(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? dateFormat(_locale, { timeStyle: 'medium', timeZone: TIMEZONE }).format(date) : '--';
}

/**
 * When an alert's event happened, as short as it can be said: "1:21 pm"
 * for today, "02/10/26, 1:21 pm" for anything older -- an alert caught up
 * on after the phone was asleep can be from yesterday, and a bare time
 * would read as today's.
 */
export function formatAlertTime(at: number, now = Date.now()): string {
  const dayFormat = dateFormat('en-CA', { timeZone: TIMEZONE });
  const day = (ms: number) => dayFormat.format(new Date(ms));
  const date = new Date(at);
  return day(at) === day(now)
    ? dateFormat(_locale, { timeStyle: 'short', timeZone: TIMEZONE }).format(date)
    : dateFormat(_locale, { dateStyle: 'short', timeStyle: 'short', timeZone: TIMEZONE }).format(date);
}

/** Six decimals is ~11 cm -- past what a consumer GPS module resolves. */
export function formatCoords(lat: number, lon: number): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function compass(courseDeg: number | null | undefined): string {
  if (courseDeg === null || courseDeg === undefined) {
    return '--';
  }
  return COMPASS[Math.round((((courseDeg % 360) + 360) % 360) / 45) % 8];
}

export function formatCourse(courseDeg: number | null | undefined): string {
  return courseDeg === null || courseDeg === undefined
    ? '--'
    : `${Math.round(courseDeg)}° ${compass(courseDeg)}`;
}

export function formatSpeed(kmh: number | null | undefined): string {
  return kmh === null || kmh === undefined ? '--' : `${Math.round(kmh)} km/h`;
}

export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? '--' : numberFormat(_locale).format(value);
}

/** Metres between two fixes, on a sphere. Good to ~0.5% at any distance we plot. */
export function haversineMetres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Total path length of a trail, in km. Fixes may be in either time order. */
export function trackDistanceKm(fixes: readonly Fix[]): number {
  let metres = 0;
  for (let i = 1; i < fixes.length; i++) {
    metres += haversineMetres(fixes[i - 1], fixes[i]);
  }
  return metres / 1000;
}

/**
 * Whether a fix really had a GPS lock. The tracker's own flag first; but a
 * position from 0 satellites is never a fix, whatever the flag says -- it
 * is what a tracker sends right after powering up: its last saved spot,
 * often from wherever it was hours ago, flagged "fixed" anyway. An unknown
 * satellite count (null) is not held against it.
 */
export function hasGpsLock(fix: Fix): boolean {
  return fix.gps_fixed !== false && fix.satellites !== 0;
}

/** Fewest satellites a GPS receiver needs for a 3D position. */
export const MIN_FIX_SATELLITES = 4;

/**
 * Whether to warn that the position shown may be old ("No GPS lock"). Only
 * when it really had no lock: a report that counts MIN_FIX_SATELLITES or more
 * satellites in use came from a working fix, whatever the tracker's flag says
 * (some trackers clear the flag on a report with 13-15 satellites). An
 * unreported count with the flag cleared, or 0 satellites, still warns.
 */
export function positionMayBeOld(fix: Fix): boolean {
  return !hasGpsLock(fix) && !(fix.satellites != null && fix.satellites >= MIN_FIX_SATELLITES);
}

/** GPS wander a parked or crawling tracker shows without moving at all. */
export const ROUTE_JITTER_M = 40;
/** Headroom on the reported speed: it is a snapshot, and a vehicle speeds
 * up and slows down between fixes. */
const ROUTE_SPEED_SLACK = 1.5;
/** Past this between fixes, the speeds sampled no longer bound where the
 * vehicle could have gone (a parked tracker heartbeats every half hour; an
 * errand fits in between), so no fix is judged by them. */
const ROUTE_SPIKE_MAX_GAP_S = 300;

/**
 * The fixes a route should be drawn (and measured) through: the same fixes,
 * minus the ones a tracker reports that are not really where it was.
 *
 * - No GPS lock (see hasGpsLock -- the tracker's flag, or 0 satellites):
 *   the position is stale or made up. Kept in the history table, left off
 *   the route.
 * - 0,0: an unset position, not a spot in the Gulf of Guinea.
 * - A "dirty point": one fix farther from both neighbours than the speeds
 *   the tracker reported allow, while those neighbours agree with each
 *   other. The position is what goes wrong (a signal bouncing off
 *   buildings puts it 50-250 m off); the reported speed comes from the
 *   Doppler shift and stays right -- so position disagreeing with speed is
 *   the tell. A real U-turn or hard acceleration agrees with its speed and
 *   stays. Fixes minutes apart are never judged this way (see
 *   ROUTE_SPIKE_MAX_GAP_S).
 *
 * `fixes` must be chronological (oldest first); so is the result.
 */
export function cleanRoute(fixes: readonly Fix[]): Fix[] {
  const usable = fixes.filter(
    (fix) => hasGpsLock(fix) && !(fix.latitude === 0 && fix.longitude === 0),
  );
  const kept: Fix[] = [];
  for (let i = 0; i < usable.length; i++) {
    const previous = kept[kept.length - 1];
    const next = usable[i + 1];
    if (previous && next && isRouteSpike(previous, usable[i], next)) {
      continue;
    }
    kept.push(usable[i]);
  }
  return kept;
}

/** Whether the vehicle is still within DRIFT_RADIUS_M of `anchor` DRIFT_HALT_S after it (or for the rest of the day). */
function staysPut(route: readonly Fix[], from: number, anchor: Fix): boolean {
  for (let j = from + 1; j < route.length; j++) {
    const next = route[j];
    if (secondsBetween(anchor, next) > DRIFT_HALT_S) return true;
    if (next.satellites != null && next.satellites < DRAW_MIN_SATELLITES) continue;
    if (haversineMetres(anchor, next) > DRIFT_RADIUS_M) return false;
  }
  return true;
}

/** Drawing-only limits (see drawingRoute). The server's `?clean=true`
 * (api/route_clean.py) uses the same satellite and speed numbers. */
export const DRAW_MIN_SATELLITES = 5;
export const DRAW_MAX_KMH = 150;
/** A fix this slow, this close to the last one drawn, is GPS wander at a stop. */
export const DRIFT_MAX_KMH = 3;
export const DRIFT_RADIUS_M = 30;
/** ...but only at a halt: the vehicle stays within DRIFT_RADIUS_M this long (the History halt). */
export const DRIFT_HALT_S = HISTORY_HALT_MIN * 60;
const DRAW_RESYNC_AFTER = 5;

/**
 * The route as it is *drawn*: `cleanRoute`'s result with three more things
 * left out, so the line does not scribble.
 *
 * - Fixes from fewer than DRAW_MIN_SATELLITES satellites (an unreported
 *   count passes).
 * - A fix that would have needed more than DRAW_MAX_KMH to reach from the
 *   last one drawn. After DRAW_RESYNC_AFTER such rejections in a row the
 *   next fix is taken, so one bad anchor cannot erase the rest of the day.
 * - Drift: a fix at walking pace or less within DRIFT_RADIUS_M of the last
 *   one drawn -- the tangle a parked tracker draws around a halt. Only at a
 *   halt: if the vehicle is more than DRIFT_RADIUS_M from that last fix
 *   within DRIFT_HALT_S, it was slowing for a turn, so the fix stays.
 *
 * Only the line uses this. Distance, replay, stops and the report keep
 * `cleanRoute`, which is the rule the server's trip report shares. The
 * first and last fixes always stay. `route` oldest first; so is the result.
 */
export function drawingRoute(route: readonly Fix[]): Fix[] {
  const kept: Fix[] = [];
  let rejected = 0;
  route.forEach((fix, index) => {
    const last = kept[kept.length - 1];
    const isEnd = index === route.length - 1;
    if (last && !isEnd) {
      if (fix.satellites != null && fix.satellites < DRAW_MIN_SATELLITES) {
        return;
      }
      const metres = haversineMetres(last, fix);
      const seconds = secondsBetween(last, fix);
      if (
        rejected < DRAW_RESYNC_AFTER &&
        seconds > 0 &&
        metres / 1000 / (seconds / 3600) > DRAW_MAX_KMH
      ) {
        rejected++;
        return;
      }
      if (
        (fix.speed_kmh ?? 0) <= DRIFT_MAX_KMH &&
        metres <= DRIFT_RADIUS_M &&
        staysPut(route, index, last)
      ) {
        return;
      }
    }
    kept.push(fix);
    rejected = 0;
  });
  return kept;
}

function isRouteSpike(before: Fix, fix: Fix, after: Fix): boolean {
  const secondsOut = secondsBetween(before, fix);
  const secondsBack = secondsBetween(fix, after);
  if (secondsOut > ROUTE_SPIKE_MAX_GAP_S || secondsBack > ROUTE_SPIKE_MAX_GAP_S) {
    return false;
  }
  return (
    haversineMetres(before, fix) > routeReach(before, fix, secondsOut) &&
    haversineMetres(fix, after) > routeReach(fix, after, secondsBack) &&
    // The neighbours agree with each other -- it is this fix that is off,
    // not a stretch of missing data.
    haversineMetres(before, after) <= routeReach(before, after, secondsOut + secondsBack)
  );
}

/** The farthest a vehicle could plausibly have gone between two fixes: the
 * average of the speeds reported at either end, with headroom, plus the
 * wander a still tracker shows. */
function routeReach(a: Fix, b: Fix, seconds: number): number {
  const metresPerSecond = ((a.speed_kmh ?? 0) + (b.speed_kmh ?? 0)) / 2 / 3.6;
  return metresPerSecond * Math.max(seconds, 0) * ROUTE_SPEED_SLACK + ROUTE_JITTER_M;
}

function secondsBetween(a: Fix, b: Fix): number {
  const from = parseTime(fixTime(a));
  const to = parseTime(fixTime(b));
  return from !== null && to !== null ? (to - from) / 1000 : 0;
}

export function formatDistanceKm(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`;
}

/**
 * The three "over this window" facts device-detail's stat grid shows
 * (distance driven, fastest fix, % of fixes with a good GPS lock) -- shared
 * so a fleet map's popup can show the same numbers for the same window
 * without recomputing them its own way and risking the two disagreeing.
 */
/** Above any real road speed for this fleet, below the 240-255 junk a GT06
 * sends in its one-byte speed field. */
export const MAX_PLAUSIBLE_SPEED_KMH = 200;
/** A reading this far above both neighbours is a glitch: vehicles ramp. */
export const SPIKE_KMH = 50;

/**
 * The fastest speed worth believing, or null if none is: readings without a
 * GPS lock, over MAX_PLAUSIBLE_SPEED_KMH, or spiking more than SPIKE_KMH
 * above both neighbours (e.g. 40 -> 240 -> 40) are ignored. A missing
 * neighbour speed counts as 0; a fix at either end is judged by the one
 * neighbour it has. `fixes` in time order, either direction -- neighbours
 * are the same both ways. The same rules as the API's trip report
 * (api/reports.py plausible_top_speed), so the two never disagree.
 */
export function plausibleTopSpeed(fixes: readonly Fix[]): number | null {
  let best: number | null = null;
  fixes.forEach((fix, i) => {
    const speed = fix.speed_kmh;
    if (speed === null || !hasGpsLock(fix) || speed > MAX_PLAUSIBLE_SPEED_KMH) {
      return;
    }
    const neighbours = [fixes[i - 1], fixes[i + 1]]
      .filter((n): n is Fix => n !== undefined)
      .map((n) => n.speed_kmh ?? 0);
    if (neighbours.length && neighbours.every((n) => speed > n + SPIKE_KMH)) {
      return;
    }
    if (best === null || speed > best) {
      best = speed;
    }
  });
  return best;
}

export function trackSummary(fixes: readonly Fix[]): {
  distance: string;
  topSpeed: string;
  gpsSignal: string;
} {
  // History arrives newest *received* first; distance and neighbour-based
  // speed checks need the order the fixes were taken (see byFixTime).
  const ordered = byFixTime(fixes);
  return {
    distance: formatDistanceKm(trackDistanceKm(ordered)),
    topSpeed: formatSpeed(plausibleTopSpeed(ordered)),
    gpsSignal: fixes.length
      ? `${Math.round((fixes.filter(hasGpsLock).length / fixes.length) * 100)}%`
      : '--',
  };
}

/**
 * The fix a device took, preferring its own clock over our arrival time --
 * unless that clock is plainly wrong. A GT06 without a GPS lock can report
 * a reset date (2000-01-01) or a skewed one, and on a trail sorted by fix
 * time a single such point jumps to one end and cuts the line. A real fix
 * cannot arrive before it was taken, and no tracker buffers a month.
 */
export function fixTime(fix: Fix): string {
  // parseTime, not Date.parse: a time without a zone is UTC (the API's
  // convention), never the browser's own zone.
  const fixed = parseTime(fix.fixed_at) ?? NaN;
  const received = parseTime(fix.received_at) ?? NaN;
  if (
    Number.isNaN(fixed) ||
    fixed > received + FIX_CLOCK_SKEW_MS ||
    fixed < received - FIX_MAX_BUFFERED_MS
  ) {
    return fix.received_at;
  }
  return fix.fixed_at!;
}

/**
 * Fixes oldest first, in the order the device took them (`fixTime`), not
 * the order the API received them. A tracker out of coverage keeps fixing
 * and uploads the backlog in one burst on reconnect, interleaved with live
 * fixes; in arrival order those late fixes zig-zag the route back to where
 * the vehicle used to be. Ties fall back to arrival, then id, so the order
 * is stable.
 */
export function byFixTime(fixes: readonly Fix[]): Fix[] {
  return [...fixes].sort(
    (a, b) =>
      (parseTime(fixTime(a)) ?? 0) - (parseTime(fixTime(b)) ?? 0) ||
      Date.parse(a.received_at) - Date.parse(b.received_at) ||
      a.id - b.id,
  );
}

/** Slack for a device clock running slightly ahead of the server's. */
const FIX_CLOCK_SKEW_MS = 10 * 60_000;
/** Longer than any tracker holds a backlog of unsent fixes. */
const FIX_MAX_BUFFERED_MS = 30 * 24 * 60 * 60_000;

/** Rupees, as `₹2,499` (paise only when there are any). */
export function formatRupees(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) {
    return '--';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * A tracker that needs a look: battery very low or lower (level 2 or less), or mobile signal very weak
 * or none (level 1 or less), in a heartbeat from the last day -- older values may long since have changed.
 */
export function needsAttention(
  device: { battery_level?: number | null; power_volts?: number | null; gsm_level?: number | null; signal_at?: string | null },
  now = Date.now(),
): boolean {
  const at = device.signal_at ? Date.parse(device.signal_at) : NaN;
  if (!Number.isFinite(at) || now - at >= 24 * 3_600_000) {
    return false;
  }
  return (batteryBars(device) ?? 6) <= 2 || (device.gsm_level ?? 4) <= 1;
}

/**
 * Whether a tracker's signal and battery reading is recent enough to show as current: a heartbeat in the last hour.
 * A vehicle offline for days still has its last reading stored; showing it as live would mislead.
 */
export function signalIsFresh(device: { signal_at?: string | null }, now = Date.now()): boolean {
  const at = device.signal_at ? Date.parse(device.signal_at) : NaN;
  return Number.isFinite(at) && now - at < 3_600_000;
}

/**
 * How a vehicle battery's voltage reads: over 13.3 V the alternator is charging it (engine on);
 * 12.3-13.3 V a healthy battery at rest; 11.8-12.3 V low; under that weak. A 24 V truck battery
 * reads double, so anything over 18 V is judged at half. Keep in step with batteryVoltsState in the
 * Android app's core Status.kt.
 */
export type VoltsState = 'charging' | 'good' | 'low' | 'weak';
export function batteryVoltsState(volts: number): VoltsState {
  const v = volts > 18 ? volts / 2 : volts;
  return v >= 13.3 ? 'charging' : v >= 12.3 ? 'good' : v >= 11.8 ? 'low' : 'weak';
}
/** The battery icon's fill (of 6) for each voltage state. */
export const VOLTS_BARS: Record<VoltsState, number> = { charging: 6, good: 5, low: 3, weak: 1 };

/**
 * The battery as 0-6 steps for icons and warnings: from the vehicle battery's voltage when the
 * tracker reports it (PT06 / PT06 Lite), else the heartbeat's level. Null when neither is known.
 */
export function batteryBars(device: { battery_level?: number | null; power_volts?: number | null }): number | null {
  if (device.power_volts != null) return VOLTS_BARS[batteryVoltsState(device.power_volts)];
  return device.battery_level ?? null;
}
