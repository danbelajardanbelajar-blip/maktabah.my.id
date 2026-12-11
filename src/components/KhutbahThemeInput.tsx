import React, { useEffect, useId, useRef, useState } from 'react';
import { Lightbulb, Loader2 } from 'lucide-react';
import type { KhutbahLanguage, KhutbahType } from '../lib/khutbah';
import { highlightParts } from '../lib/khutbah-suggest';

interface Suggestion { theme: string; title: string; kind: string; kindLabel: string; language: string; url: string; bookId: number | null; year: number | null }

/**
 * Theme field of "Buat Khutbah" with a list of themes from the NU Online khutbah collection that fit what is typed
 * (words, word roots, the word being typed, spelling variants, small typos). Arrow keys move, Enter picks, Escape closes.
 */
export default function KhutbahThemeInput({ value, onChange, onBlur, type, language, invalid, className }: {
  value: string;
  onChange: (theme: string) => void;
  onBlur: () => void;
  type: KhutbahType;
  language: KhutbahLanguage;
  invalid: boolean;
  className: string;
}) {
  const listId = useId();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  // Suggestions follow typing only; a picked theme does not reopen the list.
  const typed = useRef(false);

  useEffect(() => {
    const q = value;
    if (!typed.current || q.trim().length < 2) { setItems([]); setLoading(false); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ q, type, language });
        const response = await fetch(`/api/khutbah/nu-online/suggest?${params}`, { signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        setItems(data.status === 'success' && Array.isArray(data.results) ? data.results : []);
        setActive(-1);
      } catch { /* no suggestions: the field still works as a plain input */ }
      if (!controller.signal.aborted) setLoading(false);
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [value, type, language]);

  const pick = (item: Suggestion) => {
    typed.current = false;
    onChange(item.theme);
    setItems([]);
    setOpen(false);
  };
  const shown = open && items.length > 0;
  const key = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && shown) { event.preventDefault(); setOpen(false); return; }
    if (!items.length) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(i => (i + 1) % items.length); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive(i => (i <= 0 ? items.length : i) - 1); }
    else if (event.key === 'Enter' && shown && active >= 0) { event.preventDefault(); pick(items[active]); }
  };

  return (
    <div className="relative">
      <input id="khutbah-theme" required aria-required="true" aria-invalid={invalid} minLength={3} maxLength={150} autoComplete="off"
        role="combobox" aria-expanded={shown} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
        className={className} value={value} placeholder="Contoh: Menjaga amanah"
        onChange={e => { typed.current = true; setOpen(true); onChange(e.target.value); }}
        onFocus={() => { if (items.length) setOpen(true); }}
        onBlur={() => { setOpen(false); onBlur(); }}
        onKeyDown={key} />
      {loading && <Loader2 size={16} className="absolute right-3 top-1/2 mt-0.5 -translate-y-1/2 animate-spin opacity-50" aria-hidden="true" />}
      {shown && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-black/15 bg-white text-gray-900 shadow-xl">
          <p className="flex items-center gap-1.5 border-b border-black/10 px-3 py-1.5 text-xs font-normal opacity-70"><Lightbulb size={13} />Saran tema dari khutbah NU Online</p>
          <ul id={listId} role="listbox" aria-label="Saran tema khutbah" className="max-h-80 overflow-y-auto py-1">
            {items.map((item, i) => (
              <li key={item.url} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                onMouseDown={e => e.preventDefault()} onClick={() => pick(item)} onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3 py-2 font-normal ${i === active ? 'bg-[var(--app-primary)]/10' : ''}`}>
                <span className="block text-sm" dir="auto">
                  {highlightParts(item.theme, value).map((part, n) => part.hit ? <strong key={n} className="font-bold text-[var(--app-primary)]">{part.text}</strong> : <React.Fragment key={n}>{part.text}</React.Fragment>)}
                </span>
                <span className="block text-xs opacity-60">{item.kindLabel}{item.language !== 'indonesia' ? ` · Bahasa ${item.language[0].toUpperCase()}${item.language.slice(1)}` : ''}{item.year ? ` · ${item.year}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
