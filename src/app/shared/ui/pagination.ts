import { Component, EventEmitter, Input, Output } from '@angular/core';

import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * Shared accessible paginator for in-memory lists and server-paged tables.
 * The parent owns the page state and supplies the visible-row count.
 */
@Component({
  selector: 'app-pagination',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @if (total > 0) {
      <nav class="pagination" [attr.aria-label]="'pagination.label' | translate">
        <span class="summary">
          {{ 'pagination.showing' | translate: { from: from, to: to, total: total } }}
        </span>
        <label class="page-size">
          <span>{{ 'pagination.rowsPerPage' | translate }}</span>
          <select [value]="pageSize" (change)="changeSize($event)">
            @for (size of pageSizeOptions; track size) {
              <option [value]="size">{{ size }}</option>
            }
          </select>
        </label>
        <div class="page-controls">
          <button type="button" [disabled]="safePage <= 1" (click)="pageChange.emit(safePage - 1)">
            {{ 'pagination.previous' | translate }}
          </button>
          <span class="page-count">
            {{ 'pagination.page' | translate: { page: safePage, pages: pages } }}
          </span>
          <button type="button" [disabled]="safePage >= pages" (click)="pageChange.emit(safePage + 1)">
            {{ 'pagination.next' | translate }}
          </button>
        </div>
      </nav>
    }
  `,
  styles: `
    .pagination {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 16px;
      padding: 12px 16px;
      border-top: 1px solid var(--border);
      color: var(--text-muted);
      font-size: .8125rem;
    }
    .summary { font-variant-numeric: tabular-nums; }
    .page-size, .page-controls {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .page-size select {
      min-width: 64px;
      padding: 5px 8px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--bg-input);
      color: var(--text);
    }
    .page-controls button {
      min-height: 34px;
      padding: 5px 10px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      background: var(--bg-raised);
      color: var(--text);
      font: inherit;
    }
    .page-controls button:disabled {
      opacity: .42;
      cursor: default;
    }
    .page-count {
      min-width: 86px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 560px) {
      .pagination { justify-content: center; }
      .summary { flex: 1 0 100%; text-align: center; }
    }
  `,
})
export class Pagination {
  @Input() page = 1;
  @Input() total = 0;
  @Input() pageSize = 20;
  @Input() pageSizeOptions: number[] = [10, 20, 50];

  @Output() readonly pageChange = new EventEmitter<number>();
  @Output() readonly pageSizeChange = new EventEmitter<number>();

  get pages(): number {
    return Math.max(1, Math.ceil(this.total / Math.max(1, this.pageSize)));
  }

  get safePage(): number {
    return Math.min(Math.max(1, this.page), this.pages);
  }

  get from(): number {
    return this.total ? (this.safePage - 1) * this.pageSize + 1 : 0;
  }

  get to(): number {
    return Math.min(this.safePage * this.pageSize, this.total);
  }

  protected changeSize(event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    if (this.pageSizeOptions.includes(value)) this.pageSizeChange.emit(value);
  }
}
