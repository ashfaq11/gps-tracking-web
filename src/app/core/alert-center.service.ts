import { Injectable, inject, signal } from '@angular/core';

import { AlertKind } from './alert-text';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { loadAlertsSnapshot, saveAlertsSnapshot } from './fleet-snapshot';
import { ServerAlert } from './models';

const KINDS_KEY = 'gps.alerts.kinds';
/** The panel behind the bell shows this many; the history page has the rest. */
const PANEL_SIZE = 30;

export type { AlertKind } from './alert-text';

/**
 * The bell's contents, and which kinds of alert the user wants announced.
 *
 * The list is the server's alerts history (GET /alerts), not something this
 * browser keeps for itself: it is the same on every device, it survives a
 * restart and a reinstall, it holds what happened while the app was closed,
 * and it cannot be cleared -- there is no "clear" and no delete. The unread
 * count is the server's too, per account, so reading it here clears it in
 * the app.
 *
 * The per-kind switches only gate what is *announced* (pop-up, sound, tray);
 * the history keeps every alert whatever they say.
 */
@Injectable({ providedIn: 'root' })
export class AlertCenter {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly rows = signal<ServerAlert[]>(this.restoredAlerts());
  private readonly seenId = signal(0);
  private readonly unreadCount = signal(0);
  private readonly kinds = signal<Record<AlertKind, boolean>>(restoreKinds());

  /** The newest alerts, newest first. */
  readonly latest = this.rows.asReadonly();
  /** The newest alert id this account has read. */
  readonly seen = this.seenId.asReadonly();
  readonly unread = this.unreadCount.asReadonly();

  wants(kind: AlertKind): boolean {
    return this.kinds()[kind];
  }

  setWanted(kind: AlertKind, value: boolean): void {
    this.kinds.update((kinds) => ({ ...kinds, [kind]: value }));
    write(KINDS_KEY, this.kinds());
  }

  /** The last alerts this account loaded (see fleet-snapshot.ts), so the bell is not empty with no connection. */
  private restoredAlerts(): ServerAlert[] {
    const userId = this.auth.current()?.userId;
    return (userId === undefined ? null : loadAlertsSnapshot(userId)) ?? [];
  }

  /** Re-reads the newest alerts and the unread count. */
  refresh(): void {
    this.api.alerts({ size: PANEL_SIZE }).subscribe({
      next: (page) => {
        this.rows.set(page.entries);
        const userId = this.auth.current()?.userId;
        if (userId !== undefined) {
          saveAlertsSnapshot(userId, page.entries);
        }
      },
      // Offline or failing: the alerts already shown (or restored) stay.
      error: () => {},
    });
    this.refreshUnread();
  }

  refreshUnread(): void {
    this.api.alertsUnread().subscribe({
      next: (state) => {
        this.unreadCount.set(state.unread);
        this.seenId.set(state.seen_id);
      },
      error: () => {},
    });
  }

  /** Read once looked at: everything up to the newest alert shown. */
  markAllRead(): void {
    const newest = this.rows()[0]?.id;
    if (newest === undefined || (!this.unreadCount() && newest <= this.seenId())) {
      return;
    }
    this.api.markAlertsSeen(newest).subscribe({
      next: (state) => {
        this.unreadCount.set(state.unread);
        this.seenId.set(state.seen_id);
      },
      error: () => {},
    });
  }

  /** Signing out: the next account must not see this one's alerts. */
  reset(): void {
    this.rows.set([]);
    this.unreadCount.set(0);
    this.seenId.set(0);
  }
}

function restoreKinds(): Record<AlertKind, boolean> {
  const all = { motion: true, ignition: true, geofence: true, overspeed: true, harsh: true, power: true };
  try {
    const parsed = JSON.parse(localStorage.getItem(KINDS_KEY) ?? '{}') as Partial<
      Record<AlertKind, boolean>
    >;
    return {
      motion: parsed.motion ?? all.motion,
      ignition: parsed.ignition ?? all.ignition,
      geofence: parsed.geofence ?? all.geofence,
      overspeed: parsed.overspeed ?? all.overspeed,
      harsh: parsed.harsh ?? all.harsh,
      power: parsed.power ?? all.power,
    };
  } catch {
    return all;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private browsing; the choice lasts for this tab */
  }
}
