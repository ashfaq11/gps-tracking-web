import { Injectable, inject, signal } from '@angular/core';
import { EMPTY, expand, reduce } from 'rxjs';
import { ApiService } from './api.service';
import { fixTime, istDayStart, trackSummary } from './format';
import { Fix } from './models';

export type TodayStats = ReturnType<typeof trackSummary>;

/** Asked for again after this long: today's figures grow while a vehicle drives. */
const TODAY_TTL_MS = 60_000;
/** The server's page size cap, and enough pages for a busy day. */
const PAGE = 1000;
const MAX_PAGES = 10;

interface Entry {
  stats: TodayStats;
  /** The IST midnight the figures start at. */
  day: number;
  at: number;
}

/**
 * Today's distance, top speed and GPS signal for vehicles someone clicked, shared by
 * the dashboard and the live map. Shown at once from the last answer, read again after
 * TODAY_TTL_MS, never shown on a later day (after midnight IST they are yesterday's), and
 * a failed read is tried again on the next ask. They used to be fetched once per page
 * visit (stuck for as long as the page stayed open), from only the newest 500 fixes of
 * the day, and never retried after a failure.
 */
@Injectable({ providedIn: 'root' })
export class TodayStatsStore {
  private readonly api = inject(ApiService);
  private readonly entries = signal<Record<string, Entry>>({});
  private readonly inFlight = new Set<string>();

  /** Today's figures for `deviceId` if known (and still today's). */
  get(deviceId: string): TodayStats | null {
    const entry = this.entries()[deviceId];
    return entry && entry.day === istDayStart().getTime() ? entry.stats : null;
  }

  /** Read today's figures unless a fresh answer is already here or on its way. */
  load(deviceId: string): void {
    const day = istDayStart();
    const entry = this.entries()[deviceId];
    if (this.inFlight.has(deviceId) || (entry && entry.day === day.getTime() && Date.now() - entry.at < TODAY_TTL_MS)) {
      return;
    }
    this.inFlight.add(deviceId);
    // The whole day by the tracker's time, a page at a time (each page ends at the oldest fix time).
    const since = day.toISOString();
    this.api
      .history(deviceId, PAGE, since, undefined, true)
      .pipe(
        expand((page, index) =>
          page.length < PAGE || index + 1 >= MAX_PAGES
            ? EMPTY
            : this.api.history(deviceId, PAGE, since, fixTime(page[page.length - 1]), true),
        ),
        reduce((all, page) => {
          const ids = new Set(all.map((fix) => fix.id));
          return all.concat(page.filter((fix) => !ids.has(fix.id)));
        }, [] as Fix[]),
      )
      .subscribe({
      next: (fixes) => {
        this.inFlight.delete(deviceId);
        this.entries.update((all) => ({ ...all, [deviceId]: { stats: trackSummary(fixes), day: day.getTime(), at: Date.now() } }));
      },
      // The card keeps what it had; the next ask tries again.
      error: () => this.inFlight.delete(deviceId),
    });
  }
}
