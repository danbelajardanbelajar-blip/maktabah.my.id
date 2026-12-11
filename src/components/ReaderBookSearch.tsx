import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, Search} from 'lucide-react';
import {HIGHLIGHT_MARK_CLASS} from '../lib/reader-highlight';

type Matching = 'all' | 'phrase';
type Result = {pageId: number; part: number | string | null; page: number | string | null; snippet: string; hits: number};
type Reply = {total: number; page: number; pages: number; pageSize: number; results: Result[]};
type Request = {q: string; matching: Matching; page: number};

/** Snippet text with \uE000…\uE001 hit markers rendered as React nodes: book text is never parsed as HTML. */
export function snippetNodes(snippet: string): React.ReactNode[] {
  return snippet.split(/(\uE000[^\uE001]*\uE001)/).filter(Boolean).map((part, i) => part.startsWith('\uE000')
    ? <mark key={i} className={HIGHLIGHT_MARK_CLASS}>{part.slice(1, -1)}</mark>
    : <React.Fragment key={i}>{part}</React.Fragment>);
}

const failure = (status: number, message?: string) => message || (status >= 500 ? 'Server belum dapat menyelesaikan pencarian. Silakan coba lagi.' : 'Pencarian belum dapat diproses.');

/** "Cari dalam kitab" panel: searches every page of this book, paged, with an exact total. */
export function ReaderBookSearch({bookId, currentPageId, onOpen, active}: {bookId: number; currentPageId?: number; onOpen: (pageId: number, query: string) => void; active?: boolean}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Opening the panel puts the cursor in the box, after the panel has slid in.
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => inputRef.current?.focus({preventScroll: true}), 320);
    return () => clearTimeout(timer);
  }, [active]);
  const [input, setInput] = useState(''), [matching, setMatching] = useState<Matching>('all');
  const [request, setRequest] = useState<Request | null>(null), [retry, setRetry] = useState(0);
  const [reply, setReply] = useState<{request: Request; data: Reply} | null>(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState<{message: string; retry: boolean} | null>(null);
  const listTop = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    const params = new URLSearchParams({q: request.q, matching: request.matching, page: String(request.page)});
    fetch(`/api/book/${bookId}/search?${params}`, {signal: controller.signal})
      .then(async response => {
        const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
        // 4xx means the request itself must change (too short, unknown book…); retrying the same one cannot help.
        if (!response.ok || !body || !Array.isArray(body.results)) throw Object.assign(Error(failure(response.status, body?.error)), {retry: response.status >= 500 || response.status === 409 || response.status === 429 || !body});
        if (!controller.signal.aborted) { setReply({request, data: body}); listTop.current?.scrollIntoView({block: 'nearest'}); }
      })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof TypeError ? {message: 'Koneksi terputus. Periksa jaringan lalu coba lagi.', retry: true} : {message: e.message, retry: Boolean(e.retry)}); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort(); // a newer search or page replaces this one; its late reply is ignored
  }, [bookId, request, retry]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const q = input.trim();
    if (!q) { setError({message: 'Tulis kata yang ingin dicari.', retry: false}); return; }
    setReply(null);
    setRequest({q, matching, page: 1});
  };
  const data = reply?.data, shown = reply?.request;

  return <div className="flex flex-col h-full min-h-0 font-sans">
    <form onSubmit={submit} className="space-y-2 mb-3" role="search" aria-label="Cari dalam kitab ini">
      <div className="flex">
        <input ref={inputRef} type="search" value={input} onChange={e => setInput(e.target.value)} maxLength={300} aria-label="Kata yang dicari dalam kitab ini"
          placeholder="Cari dalam kitab ini…" dir="auto" className="flex-1 min-w-0 border border-[var(--reader-line)] bg-[var(--reader-surface)] text-[var(--app-text)] rounded-l-lg px-3 py-2 text-sm outline-none focus:border-[var(--app-primary)]"/>
        <button type="submit" disabled={loading} aria-label="Cari" className="bg-[var(--app-primary-hover)] text-white px-3 rounded-r-lg disabled:opacity-50"><Search size={18}/></button>
      </div>
      <label className="flex items-center justify-between gap-2 text-xs text-[var(--reader-muted)]">Pencocokan
        <select value={matching} onChange={e => setMatching(e.target.value as Matching)} className="border border-[var(--reader-line)] rounded-lg px-2 py-1 bg-[var(--reader-surface)] text-[var(--app-text)] text-xs">
          <option value="all">Semua kata (urutan bebas)</option>
          <option value="phrase">Frasa berurutan</option>
        </select>
      </label>
      <p className="text-[11px] text-[var(--reader-muted)] leading-relaxed">Harakat dan variasi huruf (<bdi>أ/إ/ا</bdi>, <bdi>ة/ه</bdi>, <bdi>ى/ي</bdi>) diabaikan. Kata juga ditemukan di dalam kata yang lebih panjang, misalnya <bdi>الصلاة</bdi> dalam <bdi>والصلاة</bdi>.</p>
    </form>

    <p ref={listTop} role="status" aria-live="polite" className="text-xs text-[var(--reader-muted)] mb-2 min-h-4">
      {loading ? 'Mencari di seluruh halaman kitab…'
        : data && shown ? (data.total ? `${data.total.toLocaleString('id-ID')} halaman memuat “${shown.q}” · hasil ${((data.page - 1) * data.pageSize + 1).toLocaleString('id-ID')}–${((data.page - 1) * data.pageSize + data.results.length).toLocaleString('id-ID')}` : `Tidak ada halaman yang memuat “${shown.q}”.`)
        : ''}
    </p>

    {error && <div role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <p>{error.message}</p>
      {request && error.retry && <button type="button" onClick={() => setRetry(n => n + 1)} className="mt-2 font-semibold underline">Coba lagi</button>}
    </div>}

    <ol className={`flex-1 overflow-y-auto flex flex-col gap-2 ${loading ? 'opacity-50' : ''}`} aria-busy={loading}>
      {data && shown && data.results.map(result => {
        const current = result.pageId === currentPageId;
        return <li key={result.pageId}>
          <button type="button" onClick={() => onOpen(result.pageId, shown.q)} aria-current={current ? 'page' : undefined}
            className={`w-full text-start p-3 rounded-lg border transition-colors ${current ? 'border-[var(--app-primary)] bg-[var(--reader-surface-alt)]' : 'border-[var(--reader-line)] bg-[var(--reader-paper)] hover:bg-[var(--reader-surface-alt)]'}`}>
            <span className="text-xs text-[var(--reader-muted)] mb-1 flex justify-between gap-2">
              <span>Jilid {result.part ?? '—'} · Hal {result.page ?? '—'}</span>
              <span>{current ? 'Sedang dibaca' : result.hits > 1 ? `${result.hits} kali` : ''}</span>
            </span>
            <span className="block text-right text-sm text-[var(--app-text)] leading-relaxed break-words" dir="rtl" style={{fontFamily: 'var(--arabic-font)'}}>{snippetNodes(result.snippet)}</span>
          </button>
        </li>;
      })}
    </ol>

    {data && shown && data.pages > 1 && <nav aria-label="Halaman hasil pencarian dalam kitab" className="flex items-center justify-between gap-2 pt-3 text-xs">
      <button type="button" disabled={loading || data.page <= 1} onClick={() => setRequest({...shown, page: data.page - 1})} className="inline-flex items-center gap-1 border border-[var(--reader-line)] rounded-lg px-2.5 py-1.5 hover:bg-[var(--reader-surface-alt)] disabled:opacity-40"><ArrowLeft size={14}/>Sebelumnya</button>
      <span>Halaman {data.page} dari {data.pages}</span>
      <button type="button" disabled={loading || data.page >= data.pages} onClick={() => setRequest({...shown, page: data.page + 1})} className="inline-flex items-center gap-1 border border-[var(--reader-line)] rounded-lg px-2.5 py-1.5 hover:bg-[var(--reader-surface-alt)] disabled:opacity-40">Berikutnya<ArrowRight size={14}/></button>
    </nav>}
  </div>;
}
