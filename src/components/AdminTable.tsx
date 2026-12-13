import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox } from 'lucide-react';
import type { SortState } from '../lib/table-sort';

/**
 * Shared admin table primitives. Styling lives in index.css (`.admin-table*`, @layer components):
 * sticky header, uniform spacing, selected-row tint, and a card layout below 640px that uses each
 * cell's `data-label`.
 */

export const AdminTable = ({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) => (
  <div className={`admin-table-wrap ${className}`}>
    <table className="admin-table" aria-label={label}>{children}</table>
  </div>
);

type ThProps = {
  children?: React.ReactNode;
  className?: string;
  sortKey?: string;
  sort?: SortState;
  onSort?: (key: string) => void;
};

export const AdminTh = ({ children, className = '', sortKey, sort, onSort }: ThProps) => {
  if (!sortKey || !onSort) return <th scope="col" className={className}>{children}</th>;
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort?.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" className={className} aria-sort={active ? (sort?.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="admin-th-sort" data-active={active || undefined} onClick={() => onSort(sortKey)}>
        <span>{children}</span>
        <Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
};

export const AdminCheckbox = (props: React.InputHTMLAttributes<HTMLInputElement> & { 'aria-label': string }) => (
  <input type="checkbox" {...props} className={`admin-checkbox ${props.className || ''}`} />
);

/** Header cell holding the "select all on this page" checkbox. */
export const AdminSelectTh = (props: React.InputHTMLAttributes<HTMLInputElement> & { 'aria-label': string }) => (
  <th scope="col" className="admin-th-select"><AdminCheckbox {...props} /></th>
);

/** Loading skeleton or empty state spanning the whole table. Renders nothing when rows are shown. */
export const AdminTableStatus = ({ colSpan, loading, empty, emptyText, emptyHint, rows = 5 }: {
  colSpan: number;
  loading: boolean;
  empty: boolean;
  emptyText: string;
  emptyHint?: string;
  rows?: number;
}) => {
  if (loading) {
    return (
      <>
        {Array.from({ length: rows }, (_, row) => (
          <tr key={row} className="admin-table-skeleton" aria-hidden={row > 0 || undefined}>
            {Array.from({ length: colSpan }, (_, col) => (
              <td key={col}>
                {row === 0 && col === 0 && <span className="sr-only" role="status">Memuat data…</span>}
                <span className="admin-skeleton-bar" style={{ width: col === 0 ? '1rem' : `${55 + ((row * 7 + col * 13) % 40)}%` }} />
              </td>
            ))}
          </tr>
        ))}
      </>
    );
  }
  if (!empty) return null;
  return (
    <tr className="admin-table-state">
      <td colSpan={colSpan}>
        <Inbox size={28} aria-hidden="true" />
        <p className="font-semibold text-gray-600">{emptyText}</p>
        {emptyHint && <p className="text-xs text-gray-400">{emptyHint}</p>}
      </td>
    </tr>
  );
};
