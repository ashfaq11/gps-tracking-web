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
