import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { formatShortTimestamp, relativeTime } from '../../core/format';
import { AuditEvent, FailedLogin } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';

type Filter = 'all' | 'login' | 'failed' | 'changes';

/** What each filter asks the API for (`action`; a trailing dot is a whole family). */
const FILTER_ACTION: Record<Filter, string | undefined> = {
  all: undefined,
  login: 'login',
  failed: 'login_failed',
  changes: undefined,
};
/** The change families -- fetched as one request each and merged, newest first. */
const CHANGE_FAMILIES = ['user.', 'subscription.', 'relay.', 'product.', 'order.', 'announcement.'];
const PAGE_SIZE = 50;
/** From this many failed attempts, a line is shown red. */
const ALARMING_ATTEMPTS = 5;

/**
 * Audit log (admin): who signed in or failed to, and what each administrator
 * changed (accounts, subscriptions, engine cut-off, products, orders). Read
 * from GET /audit/events and GET /audit/failed-logins; kept 90 days.
 */
@Component({
  selector: 'app-audit-log',
  imports: [...MAT_TABLE, Loading, Pagination, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'audit.title' | translate }}</h1>
          <p class="sub">{{ 'audit.subtitle' | translate }}</p>
        </div>
        <button type="button" (click)="reload()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      @if (failed().length) {
        <section class="card failed">
          <div class="card-head"><h2>{{ 'audit.failed.title' | translate }}</h2></div>
          <ul>
            @for (f of failedPageRows(); track $index) {
              <li [class.bad]="f.attempts >= alarming">
                <strong>{{ f.username ?? ('audit.unknownAccount' | translate) }}</strong>
                · {{ f.ip ?? '--' }} ·
                {{ 'audit.failed.attempts' | translate: { count: f.attempts } }} ·
                {{ ago(f.last_at) }}
              </li>
            }
          </ul>
          <app-pagination
            [page]="failedPage()"
            [total]="failed().length"
            [pageSize]="failedPageSize()"
            (pageChange)="failedPage.set($event)"
            (pageSizeChange)="setFailedPageSize($event)"
          />
        </section>
      }

      <div class="chips" role="tablist">
        @for (f of filters; track f) {
          <button
            type="button"
            class="chip"
            [class.on]="filter() === f"
            (click)="pick(f)"
          >
            {{ 'audit.filter.' + f | translate }}
          </button>
        }
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (loading() && !events().length) {
        <p><app-loading /></p>
      } @else if (!events().length && !error()) {
        <p class="faint">{{ 'audit.none' | translate }}</p>
      } @else {
        <section class="card">
          <div class="table-wrap table-scroll">
            <table mat-table [dataSource]="events()">
              <ng-container matColumnDef="when">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.when' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ time(e.at) }}</td>
              </ng-container>
              <ng-container matColumnDef="who">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.who' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ e.actor }}</td>
              </ng-container>
              <ng-container matColumnDef="what">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.what' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ 'audit.action.' + e.action | translate }}</td>
              </ng-container>
              <ng-container matColumnDef="target">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.target' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ e.target ?? '--' }}</td>
              </ng-container>
              <ng-container matColumnDef="detail">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.detail' | translate }}</th>
                <td mat-cell *matCellDef="let e" class="faint">{{ e.detail ?? '' }}</td>
              </ng-container>
              <ng-container matColumnDef="ip">
                <th mat-header-cell *matHeaderCellDef>{{ 'audit.col.ip' | translate }}</th>
                <td mat-cell *matCellDef="let e" class="faint">{{ e.ip ?? '' }}</td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns; sticky: true"></tr>
              <tr
                mat-row
                *matRowDef="let e; columns: columns"
                [class.bad]="e.action === 'login_failed' || e.action === 'relay.password_failed'"
              ></tr>
            </table>
          </div>
        </section>
        <app-pagination
          [page]="page()"
          [total]="total()"
          [pageSize]="pageSize()"
          (pageChange)="goToPage($event)"
          (pageSizeChange)="setPageSize($event)"
        />
      }
    </div>
  `,
  styles: `
    .failed { margin-bottom: 16px; }
    .failed ul { list-style: none; margin: 0; padding: 4px 16px 12px; display: grid; gap: 6px; }
    .failed li.bad { color: var(--danger); }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
    .chip.on { background: var(--accent-strong); color: var(--on-accent); }
    tr.bad td { color: var(--danger); }
  `,
})
export class AuditLog {
  private readonly api = inject(ApiService);

  protected readonly filters: Filter[] = ['all', 'login', 'failed', 'changes'];
  protected readonly columns = ['when', 'who', 'what', 'target', 'detail', 'ip'];
  protected readonly alarming = ALARMING_ATTEMPTS;
  protected readonly filter = signal<Filter>('all');
  protected readonly events = signal<AuditEvent[]>([]);
  protected readonly failed = signal<FailedLogin[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(50);
  protected readonly failedPage = signal(1);
  protected readonly failedPageSize = signal(10);
  private requestSequence = 0;

  protected readonly failedPageRows = computed(() => {
    const start = (this.failedPage() - 1) * this.failedPageSize();
    return this.failed().slice(start, start + this.failedPageSize());
  });
  protected readonly time = formatShortTimestamp;
  protected readonly ago = (iso: string) => relativeTime(iso);

  constructor() {
    this.reload();
  }

  protected pick(filter: Filter): void {
    this.filter.set(filter);
    this.page.set(1);
    this.load(true);
  }

  protected reload(): void {
    this.page.set(1);
    this.load(true);
    this.failedPage.set(1);
    this.api.failedLogins(24).subscribe({
      next: (rows) => this.failed.set(rows),
      error: () => this.failed.set([]),
    });
  }

  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.total() / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
    this.load(false);
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
    this.load(true);
  }

  protected setFailedPageSize(size: number): void {
    this.failedPageSize.set(size);
    this.failedPage.set(1);
  }

  private load(fresh: boolean): void {
    const requestId = ++this.requestSequence;
    if (fresh) {
      this.page.set(1);
      this.events.set([]);
      this.total.set(0);
    }
    this.loading.set(true);
    this.error.set(null);
    const wanted = this.filter();
    const pageNumber = this.page();
    const pageSize = this.pageSize();

    if (wanted === 'changes') {
      void this.loadChangePage(requestId, pageNumber, pageSize);
      return;
    }

    this.api
      .auditEvents({ action: FILTER_ACTION[wanted], page: pageNumber, size: pageSize })
      .subscribe({
        next: (result) => {
          if (requestId !== this.requestSequence || this.filter() !== wanted) return;
          this.events.set(result.entries);
          this.total.set(result.total);
          this.loading.set(false);
        },
        error: (e: unknown) => {
          if (requestId !== this.requestSequence) return;
          this.loading.set(false);
          this.error.set(messageFor(e));
        },
      });
  }

  /**
   * The API accepts one action family per request. Fetch only the leading
   * rows needed from each family for this page, merge them by timestamp,
   * then take the requested global slice. This keeps ordering correct without
   * downloading the entire 90-day audit history at once.
   */
  private async loadChangePage(requestId: number, pageNumber: number, pageSize: number): Promise<void> {
    const needed = pageNumber * pageSize;
    try {
      const families = await Promise.all(
        CHANGE_FAMILIES.map(async (family) => {
          const entries: AuditEvent[] = [];
          let total = 0;
          let familyPage = 1;
          while (entries.length < needed) {
            const result = await firstValueFrom(
              this.api.auditEvents({ action: family, page: familyPage, size: pageSize }),
            );
            total = result.total;
            entries.push(...result.entries);
            if (!result.entries.length || entries.length >= total) break;
            familyPage++;
          }
          return { entries, total };
        }),
      );

      if (requestId !== this.requestSequence || this.filter() !== 'changes') return;
      const merged = families.flatMap((family) => family.entries);
      merged.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
      const start = (pageNumber - 1) * pageSize;
      this.events.set(merged.slice(start, start + pageSize));
      this.total.set(families.reduce((sum, family) => sum + family.total, 0));
      this.loading.set(false);
    } catch (e) {
      if (requestId !== this.requestSequence) return;
      this.loading.set(false);
      this.error.set(messageFor(e));
    }
  }
}
