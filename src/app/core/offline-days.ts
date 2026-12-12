/**
 * History days opened in this browser, kept for OFFLINE_DAYS so History opens
 * at once (and with no connection) on a day seen before -- the Android app's
 * OfflineDb, on the web. Nothing extra is fetched: only what History already
 * loaded is saved.
 *
 * IndexedDB, not localStorage: a busy vehicle's day is thousands of fixes.
 * Keys start with the account id (a shared browser must not show one user
 * another's history), older days go at each open, and sign-out clears it all.
 * Every call tolerates storage being unavailable (private mode, old browser):
 * History then just loads live.
 */

/** Days of history kept, today included. */
export const OFFLINE_DAYS = 7;
/** A past day saved this long after it ended is settled: shown from the copy, no request. */
export const PAST_DAY_SETTLED_MS = 60 * 60_000;

const DB_NAME = 'gps-offline';
const STORE = 'days';

export interface StoredDay<T> {
  savedAt: number;
  value: T;
}

interface Row {
  key: string;
  /** yyyy-mm-dd, so "older than" is a string comparison. */
  day: string;
  savedAt: number;
  value: unknown;
}

/** False where the browser has no IndexedDB (and in unit tests): callers then skip the saved copy. */
export function offlineAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

let opening: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  opening ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('day', 'day');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | null> {
  return db().then(
    (d) =>
      new Promise<T | null>((resolve) => {
        if (!d) {
          resolve(null);
          return;
        }
        try {
          const tx = d.transaction(STORE, mode);
          const req = work(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req ? req.result : null);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

/** `kind` keeps a day's route, timeline and the fleet's report apart. */
export function offlineKey(userId: number, kind: string, deviceId: string, day: string): string {
  return `${userId}|${kind}|${deviceId}|${day}`;
}

/** The oldest day kept, as yyyy-mm-dd, when today is `today`. */
export function oldestKeptDay(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (OFFLINE_DAYS - 1));
  return d.toISOString().slice(0, 10);
}

export function loadDay<T>(key: string): Promise<StoredDay<T> | null> {
  return run<Row | undefined>('readonly', (s) => s.get(key)).then((row) =>
    row ? { savedAt: row.savedAt, value: row.value as T } : null,
  );
}

/** Saved only while `day` is inside the window that ends on `today`. */
export function saveDay(
  key: string,
  day: string,
  today: string,
  value: unknown,
  now = Date.now(),
): Promise<void> {
  if (day < oldestKeptDay(today) || day > today) {
    return Promise.resolve();
  }
  const row: Row = { key, day, savedAt: now, value };
  return run('readwrite', (s) => {
    s.put(row);
  }).then(() => undefined);
}

/** Deletes every day older than the window. */
export function pruneDays(today: string): Promise<void> {
  return run('readwrite', (s) => {
    s.index('day').openCursor(IDBKeyRange.upperBound(oldestKeptDay(today), true)).onsuccess = (
      e,
    ) => {
      const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
  }).then(() => undefined);
}

/** Sign-out: every account's saved days go. */
export function clearDays(): Promise<void> {
  return run('readwrite', (s) => {
    s.clear();
  }).then(() => undefined);
}

/** True when a copy of past `day` was saved at least PAST_DAY_SETTLED_MS after it ended (IST). */
export function isSettled(day: string, today: string, savedAt: number): boolean {
  if (day >= today) {
    return false;
  }
  // The IST day ends at 18:30 UTC of the same date.
  const end = Date.parse(`${day}T18:30:00Z`);
  return savedAt >= end + PAST_DAY_SETTLED_MS;
}
