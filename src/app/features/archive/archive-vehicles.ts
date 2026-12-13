import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { relativeTime } from '../../core/format';
import { Language } from '../../core/language.service';
import { Device } from '../../core/models';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';
import { Pagination } from '../../shared/ui/pagination';
import { Confirm } from '../../shared/ui/confirm-dialog';

type Tab = 'active' | 'archived';

/**
 * Archive vehicles (admin): pick the vehicles that were sold, returned or retired and hide them from
 * the Vehicles list and the live map -- many at once -- or bring archived ones back. Nothing is deleted:
 * history, reports and the subscription stay as they are. Each change is PUT /devices/{id}/archived.
 */
@Component({
  selector: 'app-archive-vehicles',
  imports: [Segmented, FormsModule, Pagination, Skeleton, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'archivemgr.title' | translate }}</h1>
          <p class="sub">{{ 'archivemgr.subtitle' | translate }}</p>
        </div>
        <button type="button" [disabled]="working()" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      <div class="controls">
        <app-segmented [options]="tabOptions()" [value]="tab()" (picked)="setTab($any($event))" />
        <input
          type="search"
          autocomplete="off"
          [placeholder]="'archivemgr.search' | translate"
          [ngModel]="query()"
          (ngModelChange)="setQuery($event)"
        />
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (result(); as message) {
        <p class="note" role="status">{{ message }}</p>
      }

      <section class="card">
        @if (list() === null) {
          <app-skeleton [rows]="5" [label]="'devices.loading' | translate" />
        } @else if (!shown().length) {
          <p class="empty">{{ (query().trim() ? 'devices.empty.noMatch.title' : tab() === 'archived' ? 'archivemgr.empty.archived' : 'archivemgr.empty.active') | translate }}</p>
        } @else {
          <div class="bar">
            <label class="check">
              <input type="checkbox" [checked]="allShownSelected()" [disabled]="working()" (change)="toggleAll($any($event.target).checked)" />
              <span>{{ 'archivemgr.selectAll' | translate }}</span>
            </label>
            <span class="faint">{{ 'archivemgr.selected' | translate: { count: selected().size } }}</span>
            <button
              type="button"
              class="primary"
              [disabled]="working() || !selected().size"
              (click)="apply()"
            >
              {{ (tab() === 'active' ? 'archivemgr.archive' : 'archivemgr.restore') | translate }}
            </button>
          </div>
          @if (progress(); as p) {
            <p class="note" role="status">
              {{ (tab() === 'active' ? 'archivemgr.progress.archive' : 'archivemgr.progress.restore') | translate: { done: p.done, total: p.total } }}
            </p>
          }
          <ul class="rows">
            @for (d of pageRows(); track d.device_id) {
              <li>
                <label class="check">
                  <input type="checkbox" [checked]="selected().has(d.device_id)" [disabled]="working()" (change)="toggle(d.device_id, $any($event.target).checked)" />
                  <span class="who">
                    <strong>{{ d.name || d.device_id }}</strong>
                    @if (d.name) {
                      <span class="faint mono">{{ d.device_id }}</span>
                    }
                  </span>
                </label>
                <span class="faint meta">
                  {{ d.owner_username || ('archivemgr.unassigned' | translate) }} ·
                  {{ d.last_seen ? relative(d.last_seen) : ('archivemgr.never' | translate) }}
                </span>
              </li>
            }
          </ul>
          <app-pagination
            [page]="page()"
            [total]="shown().length"
            [pageSize]="pageSize()"
            (pageChange)="goToPage($event)"
            (pageSizeChange)="setPageSize($event)"
          />
        }
      </section>
    </div>
  `,
  styles: `
    .controls { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .controls input[type='search'] { flex: 1; min-width: 200px; max-width: 340px; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border); }
    .bar .primary { margin-left: auto; }
    label.check { display: flex; align-items: center; gap: 10px; }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 16px; padding: 10px 16px; border-top: 1px solid var(--border); }
    .rows li:first-child { border-top: 0; }
    .who { display: flex; flex-direction: column; min-width: 0; }
    .who strong { overflow-wrap: anywhere; }
    .mono { font-family: ui-monospace, monospace; font-size: 0.75rem; }
    .meta { font-size: 0.8125rem; }
    .note { margin: 8px 16px; font-size: 0.875rem; }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
  `,
})
export class ArchiveVehicles {
  private readonly api = inject(ApiService);
  private readonly store = inject(TrackingStore);
  private readonly lang = inject(Language);
  private readonly confirm = inject(Confirm);

  protected readonly tab = signal<Tab>('active');
  protected readonly tabOptions = computed<SegmentedOption[]>(() => [
    { value: 'active', label: this.lang.t('archivemgr.tab.active') + (this.active() ? ' (' + this.active()!.length + ')' : '') },
    { value: 'archived', label: this.lang.t('archivemgr.tab.archived') + (this.archived() ? ' (' + this.archived()!.length + ')' : '') },
  ]);
  protected readonly active = signal<Device[] | null>(null);
  protected readonly archived = signal<Device[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly working = signal(false);
  protected readonly progress = signal<{ done: number; total: number } | null>(null);

  /** The tab's own list; null until it has loaded. */
  protected readonly list = computed(() => (this.tab() === 'active' ? this.active() : this.archived()));

  /** The tab's vehicles that match the search, by name (or id). */
  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.list() ?? [])
      .filter((d) => !q || d.device_id.toLowerCase().includes(q) || (d.name ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.name || a.device_id).localeCompare(b.name || b.device_id));
  });
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly pageRows = computed(() => {
    const pages = Math.max(1, Math.ceil(this.shown().length / this.pageSize()));
    const page = Math.min(this.page(), pages);
    const start = (page - 1) * this.pageSize();
    return this.shown().slice(start, start + this.pageSize());
  });

  protected setQuery(value: string): void {
    this.query.set(value);
    this.page.set(1);
  }
  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.shown().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }
  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected readonly allShownSelected = computed(
    () => this.shown().length > 0 && this.shown().every((d) => this.selected().has(d.device_id)),
  );

  protected readonly relative = relativeTime;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.page.set(1);
    this.error.set(null);
    this.api.devices(false).subscribe({
      next: (rows) => this.active.set(rows),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
    this.api.devices(true).subscribe({
      next: (rows) => this.archived.set(rows),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }

  protected setTab(tab: Tab): void {
    if (this.working()) return;
    this.tab.set(tab);
    this.page.set(1);
    this.selected.set(new Set());
    this.result.set(null);
  }

  protected toggle(id: string, on: boolean): void {
    const next = new Set(this.selected());
    if (on) next.add(id);
    else next.delete(id);
    this.selected.set(next);
  }

  /** "Select all shown": only the vehicles the search leaves on screen. */
  protected toggleAll(on: boolean): void {
    const next = new Set(this.selected());
    for (const d of this.shown()) {
      if (on) next.add(d.device_id);
      else next.delete(d.device_id);
    }
    this.selected.set(next);
  }

  /** Archive (Active tab) or restore (Archived tab) the ticked vehicles, one after another. */
  protected async apply(): Promise<void> {
    const archive = this.tab() === 'active';
    const ids = [...this.selected()];
    if (!ids.length || this.working()) return;
    const confirmKey = archive ? 'archivemgr.confirmArchive' : 'archivemgr.confirmRestore';
    const yes = await this.confirm.ask({
      messageKey: confirmKey,
      params: { count: ids.length },
      confirmKey: archive ? 'archivemgr.archive' : 'archivemgr.restore',
      testId: 'archive-confirm',
    });
    if (!yes) return;

    this.working.set(true);
    this.result.set(null);
    this.error.set(null);
    let done = 0;
    let failed = 0;
    let firstError: string | null = null;
    for (const [i, id] of ids.entries()) {
      this.progress.set({ done: i + 1, total: ids.length });
      try {
        await firstValueFrom(this.api.setDeviceArchived(id, archive));
        done++;
      } catch (e: unknown) {
        failed++;
        firstError ??= messageFor(e);
      }
    }
    this.progress.set(null);
    this.working.set(false);
    this.selected.set(new Set());
    this.result.set(
      failed
        ? this.lang.t('archivemgr.result.failed', { done, failed, error: firstError ?? '' })
        : this.lang.t('archivemgr.result.ok', { done }),
    );
    this.load();
    this.store.refresh();
  }
}
