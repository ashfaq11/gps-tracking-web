import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { DeviceNames } from '../../core/device-names.service';
import { AllowedTracker, LoginAttempt } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

const IMEI = /^\d{8,20}$/;

/**
 * Tracker allowlist (admin): which IMEIs the gateway accepts at login.
 *
 * A newly installed tracker nobody owns yet is refused and shows up under
 * "Waiting for approval" -- approve it and its next attempt (seconds to
 * minutes later) connects. A tracker someone owns is allowed automatically.
 *
 * API calls: both lists once on open, then only on Refresh or after a change.
 */
@Component({
  selector: 'app-trackers',
  imports: [FormsModule, RelativeTimePipe, TranslatePipe],
  templateUrl: './trackers.html',
  styleUrl: './trackers.css',
})
export class Trackers {
  private readonly api = inject(ApiService);
  protected readonly names = inject(DeviceNames);

  protected readonly allowed = signal<AllowedTracker[]>([]);
  protected readonly attempts = signal<LoginAttempt[]>([]);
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

  protected readonly filtered = computed(() => {
    const needle = this.query().trim().toLowerCase();
    return needle
      ? this.allowed().filter(
          (t) => t.device_id.includes(needle) || this.names.matches(t.device_id, needle),
        )
      : this.allowed();
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    forkJoin({
      allowed: this.api.allowedTrackers(),
      attempts: this.api.trackerAttempts(),
    }).subscribe({
      next: ({ allowed, attempts }) => {
        this.allowed.set(allowed);
        this.attempts.set(attempts);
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

  protected approve(deviceId: string): void {
    this.withBusy(deviceId, () =>
      this.api.allowTracker(deviceId).subscribe({
        next: (tracker) => {
          this.attempts.update((list) => list.filter((a) => a.device_id !== deviceId));
          this.allowed.update((list) => [tracker, ...list.filter((t) => t.device_id !== deviceId)]);
          this.done(deviceId);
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
  }
}
