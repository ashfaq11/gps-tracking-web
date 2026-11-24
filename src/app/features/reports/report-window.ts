import { DISPLAY_TIMEZONE } from '../../core/format';
import { dayWindow, shiftDate, toDateInput } from '../geofence-report/day-window';

export type ReportPeriod = 'today' | 'yesterday' | '7d' | '30d';

export const REPORT_PERIODS: readonly ReportPeriod[] = ['today', 'yesterday', '7d', '30d'];

/**
 * The window a report period covers, in calendar days of the app's display
 * time zone (India time) -- the zone every time on screen is shown in, so
 * "today" starts at IST midnight wherever the viewer's device is set. It
 * used to follow the device's own zone, which on a phone or PC not set to
 * IST started "today" hours off (5:30 am IST on a UTC machine). 7 and 30
 * days are calendar days including today, so "7 days" on a Sunday is
 * Monday to now; both stay inside the API's 31-day cap.
 */
export function reportWindow(
  period: ReportPeriod,
  now: Date,
  timeZone = DISPLAY_TIMEZONE,
): { since: Date; until: Date } {
  const today = toDateInput(now, timeZone);
  // `today` came from toDateInput, so every shifted date is a real one.
  const midnight = (daysBack: number) => dayWindow(shiftDate(today, -daysBack), timeZone)!.since;
  switch (period) {
    case 'today':
      return { since: midnight(0), until: now };
    case 'yesterday':
      return { since: midnight(1), until: midnight(0) };
    case '7d':
      return { since: midnight(6), until: now };
    case '30d':
      return { since: midnight(29), until: now };
  }
}

/** How far back a single day can be picked in a report or the history
 * screen. Three months covers "what happened last quarter"; older data is
 * still stored, it is just not what these screens are for. */
export const MAX_DAYS_BACK = 90;

/** Today and the oldest pickable day, as date-input values in the display
 * zone -- the `max` and `min` of every report's date picker. */
export function pickableDays(now: Date, timeZone = DISPLAY_TIMEZONE): { today: string; earliest: string } {
  const today = toDateInput(now, timeZone);
  return { today, earliest: shiftDate(today, -MAX_DAYS_BACK) };
}

/** One picked day's window: its midnight to the next, or to now for a day
 * still in progress. Null unless `day` is a real date inside the pickable
 * range. */
export function pickedDayWindow(
  day: string,
  now: Date,
  timeZone = DISPLAY_TIMEZONE,
): { since: Date; until: Date } | null {
  const { today, earliest } = pickableDays(now, timeZone);
  const window = dayWindow(day, timeZone);
  if (!window || day < earliest || day > today) {
    return null;
  }
  return { since: window.since, until: window.until > now ? now : window.until };
}

/** A picked range of days, `from` midnight to the end of `to` (or to now if
 * `to` is today). Null unless both are real days in range, `to` is not before
 * `from`, and the range is at most `maxDays` days. */
export function pickedRangeWindow(
  from: string,
  to: string,
  now: Date,
  maxDays: number,
  timeZone = DISPLAY_TIMEZONE,
): { since: Date; until: Date } | null {
  const first = pickedDayWindow(from, now, timeZone);
  const last = pickedDayWindow(to, now, timeZone);
  if (!first || !last || to < from) {
    return null;
  }
  const days = Math.round((last.until.getTime() - first.since.getTime()) / 86_400_000);
  return days <= maxDays ? { since: first.since, until: last.until } : null;
}

/**
 * The end of a picked range pulled in to what a report can serve: not before `from`, not after `today`, and
 * no more than `maxDays` days from `from` (the range counts both ends). All `YYYY-MM-DD` texts in the display
 * zone, which compare correctly as plain text.
 */
export function clampedRangeEnd(from: string, to: string, today: string, maxDays: number): string {
  if (to < from) {
    return from;
  }
  const longest = shiftDate(from, maxDays - 1);
  return [to, longest, today].reduce((least, day) => (day < least ? day : least));
}
