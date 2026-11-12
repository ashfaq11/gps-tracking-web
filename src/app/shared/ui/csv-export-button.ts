import { Component, inject, input, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * "Export CSV" for a report: asks the API for the same window as a file and
 * saves it. The API applies the report's own scoping and switches, so the file
 * holds exactly what the screen does.
 */
@Component({
  selector: 'app-csv-export-button',
  imports: [TranslatePipe],
  template: `
    <button type="button" class="csv-export" [disabled]="busy() || !since()" (click)="download()">
      {{ 'report.exportCsv' | translate }}
    </button>
    @if (failed()) {
      <span class="csv-failed" role="alert">{{ 'report.exportFailed' | translate }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .csv-export {
      font: inherit;
      font-size: 0.85rem;
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid var(--border, #cbd5e1);
      background: transparent;
      color: inherit;
      cursor: pointer;
    }
    .csv-export:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .csv-failed {
      font-size: 0.8rem;
      color: var(--danger, #b91c1c);
    }
  `,
})
export class CsvExportButton {
  readonly kind = input.required<'report' | 'driving' | 'engine-hours'>();
  /** ISO start and end of the window on screen; empty until it has loaded. */
  readonly since = input<string | null>(null);
  readonly until = input<string | null>(null);
  readonly extra = input<Record<string, string | number>>({});

  private readonly api = inject(ApiService);
  protected readonly language = inject(Language);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  protected download(): void {
    const since = this.since();
    const until = this.until();
    if (!since || !until) {
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    this.api.exportCsv(this.kind(), since, until, this.extra()).subscribe({
      next: (blob) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${this.kind()}_${since.slice(0, 10)}_${until.slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(link.href);
        this.busy.set(false);
      },
      error: () => {
        this.failed.set(true);
        this.busy.set(false);
      },
    });
  }
}
