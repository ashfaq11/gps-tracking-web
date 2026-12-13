import { Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { formatCoords } from '../../core/format';
import { LocateResult } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LocateMapDialog, googleMapsUrl } from './locate-map-dialog';

/** While WHERE# is on its way, how often to look for the answer, and for how long (the API waits 5 minutes). */
const POLL_MS = 3_000;
const POLL_FOR_MS = 5 * 60_000;

/** A command still on its way: queued for the tracker, or sent and awaiting its answer. */
export function isWaiting(result: LocateResult | null): boolean {
  const status = result?.command?.status;
  return status === 'queued' || status === 'sent';
}

/**
 * Where is my vehicle: sends the tracker WHERE#. Its answer is a position, which the server saves as a
 * new fix, so the map and history show it too, and which opens on a small map here (with Open in Google
 * Maps). Every account may ask its own vehicles; the server limits how often.
 */
@Component({
  selector: 'app-locate-card',
  imports: [LocateMapDialog, RelativeTimePipe, TranslatePipe],
  templateUrl: './locate-card.html',
  styleUrls: ['./engine-panel.css', './locate-card.css'],
})
export class LocateCard {
  readonly deviceId = input.required<string>();
  /** The tracker answered with a position (already saved): the page reloads its map. */
  readonly located = output<void>();

  private readonly api = inject(ApiService);

  protected readonly result = signal<LocateResult | null>(null);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  /** An API server from before WHERE# existed: the card hides itself. */
  protected readonly unavailable = signal(false);
  protected readonly coords = formatCoords;
  protected readonly waiting = isWaiting;
  /** The answer on a small map: opens by itself when it arrives, and again with Show on map. */
  protected readonly mapOpen = signal(false);

  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollUntil = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopPolling());
    effect(() => {
      const id = this.deviceId();
      untracked(() => {
        this.stopPolling();
        this.result.set(null);
        this.error.set(null);
        this.mapOpen.set(false);
        this.load(id, false);
      });
    });
  }

  protected locate(): void {
    if (this.sending() || isWaiting(this.result())) {
      return;
    }
    const id = this.deviceId();
    this.sending.set(true);
    this.error.set(null);
    this.api.locateDevice(id).subscribe({
      next: (command) => {
        this.sending.set(false);
        this.result.set({ device_id: id, command, position: null });
        this.pollUntil = Date.now() + POLL_FOR_MS;
        this.schedulePoll(id);
      },
      error: (error: unknown) => {
        this.sending.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  protected mapsUrl(lat: number, lon: number): string {
    return googleMapsUrl(lat, lon);
  }

  /** When the answer is from: the tracker's own time, else when it arrived. */
  protected answeredAt(result: LocateResult): string | null {
    const c = result.command;
    return result.position?.fixed_at ?? c?.completed_at ?? c?.requested_at ?? null;
  }

  private load(id: string, polling: boolean): void {
    this.api.locateResult(id).subscribe({
      next: (result) => {
        if (id !== this.deviceId()) {
          return;
        }
        const wasWaiting = isWaiting(this.result());
        this.result.set(result);
        if (isWaiting(result)) {
          if (!this.pollUntil) {
            this.pollUntil = Date.now() + POLL_FOR_MS;
          }
          this.schedulePoll(id);
        } else {
          this.pollUntil = 0;
          if (polling && wasWaiting && result.position) {
            this.located.emit();
            this.mapOpen.set(true);
          }
        }
      },
      error: (error: unknown) => {
        if (error instanceof ApiFailure && error.isMissingEndpoint) {
          this.unavailable.set(true);
        } else if (polling) {
          this.error.set(messageFor(error));
        }
      },
    });
  }

  private schedulePoll(id: string): void {
    this.stopPolling();
    if (Date.now() >= this.pollUntil) {
      this.pollUntil = 0;
      return;
    }
    this.pollTimer = setTimeout(() => this.load(id, true), POLL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }
}
