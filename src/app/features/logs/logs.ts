import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { formatTimestamp } from '../../core/format';
import { LogEntry, LogFile, LogPage, ServerLogLevel } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { Language } from '../../core/language.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { FormFocus } from '../../shared/ui/form-focus';

const PAGE_SIZE = 50;

/** "19 Oct 2026" for a calendar date (YYYY-MM-DD) -- a day, not an instant, so no zone shift. */
const DAY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function dayLabel(iso: string): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) ? iso : DAY.format(new Date(ms));
}

/**
 * Server logs (admin): the weekly files the API and the gateway write --
 * warnings and errors -- read a page at a time, newest first. Opens on the
 * latest week; the select picks another. Filter by level or any text (a
 * request id from an error finds that request's lines); a record opens to
 * its traceback. The level switch decides what the server writes from now
 * on. Times are shown in IST; the API sends them as UTC.
 */
@Component({
  selector: 'app-logs',
  imports: [FormFocus, ErrorAlert, Segmented, FormsModule, Loading, TranslatePipe],
  templateUrl: './logs.html',
  styleUrl: './logs.css',
})
export class Logs {
  private readonly api = inject(ApiService);

  protected readonly files = signal<LogFile[] | null>(null);
  protected readonly file = signal<string | null>(null);
  protected readonly level = signal<ServerLogLevel | null>(null);
  protected readonly query = signal('');
  private readonly applied = signal('');
  protected readonly page = signal(1);
  protected readonly data = signal<LogPage | null>(null);
  protected readonly serverLevel = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly open = signal<ReadonlySet<number>>(new Set());

  protected readonly levels: readonly ServerLogLevel[] = ['ERROR', 'WARNING'];
  private readonly language = inject(Language);
  /** What the server records: errors only, or warnings too. */
  protected readonly serverLevelOptions = computed<SegmentedOption[]>(() =>
    this.levels.map((value) => ({
      value,
      label: this.language.t(value === 'ERROR' ? 'logs.level.errors' : 'logs.level.warnings'),
    })),
  );
  /** What the list below shows: everything, errors or warnings. */
  protected readonly levelOptions = computed<SegmentedOption[]>(() => [
    { value: 'all', label: this.language.t('logs.all') },
    { value: 'ERROR', label: this.language.t('logs.errors') },
    { value: 'WARNING', label: this.language.t('logs.warnings') },
  ]);
  protected pickLevelOption(value: string): void {
    this.pickLevel(value === 'all' ? null : (value as ServerLogLevel));
  }
  protected readonly time = formatTimestamp;
  protected readonly hasFiles = computed(() => (this.files() ?? []).length > 0);

  constructor() {
    this.loadFiles();
  }

  protected loadFiles(): void {
    this.api.logFiles().subscribe({
      next: (files) => {
        this.files.set(files);
        const current = this.file();
        // The latest week by default -- and again if the one shown is gone.
        if (!current || !files.some((f) => f.name === current)) {
          this.file.set((files.find((f) => !f.packets) ?? files[0])?.name ?? null);
        }
        this.loadEntries();
      },
      error: (err) => this.error.set(messageFor(err)),
    });
    this.api.logLevel().subscribe({
      next: (state) => this.serverLevel.set(state.level),
      error: () => undefined,
    });
  }

  protected loadEntries(): void {
    const name = this.file();
    if (!name) {
      return;
    }
    this.loading.set(true);
    this.api
      .logEntries(name, { page: this.page(), size: PAGE_SIZE, level: this.level(), q: this.applied() })
      .subscribe({
        next: (page) => {
          this.data.set(page);
          this.error.set(null);
          this.loading.set(false);
        },
        error: (err) => {
          this.error.set(messageFor(err));
          this.loading.set(false);
        },
      });
  }

  protected pickFile(name: string): void {
    this.file.set(name);
    this.page.set(1);
    this.loadEntries();
  }

  protected pickLevel(level: ServerLogLevel | null): void {
    this.level.set(level);
    this.page.set(1);
    this.loadEntries();
  }

  protected search(): void {
    this.applied.set(this.query().trim());
    this.page.set(1);
    this.loadEntries();
  }

  protected goTo(page: number): void {
    this.page.set(page);
    this.loadEntries();
  }

  protected setServerLevel(level: ServerLogLevel): void {
    this.api.setLogLevel(level).subscribe({
      next: (state) => this.serverLevel.set(state.level),
      error: (err) => this.error.set(messageFor(err)),
    });
  }

  protected toggle(line: number): void {
    const next = new Set(this.open());
    if (!next.delete(line)) next.add(line);
    this.open.set(next);
  }

  /** "19 Oct 2026 – 25 Oct 2026 · 12 KB", the packet log marked. */
  protected label(f: LogFile): string {
    const size =
      f.size_bytes >= 1_048_576
        ? `${(f.size_bytes / 1_048_576).toFixed(1)} MB`
        : f.size_bytes >= 1024
          ? `${Math.round(f.size_bytes / 1024)} KB`
          : `${f.size_bytes} B`;
    return `${dayLabel(f.week_start)} – ${dayLabel(f.week_end)}${f.packets ? ' · packets' : ''} · ${size}`;
  }

  protected tone(entry: LogEntry): string {
    return entry.level === 'ERROR' || entry.level === 'CRITICAL' ? 'error' : entry.level === 'WARNING' ? 'warning' : 'info';
  }
}
