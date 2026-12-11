import {useEffect, useMemo, useState, type SyntheticEvent} from 'react';
import {BookOpen, ChevronLeft, ChevronRight, ExternalLink, Undo2, X} from 'lucide-react';
import {RowaLinkedText} from './RowaLinkedText';

export type LinkedPage = {pageId: number; part: number | string | null; page: number | string | null};
export type LinkedGroup = {bookId: number; title: string; role: 'sharh' | 'matn'; exact: boolean; anchorPageId: number; pages: LinkedPage[]; more?: boolean};

const PANEL_KEY = 'maktabah-linked-panel';
export function linkedPanelHidden() { try { return localStorage.getItem(PANEL_KEY) === 'hidden'; } catch { return false; } }
export function rememberLinkedPanel(hidden: boolean) { try { if (hidden) localStorage.setItem(PANEL_KEY, 'hidden'); else localStorage.removeItem(PANEL_KEY); } catch { /* preference only */ } }
export const roleLabel = (role: LinkedGroup['role']) => role === 'sharh' ? 'Syarah' : 'Matn';

/** Linked sharh/matn books of the page being read. The previous list stays until the next one arrives (no flicker). */
export function useLinkedPages(bookId: number, pageId?: number) {
  const [state, setState] = useState<{key: string; groups: LinkedGroup[]; error: string}>({key: '', groups: [], error: ''});
  useEffect(() => {
    if (pageId === undefined) return;
    const controller = new AbortController(), key = `${bookId}:${pageId}`;
    fetch(`/api/matn_sharh/${bookId}/${pageId}`, {signal: controller.signal})
      .then(async response => {
        const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
        if (!response.ok || !body) throw Error(body?.error || 'Kitab terkait belum dapat dimuat.');
        setState({key, groups: Array.isArray(body.groups) ? body.groups : [], error: ''});
      })
      .catch(e => { if (!controller.signal.aborted) setState({key, groups: [], error: e instanceof TypeError ? 'Koneksi terputus saat memuat kitab terkait.' : e.message}); });
    return () => controller.abort();
  }, [bookId, pageId]);
  // A different book never shows the previous book's links.
  return state.key.split(':')[0] === String(bookId) ? state : {key: '', groups: [], error: ''};
}

const pageHtml = (text: string) => text.split(/\r\n|\n|\r|<br\s*\/?>|<\/br>|\u2028|\u2029/i)
  .map(line => `<div dir="auto" class="whitespace-pre-wrap text-justify" style="min-height:${line.trim() === '' ? '1.5em' : 'auto'};word-break:break-word">${line}</div>`).join('\n');

type Shown = {bookId: number; pageId: number; part: LinkedPage['part']; page: LinkedPage['page']; text: string};

/** Side panel with the linked sharh/matn page: every linked book and page, own navigation, close and open-in-reader. */
export function ReaderLinkedPanel({groups, fontSize, highlight, onClose, onOpenBook}: {
  groups: LinkedGroup[]; fontSize: number; highlight?: string; onClose: () => void; onOpenBook: (bookId: number, pageId: number) => void;
}) {
  const [chosenBook, setChosenBook] = useState<number | null>(null);
  const group = groups.find(g => g.bookId === chosenBook) || groups[0];
  const linkKey = group ? `${group.bookId}:${group.role}:${group.anchorPageId}` : '';
  const [part, setPart] = useState({key: '', index: 0});
  const partIndex = part.key === linkKey ? Math.min(part.index, group.pages.length - 1) : 0;
  const linkedPage = group?.pages[partIndex];
  // Free navigation inside the linked book; it returns to the linked page when the reader moves to another link.
  const [browse, setBrowse] = useState<{key: string; pageId: number} | null>(null);
  const targetPageId = browse && browse.key === `${linkKey}:${partIndex}` ? browse.pageId : linkedPage?.pageId;
  const [shown, setShown] = useState<Shown | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!group || targetPageId === undefined) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    fetch(`/api/book/${group.bookId}/page/${targetPageId}`, {signal: controller.signal})
      .then(async response => {
        const body = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
        if (!response.ok || !body?.data) throw Error('Halaman kitab terkait tidak ditemukan.');
        setShown({bookId: group.bookId, pageId: body.data.id, part: body.data.part, page: body.data.page, text: body.data.text || ''});
      })
      .catch(e => { if (!controller.signal.aborted) setError(e instanceof TypeError ? 'Koneksi terputus. Coba lagi.' : e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [group?.bookId, targetPageId, retry]);

  const step = async (direction: 'next' | 'prev') => {
    if (!group || !shown || loading) return;
    setLoading(true); setError('');
    try {
      const response = await fetch(`/api/book/${group.bookId}/${direction}/${shown.pageId}`);
      const body = await response.json();
      if (!response.ok) throw Error();
      if (!body?.data?.id) { setLoading(false); setError(direction === 'next' ? 'Ini halaman terakhir kitab ini.' : 'Ini halaman pertama kitab ini.'); return; }
      setBrowse({key: `${linkKey}:${partIndex}`, pageId: body.data.id});
    } catch { setLoading(false); setError('Halaman berikutnya belum dapat dimuat. Coba lagi.'); }
  };

  const html = useMemo(() => shown && group && shown.bookId === group.bookId ? pageHtml(shown.text) : '', [shown, group]);
  if (!group) return null;
  const drifted = shown !== null && shown.bookId === group.bookId && !group.pages.some(p => p.pageId === shown.pageId);
  const stop = (event: SyntheticEvent) => event.stopPropagation();

  return <section aria-label={`${roleLabel(group.role)} terkait`} className="w-full max-w-4xl mx-auto md:rounded-sm shadow-[0_0_25px_rgba(0,0,0,0.05)] border-0 md:border border-[var(--reader-line)] flex flex-col min-h-full cursor-auto" style={{backgroundColor: 'var(--reader-paper)'}}
    onClick={stop} onTouchStart={stop} onTouchEnd={stop}>
    <header className="px-3 md:px-6 py-2.5 border-b border-[var(--reader-line)] bg-[var(--reader-surface-alt)] font-sans text-xs md:text-sm text-[var(--app-text)] space-y-2">
      <div className="flex items-center gap-2">
        <BookOpen size={18} className="shrink-0"/>
        <span className="font-semibold shrink-0">{roleLabel(group.role)}</span>
        {groups.length > 1
          ? <select aria-label="Pilih kitab terkait" value={group.bookId} onChange={e => setChosenBook(Number(e.target.value))} dir="auto" className="flex-1 min-w-0 rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] text-[var(--app-text)] px-2 py-1 text-sm" style={{fontFamily: 'var(--arabic-font)'}}>
              {groups.map(g => <option key={`${g.role}:${g.bookId}`} value={g.bookId}>{roleLabel(g.role)} · {g.title}</option>)}
            </select>
          : <span dir="auto" className="flex-1 min-w-0 truncate font-bold" style={{fontFamily: 'var(--arabic-font)'}}>{group.title}</span>}
        <button type="button" onClick={onClose} aria-label="Tutup panel kitab terkait" title="Tutup panel (bisa dibuka lagi dari tombol di atas)" className="p-1.5 rounded-lg hover:bg-[var(--reader-surface)] shrink-0"><X size={18}/></button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${group.exact ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
          {group.exact ? 'Terkait langsung dengan halaman ini' : 'Relasi terdekat sebelumnya'}
        </span>
        {group.pages.length > 1 && <select aria-label="Pilih bagian terkait" value={partIndex} onChange={e => setPart({key: linkKey, index: Number(e.target.value)})} className="rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] text-[var(--app-text)] px-2 py-1 text-xs">
          {group.pages.map((p, i) => <option key={p.pageId} value={i}>Bagian {i + 1} dari {group.pages.length}{group.more ? '+' : ''} · Jilid {p.part ?? '—'} Hal {p.page ?? '—'}</option>)}
        </select>}
      </div>
      <nav aria-label="Navigasi kitab terkait" className="flex items-center gap-2">
        <button type="button" onClick={() => step('prev')} disabled={loading || !shown} aria-label="Halaman sebelumnya di kitab terkait" className="p-1.5 rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] hover:bg-[var(--reader-surface-alt)] disabled:opacity-40"><ChevronLeft size={16}/></button>
        <span className="tabular-nums">{shown && shown.bookId === group.bookId ? `Jilid ${shown.part ?? '—'} · Hal ${shown.page ?? '—'}` : '…'}</span>
        <button type="button" onClick={() => step('next')} disabled={loading || !shown} aria-label="Halaman berikutnya di kitab terkait" className="p-1.5 rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] hover:bg-[var(--reader-surface-alt)] disabled:opacity-40"><ChevronRight size={16}/></button>
        {drifted && <button type="button" onClick={() => setBrowse(null)} className="inline-flex items-center gap-1 rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] hover:bg-[var(--reader-surface-alt)] px-2 py-1"><Undo2 size={14}/>Ke bagian terkait</button>}
        <button type="button" disabled={!shown} onClick={() => shown && onOpenBook(shown.bookId, shown.pageId)} className="ms-auto inline-flex items-center gap-1 rounded-lg border border-[var(--reader-line)] bg-[var(--reader-surface)] hover:bg-[var(--reader-surface-alt)] px-2 py-1 disabled:opacity-40" title="Buka kitab ini sebagai bacaan utama"><ExternalLink size={14}/>Buka</button>
      </nav>
    </header>
    <div className="p-4 md:p-8 flex-1" aria-busy={loading}>
      {error && <div role="alert" className="mb-4 font-sans text-sm rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
        <p>{error}</p>
        {!/terakhir|pertama/.test(error) && <button type="button" onClick={() => setRetry(n => n + 1)} className="mt-2 font-semibold underline">Coba lagi</button>}
      </div>}
      {!html && loading ? <div className="flex h-full items-center justify-center"><div className="w-8 h-8 border-4 border-[var(--reader-muted)] border-t-transparent rounded-full animate-spin"/></div>
        : html && <RowaLinkedText className={`flex flex-col ${loading ? 'opacity-50' : ''}`} style={{fontSize: `${fontSize}px`, lineHeight: '2.2', fontFamily: 'var(--arabic-font)', color: 'var(--app-text)'}} html={html} highlight={highlight}/>}
    </div>
  </section>;
}
