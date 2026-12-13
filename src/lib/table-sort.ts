// Pure sorting helpers for admin tables (tested in server/table-sort.test.js).
export type SortDir = 'asc' | 'desc';
export type SortState = { key: string; dir: SortDir } | null;
export type SortAccessors<T> = Record<string, (row: T) => unknown>;

const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });

/** Compares two cell values: empty values always last, numbers numerically, text by locale. */
export function compareValues(a: unknown, b: unknown): number {
  const emptyA = a == null || a === '';
  const emptyB = b == null || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/** Returns a new, stably sorted array; the input is not modified. Empty values stay last in both directions. */
export function sortRows<T>(rows: readonly T[], sort: SortState, accessors: SortAccessors<T>): T[] {
  const get = sort ? accessors[sort.key] : undefined;
  if (!sort || !get) return rows.slice();
  const sign = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: get(row) }))
    .sort((x, y) => {
      const emptyX = x.value == null || x.value === '';
      const emptyY = y.value == null || y.value === '';
      if (emptyX !== emptyY) return emptyX ? 1 : -1;
      return sign * compareValues(x.value, y.value) || x.index - y.index;
    })
    .map(item => item.row);
}

/** Cycles a column: none → ascending → descending → none. */
export function nextSort(current: SortState, key: string): SortState {
  if (!current || current.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}
