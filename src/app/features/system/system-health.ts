import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { relativeTime } from '../../core/format';
import { SlowReport, SystemHealth, UsageReport } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';

/** Older than this, a figure is shown in red: something has stopped. */
const STALE_FIX_MS = 10 * 60_000;
const STALE_BACKUP_MS = 36 * 3_600_000;

/**
 * System health (admin): is everything working, on one screen -- trackers
 * reporting, the newest position, the database size, last night's backup and
 * this week's errors. Read from GET /system/health.
 */
@Component({
  selector: 'app-system-health',
  imports: [Loading, Pagination, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'system.title' | translate }}</h1>
          <p class="sub">{{ 'system.subtitle' | translate }}</p>
        </div>
        <button type="button" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>
      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (health(); as h) {
        <section class="card">
          <dl class="health">
            @for (row of rows(); track row.key) {
              <div [class.bad]="row.bad">
                <dt>{{ row.key | translate }}</dt>
                <dd>{{ row.value }}</dd>
              </div>
            }
          </dl>
        </section>
      } @else if (!error()) {
        <p><app-loading /></p>
      }

      @if (usage(); as u) {
        <section class="card usage">
          <div class="card-head"><h2>{{ 'system.usage.title' | translate }}</h2></div>
          @if (!u.accounts.length) {
            <p class="faint pad">{{ 'system.usage.none' | translate }}</p>
          } @else {
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{{ 'users.col.user' | translate }}</th>
                    <th class="num">{{ 'system.usage.requests' | translate }}</th>
                    <th class="num">{{ 'system.usage.writes' | translate }}</th>
                    <th>{{ 'system.usage.mostUsed' | translate }}</th>
                    <th>{{ 'system.usage.lastSeen' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (a of usageAccounts(); track a.user_id) {
                    <tr>
                      <td>{{ a.username }}</td>
                      <td class="num">{{ a.requests }}</td>
                      <td class="num">{{ a.writes }}</td>
                      <td class="faint">{{ topAreas(a.areas) }}</td>
                      <td>{{ ago(a.last_at) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <app-pagination
              [page]="usagePage()"
              [total]="u.accounts.length"
              [pageSize]="usagePageSize()"
              (pageChange)="goToUsagePage($event)"
              (pageSizeChange)="setUsagePageSize($event)"
            />
          }
        </section>
      }

      @if (slow(); as s) {
        @if (s.routes.length) {
          <section class="card usage">
            <div class="card-head"><h2>{{ 'system.slow.title' | translate }}</h2></div>
            <p class="faint pad">{{ 'system.slow.note' | translate }}</p>
            <ul class="slow">
              @for (r of s.routes; track r.route) {
                <li [class.bad]="r.p95_ms >= s.slow_ms">
                  <code>{{ routeName(r.route) }}</code>
                  <span class="faint">{{ slowLine(r) }}</span>
                </li>
              }
            </ul>
          </section>
        }
      }
    </div>
  `,
  styles: `
    .slow { list-style: none; margin: 0; padding: 0; }
    .slow li { display: grid; gap: 2px; padding: 10px 16px; border-top: 1px solid var(--border, rgba(0,0,0,.08)); }
    .slow code { overflow-wrap: anywhere; font-weight: 600; }
    .slow .bad code { color: var(--danger); }
    .health { display: grid; gap: 0; margin: 0; }
    .health div { display: flex; justify-content: space-between; gap: 16px; padding: 12px 16px; border-bottom: 1px solid var(--border, rgba(0,0,0,.08)); }
    .health div:last-child { border-bottom: 0; }
    .health dt { color: var(--text-muted); }
    .health dd { margin: 0; font-weight: 600; text-align: right; }
    .health .bad dd { color: var(--danger); }
    .usage { margin-top: 16px; }
    .usage .pad { padding: 12px 16px; }
  `,
})
export class SystemHealthPage {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(Language);
  protected readonly health = signal<SystemHealth | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Requests per account today: who uses the system, and how much. */
  protected readonly usage = signal<UsageReport | null>(null);
  protected readonly usagePage = signal(1);
  protected readonly usagePageSize = signal(20);
  protected readonly usageAccounts = computed(() => {
    const rows = this.usage()?.accounts ?? [];
    const pages = Math.max(1, Math.ceil(rows.length / this.usagePageSize()));
    const page = Math.min(this.usagePage(), pages);
    const start = (page - 1) * this.usagePageSize();
    return rows.slice(start, start + this.usagePageSize());
  });

  protected goToUsagePage(page: number): void {
    const total = this.usage()?.accounts.length ?? 0;
    const pages = Math.max(1, Math.ceil(total / this.usagePageSize()));
    this.usagePage.set(Math.min(Math.max(1, page), pages));
  }

  protected setUsagePageSize(size: number): void {
    this.usagePageSize.set(size);
    this.usagePage.set(1);
  }
  /** The slowest routes since the API last restarted. */
  protected readonly slow = signal<SlowReport | null>(null);
  protected readonly ago = (iso: string | null) => (iso ? relativeTime(iso) : '--');

  /** "GET /devices/{device_id}/latest": the route without the API prefix. */
  protected routeName(route: string): string {
    return route.replace(' /api/v1', ' ');
  }

  protected slowLine(r: SlowReport['routes'][number]): string {
    const t = (key: string, n: number | string) => this.i18n.t(key, { n });
    return [
      t('system.slow.requests', r.count),
      t('system.slow.avg', Math.round(r.avg_ms)),
      t('system.slow.p95', Math.round(r.p95_ms)),
      t('system.slow.max', Math.round(r.max_ms)),
      ...(r.slow ? [t('system.slow.slowCount', r.slow)] : []),
      ...(r.errors ? [t('system.slow.errors', r.errors)] : []),
    ].join(' · ');
  }

  protected topAreas(areas: Record<string, number>): string {
    return Object.entries(areas)
      .slice(0, 3)
      .map(([area, n]) => `${area} ${n}`)
      .join(' · ');
  }

  /** The TCP gateway's own report: running or not, trackers held, packets a minute, how long it has been up. */
  private gatewayRows(h: SystemHealth) {
    const g = h.gateway;
    if (!g) {
      return [{ key: 'system.gateway', value: '--', bad: false }];
    }
    if (!g.running) {
      // Silent for over a minute: when it last reported says how long it has been down.
      return [{ key: 'system.gateway', value: `${this.i18n.t('system.gatewayDown')} · ${relativeTime(g.updated_at)}`, bad: true }];
    }
    return [
      { key: 'system.gateway', value: this.i18n.t('system.gatewayRunning'), bad: false },
      { key: 'system.gatewayConnected', value: `${g.connected} · ${g.packets_per_min}`, bad: false },
      { key: 'system.gatewayUptime', value: duration(Math.max(0, Math.round((Date.now() - Date.parse(g.started_at)) / 1000))), bad: false },
    ];
  }

  protected readonly rows = computed(() => {
    const h = this.health();
    if (!h) return [];
    const now = Date.now();
    const age = (iso: string | null) => (iso ? now - Date.parse(iso) : Infinity);
    return [
      ...this.gatewayRows(h),
      { key: 'system.trackersReporting', value: `${h.trackers_reporting} / ${h.trackers_known}`, bad: h.trackers_known > 0 && h.trackers_reporting === 0 },
      { key: 'system.lastFix', value: h.last_fix_at ? relativeTime(h.last_fix_at) : '--', bad: age(h.last_fix_at) > STALE_FIX_MS },
      { key: 'system.fixesLastHour', value: String(h.fixes_last_hour), bad: false },
      { key: 'system.totalFixes', value: h.total_fixes.toLocaleString('en-IN'), bad: false },
      { key: 'system.dbSize', value: bytes(h.db_bytes), bad: false },
      {
        key: 'system.backup',
        value: h.backup_at
          ? `${relativeTime(h.backup_at)} · ${bytes(h.backup_bytes)} · ${h.backup_count}`
          : h.maintenance_at
            ? `${h.maintenance_backup_ok === true
                ? this.i18n.t('system.backupOk')
                : h.maintenance_backup_ok === false
                  ? this.i18n.t('system.backupFailed')
                  : ''}${h.maintenance_backup_ok == null ? '' : ' · '}${relativeTime(h.maintenance_at)}`
            : '--',
        bad: h.maintenance_backup_ok === false || age(h.backup_at ?? h.maintenance_at ?? null) > STALE_BACKUP_MS,
      },
      {
        key: 'system.drive',
        value:
          h.drive_status === 'ok' ? `${this.i18n.t('system.driveOk')} · ${relativeTime(h.maintenance_at!)}`
          : h.drive_status === 'failed' ? `${this.i18n.t('system.driveFailed')}${h.drive_note ? ' · ' + h.drive_note : ''}`
          : h.drive_status === 'off' ? this.i18n.t('system.driveOff')
          : '--',
        bad: h.drive_status === 'failed' || h.maintenance_backup_ok === false,
      },
      { key: 'system.errors', value: h.errors_this_week == null ? '--' : String(h.errors_this_week), bad: (h.errors_this_week ?? 0) > 0 },
      { key: 'system.uptime', value: duration(h.uptime_seconds), bad: false },
    ];
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.error.set(null);
    this.api.systemHealth().subscribe({
      next: (h) => this.health.set(h),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
    this.usagePage.set(1);
    this.api.systemUsage().subscribe({
      next: (u) => this.usage.set(u),
      error: () => this.usage.set(null),
    });
    // Slowest routes: nice to have, so a failure here must not spoil the rest of the page.
    this.api.systemSlow().subscribe({
      next: (s) => this.slow.set({ ...s, routes: s.routes.slice(0, 10) }),
      error: () => this.slow.set(null),
    });
  }
}

function bytes(n: number | null): string {
  if (n == null) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`;
}

function duration(seconds: number | null): string {
  if (seconds == null) return '--';
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3_600);
  const m = Math.floor((seconds % 3_600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
