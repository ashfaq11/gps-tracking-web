import { Component, computed, inject, signal  } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { AllowedTracker, LoginAttempt, TrackerSettings } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Language } from '../../core/language.service';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { MAT_TABLE } from '../../shared/ui/mat-table';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { Notice } from '../../core/notice.service';
import { FormFocus } from '../../shared/ui/form-focus';

const IMEI = /^\d{8,20}$/;

/**
 * Tracker allowlist (admin): which IMEIs the gateway accepts at login.
 *
 * New trackers are either held or auto-approved, the admin's choice at the
 * top of the page. Held (the default): a newly installed tracker nobody
 * owns yet is refused and shows up under "Waiting for approval" -- approve
 * it and its next attempt (seconds to minutes later) connects. Auto-approve:
 * any tracker is admitted at its first login and listed as "Auto-approved".
 * A tracker someone owns is allowed automatically either way.
 *
 * API calls: both lists and the setting once on open, then only on Refresh
 * or after a change.
 */
@Component({
  selector: 'app-trackers',
  imports: [FormFocus, ErrorAlert, ...MAT_TABLE, Loading, Pagination, Segmented, FormsModule, RelativeTimePipe, TranslatePipe],
  templateUrl: './trackers.html',
  styleUrl: './trackers.css',
})
export class Trackers {
  private readonly api = inject(ApiService);
  private readonly notice = inject(Notice);
  protected readonly names = inject(DeviceNames);
  private readonly language = inject(Language);
  /** Unknown trackers wait for an admin, or are let in at once. */
  protected readonly modeOptions = computed<SegmentedOption[]>(() => [
    { value: 'hold', label: this.language.t('trackers.mode.hold') },
    { value: 'auto', label: this.language.t('trackers.mode.auto') },
  ]);

  protected readonly allowed = signal<AllowedTracker[]>([]);
  protected readonly attempts = signal<LoginAttempt[]>([]);
  protected readonly attemptPage = signal(1);
  protected readonly attemptPageSize = signal(10);
  protected readonly allowedPage = signal(1);
  protected readonly allowedPageSize = signal(20);
  protected readonly attemptColumns = ['imei', 'attempts', 'lastTry', 'from', 'actions'];
  protected readonly trackerColumns = ['imei', 'vehicle', 'how', 'added', 'actions'];
  /** Null until loaded, or on an API from before the setting existed. */
  protected readonly settings = signal<TrackerSettings | null>(null);
  protected readonly savingSettings = signal(false);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server from before the allowlist existed. */
  protected readonly unavailable = signal(false);
  /** Device ids with a request in flight, so their buttons hold. */
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  /** The row whose Remove was pressed once and now asks to confirm. */
  protected readonly confirmingRemove = signal<string | null>(null);

  protected readonly newImei = signal('');
  protected readonly query = signal('');

  protected readonly newImeiValid = computed(() => IMEI.test(this.newImei().trim()));

  protected setQuery(value: string): void {
    this.query.set(value);
    this.allowedPage.set(1);
  }

  protected readonly filtered = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return needle
      ? this.allowed().filter(
          (t) => t.device_id.includes(needle) || this.names.matches(t.device_id, needle),
        )
      : this.allowed();
  });
  protected readonly attemptPageRows = computed(() => {
    const start = (this.attemptPage() - 1) * this.attemptPageSize();
    return this.attempts().slice(start, start + this.attemptPageSize());
  });
  protected readonly allowedPageRows = computed(() => {
    const pages = Math.max(1, Math.ceil(this.filtered().length / this.allowedPageSize()));
    const page = Math.min(this.allowedPage(), pages);
    const start = (page - 1) * this.allowedPageSize();
    return this.filtered().slice(start, start + this.allowedPageSize());
  });

  protected goToAttemptPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.attempts().length / this.attemptPageSize()));
    this.attemptPage.set(Math.min(Math.max(1, page), pages));
  }
  protected setAttemptPageSize(size: number): void {
    this.attemptPageSize.set(size);
    this.attemptPage.set(1);
  }
  protected goToAllowedPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.filtered().length / this.allowedPageSize()));
    this.allowedPage.set(Math.min(Math.max(1, page), pages));
  }
  protected setAllowedPageSize(size: number): void {
    this.allowedPageSize.set(size);
    this.allowedPage.set(1);
  }

  constructor() {
    this.load();
  }

  protected load(): void {
    this.attemptPage.set(1);
    this.allowedPage.set(1);
    this.loading.set(true);
    forkJoin({
      allowed: this.api.allowedTrackers(),
      attempts: this.api.trackerAttempts(),
      // An older API without the setting still shows both lists.
      settings: this.api.trackerSettings().pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ allowed, attempts, settings }) => {
        this.allowed.set(allowed);
        this.attempts.set(attempts);
        this.settings.set(settings);
        this.error.set(null);
        this.loading.set(false);
        this.loaded.set(true);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        if (error instanceof ApiFailure && error.isMissingEndpoint) {
          this.unavailable.set(true);
        } else {
          this.error.set(messageFor(error));
        }
      },
    });
  }

  protected setAutoApprove(autoApprove: boolean): void {
    if (this.savingSettings() || this.settings()?.auto_approve === autoApprove) {
      return;
    }
    this.savingSettings.set(true);
    this.error.set(null);
    this.api.setTrackerAutoApprove(autoApprove).subscribe({
      next: (settings) => {
        this.settings.set(settings);
        this.savingSettings.set(false);
        this.notice.saved();
      },
      error: (error: unknown) => {
        this.savingSettings.set(false);
        this.error.set(messageFor(error));
        this.notice.failed(messageFor(error));
      },
    });
  }

  protected approve(deviceId: string): void {
    this.withBusy(deviceId, () =>
      this.api.allowTracker(deviceId).subscribe({
        next: (tracker) => {
          this.attempts.update((list) => list.filter((a) => a.device_id !== deviceId));
          this.allowed.update((list) => [tracker, ...list.filter((t) => t.device_id !== deviceId)]);
          this.done(deviceId);
          this.notice.saved();
        },
        error: (error: unknown) => this.failed(deviceId, error),
      }),
    );
  }

  protected addNew(): void {
    const deviceId = this.newImei().trim();
    if (!IMEI.test(deviceId)) {
      return;
    }
    this.newImei.set('');
    this.approve(deviceId);
  }

  protected dismiss(deviceId: string): void {
    this.withBusy(deviceId, () =>
      this.api.dismissTrackerAttempt(deviceId).subscribe({
        next: () => {
          this.attempts.update((list) => list.filter((a) => a.device_id !== deviceId));
          this.done(deviceId);
        },
        error: (error: unknown) => this.failed(deviceId, error),
      }),
    );
  }

  /** First press asks; the second (on the same row) removes. */
  protected remove(deviceId: string): void {
    if (this.confirmingRemove() !== deviceId) {
      this.confirmingRemove.set(deviceId);
      return;
    }
    this.confirmingRemove.set(null);
    this.withBusy(deviceId, () =>
      this.api.removeTracker(deviceId).subscribe({
        next: () => {
          this.allowed.update((list) => list.filter((t) => t.device_id !== deviceId));
          this.done(deviceId);
          this.notice.saved();
        },
        error: (error: unknown) => this.failed(deviceId, error),
      }),
    );
  }

  protected isBusy(deviceId: string): boolean {
    return this.busy().has(deviceId);
  }

  private withBusy(deviceId: string, run: () => void): void {
    this.error.set(null);
    this.busy.update((set) => new Set(set).add(deviceId));
    run();
  }

  private done(deviceId: string): void {
    this.busy.update((set) => {
      const next = new Set(set);
      next.delete(deviceId);
      return next;
    });
  }

  private failed(deviceId: string, error: unknown): void {
    this.done(deviceId);
    this.error.set(messageFor(error));
    this.notice.failed(messageFor(error));
  }
}
