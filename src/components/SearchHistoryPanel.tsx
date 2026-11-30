import { Search } from 'lucide-react';

interface SearchHistoryPanelProps {
  title: string;
  entries: { query: string; count?: number }[];
  emptyMessage: string;
  onSearch: (query: string) => void;
}

export function SearchHistoryPanel({ title, entries, emptyMessage, onSearch }: SearchHistoryPanelProps) {
  return (
    <div className="min-w-0 rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 shadow-sm sm:p-5">
      <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-gray-700">
        <Search size={17} className="shrink-0 text-[var(--app-primary)]" />
        {title}
      </h3>
      {entries.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {entries.slice(0, 5).map(({ query, count }) => (
            <button key={query} type="button" onClick={() => onSearch(query)} dir="auto"
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-gray-200 bg-white px-3.5 py-1.5 text-start text-sm text-gray-700 shadow-sm transition-all hover:border-[var(--app-primary)] hover:bg-emerald-50/40 hover:text-[var(--app-primary)]">
              <span className="min-w-0 wrap-anywhere">{query}</span>
              {count !== undefined && <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">{count}x</span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm italic text-gray-400">{emptyMessage}</p>
      )}
    </div>
  );
}
