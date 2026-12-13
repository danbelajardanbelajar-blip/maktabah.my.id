import { useMemo, useRef, useState } from 'react';
import { nextSort, sortRows, type SortAccessors, type SortState } from './table-sort';

/** Client-side column sorting. For server-paged tables it orders the rows of the current page. */
export function useTableSort<T>(rows: readonly T[], accessors: SortAccessors<T>) {
  const [sort, setSort] = useState<SortState>(null);
  const accessorsRef = useRef(accessors);
  accessorsRef.current = accessors;
  const sorted = useMemo(() => sortRows(rows, sort, accessorsRef.current), [rows, sort]);
  return { sorted, sort, toggleSort: (key: string) => setSort(current => nextSort(current, key)) };
}
