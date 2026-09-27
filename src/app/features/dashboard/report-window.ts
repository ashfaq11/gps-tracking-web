export type ReportPeriod = 'today' | 'yesterday' | '7d' | '30d';

export const REPORT_PERIODS: readonly ReportPeriod[] = ['today', 'yesterday', '7d', '30d'];

/**
 * The window a report period covers, in the viewer's own time zone -- a
 * fleet's "today" starts at its local midnight, not UTC's. 7 and 30 days
 * are calendar days including today, so "7 days" on a Sunday is Monday to
 * now; both stay inside the API's 31-day cap.
 */
export function reportWindow(period: ReportPeriod, now: Date): { since: Date; until: Date } {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysBack = (days: number) =>
    new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate() - days);
  switch (period) {
    case 'today':
      return { since: midnight, until: now };
    case 'yesterday':
      return { since: daysBack(1), until: midnight };
    case '7d':
      return { since: daysBack(6), until: now };
    case '30d':
      return { since: daysBack(29), until: now };
  }
}
