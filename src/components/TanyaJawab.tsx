import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Loader2, MessagesSquare, Search } from 'lucide-react';

interface Question { pageId: number; question: string }
interface Book { bookId: number; title: string; category: string | null; author: string | null; pairs: number; firstPage: number | null; questions: Question[] }
interface Page { items: Book[]; total: number; page: number; pageSize: number; totalBooks: number; totalPairs: number; scan: { running: boolean; scanned: number; pending: number | null } }
interface Filters { q: string; sort: 'pairs' | 'title'; page: number }

const number = (value: number) => value.toLocaleString('id-ID');
// Opening a question replaces this page with the reader; keep the last page for the way back.
let last: { filters: Filters; data: Page } | null = null;

/** Books whose text has a "Pertanyaan" line followed by a "Jawaban" line, indexed by the server (qa-index.js). */
export default function TanyaJawab({ readBook }: { readBook: (bookId: number, pageId?: number) => void }) {
  const [filters, setFilters] = useState<Filters>(last?.filters ?? { q: '', sort: 'pairs', page: 1 });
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
      const params = new URLSearchParams({ page: String(next.page), sort: next.sort });
      if (next.q) params.set('q', next.q);
      const response = await fetch(`/api/tanya-jawab?${params}`, { signal: controller.signal });
      const body = await response.json();
      if (request.current !== controller) return;
      if (body.status !== 'success') { setError(body.message || 'Daftar Tanya Jawab belum dapat dimuat.'); return; }
      const page: Page = { items: body.items || [], total: body.total || 0, page: body.page || 1, pageSize: body.pageSize || 20, totalBooks: body.totalBooks || 0, totalPairs: body.totalPairs || 0, scan: body.scan || { running: false, scanned: 0, pending: null } };
      setData(page);
      last = { filters: { ...next, page: page.page }, data: page };
    } catch {
      if (request.current === controller && !controller.signal.aborted) setError('Daftar Tanya Jawab belum dapat dimuat. Periksa koneksi lalu coba lagi.');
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

  return (
    <section aria-labelledby="tanya-jawab-heading" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
      <div className="space-y-2">
        <h1 id="tanya-jawab-heading" ref={top} className="text-3xl font-bold text-[var(--app-primary)] flex items-center gap-2"><MessagesSquare size={28} />Tanya Jawab</h1>
        <p className="opacity-80">Kitab dan dokumen di Maktabah yang memuat tanya jawab: bagian berawalan <strong>Pertanyaan</strong> yang kemudian diikuti bagian berawalan <strong>Jawaban</strong>. Klik sebuah pertanyaan untuk langsung membuka halamannya di reader.</p>
        {data && <p className="text-sm opacity-70">{number(data.totalBooks)} kitab memuat {number(data.totalPairs)} tanya jawab.{data.scan.running ? ` Pemindaian perpustakaan sedang berjalan (${number(data.scan.scanned)}${data.scan.pending !== null ? ` dari ${number(data.scan.pending)}` : ''} kitab diperiksa); daftar bertambah otomatis.` : ''}</p>}
      </div>

      <form role="search" onSubmit={event => { event.preventDefault(); change({ q: query.trim() }); }} className="rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 shadow-sm space-y-3">
        <label className="block">
          <span className="text-sm font-semibold">Cari judul kitab atau isi pertanyaan</span>
          <div className="mt-1 flex gap-2">
            <input type="search" value={query} maxLength={150} onChange={event => setQuery(event.target.value)} placeholder="mis. zakat, shalat jamak, jual beli"
              className="min-w-0 flex-1 rounded-xl border border-black/15 bg-transparent px-3 py-2 min-h-11" />
            <button type="submit" className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] px-4 py-2 font-semibold text-white min-h-11"><Search size={18} />Cari</button>
          </div>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold">Urutkan
            <select value={filters.sort} onChange={event => change({ sort: event.target.value === 'title' ? 'title' : 'pairs' })} className="ml-2 rounded-lg border border-black/15 bg-transparent px-2 py-1.5 min-h-11">
              <option value="pairs">Tanya jawab terbanyak</option>
              <option value="title">Judul (A–Z)</option>
            </select>
          </label>
          {filters.q && <button type="button" onClick={() => { setQuery(''); change({ q: '' }); }} className="text-sm font-semibold text-[var(--app-primary)] underline min-h-11">Hapus pencarian</button>}
        </div>
      </form>

      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && !data && <p role="status" className="flex items-center gap-2 opacity-70"><Loader2 size={18} className="animate-spin" />Memuat daftar Tanya Jawab…</p>}

      {data && <div aria-busy={loading} className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
        <p role="status" className="text-sm opacity-70">{data.total ? `${number(data.total)} kitab${filters.q ? ' cocok' : ''} · halaman ${data.page} dari ${pages}` : filters.q ? 'Tidak ada kitab atau pertanyaan yang cocok. Coba kata lain.' : data.scan.running ? 'Perpustakaan sedang dipindai; daftar akan muncul sebentar lagi.' : 'Belum ada kitab yang memuat tanya jawab.'}</p>
        <ul className="space-y-3">
          {data.items.map(book => <BookCard key={book.bookId} book={book} query={filters.q} readBook={readBook} />)}
        </ul>
        {pages > 1 && <nav aria-label="Halaman daftar Tanya Jawab" className="flex items-center justify-between gap-3">
          <button type="button" disabled={loading || data.page <= 1} onClick={() => goPage(data.page - 1)} className="flex items-center gap-1 rounded-xl border border-[var(--app-primary)] px-4 py-2 font-semibold text-[var(--app-primary)] disabled:opacity-40 min-h-11"><ChevronLeft size={18} />Sebelumnya</button>
          <span className="text-sm opacity-70">{data.page} / {pages}</span>
          <button type="button" disabled={loading || data.page >= pages} onClick={() => goPage(data.page + 1)} className="flex items-center gap-1 rounded-xl border border-[var(--app-primary)] px-4 py-2 font-semibold text-[var(--app-primary)] disabled:opacity-40 min-h-11">Berikutnya<ChevronRight size={18} /></button>
        </nav>}
      </div>}
    </section>
  );
}

function ReadLink({ bookId, pageId, readBook, className, children }: { bookId: number; pageId?: number | null; readBook: (bookId: number, pageId?: number) => void; className: string; children: ReactNode }) {
  return <a href={`#/read/${bookId}/${pageId ?? 1}`} dir="auto" className={className}
    onClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) { event.preventDefault(); readBook(bookId, pageId ?? undefined); } }}>{children}</a>;
}

function BookCard({ book, query, readBook }: { book: Book; query: string; readBook: (bookId: number, pageId?: number) => void }) {
  const [all, setAll] = useState<Question[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = open && all ? all : book.questions;
  const more = book.pairs > book.questions.length || Boolean(query);

  const toggle = async () => {
    if (open) { setOpen(false); return; }
    if (all) { setOpen(true); return; }
    setBusy(true); setError('');
    try {
      const body = await (await fetch(`/api/tanya-jawab/${book.bookId}`)).json();
      if (body.status !== 'success') throw new Error(body.message);
      setAll(body.questions || []); setOpen(true);
    } catch { setError('Daftar pertanyaan belum dapat dimuat.'); }
    finally { setBusy(false); }
  };

  return (
    <li className="rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 shadow-sm space-y-2">
      <h2 className="text-lg font-bold leading-snug">
        <ReadLink bookId={book.bookId} pageId={book.firstPage} readBook={readBook} className="hover:text-[var(--app-primary)] hover:underline">{book.title}</ReadLink>
      </h2>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-75">
        <span className="rounded-full bg-[var(--app-primary)]/10 px-2 py-0.5 font-semibold text-[var(--app-primary)]">{number(book.pairs)} tanya jawab</span>
        {book.category && <span dir="auto">{book.category}</span>}
        {book.author && <span dir="auto">oleh {book.author}</span>}
      </p>
      {shown.length > 0 && <ol className="space-y-1.5 text-sm">
        {shown.map((item, index) => (
          <li key={`${item.pageId}:${index}`} className="flex gap-2">
            <span aria-hidden="true" className="shrink-0 font-semibold text-[var(--app-primary)]">T</span>
            <ReadLink bookId={book.bookId} pageId={item.pageId} readBook={readBook} className="hover:text-[var(--app-primary)] hover:underline">{item.question}</ReadLink>
          </li>
        ))}
      </ol>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-x-5">
        <ReadLink bookId={book.bookId} pageId={book.firstPage} readBook={readBook} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11"><BookOpen size={16} />Buka kitab</ReadLink>
        {more && <button type="button" onClick={() => void toggle()} aria-expanded={open} disabled={busy} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11 disabled:opacity-50">
          {busy ? <Loader2 size={16} className="animate-spin" /> : open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {open ? 'Ringkas' : `Lihat semua pertanyaan${book.pairs > 200 ? ' (200 pertama)' : ''}`}
        </button>}
      </div>
    </li>
  );
}
