import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { formatShortTimestamp, relativeTime } from '../../core/format';
import { AuditEvent, FailedLogin } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';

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
  imports: [...MAT_TABLE, Loading, TranslatePipe],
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
            @for (f of failed(); track $index) {
              <li [class.bad]="f.attempts >= alarming">
                <strong>{{ f.username ?? ('audit.unknownAccount' | translate) }}</strong>
                · {{ f.ip ?? '--' }} ·
                {{ 'audit.failed.attempts' | translate: { count: f.attempts } }} ·
                {{ ago(f.last_at) }}
              </li>
            }
          </ul>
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
        @if (hasMore()) {
          <p class="more">
            <button type="button" [disabled]="loading()" (click)="more()">
              {{ 'audit.more' | translate }}
            </button>
          </p>
        }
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
    .more { text-align: center; }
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
  private page = 1;

  protected readonly hasMore = computed(
    () => this.filter() !== 'changes' && this.events().length < this.total(),
  );
  protected readonly time = formatShortTimestamp;
  protected readonly ago = (iso: string) => relativeTime(iso);

  constructor() {
    this.reload();
  }

  protected pick(filter: Filter): void {
    this.filter.set(filter);
    this.load(true);
  }

  protected reload(): void {
    this.load(true);
    this.api.failedLogins(24).subscribe({
      next: (rows) => this.failed.set(rows),
      error: () => this.failed.set([]),
    });
  }

  protected more(): void {
    this.page += 1;
    this.load(false);
  }

  private load(fresh: boolean): void {
    if (fresh) {
      this.page = 1;
      this.events.set([]);
      this.total.set(0);
    }
    this.loading.set(true);
    this.error.set(null);
    const wanted = this.filter();
    if (wanted === 'changes') {
      // The API takes one action (or family) per request: ask for each family and merge.
      let pending = CHANGE_FAMILIES.length;
      const all: AuditEvent[] = [];
      for (const family of CHANGE_FAMILIES) {
        this.api.auditEvents({ action: family, page: 1, size: PAGE_SIZE }).subscribe({
          next: (page) => all.push(...page.entries),
          error: (e: unknown) => this.error.set(messageFor(e)),
          complete: () => {
            if (--pending === 0 && this.filter() === wanted) {
              all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id - a.id);
              this.events.set(all.slice(0, PAGE_SIZE * 2));
              this.total.set(this.events().length);
              this.loading.set(false);
            }
          },
        });
      }
      return;
    }
    this.api
      .auditEvents({ action: FILTER_ACTION[wanted], page: this.page, size: PAGE_SIZE })
      .subscribe({
        next: (page) => {
          if (this.filter() !== wanted) return;
          this.events.update((list) => (fresh ? page.entries : [...list, ...page.entries]));
          this.total.set(page.total);
          this.loading.set(false);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          this.error.set(messageFor(e));
        },
      });
  }
}
