import { Component, inject, input, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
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
    <button type="button" class="csv-export" [disabled]="busy() || !since()" [attr.aria-busy]="busy()" (click)="download()">
      {{ 'report.exportCsv' | translate }}
    </button>
    <button type="button" class="csv-export" [disabled]="busy() || !since()" [attr.aria-busy]="busy()" (click)="download(true)">
      {{ 'report.exportPdf' | translate }}
    </button>
    @if (busy()) {
      <span class="csv-progress" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span> Preparing export…</span>
    }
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
    .csv-progress {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.8rem;
      color: var(--muted, #64748b);
    }
    .spinner {
      width: 13px;
      height: 13px;
      border: 2px solid var(--accent-soft, #dbeafe);
      border-top-color: var(--accent, #2563eb);
      border-radius: 50%;
      animation: csv-spin 0.75s linear infinite;
    }
    @keyframes csv-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2s; } }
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
  private readonly names = inject(DeviceNames);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);

  /** The rows of the API's CSV (quoted fields, a leading byte-order mark). */
  private parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    const source = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (quoted && c === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = !quoted;
      } else if (!quoted && c === ',') {
        row.push(cell);
        cell = '';
      } else if (!quoted && (c === '\n' || c === '\r')) {
        if (c === '\r' && source[i + 1] === '\n') {
          i++;
        }
        row.push(cell);
        cell = '';
        rows.push(row);
        row = [];
      } else {
        cell += c;
      }
    }
    if (cell || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  /** The window's first and last day as shown in India, not the UTC dates of its ISO strings. */
  private dayRange(since: string, until: string): { from: string; to: string; name: string } {
    const ist = (iso: string, shiftMs: number) =>
      new Date(new Date(iso).getTime() + shiftMs + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const from = ist(since, 0);
    const to = ist(until, -1000);
    return { from, to, name: to > from ? `${from}_to_${to}` : from };
  }

  private printTable(csv: string, since: string, until: string): void {
    const [head = [], ...body] = this.parseCsv(csv);
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const titleKey = { report: 'report.title.mine', driving: 'driving.title', 'engine-hours': 'enghrs.title' }[this.kind()];
    const title = this.language.t(titleKey);
    const days = this.dayRange(since, until);
    // "Save as PDF" names the file after the page title, so the dates go in it.
    const fileTitle = `${title} ${days.name.replace('_to_', ' to ')}`;
    const pretty = (h: string) => h.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
    // The IMEI in the first column becomes the vehicle's name, as on screen.
    const rows = body.map((r) => [this.names.labelFor(r[0] ?? ''), ...r.slice(1)]);
    const html =
      `<!doctype html><meta charset="utf-8"><title>${esc(fileTitle)}</title>` +
      `<style>body{font:12px system-ui,sans-serif;margin:24px}h1{font-size:18px;margin:0}p{color:#64748b;margin:4px 0 16px}` +
      `table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:4px 8px;border-bottom:1px solid #cbd5e1}` +
      `th{font-weight:600}@page{size:A4 landscape;margin:12mm}</style>` +
      `<h1>${esc(title)}</h1><p>${esc(days.from)} – ${esc(days.to)}</p>` +
      `<table><thead><tr>${head.map((h) => `<th>${esc(pretty(h))}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const win = window.open('', '_blank');
    if (!win) {
      this.failed.set(true);
      return;
    }
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  }

  protected download(pdf = false): void {
    const since = this.since();
    const until = this.until();
    if (!since || !until) {
      return;
    }
    this.busy.set(true);
    this.failed.set(false);
    this.api.exportCsv(this.kind(), since, until, this.extra()).subscribe({
      next: async (blob) => {
        if (pdf) {
          // No library: the table opens in a print window and "Save as PDF" is the printer.
          this.printTable(await blob.text(), since, until);
          this.busy.set(false);
          return;
        }
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${this.kind()}_${this.dayRange(since, until).name}.csv`;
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
