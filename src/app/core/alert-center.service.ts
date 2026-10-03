import { Injectable, computed, signal } from '@angular/core';

const HISTORY_KEY = 'gps.alerts.history';
const KINDS_KEY = 'gps.alerts.kinds';
/** Enough for a day of a small fleet; older ones belong to the reports. */
const MAX_HISTORY = 50;

export type AlertKind = 'motion' | 'ignition' | 'geofence';

/** How an alert is tinted: something began, something ended. */
export type AlertTone = 'on' | 'off';

export interface AlertEntry {
  id: number;
  kind: AlertKind;
  tone: AlertTone;
  deviceId: string;
  text: string;
  /** When the event happened (epoch ms), not when it was announced. */
  at: number;
  read: boolean;
}

/**
 * The in-app notification panel's contents, and which kinds of alert the
 * user wants at all.
 *
 * A phone's notification tray forgets an alert the moment it is swiped
 * away, and a pop-up is gone in seconds; this is the list that is still
 * there afterwards. Per browser, like every other personal preference here
 * (theme, language) -- it is a record of what *this* app announced, not a
 * server-side event log, which the reports already are.
 *
 * The per-kind switches gate everything downstream of detection: a kind
 * that is off produces no pop-up, no tray notification and no entry here.
 */
@Injectable({ providedIn: 'root' })
export class AlertCenter {
  private readonly entries = signal<AlertEntry[]>(restoreHistory());
  private readonly kinds = signal<Record<AlertKind, boolean>>(restoreKinds());

  /** Newest first. */
  readonly history = this.entries.asReadonly();
  readonly unread = computed(() => this.entries().filter((entry) => !entry.read).length);

  wants(kind: AlertKind): boolean {
    return this.kinds()[kind];
  }

  setWanted(kind: AlertKind, value: boolean): void {
    this.kinds.update((kinds) => ({ ...kinds, [kind]: value }));
    write(KINDS_KEY, this.kinds());
  }

  add(alert: Omit<AlertEntry, 'id' | 'read'>): AlertEntry {
    // Ids only need to be unique within the list, and must survive a
    // restart without colliding with the ones restored from storage.
    const id = this.entries().reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
    const entry: AlertEntry = { ...alert, id, read: false };
    this.entries.update((list) => [entry, ...list].slice(0, MAX_HISTORY));
    write(HISTORY_KEY, this.entries());
    return entry;
  }

  markAllRead(): void {
    if (!this.unread()) {
      return;
    }
    this.entries.update((list) => list.map((entry) => ({ ...entry, read: true })));
    write(HISTORY_KEY, this.entries());
  }

  clear(): void {
    this.entries.set([]);
    write(HISTORY_KEY, []);
  }
}

function restoreHistory(): AlertEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as AlertEntry[]).slice(0, MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function restoreKinds(): Record<AlertKind, boolean> {
  const all = { motion: true, ignition: true, geofence: true };
  try {
    const parsed = JSON.parse(localStorage.getItem(KINDS_KEY) ?? '{}') as Partial<
      Record<AlertKind, boolean>
    >;
    return {
      motion: parsed.motion ?? all.motion,
      ignition: parsed.ignition ?? all.ignition,
      geofence: parsed.geofence ?? all.geofence,
    };
  } catch {
    return all;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private browsing; the list lasts for this tab */
  }
}
