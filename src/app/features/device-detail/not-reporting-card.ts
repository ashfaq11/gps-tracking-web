import { Component, computed, input } from '@angular/core';

import { batteryBars, hasGpsLock, istDayStart, statusOf } from '../../core/format';
import { Device, Fix } from '../../core/models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

const DAY_MS = 86_400_000;

/** Whole days from today (IST) to an API date; negative once past, null if unset (the Renewals page's rule). */
function daysUntil(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return Math.floor((istDayStart(new Date(at)).getTime() - istDayStart(now).getTime()) / DAY_MS);
}

/**
 * The i18n keys of the likely reasons a vehicle is not reporting, worked out from what the app already
 * knows (the same list as the Android app's card). Empty while it is reporting (live or idle).
 */
export function notReportingReasons(device: Device, fix: Fix | null | undefined, now = Date.now()): string[] {
  const status = statusOf(device.last_seen, now);
  if (status === 'live' || status === 'idle') return [];
  const reasons: string[] = [];
  if (device.last_seen == null) reasons.push('notreporting.never');
  if ((daysUntil(device.sim_expiry_date, new Date(now)) ?? 1) < 0) reasons.push('notreporting.sim');
  if (device.subscription_status === 'expired') reasons.push('notreporting.subscription');
  if (fix && !hasGpsLock(fix)) reasons.push('notreporting.noLock');
  if ((batteryBars(device) ?? 6) <= 2) reasons.push('notreporting.battery');
  if ((device.gsm_level ?? 4) <= 1) reasons.push('notreporting.signal');
  if (device.last_seen != null) {
    if (status === 'stale') reasons.push('notreporting.parked');
    reasons.push('notreporting.power');
  }
  return reasons;
}

/** "Why isn't it reporting?": shown on the vehicle page only while the vehicle is not reporting. */
@Component({
  selector: 'app-not-reporting',
  imports: [TranslatePipe],
  styles: `
    .why {
      border-left: 4px solid var(--idle);
    }
    ul {
      margin: 6px 0 0;
      padding-left: 18px;
    }
    li {
      margin: 4px 0;
    }
  `,
  template: `
    @if (reasons().length > 0) {
      <section class="card why" data-testid="not-reporting">
        <h2>{{ 'notreporting.title' | translate }}</h2>
        <ul>
          @for (key of reasons(); track key) {
            <li>{{ key | translate }}</li>
          }
        </ul>
      </section>
    }
  `,
})
export class NotReportingCard {
  readonly device = input<Device | null>(null);
  readonly fix = input<Fix | null | undefined>(null);
  protected readonly reasons = computed(() => {
    const device = this.device();
    return device ? notReportingReasons(device, this.fix()) : [];
  });
}
