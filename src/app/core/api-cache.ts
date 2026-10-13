import { Injectable } from '@angular/core';
import { Observable, catchError, shareReplay, throwError } from 'rxjs';

interface Entry {
  at: number;
  value$: Observable<unknown>;
}

/**
 * A short-lived memory of API answers, so moving between screens does not
 * ask the server the same question again a few seconds later.
 *
 * Keyed by what a screen means ("the 24-hour trip report"), not by URL: a
 * rolling window's URL changes every millisecond (`until=now`), while its
 * answer is good for a minute. Two screens asking at once share one
 * request -- the answer is replayed to both.
 *
 * Nothing here is written to disk, a failed request is never remembered,
 * and sign-out clears everything, so one account never sees another's.
 */
@Injectable({ providedIn: 'root' })
export class ApiCache {
  private readonly entries = new Map<string, Entry>();

  /** `request()`'s answer, reused while under `ttlMs` old. */
  get<T>(key: string, ttlMs: number, request: () => Observable<T>): Observable<T> {
    const hit = this.entries.get(key);
    if (hit && Date.now() - hit.at < ttlMs) {
      return hit.value$ as Observable<T>;
    }
    this.prune();
    const entry: Entry = { at: Date.now(), value$: new Observable<T>() };
    entry.value$ = request().pipe(
      catchError((error: unknown) => {
        // Only forget it if nothing newer has replaced it meanwhile.
        if (this.entries.get(key) === entry) {
          this.entries.delete(key);
        }
        return throwError(() => error);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.entries.set(key, entry);
    return entry.value$ as Observable<T>;
  }

  /** Forget every answer whose key starts with `prefix` -- after a write
   * that changes them (a geofence edited, say). */
  invalidate(prefix: string): void {
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
  }

  /** Drop answers no screen could still reuse, so a long session (every
   * date anyone picked on a report, kept forever) does not grow without
   * bound. No caller asks for more than CLOSED_TTL_MS, so past MAX_TTL_MS
   * an answer can never be reused. */
  private prune(now = Date.now()): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.at >= MAX_TTL_MS) {
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

/** How long an answer about a window that ends now stays good: new fixes
 * keep landing, so not long -- but a minute is far less than anyone would
 * notice on a report, and screen hops within it cost nothing. */
export const RECENT_TTL_MS = 60_000;
/** A window already over (yesterday, a past date) cannot change -- apart
 * from a late buffered upload, which this length still picks up soon. */
export const CLOSED_TTL_MS = 10 * 60_000;
/** The longest TTL any caller uses -- see prune(). */
const MAX_TTL_MS = 30 * 60_000;
