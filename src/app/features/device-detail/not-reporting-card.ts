import { Component, computed, input } from '@angular/core';

import { batteryBars, istDayStart, positionMayBeOld, statusOf } from '../../core/format';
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
  if (fix && positionMayBeOld(fix)) reasons.push('notreporting.noLock');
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
  styles: [
    '.why { border-left: 4px solid var(--idle); padding: 0; overflow: hidden; }',
    'details { width: 100%; }',
    'summary { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 10px 14px; cursor: pointer; list-style: none; user-select: none; }',
    'summary::-webkit-details-marker { display: none; }',
    'summary:focus-visible { outline: 2px solid var(--accent, #0f766e); outline-offset: -3px; border-radius: 8px; }',
    '.warning-icon { display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 24px; border-radius: 50%; color: #92400e; background: #fef3c7; font-size: 14px; font-weight: 800; }',
    '.title { flex: 1; min-width: 0; font-weight: 650; }',
    '.chevron { color: var(--muted, #64748b); font-size: 18px; transition: transform 160ms ease; }',
    'details[open] .chevron { transform: rotate(180deg); }',
    'ul { margin: 0; padding: 0 16px 12px 48px; }',
    'li { margin: 5px 0; line-height: 1.45; }',
    '@media (prefers-reduced-motion: reduce) { .chevron { transition: none; } }'
  ],
  template: `
    @if (reasons().length > 0) {
      <section class="card why" data-testid="not-reporting">
        <details>
          <summary>
            <span class="warning-icon" aria-hidden="true">!</span>
            <span class="title">{{ 'notreporting.title' | translate }}</span>
            <span class="chevron" aria-hidden="true">⌄</span>
          </summary>
          <ul>
            @for (key of reasons(); track key) {
              <li>{{ key | translate }}</li>
            }
          </ul>
        </details>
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
