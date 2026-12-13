import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { formatInterval, relativeTime } from '../../core/format';
import { Language } from '../../core/language.service';
import { TrackerIntervalRow } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Skeleton } from '../../shared/ui/skeleton';
import { Confirm } from '../../shared/ui/confirm-dialog';

type Preset = 'fast' | 'normal' | 'slow' | 'custom';

/** Seconds between positions while driving, per preset. */
const PRESET_SECONDS: Record<Exclude<Preset, 'custom'>, number> = { fast: 10, normal: 30, slow: 300 };
const MIN_MOVING = 5;
const MAX_MOVING = 18000;
/** While some tracker has a request waiting, look again this often. */
const POLL_MS = 15_000;

/**
 * Tracker report rate (admin): how often each tracker sends its position while the engine is on, for
 * the whole fleet. Pick vehicles, pick Fast / Normal / Slow (or your own seconds), apply. The server
 * queues the same TIMER command as the vehicle page's panel, one per tracker; each reaches its tracker
 * when it is online, and the list shows what the tracker confirmed, what is still waiting, or why a
 * request failed. Read from GET /tracker-intervals, changed with POST /tracker-intervals.
 */
@Component({
  selector: 'app-tracker-rate',
  imports: [Segmented, FormsModule, Skeleton, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'trackerrate.title' | translate }}</h1>
          <p class="sub">{{ 'trackerrate.subtitle' | translate }}</p>
        </div>
        <button type="button" [disabled]="working()" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      <div class="controls">
        <input
          type="search"
          autocomplete="off"
          [placeholder]="'trackerrate.search' | translate"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
        />
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }
      @if (result(); as message) {
        <p class="note" role="status">{{ message }}</p>
      }

      <section class="card">
        @if (rows() === null) {
          <app-skeleton [rows]="5" [label]="'devices.loading' | translate" />
        } @else if (!rows()!.length) {
          <p class="empty">{{ 'trackerrate.empty' | translate }}</p>
        } @else {
          <div class="bar">
            <app-segmented
              [options]="presetOptions()"
              [value]="preset()"
              [label]="'trackerrate.title' | translate"
              [disabled]="working()"
              (picked)="preset.set($any($event))"
            />
            @if (preset() === 'custom') {
              <label class="custom">
                <span class="faint">{{ 'trackerrate.customLabel' | translate }}</span>
                <input
                  type="number"
                  inputmode="numeric"
                  min="5"
                  max="18000"
                  step="1"
                  [ngModel]="customSeconds()"
                  (ngModelChange)="customSeconds.set($event)"
                  [disabled]="working()"
                />
              </label>
            }
          </div>
          <div class="bar">
            <label class="check">
              <input type="checkbox" [checked]="allShownSelected()" [disabled]="working()" (change)="toggleAll($any($event.target).checked)" />
              <span>{{ 'trackerrate.selectAll' | translate }}</span>
            </label>
            <span class="faint">{{ 'trackerrate.selected' | translate: { count: selected().size } }}</span>
            <button type="button" class="primary" [disabled]="working() || !selected().size || movingSeconds() === null" (click)="apply()">
              {{ 'trackerrate.apply' | translate: { count: selected().size } }}
            </button>
          </div>
          @if (preset() === 'custom' && movingSeconds() === null) {
            <p class="note faint">{{ 'trackerrate.customHint' | translate }}</p>
          }
          @if (!shown().length) {
            <p class="empty">{{ 'devices.empty.noMatch.title' | translate }}</p>
          }
          <ul class="rows">
            @for (r of shown(); track r.device_id) {
              <li>
                <label class="check">
                  <input type="checkbox" [checked]="selected().has(r.device_id)" [disabled]="working()" (change)="toggle(r.device_id, $any($event.target).checked)" />
                  <span class="who">
                    <strong>{{ r.name || r.device_id }}</strong>
                    @if (r.name) {
                      <span class="faint mono">{{ r.device_id }}</span>
                    }
                  </span>
                </label>
                <span class="meta">
                  <span class="setting">{{ settingText(r) }}</span>
                  <span class="faint">{{ r.last_seen ? relative(r.last_seen) : ('trackerrate.never' | translate) }}</span>
                  @if (r.pending; as p) {
                    <span class="chip waiting">{{ 'trackerrate.waiting' | translate: { every: fmt(p.moving_s) } }}</span>
                  } @else if (r.last_error; as why) {
                    <span class="chip failed">{{ 'trackerrate.failed' | translate: { reason: reason(why) } }}</span>
                  }
                </span>
              </li>
            }
          </ul>
        }
      </section>
    </div>
  `,
  styles: `
    .controls { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 12px; }
    .controls input[type='search'] { flex: 1; min-width: 200px; max-width: 340px; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border); }
    .bar .primary { margin-left: auto; }
    .custom { display: flex; align-items: center; gap: 8px; }
    .custom input { width: 96px; }
    label.check { display: flex; align-items: center; gap: 10px; }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 16px; padding: 10px 16px; border-top: 1px solid var(--border); }
    .rows li:first-child { border-top: 0; }
    .who { display: flex; flex-direction: column; min-width: 0; }
    .who strong { overflow-wrap: anywhere; }
    .mono { font-family: ui-monospace, monospace; font-size: 0.75rem; }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; font-size: 0.8125rem; }
    .chip { border-radius: 999px; padding: 2px 10px; font-size: 0.75rem; font-weight: 600; }
    .chip.waiting { background: color-mix(in srgb, var(--idle) 16%, transparent); color: var(--idle); }
    .chip.failed { background: color-mix(in srgb, var(--danger) 14%, transparent); color: var(--danger); }
    .note { margin: 8px 16px; font-size: 0.875rem; }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
  `,
})
export class TrackerRate {
  private readonly api = inject(ApiService);
  private readonly lang = inject(Language);
  private readonly confirm = inject(Confirm);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly presets = [
    { key: 'fast', label: 'trackerrate.preset.fast', every: formatInterval(PRESET_SECONDS.fast) },
    { key: 'normal', label: 'trackerrate.preset.normal', every: formatInterval(PRESET_SECONDS.normal) },
    { key: 'slow', label: 'trackerrate.preset.slow', every: formatInterval(PRESET_SECONDS.slow) },
    { key: 'custom', label: 'trackerrate.preset.custom', every: '' },
  ] as const satisfies readonly { key: Preset; label: string; every: string }[];

  protected readonly rows = signal<TrackerIntervalRow[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<string | null>(null);
  protected readonly query = signal('');
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly working = signal(false);
  protected readonly preset = signal<Preset>('fast');
  protected readonly presetOptions = computed<SegmentedOption[]>(() =>
    this.presets.map((p) => ({ value: p.key, label: this.lang.t(p.label, { every: p.every }) })),
  );
  protected readonly customSeconds = signal<number | null>(60);

  /** Seconds to send while driving, or null while a custom value is out of range. */
  protected readonly movingSeconds = computed<number | null>(() => {
    const p = this.preset();
    if (p !== 'custom') return PRESET_SECONDS[p];
    const n = Number(this.customSeconds());
    return Number.isInteger(n) && n >= MIN_MOVING && n <= MAX_MOVING ? n : null;
  });

  protected readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.rows() ?? [])
      .filter((r) => !q || r.device_id.toLowerCase().includes(q) || (r.name ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.name || a.device_id).localeCompare(b.name || b.device_id));
  });

  protected readonly allShownSelected = computed(
    () => this.shown().length > 0 && this.shown().every((r) => this.selected().has(r.device_id)),
  );

  protected readonly relative = relativeTime;
  protected readonly fmt = formatInterval;

  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopPolling());
    this.load();
  }

  protected load(): void {
    this.error.set(null);
    this.api.trackerIntervals().subscribe({
      next: (rows) => {
        this.rows.set(rows);
        this.schedulePoll(rows);
      },
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }

  /** While any tracker still has a request waiting, look again; stop as soon as none does. */
  private schedulePoll(rows: readonly TrackerIntervalRow[]): void {
    this.stopPolling();
    if (rows.some((r) => r.pending)) {
      this.pollTimer = setTimeout(() => this.load(), POLL_MS);
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }

  protected settingText(r: TrackerIntervalRow): string {
    return r.current
      ? this.lang.t('trackerrate.setting', {
          moving: formatInterval(r.current.moving_s),
          parked: formatInterval(r.current.parked_s),
        })
      : this.lang.t('trackerrate.notSet');
  }

  /** The server's short reason, in words. */
  protected reason(code: string): string {
    switch (code) {
      case 'no_reply':
        return this.lang.t('trackerrate.reason.noReply');
      case 'expired':
        return this.lang.t('trackerrate.reason.expired');
      default:
        return code;
    }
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
    for (const r of this.shown()) {
      if (on) next.add(r.device_id);
      else next.delete(r.device_id);
    }
    this.selected.set(next);
  }

  protected async apply(): Promise<void> {
    const seconds = this.movingSeconds();
    const ids = [...this.selected()];
    if (seconds === null || !ids.length || this.working()) return;
    const every = formatInterval(seconds);
    let question = this.lang.t('trackerrate.confirm', { count: ids.length, every });
    if (seconds <= PRESET_SECONDS.fast) question += `\n\n${this.lang.t('trackerrate.fastWarning')}`;
    if (!(await this.confirm.ask({ message: question, confirmKey: 'common.confirm', testId: 'tracker-rate-confirm' }))) return;

    this.working.set(true);
    this.result.set(null);
    this.error.set(null);
    this.api.setTrackerIntervals(ids, seconds).subscribe({
      next: (r) => {
        this.working.set(false);
        this.selected.set(new Set());
        this.result.set(this.lang.t('trackerrate.result', { count: r.queued }));
        // The list shows them as "waiting" once the server has queued them.
        setTimeout(() => this.load(), 1500);
      },
      error: (e: unknown) => {
        this.working.set(false);
        this.error.set(messageFor(e));
      },
    });
  }
}
