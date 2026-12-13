import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, ExternalLink, Loader2, Search, Trash2 } from 'lucide-react';
import type { KhutbahLanguage, KhutbahReference, KhutbahType } from '../lib/khutbah';

interface Item { url: string; bookId: number | null; title: string; language: string; publishedAt: string | null; excerpt: string }
interface Result { key: string; results: Item[]; indexed: number }

// Opening a source replaces this page with the reader; keep the last result for the way back.
let lastResult: Result | null = null;
const date = (value: string | null) => {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};

export default function KhutbahNuReference({ theme, type, language, chosen, onChange, readBook }: {
  theme: string;
  type: KhutbahType;
  language: KhutbahLanguage;
  chosen: KhutbahReference | null;
  onChange: (reference: KhutbahReference | null) => void;
  /** Opens the khutbah in the library reader (the builder keeps its step for the way back). */
  readBook: (bookId: number, pageId: number) => void;
}) {
  const trimmed = theme.trim();
  const key = `${type}:${language}:${trimmed}`;
  const [result, setResult] = useState<Result | null>(lastResult?.key === key ? lastResult : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  const search = useCallback(async () => {
    if (trimmed.length < 3) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams({ theme: trimmed, type, language });
      const response = await fetch(`/api/khutbah/nu-online?${query}`, { signal: controller.signal });
      const data = await response.json();
      if (request.current !== controller) return;
      if (data.status !== 'success') setError(data.message || 'Referensi NU Online belum dapat dicari.');
      else setResult(lastResult = { key, results: data.results || [], indexed: data.indexed || 0 });
    } catch {
      if (request.current === controller && !controller.signal.aborted) setError('Referensi NU Online belum dapat dicari. Periksa koneksi lalu coba lagi.');
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, [trimmed, type, language, key]);

  useEffect(() => {
    if (trimmed.length >= 3 && lastResult?.key !== key) void search();
    return () => { request.current?.abort(); };
  }, [trimmed, key, search]);

  const link = (url: string) => (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11">
      <ExternalLink size={16} />Baca di NU Online
    </a>
  );

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Referensi khutbah NU Online (opsional)</h2>
      <p className="text-sm opacity-70">Khutbah dari NU Online yang temanya mirip. Pilih satu sebagai bahan gagasan dan alur uraian saat menyusun dengan AI. Ayat dan hadis tetap hanya dari pilihan di atas; AI diminta tidak menyalin kalimatnya, dan tautan sumbernya dicantumkan di akhir naskah.</p>

      {chosen && <div className="rounded-xl bg-[var(--app-primary)]/5 p-3 space-y-1">
        <h3 className="font-bold">Referensi terpilih</h3>
        <p className="font-semibold">{chosen.title}</p>
        <div className="flex flex-wrap gap-4">
          {link(chosen.url)}
          <button type="button" onClick={() => onChange(null)} className="flex items-center gap-1.5 text-sm font-semibold text-red-600 min-h-11"><Trash2 size={16} />Hapus</button>
        </div>
      </div>}

      <button type="button" onClick={search} disabled={loading || trimmed.length < 3} className="flex items-center gap-2 rounded-xl border border-[var(--app-primary)] text-[var(--app-primary)] px-4 py-2 font-semibold disabled:opacity-50">
        {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
        {loading ? 'Mencari…' : result ? 'Cari ulang referensi' : 'Cari referensi NU Online'}
      </button>
      {trimmed.length < 3 && <p className="text-sm opacity-70">Isi tema terlebih dahulu.</p>}
      <p className="text-sm"><a href="#/khutbah-nu-online" target="_blank" rel="noopener" className="font-semibold text-[var(--app-primary)] underline">Lihat semua khutbah NU Online</a> <span className="opacity-70">(membuka tab baru)</span></p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {result && !result.results.length && <p className="text-sm opacity-70">
        {result.indexed ? 'Belum ada khutbah NU Online yang judul atau isinya cocok dengan tema ini. Coba kata yang lebih umum.' : 'Daftar khutbah NU Online masih disiapkan server. Coba lagi beberapa saat lagi.'}
      </p>}
      {result?.results.map(item => {
        const active = chosen?.url === item.url;
        return <div key={item.url} className="rounded-xl border border-black/10 p-3 space-y-1">
          <p className="font-semibold">{item.title}</p>
          {item.publishedAt && <p className="text-xs opacity-70">{date(item.publishedAt)}</p>}
          {item.excerpt && <p className="text-sm opacity-80 line-clamp-3">{item.excerpt}…</p>}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {item.bookId && <a href={`#/read/${item.bookId}/1`} onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); readBook(item.bookId!, 1); } }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--app-primary)] px-4 py-2 text-base font-bold text-white shadow-sm hover:brightness-110"><BookOpen size={20} />Buka khutbah ini</a>}
            <button type="button" onClick={() => onChange(active ? null : { url: item.url, title: item.title })}
              className={`flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--app-primary)]/30 px-3 py-2 text-sm font-semibold text-[var(--app-primary)] ${active ? 'bg-[var(--app-primary)]/15' : 'hover:bg-[var(--app-primary)]/5'}`}>
              {active && <Check size={15} />}{active ? 'Sedang dipakai' : 'Jadikan referensi'}
            </button>
            {link(item.url)}
          </div>
        </div>;
      })}
    </div>
  );
}
