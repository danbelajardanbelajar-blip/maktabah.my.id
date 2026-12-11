import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, Loader2, Search } from 'lucide-react';
import NuKhutbahReader from './NuKhutbahReader';
import { pushLocation, previousLocation } from '../lib/back-navigation';
import { nuKhutbahReaderHash, nuKhutbahUrlFromSlug } from '../lib/nu-khutbah';

interface Item { url: string; title: string; kind: string; language: string; author: string | null; publishedAt: string | null; excerpt: string }
interface Page { items: Item[]; total: number; page: number; pageSize: number; stored: number; ready: number }
interface Filters { q: string; kind: string; language: string; page: number }

const KINDS: [string, string][] = [['', 'Semua jenis'], ['jumat', 'Jumat'], ['fitri', 'Idul Fitri'], ['adha', 'Idul Adha'], ['nikah', 'Nikah']];
const LANGUAGES: [string, string][] = [['', 'Semua bahasa'], ['indonesia', 'Indonesia'], ['jawa', 'Jawa'], ['sunda', 'Sunda'], ['madura', 'Madura'], ['daerah', 'Bahasa daerah lain']];
const label = (list: [string, string][], value: string) => list.find(([key]) => key === value)?.[1] || value;
const date = (value: string | null) => {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};
const number = (value: number) => value.toLocaleString('id-ID');

// Opening a khutbah leaves for NU Online; keep the last page for the way back.
let last: { filters: Filters; data: Page } | null = null;

const readingNow = () => nuKhutbahUrlFromSlug(new URLSearchParams(window.location.hash.split('?')[1] || '').get('baca'));

/** The list of khutbah, or one khutbah in the reader when the address names it (?baca=slug). */
export default function NuKhutbahList() {
  const [reading, setReading] = useState(readingNow);
  useEffect(() => {
    const update = () => setReading(readingNow());
    for (const name of ['hashchange', 'popstate', 'maktabah:navigate', 'maktabah:location']) window.addEventListener(name, update);
    return () => { for (const name of ['hashchange', 'popstate', 'maktabah:navigate', 'maktabah:location']) window.removeEventListener(name, update); };
  }, []);
  const open = (url: string) => { window.history.replaceState({ ...window.history.state, scrollY: window.scrollY }, ''); pushLocation(nuKhutbahReaderHash(url)); };
  const back = () => {
    if (previousLocation(window.history.state, window.location.href)) { window.history.back(); return; }
    window.history.replaceState(null, '', '#/khutbah-nu-online');
    window.dispatchEvent(new Event('maktabah:navigate'));
  };
  return reading ? <NuKhutbahReader url={reading} onBack={back} /> : <KhutbahList open={open} />;
}

function KhutbahList({ open }: { open: (url: string) => void }) {
  const [filters, setFilters] = useState<Filters>(last?.filters ?? { q: '', kind: '', language: '', page: 1 });
  const [query, setQuery] = useState(filters.q);
  const [data, setData] = useState<Page | null>(last?.data ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const top = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async (next: Filters) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError('');
    try {
      const params = new URLSearchParams({ page: String(next.page) });
      if (next.q) params.set('q', next.q);
      if (next.kind) params.set('kind', next.kind);
      if (next.language) params.set('language', next.language);
      const response = await fetch(`/api/khutbah/nu-online/list?${params}`, { signal: controller.signal });
      const body = await response.json();
      if (request.current !== controller) return;
      if (body.status !== 'success') { setError(body.message || 'Daftar khutbah belum dapat dimuat.'); return; }
      const page: Page = { items: body.items || [], total: body.total || 0, page: body.page || 1, pageSize: body.pageSize || 20, stored: body.stored || 0, ready: body.ready || 0 };
      setData(page);
      last = { filters: { ...next, page: page.page }, data: page };
    } catch {
      if (request.current === controller && !controller.signal.aborted) setError('Daftar khutbah belum dapat dimuat. Periksa koneksi lalu coba lagi.');
    } finally {
      if (request.current === controller) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!last || last.filters !== filters) void load(filters);
    return () => { request.current?.abort(); };
  }, [filters, load]);

  const change = (patch: Partial<Filters>) => setFilters(current => ({ ...current, page: 1, ...patch }));
  const goPage = (page: number) => { setFilters(current => ({ ...current, page })); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filtered = Boolean(filters.q || filters.kind || filters.language);

  return (
    <section aria-labelledby="nu-khutbah-heading" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
      <div className="space-y-2">
        <h1 id="nu-khutbah-heading" ref={top} className="text-3xl font-bold text-[var(--app-primary)]">Khutbah NU Online</h1>
        <p className="opacity-80">Kumpulan khutbah Jumat, Idul Fitri, Idul Adha, dan nikah dari <a href="https://islam.nu.or.id/khutbah" target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--app-primary)] underline">NU Online</a>. Buka <strong>Baca lengkap</strong> untuk membaca naskahnya di sini, lalu salin atau unduh sebagai DOCX/PDF; setiap naskah mencantumkan tautan ke sumber aslinya di NU Online. Khutbah ini juga dipakai sebagai referensi gagasan di halaman Buat Khutbah.</p>
        {data && <p className="text-sm opacity-70">{number(data.stored)} khutbah tercatat, {number(data.ready)} di antaranya sudah bisa dipakai sebagai referensi Buat Khutbah.</p>}
      </div>

      <form role="search" onSubmit={event => { event.preventDefault(); change({ q: query.trim() }); }} className="rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 shadow-sm space-y-3">
        <label className="block">
          <span className="text-sm font-semibold">Cari judul atau isi</span>
          <div className="mt-1 flex gap-2">
            <input type="search" value={query} maxLength={150} onChange={event => setQuery(event.target.value)} placeholder="mis. sabar, bulan Rajab, birrul walidain"
              className="min-w-0 flex-1 rounded-xl border border-black/15 bg-transparent px-3 py-2 min-h-11" />
            <button type="submit" className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] px-4 py-2 font-semibold text-white min-h-11"><Search size={18} />Cari</button>
          </div>
        </label>
        <div className="flex flex-wrap gap-3">
          <label className="text-sm font-semibold">Jenis
            <select value={filters.kind} onChange={event => change({ kind: event.target.value })} className="ml-2 rounded-lg border border-black/15 bg-transparent px-2 py-1.5 min-h-11">
              {KINDS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Bahasa
            <select value={filters.language} onChange={event => change({ language: event.target.value })} className="ml-2 rounded-lg border border-black/15 bg-transparent px-2 py-1.5 min-h-11">
              {LANGUAGES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          {filtered && <button type="button" onClick={() => { setQuery(''); change({ q: '', kind: '', language: '' }); }} className="text-sm font-semibold text-[var(--app-primary)] underline min-h-11">Hapus filter</button>}
        </div>
      </form>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && !data && <p role="status" className="flex items-center gap-2 opacity-70"><Loader2 size={18} className="animate-spin" />Memuat daftar khutbah…</p>}

      {data && <div aria-busy={loading} className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
        <p role="status" className="text-sm opacity-70">{data.total ? `${number(data.total)} khutbah${filtered ? ' cocok' : ''} · halaman ${data.page} dari ${pages}` : filtered ? 'Tidak ada khutbah yang cocok. Coba kata lain atau hapus filter.' : 'Daftar khutbah masih disiapkan server.'}</p>
        <ul className="space-y-3">
          {data.items.map(item => (
            <li key={item.url} className="rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 shadow-sm space-y-2">
              <h2 className="text-lg font-bold leading-snug">
                <a href={nuKhutbahReaderHash(item.url)} onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); open(item.url); } }} className="hover:text-[var(--app-primary)] hover:underline">{item.title}</a>
              </h2>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-75">
                <span className="rounded-full bg-[var(--app-primary)]/10 px-2 py-0.5 font-semibold text-[var(--app-primary)]">{label(KINDS, item.kind)}</span>
                {item.language !== 'indonesia' && <span className="rounded-full bg-black/5 px-2 py-0.5 font-semibold">Bahasa {label(LANGUAGES, item.language)}</span>}
                {date(item.publishedAt) && <span>{date(item.publishedAt)}</span>}
                {item.author && <span>oleh {item.author}</span>}
              </p>
              {item.excerpt && <p className="text-sm opacity-80 line-clamp-3">{item.excerpt}…</p>}
              <div className="flex flex-wrap gap-x-5">
                <a href={nuKhutbahReaderHash(item.url)} onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); open(item.url); } }} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11">
                  <BookOpen size={16} />Baca lengkap
                </a>
                <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11">
                  <ExternalLink size={16} />Baca di NU Online
                </a>
              </div>
            </li>
          ))}
        </ul>
        {pages > 1 && <nav aria-label="Halaman daftar khutbah" className="flex items-center justify-between gap-3">
          <button type="button" disabled={loading || data.page <= 1} onClick={() => goPage(data.page - 1)} className="flex items-center gap-1 rounded-xl border border-[var(--app-primary)] px-4 py-2 font-semibold text-[var(--app-primary)] disabled:opacity-40 min-h-11"><ChevronLeft size={18} />Sebelumnya</button>
          <span className="text-sm opacity-70">{data.page} / {pages}</span>
          <button type="button" disabled={loading || data.page >= pages} onClick={() => goPage(data.page + 1)} className="flex items-center gap-1 rounded-xl border border-[var(--app-primary)] px-4 py-2 font-semibold text-[var(--app-primary)] disabled:opacity-40 min-h-11">Berikutnya<ChevronRight size={18} /></button>
        </nav>}
      </div>}
    </section>
  );
}
