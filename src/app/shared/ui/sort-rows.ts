import { Sort } from '@angular/material/sort';

/** How to read a sortable column's value from a row; null and '' sort last either way. */
export type SortAccessors<T> = Record<string, (row: T) => string | number | null | undefined>;

/**
 * The rows in the order a `matSort` header asked for, leaving the input untouched; with no
 * active column (or one without an accessor) the rows come back as given.
 */
export function sortRows<T>(rows: readonly T[], sort: Sort | null, accessors: SortAccessors<T>): T[] {
  const read = sort?.direction ? accessors[sort.active] : undefined;
  if (!sort || !read) {
    return [...rows];
  }
  const sign = sort.direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = read(a);
    const y = read(b);
    const xEmpty = x === null || x === undefined || x === '';
    const yEmpty = y === null || y === undefined || y === '';
    if (xEmpty || yEmpty) {
      return xEmpty === yEmpty ? 0 : xEmpty ? 1 : -1;
    }
    if (typeof x === 'number' && typeof y === 'number') {
      return (x - y) * sign;
    }
    return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * sign;
  });
}
