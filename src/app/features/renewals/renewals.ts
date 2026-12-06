import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { istDayStart } from '../../core/format';
import { Device } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';
import { DeviceSubscriptionPanel } from '../device-detail/device-subscription';
import { Pagination } from '../../shared/ui/pagination';
import { Language } from '../../core/language.service';

const DAY_MS = 86_400_000;
const WINDOWS = [7, 30, 60] as const;

/** One vehicle with the days left on its subscription and on its SIM (negative once past, null if unset). */
interface Renewal {
  device: Device;
  subDays: number | null;
  simDays: number | null;
  soonest: number;
}

/** Whole days from today (IST) to an API date; negative once past, null if unset. */
function daysUntil(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return Math.floor((istDayStart(new Date(at)).getTime() - istDayStart(now).getTime()) / DAY_MS);
}

function dayLabel(iso: string | null | undefined): string {
  return iso
    ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(iso))
    : '--';
}

/**
 * Renewals (admin): every vehicle whose subscription or SIM ends within the chosen window, or already has,
 * soonest first -- who to call. Clicking one opens the same subscription editor the Devices page uses.
 */
@Component({
  selector: 'app-renewals',
  imports: [Segmented, Skeleton, Pagination, TranslatePipe, DeviceSubscriptionPanel],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'nav.renewals' | translate }}</h1>
          <p class="sub">{{ 'renew.hint' | translate }}</p>
        </div>
        <button type="button" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      <div class="controls">
        <app-segmented [options]="windowOptions()" [value]="'' + window()" (picked)="setWindow(+$event)" />
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      <section class="card">
        @if (devices() === null) {
          <app-skeleton [rows]="5" [label]="'devices.loading' | translate" />
        } @else {
          <p class="summary">{{ 'renew.summary' | translate: { count: rows().length, days: window(), expired: expired() } }}</p>
          @if (!rows().length) {
            <p class="empty">{{ 'renew.empty' | translate: { days: window() } }}</p>
          } @else {
            <ul class="rows">
              @for (r of pageRows(); track r.device.device_id) {
                <li>
                  <button type="button" class="row" (click)="target.set(r.device.device_id)">
                    <span class="who">
                      <strong>{{ r.device.name || r.device.device_id }}</strong>
                      @if (r.device.owner_username) {
                        <span class="faint">{{ 'renew.owner' | translate: { name: r.device.owner_username } }}</span>
                      }
                    </span>
                    <span class="dates">
                      @if (r.subDays !== null && r.subDays <= window()) {
                        <span [class]="tone(r.subDays)">{{ subText(r) }}</span>
                      }
                      @if (r.simDays !== null && r.simDays <= window()) {
                        <span [class]="tone(r.simDays)">{{ simText(r) }}</span>
                      }
                    </span>
                  </button>
                </li>
              }
            </ul>
            <app-pagination
              [page]="page()"
              [total]="rows().length"
              [pageSize]="pageSize()"
              (pageChange)="goToPage($event)"
              (pageSizeChange)="setPageSize($event)"
            />
          }
        }
      </section>
    </div>

    @if (target(); as deviceId) {
      <app-device-subscription
        [deviceId]="deviceId"
        [showCard]="false"
        [autoEdit]="true"
        (closed)="closed()"
      />
    }
  `,
  styles: `
    .controls { margin-bottom: 12px; }
    .summary { margin: 0; padding: 12px 16px; font-weight: 600; border-bottom: 1px solid var(--border); }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li + li { border-top: 1px solid var(--border); }
    .row {
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 16px; width: 100%;
      padding: 12px 16px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer;
    }
    .row:hover { background: var(--surface-2, rgba(127, 127, 127, 0.08)); }
    .who { display: flex; flex-direction: column; min-width: 0; }
    .who strong { overflow-wrap: anywhere; }
    .dates { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 0.875rem; }
    .late { color: var(--danger); font-weight: 600; }
    .soon { color: var(--idle); font-weight: 600; }
    .ok { color: var(--text-muted); }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
  `,
})
export class Renewals {
  private readonly api = inject(ApiService);
  private readonly lang = inject(Language);

  protected readonly windows = WINDOWS;
  protected readonly window = signal<number>(30);
  protected readonly windowOptions = computed<SegmentedOption[]>(() =>
    this.windows.map((days) => ({ value: String(days), label: this.lang.t('renew.window', { days }) })),
  );
  protected readonly devices = signal<Device[] | null>(null);
  protected readonly error = signal<string | null>(null);
  /** The vehicle whose subscription editor is open. */
  protected readonly target = signal<string | null>(null);

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);

  protected readonly rows = computed<Renewal[]>(() => {
    const window = this.window();
    return (this.devices() ?? [])
      .map((device) => {
        const subDays = daysUntil(device.subscription_end_date);
        const simDays = daysUntil(device.sim_expiry_date);
        const known = [subDays, simDays].filter((d): d is number => d !== null);
        return { device, subDays, simDays, soonest: known.length ? Math.min(...known) : Infinity };
      })
      .filter((r) => r.soonest <= window)
      .sort((a, b) => a.soonest - b.soonest);
  });

  protected readonly expired = computed(() => this.rows().filter((r) => r.soonest < 0).length);
  protected readonly pageRows = computed(() => {
    const pages = Math.max(1, Math.ceil(this.rows().length / this.pageSize()));
    const page = Math.min(this.page(), pages);
    const start = (page - 1) * this.pageSize();
    return this.rows().slice(start, start + this.pageSize());
  });

  protected setWindow(days: number): void {
    this.window.set(days);
    this.page.set(1);
  }
  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.rows().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }
  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  constructor() {
    this.load();
  }

  protected load(): void {
    this.page.set(1);
    this.error.set(null);
    this.api.devices().subscribe({
      next: (rows) => this.devices.set(rows),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }

  /** The editor closed: its change (a renewal) shows up in the list. */
  protected closed(): void {
    this.target.set(null);
    this.load();
  }

  protected tone(days: number): string {
    return days <= 7 ? 'late' : days <= 30 ? 'soon' : 'ok';
  }

  protected subText(r: Renewal): string {
    const days = r.subDays ?? 0;
    const date = dayLabel(r.device.subscription_end_date);
    return days < 0
      ? this.lang.t('renew.sub.expired', { days: -days, date })
      : days === 0
        ? this.lang.t('renew.sub.today', { date })
        : this.lang.t('renew.sub.ends', { days, date });
  }

  protected simText(r: Renewal): string {
    const days = r.simDays ?? 0;
    const date = dayLabel(r.device.sim_expiry_date);
    return days < 0
      ? this.lang.t('renew.sim.expired', { days: -days, date })
      : days === 0
        ? this.lang.t('renew.sim.today', { date })
        : this.lang.t('renew.sim.ends', { days, date });
  }
}
