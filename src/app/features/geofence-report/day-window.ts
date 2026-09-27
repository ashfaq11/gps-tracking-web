import { DISPLAY_TIMEZONE } from '../../core/format';

/**
 * Calendar days in the app's display time zone (India time), not the
 * viewer's device zone: every time on screen is shown in that zone
 * (core/format.ts), so "27 Sept" must mean the same 24 hours the listed
 * times fall in, wherever the viewer happens to be.
 */

/** Offset of `timeZone` from UTC at `utcMs`, in ms (India: +5h30). */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Midnight starting day y-m-d in `timeZone`, as an instant. */
function zonedMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const guess = Date.UTC(year, month, day);
  return new Date(guess - zoneOffsetMs(guess, timeZone));
}

/** YYYY-MM-DD of an instant in the display zone -- what <input type=date> holds. */
export function toDateInput(date: Date, timeZone = DISPLAY_TIMEZONE): string {
  const shifted = new Date(date.getTime() + zoneOffsetMs(date.getTime(), timeZone));
  return shifted.toISOString().slice(0, 10);
}

/** That day's midnight to the next, in the display zone, or null if the
 * text is not a real date. `until` is exclusive. */
export function dayWindow(
  value: string,
  timeZone = DISPLAY_TIMEZONE,
): { since: Date; until: Date } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const check = new Date(Date.UTC(year, month, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day) {
    return null; // 2026-02-31 and the like
  }
  return {
    since: zonedMidnight(year, month, day, timeZone),
    until: zonedMidnight(year, month, day + 1, timeZone),
  };
}

/** The YYYY-MM-DD `days` away from `value` (negative for earlier). */
export function shiftDate(value: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || !dayWindow(value)) {
    return value;
  }
  const next = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  return next.toISOString().slice(0, 10);
}
