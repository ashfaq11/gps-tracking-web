import { Component, computed, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatTimestamp } from '../../core/format';
import { Language } from '../../core/language.service';
import { DeviceCommand } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';

const PAGE_SIZE = 50;

/**
 * Engine cut-off log (admin): every cut and restore sent to a tracker -- who asked, when, and what
 * came of it (the tracker confirmed, or why it did not go through). Read from the server's command
 * table, which is the log and is never deleted from. Newest first, a page at a time.
 */
@Component({
  selector: 'app-engine-log',
  imports: [...MAT_TABLE, Segmented, Loading, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'engineLog.title' | translate }}</h1>
          <p class="sub">{{ 'engineLog.subtitle' | translate }}</p>
        </div>
      </div>

      <div class="controls">
        <app-segmented [options]="actionOptions()" [value]="action()" (picked)="pickAction($any($event))" />
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (entries() === null) {
        <app-loading />
      } @else if (!entries()!.length) {
        <p class="card faint">{{ 'engineLog.empty' | translate }}</p>
      } @else {
        <section class="card">
          <div class="table-wrap table-scroll">
            <table mat-table [dataSource]="entries()!">
              <ng-container matColumnDef="time">
                <th mat-header-cell *matHeaderCellDef>{{ 'engineLog.col.time' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ time(e.requested_at) }}</td>
              </ng-container>
              <ng-container matColumnDef="vehicle">
                <th mat-header-cell *matHeaderCellDef>{{ 'engineLog.col.vehicle' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ names.labelFor(e.device_id) }}</td>
              </ng-container>
              <ng-container matColumnDef="action">
                <th mat-header-cell *matHeaderCellDef>{{ 'engineLog.col.action' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ 'engineLog.action.' + e.action | translate }}</td>
              </ng-container>
              <ng-container matColumnDef="by">
                <th mat-header-cell *matHeaderCellDef>{{ 'engineLog.col.by' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ e.requested_by ?? '--' }}</td>
              </ng-container>
              <ng-container matColumnDef="result">
                <th mat-header-cell *matHeaderCellDef>{{ 'engineLog.col.result' | translate }}</th>
                <td mat-cell *matCellDef="let e">{{ result(e) }}</td>
              </ng-container>
              <tr mat-header-row *matHeaderRowDef="columns; sticky: true"></tr>
              <tr mat-row *matRowDef="let row; columns: columns"></tr>
            </table>
          </div>
        </section>
        <div class="pager">
          <button type="button" (click)="go(page() - 1)" [disabled]="page() <= 1">{{ 'logs.newer' | translate }}</button>
          <span class="faint">{{ 'logs.page' | translate: { page: page(), pages: pages() } }}</span>
          <button type="button" (click)="go(page() + 1)" [disabled]="page() >= pages()">{{ 'logs.older' | translate }}</button>
        </div>
      }
    </div>
  `,
  styles: `
    /* "No entries" is a card of its own with no .card-body. */
    p.card {
      margin: 0;
      padding: 18px var(--card-inset);
    }
    .controls {
      margin-bottom: 12px;
    }
    .table-wrap {
      overflow-x: auto;
    }
    .pager {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      margin-top: 12px;
    }
  `,
})
export class EngineLog {
  private readonly api = inject(ApiService);
  private readonly language = inject(Language);
  protected readonly names = inject(DeviceNames);

  protected readonly actions = ['all', 'cut', 'restore'] as const;
  protected readonly columns = ['time', 'vehicle', 'action', 'by', 'result'];
  protected readonly action = signal<(typeof this.actions)[number]>('all');
  protected readonly actionOptions = computed<SegmentedOption[]>(() =>
    this.actions.map((value) => ({ value, label: this.language.t('engineLog.action.' + value) })),
  );
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly entries = signal<DeviceCommand[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE_SIZE)));
  protected readonly time = formatTimestamp;

  constructor() {
    this.load();
  }

  protected pickAction(option: (typeof this.actions)[number]): void {
    this.action.set(option);
    this.page.set(1);
    this.load();
  }

  protected go(page: number): void {
    this.page.set(Math.min(Math.max(1, page), this.pages()));
    this.load();
  }

  /** "Confirmed", or "Not sent: the ignition was on" -- the server's reason in words. */
  protected result(entry: DeviceCommand): string {
    const status = this.language.t(`engineLog.status.${entry.status}`);
    if (entry.status !== 'failed' && entry.status !== 'expired') {
      return status;
    }
    const key = entry.error ? `engine.error.${entry.error}` : '';
    const reason = key ? this.language.t(key) : '';
    return reason && reason !== key ? reason : entry.error ? `${status}: ${entry.error}` : status;
  }

  private load(): void {
    const action = this.action();
    this.api.engineAudit(this.page(), PAGE_SIZE, action === 'all' ? null : action).subscribe({
      next: (page) => {
        this.entries.set(page.entries);
        this.total.set(page.total);
        this.error.set(null);
      },
      error: (error: unknown) => this.error.set(messageFor(error)),
    });
  }
}
