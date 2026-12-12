import { DestroyRef, Injectable, effect, inject, signal, untracked } from '@angular/core';
import { auditTime } from 'rxjs';

import { AlertCenter } from './alert-center.service';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { LiveSocket } from './live-socket.service';
import { ServerAlert } from './models';

const CURSOR_KEY = 'gps.alerts.cursor';
const POLL_MS = 30_000;
/** A check follows a live position (at most one per this). The timer is the
 * rest: a stop is announced by the server's clock three minutes after the
 * vehicle last moved, with no position to follow, so it must look on its own --
 * every POLL_MS while the live socket is down, and only after LIVE_FALLBACK_MS
 * without a check while it is up. */
const LIVE_GAP_MS = 30_000;
const LIVE_FALLBACK_MS = 90_000;
/** A check that finds nothing leaves the unread count as it was, unless it was
 * read on another device: re-read it then at most this often. */
const UNREAD_EVERY_MS = 5 * 60_000;
/** Catching up after the app was closed: announce at most this many, the
 * newest -- the rest are in the history. */
const MAX_CATCH_UP = 3;

/**
 * New alerts while the app is open: asks the server's history for anything
 * newer than the last alert it has seen and hands those to the app shell
 * as a batch -- the pop-up, the sound, and on Android the tray entry.
 *
 * The alerts are found by the server (database triggers), once, so what is
 * announced here is exactly what the history holds -- never more, never less.
 * The last seen id is kept per browser, so reopening the app announces a few
 * of what happened while it was closed.
 */
@Injectable({ providedIn: 'root' })
export class AlertFeed {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly live = inject(LiveSocket);
  private readonly center = inject(AlertCenter);

  /** The latest batch of new alerts, oldest first. Replaced, never appended
   * to -- the app shell announces each batch once. */
  readonly batch = signal<readonly ServerAlert[]>([]);

  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private checkedAt = 0;
  private unreadAt = 0;
  private cursor: number | null = restore();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
    const positions = this.live.fixes$.pipe(auditTime(LIVE_GAP_MS)).subscribe(() => {
      if (this.timer && this.visible()) {
        this.check();
      }
    });
    inject(DestroyRef).onDestroy(() => positions.unsubscribe());
    effect(() => {
      const watching = this.auth.isAuthenticated();
      untracked(() => (watching ? this.start() : this.stop()));
    });
  }

  private start(): void {
    if (this.timer) {
      return;
    }
    this.check();
    this.timer = setInterval(() => {
      const quietFor = Date.now() - this.checkedAt;
      if (this.visible() && (!this.live.connected() || quietFor >= LIVE_FALLBACK_MS)) {
        this.check();
      }
    }, POLL_MS);
  }

  private stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.batch.set([]);
    this.cursor = null;
    write(null);
  }

  private visible(): boolean {
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  }

  /** One look: the first only notes where the history stands (it is not
   * news); each later one announces what is new. */
  private check(): void {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.checkedAt = Date.now();
    const after = this.cursor;
    this.api.alerts({ afterId: after ?? undefined, size: after === null ? 1 : 50 }).subscribe({
      next: (page) => {
        this.busy = false;
        const newest = page.entries.reduce((max, a) => Math.max(max, a.id), after ?? 0);
        if (after === null) {
          this.cursor = newest;
          write(newest);
          this.unreadAt = Date.now();
          this.center.refresh();
          return;
        }
        if (!page.entries.length) {
          if (Date.now() - this.unreadAt >= UNREAD_EVERY_MS) {
            this.unreadAt = Date.now();
            this.center.refreshUnread();
          }
          return;
        }
        this.cursor = newest;
        write(newest);
        // Newest first from the API; announced oldest first.
        this.batch.set(page.entries.filter((a) => a.id > after).slice(0, MAX_CATCH_UP).reverse());
        this.unreadAt = Date.now();
        this.center.refresh();
      },
      error: () => {
        this.busy = false;
      },
    });
  }
}

function restore(): number | null {
  try {
    const raw = localStorage.getItem(CURSOR_KEY);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function write(value: number | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(CURSOR_KEY);
    } else {
      localStorage.setItem(CURSOR_KEY, String(value));
    }
  } catch {
    /* private browsing; kept for this tab */
  }
}
