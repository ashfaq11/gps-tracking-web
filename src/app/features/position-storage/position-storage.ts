import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { DailyPositionReport, Device, User } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';

/**
 * Admin storage audit: positions actually inserted into device_locations,
 * grouped by the IST calendar day received_at was written.
 */
@Component({
  selector: 'app-position-storage',
  imports: [FormsModule, Loading, Pagination],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">Daily Position Storage</h1>
          <p class="sub">Fleet-wide positions saved per day, with a tracker-by-tracker breakdown. Dates use India Standard Time.</p>
        </div>
        <button type="button" (click)="refresh()" [disabled]="loading()">Refresh</button>
      </div>

      <section class="filters card">
        <label>
          <span>From date</span>
          <input type="date" [ngModel]="since()" (ngModelChange)="since.set($event)" [disabled]="loading()" />
        </label>
        <label>
          <span>To date</span>
          <input type="date" [ngModel]="until()" (ngModelChange)="until.set($event)" [disabled]="loading()" />
        </label>
        <button type="button" class="primary" (click)="load()" [disabled]="loading() || !validRange()">Apply</button>
        <button type="button" (click)="exportCsv()" [disabled]="!report() || !filteredRows().length">Export CSV</button>
        <span class="hint">Maximum range: 92 days</span>
      </section>

      @if (!validRange()) {
        <p class="alert" role="alert">Choose a valid date range of up to 92 days.</p>
      }
      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (loading() && !report()) {
        <app-loading />
      } @else if (report(); as data) {
        <section class="metrics">
          <article class="metric card">
            <span class="metric-label">Positions stored</span>
            <strong>{{ number(data.total_positions) }}</strong>
            <span class="metric-foot">{{ data.since }} to {{ data.until }}</span>
          </article>
          <article class="metric card">
            <span class="metric-label">Trackers reporting</span>
            <strong>{{ number(data.trackers.length) }}</strong>
            <span class="metric-foot">With at least one stored position</span>
          </article>
          <article class="metric card">
            <span class="metric-label">Days with data</span>
            <strong>{{ number(daysWithData(data.days)) }}</strong>
            <span class="metric-foot">Of {{ daySpan() }} selected days</span>
          </article>
          <article class="metric card">
            <span class="metric-label">Daily average</span>
            <strong>{{ number(average(data.total_positions, daySpan())) }}</strong>
            <span class="metric-foot">Positions per selected calendar day</span>
          </article>
        </section>

        <section class="card section">
          <div class="section-head">
            <div>
              <h2>Daily fleet volume</h2>
              <p class="sub">Total positions stored across all trackers each day</p>
            </div>
            <strong>{{ number(data.total_positions) }} total</strong>
          </div>
          @if (!data.total_positions) {
            <p class="empty">No stored positions in this date range.</p>
          } @else {
            <div class="chart" role="img" aria-label="Daily positions stored chart">
              @for (day of data.days; track day.day) {
                <div class="bar-column" [title]="day.day + ': ' + number(day.positions) + ' positions'">
                  <span class="bar-value">{{ compact(day.positions) }}</span>
                  <div class="bar-track">
                    <div class="bar" [style.height.%]="barHeight(day.positions)"></div>
                  </div>
                  <span class="bar-date">{{ shortDate(day.day) }}</span>
                </div>
              }
            </div>
          }
        </section>

        <section class="card section">
          <div class="section-head">
            <div>
              <h2>Daily positions by tracker</h2>
              <p class="sub">Non-zero tracker/day records; archived and expired trackers are included</p>
            </div>
            <div class="table-filters" role="search" aria-label="Filter daily positions by tracker">
              <label class="filter-control search-control">
                <span class="sr-only">Search trackers</span>
                <input class="search" type="search" placeholder="Search tracker, name or username" autocomplete="off"
                  [ngModel]="query()" (ngModelChange)="setTrackerSearch($event)" />
              </label>
              <label class="filter-control">
                <span class="sr-only">Filter by tracker</span>
                <select class="search" aria-label="Tracker" [ngModel]="trackerFilter()"
                  (ngModelChange)="setTrackerFilter($event)">
                  <option value="">All trackers</option>
                  @for (tracker of trackerOptions(); track tracker.device_id) {
                    <option [value]="tracker.device_id">{{ tracker.name }} · {{ tracker.device_id }}</option>
                  }
                </select>
              </label>
              <label class="filter-control">
                <span class="sr-only">Filter by assigned user</span>
                <select class="search" aria-label="Assigned to" [ngModel]="assignedToFilter()"
                  (ngModelChange)="setAssignedTo($event)">
                  <option value="">All assigned users</option>
                  <option value="__unassigned__">Unassigned</option>
                  @for (account of accounts(); track account.id) {
                    <option [value]="account.username">{{ account.full_name || account.username }} ({{ account.username }})</option>
                  }
                </select>
              </label>
              @if (hasActiveTrackerFilters()) {
                <button type="button" class="clear-filters" (click)="clearTrackerFilters()">Clear filters</button>
              }
            </div>
          </div>
          <div class="table-wrap">
            @if (!filteredRows().length) {
              <p class="empty">No matching tracker positions.</p>
            } @else {
              <table>
                <thead>
                  <tr><th>Storage date (IST)</th><th>Tracker name</th><th>Tracker ID</th><th>Username</th><th>Assigned to</th><th class="num">Positions stored</th></tr>
                </thead>
                <tbody>
                  @for (row of pageRows(); track row.day + '-' + row.device_id) {
                    <tr>
                      <td>{{ row.day }}</td>
                      <td>{{ trackerName(row.device_id) }}</td>
                      <td class="mono">{{ row.device_id }}</td>
                      <td>{{ usernameFor(row.device_id) }}</td>
                      <td>{{ assignedToName(row.device_id) }}</td>
                      <td class="num count">{{ number(row.positions) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
          <app-pagination
            [page]="page()"
            [total]="filteredRows().length"
            [pageSize]="pageSize()"
            (pageChange)="goToPage($event)"
            (pageSizeChange)="setPageSize($event)"
          />
          <p class="table-foot">Showing {{ number(filteredRows().length) }} of {{ number(data.rows.length) }} tracker-day records.</p>
        </section>

        <section class="card section">
          <div class="section-head">
            <div>
              <h2>Tracker totals</h2>
              <p class="sub">Ranked by positions stored in the selected date range</p>
            </div>
          </div>
          <div class="tracker-totals">
            @for (tracker of pageTrackerTotals(); track tracker.device_id) {
              <div class="tracker-total">
                <span><strong>{{ trackerName(tracker.device_id) }}</strong><br /><span class="mono">{{ tracker.device_id }}</span><small>{{ usernameFor(tracker.device_id) }} · {{ assignedToName(tracker.device_id) }}</small></span>
                <strong>{{ number(tracker.positions) }}</strong>
                <div class="total-track"><span [style.width.%]="trackerBarWidth(tracker.positions)"></span></div>
              </div>
            }
          </div>
          <app-pagination
            [page]="trackerPage()"
            [total]="filteredTrackerTotals().length"
            [pageSize]="trackerPageSize()"
            (pageChange)="goToTrackerPage($event)"
            (pageSizeChange)="setTrackerPageSize($event)"
          />
        </section>
      } @else if (!loading() && !error()) {
        <p class="empty card">Choose a date range and apply it to load position storage data.</p>
      }
    </div>
  `,
  styles: `
    .filters { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; padding: 14px 16px; margin-bottom: 14px; }
    .filters label { display: grid; gap: 5px; color: var(--text-muted); font-size: .78rem; font-weight: 600; }
    .filters input { min-width: 150px; }
    .filters .hint { color: var(--text-muted); font-size: .78rem; padding-bottom: 9px; }
    .primary { background: var(--primary); color: white; border-color: var(--primary); }
    .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
    .metric { display: grid; gap: 7px; padding: 16px; min-width: 0; }
    .metric-label, .metric-foot { color: var(--text-muted); font-size: .78rem; }
    .metric strong { font-size: clamp(1.35rem, 3vw, 2rem); line-height: 1.15; font-variant-numeric: tabular-nums; }
    .metric-foot { overflow-wrap: anywhere; }
    .section { margin-top: 14px; overflow: hidden; }
    .section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 16px; border-bottom: 1px solid var(--border); }
    .section-head h2 { margin: 0; font-size: 1rem; font-weight: 700; }
    .section-head .sub { margin: 4px 0 0; font-size: .8rem; }
    .section-head > strong { font-variant-numeric: tabular-nums; }
    .chart { display: flex; align-items: end; gap: 8px; min-height: 190px; overflow-x: auto; padding: 18px 16px 12px; }
    .bar-column { display: flex; flex: 1 0 34px; flex-direction: column; align-items: center; justify-content: end; gap: 6px; min-width: 34px; height: 160px; }
    .bar-value { color: var(--text-muted); font-size: .67rem; font-variant-numeric: tabular-nums; }
    .bar-track { display: flex; align-items: end; width: 100%; height: 112px; background: var(--surface-muted, var(--border)); border-radius: 6px 6px 2px 2px; overflow: hidden; }
    .bar { width: 100%; min-height: 2px; background: var(--primary); border-radius: 6px 6px 2px 2px; }
    .bar-date { color: var(--text-muted); font-size: .68rem; white-space: nowrap; }
    .table-filters { display: flex; flex: 1 1 100%; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
    .filter-control { display: block; min-width: 170px; }
    .search-control { flex: 1 1 250px; max-width: 320px; }
    .search { width: 100%; min-width: 0; }
    .clear-filters { white-space: nowrap; color: var(--text-muted); }
    .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
    .tracker-total small { display: block; margin-top: 3px; color: var(--text-muted); font-size: .74rem; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; min-width: 440px; }
    th, td { padding: 11px 16px; border-bottom: 1px solid var(--border); text-align: left; font-size: .84rem; }
    th { color: var(--text-muted); font-size: .75rem; font-weight: 650; background: var(--surface-muted, transparent); }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .count { font-weight: 700; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
    .table-foot { margin: 0; padding: 10px 16px; color: var(--text-muted); font-size: .76rem; }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
    .tracker-totals { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; padding: 16px; }
    .tracker-total { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; align-items: center; min-width: 0; }
    .tracker-total strong { font-variant-numeric: tabular-nums; }
    .total-track { grid-column: 1 / -1; height: 6px; background: var(--surface-muted, var(--border)); border-radius: 99px; overflow: hidden; }
    .total-track span { display: block; height: 100%; background: var(--primary); border-radius: inherit; }
    @media (max-width: 760px) { .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } .tracker-totals { grid-template-columns: 1fr; } }
    @media (max-width: 420px) { .filters label { flex: 1 1 130px; } .filters input { min-width: 0; width: 100%; } .section-head { align-items: stretch; } .search { max-width: none; } }
  `,
})
export class PositionStorage {
  private readonly api = inject(ApiService);
  protected readonly since = signal(daysAgoInIst(29));
  protected readonly until = signal(todayInIst());
  protected readonly query = signal('');
  protected readonly trackerFilter = signal('');
  protected readonly assignedToFilter = signal('');
  protected readonly devices = signal<Device[]>([]);
  protected readonly accounts = signal<User[]>([]);
  protected readonly report = signal<DailyPositionReport | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly validRange = computed(() => {
    const start = Date.parse(this.since() + 'T00:00:00Z');
    const end = Date.parse(this.until() + 'T00:00:00Z');
    return Number.isFinite(start) && Number.isFinite(end) && start <= end && (end - start) / 86_400_000 < 92;
  });

  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly trackerPage = signal(1);
  protected readonly trackerPageSize = signal(20);

  protected readonly trackerOptions = computed(() => {
    const ids = [...new Set((this.report()?.rows ?? []).map((row) => row.device_id))];
    return ids.map((device_id) => ({ device_id, name: this.deviceFor(device_id)?.name?.trim() || device_id }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.device_id.localeCompare(b.device_id));
  });

  protected readonly hasActiveTrackerFilters = computed(() =>
    !!this.query().trim() || !!this.trackerFilter() || !!this.assignedToFilter());

  protected setTrackerSearch(value: string): void {
    this.query.set(value); this.resetTrackerPages();
  }
  protected setTrackerFilter(value: string): void {
    this.trackerFilter.set(value); this.resetTrackerPages();
  }
  protected setAssignedTo(value: string): void {
    this.assignedToFilter.set(value); this.resetTrackerPages();
  }
  protected clearTrackerFilters(): void {
    this.query.set('');
    this.trackerFilter.set('');
    this.assignedToFilter.set('');
    this.resetTrackerPages();
  }
  private resetTrackerPages(): void {
    this.page.set(1);
    this.trackerPage.set(1);
  }

  protected readonly filteredRows = computed(() => {
    const search = this.query().trim().toLowerCase();
    const tracker = this.trackerFilter();
    const assigned = this.assignedToFilter();
    return (this.report()?.rows ?? []).filter((row) => {
      const device = this.deviceFor(row.device_id);
      const username = device?.owner_username ?? '';
      const name = device?.name ?? '';
      const matchesSearch = !search || [row.device_id, name, username]
        .some((value) => value.toLowerCase().includes(search));
      return matchesSearch
        && (!tracker || row.device_id === tracker)
        && (!assigned || (assigned === '__unassigned__' ? !username : username === assigned));
    });
  });

  protected readonly filteredTrackerTotals = computed(() => {
    const totals = new Map<string, number>();
    for (const row of this.filteredRows()) totals.set(row.device_id, (totals.get(row.device_id) ?? 0) + row.positions);
    return [...totals.entries()].map(([device_id, positions]) => ({ device_id, positions }))
      .sort((a, b) => b.positions - a.positions || a.device_id.localeCompare(b.device_id));
  });
  protected readonly pageRows = computed(() => {
    const pages = Math.max(1, Math.ceil(this.filteredRows().length / this.pageSize()));
    const page = Math.min(this.page(), pages);
    const start = (page - 1) * this.pageSize();
    return this.filteredRows().slice(start, start + this.pageSize());
  });
  protected readonly pageTrackerTotals = computed(() => {
    const pages = Math.max(1, Math.ceil(this.filteredTrackerTotals().length / this.trackerPageSize()));
    const page = Math.min(this.trackerPage(), pages);
    const start = (page - 1) * this.trackerPageSize();
    return this.filteredTrackerTotals().slice(start, start + this.trackerPageSize());
  });

  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.filteredRows().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }
  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }
  protected goToTrackerPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.filteredTrackerTotals().length / this.trackerPageSize()));
    this.trackerPage.set(Math.min(Math.max(1, page), pages));
  }
  protected setTrackerPageSize(size: number): void {
    this.trackerPageSize.set(size);
    this.trackerPage.set(1);
  }

  constructor() { this.load(); this.loadMetadata(); }

  private deviceFor(deviceId: string): Device | undefined {
    return this.devices().find((device) => device.device_id === deviceId);
  }

  protected trackerName(deviceId: string): string {
    return this.deviceFor(deviceId)?.name?.trim() || '—';
  }

  protected usernameFor(deviceId: string): string {
    return this.deviceFor(deviceId)?.owner_username || 'Unassigned';
  }

  protected assignedToName(deviceId: string): string {
    const username = this.deviceFor(deviceId)?.owner_username;
    if (!username) return 'Unassigned';
    const account = this.accounts().find((item) => item.username === username);
    return account?.full_name || username;
  }

  private loadMetadata(): void {
    forkJoin({ active: this.api.devices(), archived: this.api.devices(true), accounts: this.api.users() }).subscribe({
      next: ({ active, archived, accounts }) => {
        this.devices.set([...active, ...archived]);
        this.accounts.set(accounts);
      },
      error: () => { this.devices.set([]); this.accounts.set([]); },
    });
  }

  protected daysWithData(days: DailyPositionReport['days']): number {
    return days.filter((day) => day.positions > 0).length;
  }

  protected average(total: number, days: number): number {
    return days > 0 ? Math.round(total / days) : 0;
  }

  protected number(value: number): string {
    return value.toLocaleString('en-IN');
  }

  protected compact(value: number): string {
    return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  }

  protected shortDate(day: string): string {
    const [, month, date] = day.split('-');
    return date + '/' + month;
  }

  protected daySpan(): number {
    const start = Date.parse(this.since() + 'T00:00:00Z');
    const end = Date.parse(this.until() + 'T00:00:00Z');
    return Number.isFinite(start) && Number.isFinite(end) && end >= start
      ? Math.floor((end - start) / 86_400_000) + 1
      : 0;
  }

  protected barHeight(value: number): number {
    const max = Math.max(1, ...(this.report()?.days ?? []).map((day) => day.positions));
    return Math.max(2, (value / max) * 100);
  }

  protected trackerBarWidth(value: number): number {
    const max = Math.max(1, ...this.filteredTrackerTotals().map((tracker) => tracker.positions));
    return Math.max(1, (value / max) * 100);
  }

  protected refresh(): void {
    this.load();
    this.loadMetadata();
  }

  protected load(): void {
    this.page.set(1);
    this.trackerPage.set(1);
    if (!this.validRange()) return;
    this.loading.set(true);
    this.error.set(null);
    this.api.dailyPositions(this.since(), this.until()).subscribe({
      next: (result) => { this.report.set(result); this.loading.set(false); },
      error: (e: unknown) => { this.error.set(messageFor(e)); this.loading.set(false); },
    });
  }

  protected exportCsv(): void {
    const rows = this.filteredRows();
    if (!rows.length) return;
    const quote = (value: string | number) => '"' + String(value).replaceAll('"', '""') + '"';
    const csv = [
      ['Storage date (IST)', 'Tracker name', 'Tracker ID', 'Username', 'Assigned to', 'Positions stored'].map(quote).join(','),
      ...rows.map((row) => [row.day, this.trackerName(row.device_id), row.device_id, this.usernameFor(row.device_id), this.assignedToName(row.device_id), row.positions].map(quote).join(',')),
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `daily-position-storage-${this.since()}-to-${this.until()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}

function todayInIst(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value['year']}-${value['month']}-${value['day']}`;
}

function daysAgoInIst(days: number): string {
  const [year, month, day] = todayInIst().split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - days));
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}
