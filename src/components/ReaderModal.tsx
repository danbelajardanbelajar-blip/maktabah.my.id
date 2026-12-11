import {RowaLinkedText, escapeRowaHtml} from './RowaLinkedText';
import { classifyBahtsulMasailLine, type BahtsulMasailSection } from '../lib/bahtsul-masail-format';
import {useRowaCards} from './RowaCards';
import {ReaderAiPanel} from './ReaderAiPanel';
import {ReaderBookSearch} from './ReaderBookSearch';
import {ReaderLinkedPanel, useLinkedPages, linkedPanelHidden, rememberLinkedPanel, roleLabel} from './ReaderLinkedPanel';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {recordVisit} from '../lib/visit-tracker.js';
import { webAPI } from '../api';
import { loadReaderData } from '../lib/reader-loader';
import { rememberReadingPosition, swipeDirection } from '../lib/reading-position';
import { useModalFocus } from '../lib/use-modal-focus';
import { BackButton } from './BackButton';
import type {AiRequest} from '../lib/ai-source';
import { normalizeReaderFontSize, stepReaderFontSize, READER_FONT_SIZE } from '../lib/app-settings';
import { ChevronLeft, ChevronRight, BookOpen, Heart, Bookmark, Download, FileText, ChevronsLeft, ChevronsRight, SkipBack, SkipForward, Menu, Search, List, Copy, Check} from 'lucide-react';

export interface ReaderModalProps {
  bookId: number;
  initialPageId?: number;
  highlightQuery?: string;
  settings?: any;
  /** Persists the reader font size (shared with the Settings page). */
  onFontSizeChange: (fontSize: number) => void;
  favorites?: any[];
  setFavorites?: any;
  bookmarks?: any[];
  setBookmarks?: any;
  onClose: () => void;
  onPageChange?: (bookId:number,pageId:number) => void;
  /** Opens another book in the reader (used by the linked sharh/matn panel). */
  onOpenBook?: (bookId:number,pageId:number) => void;
}

const ReaderModal: React.FC<ReaderModalProps> = ({ bookId, initialPageId, highlightQuery, settings, onFontSizeChange, onOpenBook, favorites = [], setFavorites, bookmarks = [], setBookmarks, onClose, onPageChange }) => {
  const readingTextRef=useRef<HTMLDivElement>(null);
  const openRowa=useRowaCards(),[selectedNarrator,setSelectedNarrator]=useState('');
  useEffect(()=>{const change=()=>{const selection=window.getSelection(),text=selection?.toString().trim()||'';setSelectedNarrator(selection&&readingTextRef.current?.contains(selection.anchorNode)&&readingTextRef.current?.contains(selection.focusNode)&&text.length>=2&&text.length<=250?text:'');};document.addEventListener('selectionchange',change);return()=>document.removeEventListener('selectionchange',change);},[]);
  const [aiRequest,setAiRequest]=useState<AiRequest|null>(null),[aiBusy,setAiBusy]=useState(false);
  const aiActive=useRef(false);
  const onAiBusy=useCallback((busy:boolean)=>{aiActive.current=busy;setAiBusy(busy);},[]);
  const closeAi=()=>{setAiRequest(null);onAiBusy(false);};

  const askPage=(intent:'explain'|'translate')=>{
    if(loading||!currentPage||!bookInfo||aiActive.current)return;
    onAiBusy(true);
    const selection=window.getSelection();
    const text=selection && readingTextRef.current?.contains(selection.anchorNode) && readingTextRef.current?.contains(selection.focusNode)?selection.toString().trim():'';
    setAiRequest({intent,source:{bookId,pageId:currentPage.id,title:bookInfo.bk,part:currentPage.part,page:currentPage.page,...(text?{text}:{})}});
  };
  const [bookInfo, setBookInfo] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState<any>(null);
  const [currentPageId, setCurrentPageId] = useState<number | undefined>(initialPageId);
  const [loading, setLoading] = useState(true);
  useEffect(()=>{setAiRequest(null);onAiBusy(false);},[bookId,currentPageId,loading,onAiBusy]);
  const [loadError, setLoadError] = useState('');
  const loadRequest = useRef(0);
  
  // Customization states
  const fontSize = normalizeReaderFontSize(settings?.fontSize);
  const changeFontSize = (delta: number) => { const next = stepReaderFontSize(fontSize, delta); if (next !== fontSize) onFontSizeChange(next); };
  const [showUi, setShowUi] = useState(true);
  const [slideDir, setSlideDir] = useState<'left'|'right'|''>('');
  const [pageKey, setPageKey] = useState(0);
  const [showSidebar, setShowSidebar] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'toc'|'search'>('toc');
  const dialogRef = useModalFocus(() => { if (showSidebar) setShowSidebar(false); else onClose(); });
  const [toc, setToc] = useState<any[]>([]);
  const [tocLoaded, setTocLoaded] = useState(false);
  
  const [localHighlight, setLocalHighlight] = useState(highlightQuery);

  const loadToc = async () => {
    if (tocLoaded) return;
    try {
      const res = await fetch(`/api/toc/${bookId}`).then(r => r.json());
      if (res.data) {
        setToc(res.data);
        setTocLoaded(true);
      }
    } catch(e) {}
  };

  // Linked sharh/matn panel (split screen)
  const linked = useLinkedPages(bookId, currentPage?.id);
  const [linkedHidden, setLinkedHidden] = useState(linkedPanelHidden);
  const toggleLinked = (hidden: boolean) => { setLinkedHidden(hidden); rememberLinkedPanel(hidden); };
  const showSplit = !linkedHidden && linked.groups.length > 0;

  // "Beri harakat": the AI vowels the page's Arabic lines; the server keeps only lines whose letters are unchanged.
  const pageLines = (currentPage?.text || '').split(/\r\n|\n|\r|<br\s*\/?>|<\/br>|\u2028|\u2029/i) as string[];
  const plainLines = pageLines.map(line => { const t = document.createElement('template'); t.innerHTML = line; return (t.content.textContent || '').replace(/\s+/g, ' ').trim(); });
  const hasArabic = plainLines.some(line => /[\u0600-\u06FF]/.test(line));
  const harakatKey = `${bookId}:${currentPage?.id}`;
  const [harakat, setHarakat] = useState<{key: string; lines: string[]; rejected: number; show: boolean} | null>(null);
  const [harakatState, setHarakatState] = useState<{key: string; busy: boolean; error: string}>({key: '', busy: false, error: ''});
  const harakatShown = harakat?.key === harakatKey && harakat.show;
  const harakatBusy = harakatState.key === harakatKey && harakatState.busy;
  const harakatError = harakatState.key === harakatKey ? harakatState.error : '';
  const giveHarakat = async () => {
    if (harakat?.key === harakatKey) { setHarakat({...harakat, show: !harakat.show}); return; }
    const key = harakatKey;
    setHarakatState({key, busy: true, error: ''});
    try {
      const response = await fetch('/api/reader/harakat', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({lines: plainLines}), signal: AbortSignal.timeout(90000)});
      const data = await response.json().catch(() => null);
      if (data?.status !== 'success' || !Array.isArray(data.lines)) throw new Error(data?.message || 'Harakat belum dapat dibuat. Silakan coba lagi.');
      setHarakat({key, lines: data.lines, rejected: data.rejected || 0, show: true});
      setHarakatState({key, busy: false, error: ''});
    } catch (e) {
      setHarakatState({key, busy: false, error: e instanceof Error && e.name !== 'TimeoutError' && e.name !== 'TypeError' ? e.message : 'Harakat belum dapat dibuat. Periksa koneksi lalu coba lagi.'});
    }
  };
  // Copies the page as shown; a page without its own source line gets the book, volume and page.
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('');
  const copyPage = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = readingTextRef.current?.innerText.trim() || '';
    if (!text || !currentPage) return;
    const source = bookInfo?.source_url ? '' : `\n\n— ${bookInfo?.bk || ''}, Jilid ${currentPage.part} Hal. ${currentPage.page} (${window.location.origin}/#/read/${bookId}/${currentPage.id})`;
    try { await navigator.clipboard.writeText(text + source); setCopied('ok'); } catch { setCopied('fail'); }
    setTimeout(() => setCopied(''), 2500);
  };
  const isFavorite = favorites.some((f: any) => f.bkid === bookId);
  const toggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setFavorites) return;
    if (isFavorite) {
      setFavorites((prev: any[]) => prev.filter(f => f.bkid !== bookId));
    } else if (bookInfo) {
      setFavorites((prev: any[]) => [{ bkid: bookInfo.bkid, bk: bookInfo.bk, author: bookInfo.auth }, ...prev]);
    }
  };

  const isBookmarked = currentPage && bookmarks.some((b: any) => b.bkid === bookId && b.id === currentPage.id);
  const toggleBookmark = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setBookmarks || !currentPage || !bookInfo) return;
    if (isBookmarked) {
      setBookmarks((prev: any[]) => prev.filter(b => !(b.bkid === bookId && b.id === currentPage.id)));
    } else {
      let snippet = currentPage.text.replace(/<[^>]*>?/gm, '');
      snippet = snippet.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g, '');
      setBookmarks((prev: any[]) => [{ 
        bkid: bookInfo.bkid, 
        bk: bookInfo.bk, 
        id: currentPage.id, 
        juz: currentPage.part, 
        page: currentPage.page,
        snippet: snippet.substring(0, 100) + '...'
      }, ...prev]);
    }
  };


  useEffect(() => { setCurrentPageId(initialPageId); setLocalHighlight(highlightQuery); }, [bookId, initialPageId, highlightQuery]);
  useEffect(() => { setToc([]); setTocLoaded(false); setShowSidebar(false); }, [bookId]);
  useEffect(() => {
    if (bookInfo?.bkid !== bookId || !currentPage) return;
    onPageChange?.(bookId,currentPage.id);
    recordVisit(`/read/${bookId}/${currentPage.id}`);
    rememberReadingPosition(localStorage,{bookId,pageId:currentPage.id,page:currentPage.page,part:currentPage.part,title:bookInfo.bk,author:bookInfo.auth||'',updatedAt:Date.now()});
    window.dispatchEvent(new Event('readingPositionsUpdated'));
    try {
      const userToken = localStorage.getItem('userToken');
      if (userToken) {
        fetch('/api/user/opened-books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
          body: JSON.stringify({ bkid: bookId, bk: bookInfo.bk, author: bookInfo.auth || '', pageId: currentPage.id, part: currentPage.part, page: currentPage.page, timestamp: Date.now() }),
        }).catch(() => {});
      }
    } catch {}
  },[bookId,bookInfo?.bkid,currentPage?.id]);

  useEffect(() => {
    if (bookInfo?.bkid === bookId && currentPage?.id === currentPageId) return;
    void loadBookAndPage();
    return () => { loadRequest.current++; };
  }, [bookId, currentPageId]);



  
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX; touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX=touchStartX.current, startY=touchStartY.current;
    touchStartX.current=null; touchStartY.current=null;
    if (startX===null || startY===null || !e.changedTouches[0]) return;
    const direction=swipeDirection(startX-e.changedTouches[0].clientX,startY-e.changedTouches[0].clientY,loading,Boolean(window.getSelection()?.toString()));
    if(direction==='next'){setSlideDir('left');void nextPage();}
    if(direction==='previous'){setSlideDir('right');void prevPage();}
  };

  const toggleUi = (e: React.MouseEvent) => {
    // Prevent toggling if user is clicking a button or link inside
    if ((e.target as HTMLElement).closest('button, a')) return;
    setShowUi(!showUi);
  };

  const loadBookAndPage = async () => {
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await loadReaderData(webAPI, bookId, currentPageId, bookInfo);
      if (request !== loadRequest.current) return;
      if (bookInfo?.bkid !== bookId) {
          setBookInfo(data.book);
          try {
            let recent = JSON.parse(localStorage.getItem('recentBooks') || '[]');
            recent = recent.filter((r:any) => r.bkid !== data.book.bkid);
            recent.unshift({ bkid: data.book.bkid, bk: data.book.bk, author: data.book.auth });
            if (recent.length > 10) recent = recent.slice(0, 10);
            localStorage.setItem('recentBooks', JSON.stringify(recent));
            window.dispatchEvent(new Event('recentBooksUpdated'));
            try {
              const userToken = localStorage.getItem('userToken');
              if (userToken) {
                fetch('/api/user/opened-books', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
                  body: JSON.stringify({ bkid: data.book.bkid, bk: data.book.bk, author: data.book.auth, timestamp: Date.now() }),
                }).catch(() => {});
              }
            } catch {}
          } catch(e) {}
      }
        setCurrentPage(data.page);
        setPageKey(k => k + 1);
        if (currentPageId !== data.page.id) {
          setCurrentPageId(data.page.id);
        }
    } catch (err) {
      if (request === loadRequest.current) setLoadError(err instanceof Error ? err.message : 'Kitab gagal dimuat. Periksa koneksi lalu coba lagi.');
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  };

  const nextPage = async () => {
    if (currentPageId === undefined) return;
    setLoading(true);
    try {
      // @ts-ignore
      const res = await webAPI.getNextPage(bookId, currentPageId);
      if (res.data) {
        setCurrentPageId(res.data.id);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const prevPage = async () => {
    if (currentPageId === undefined) return;
    setLoading(true);
    try {
      // @ts-ignore
      const res = await webAPI.getPrevPage(bookId, currentPageId);
      if (res.data) {
        setCurrentPageId(res.data.id);
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const firstPage = async () => {
    setLoading(true);
    try {
      const res = await webAPI.getFirstPage(bookId);
      if (res.data) setCurrentPageId(res.data.id);
    } catch (err) { console.error(err); }
    setLoading(false);
  };
  const lastPage = async () => {
    setLoading(true);
    try {
      const res = await webAPI.getLastPage(bookId);
      if (res.data) setCurrentPageId(res.data.id);
    } catch (err) { console.error(err); }
    setLoading(false);
  };
  const nextJuz = async () => {
    if (currentPageId === undefined) return;
    setLoading(true);
    try {
      const res = await webAPI.getNextJuz(bookId, currentPageId);
      if (res.data) setCurrentPageId(res.data.id);
    } catch (err) { console.error(err); }
    setLoading(false);
  };
  const prevJuz = async () => {
    if (currentPageId === undefined) return;
    setLoading(true);
    try {
      const res = await webAPI.getPrevJuz(bookId, currentPageId);
      if (res.data) setCurrentPageId(res.data.id);
    } catch (err) { console.error(err); }
    setLoading(false);
  };


  if (loadError || !bookInfo || !currentPage) {
    return (
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Pembaca kitab" tabIndex={-1} className="fixed inset-0 bg-[var(--reader-bg)] text-[var(--app-text)] flex justify-center items-center z-[70]" style={{ colorScheme: 'var(--reader-scheme)' }}>
        <div className="flex flex-col items-center gap-4 max-w-lg p-6 text-center">
          {!loadError && <div className="w-12 h-12 border-4 border-[var(--app-primary)] border-t-transparent rounded-full animate-spin" />}
          <div role={loadError ? 'alert' : 'status'} className="text-xl font-bold">{loadError || 'Memuat Kitab…'}</div>
          <div className="flex flex-wrap justify-center gap-3">
            {loadError && <button onClick={() => void loadBookAndPage()} disabled={loading} className="rounded-lg bg-[var(--app-primary-hover)] text-white px-4 py-2 disabled:opacity-50">Coba lagi</button>}
            <BackButton onClick={onClose} title="Kembali dari pembaca"/>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Pembaca kitab" tabIndex={-1} className="fixed inset-0 flex flex-col z-[70] shadow-2xl" dir="auto" style={{ backgroundColor: 'var(--reader-bg)', color: 'var(--app-text)', fontFamily: 'var(--latin-font)', colorScheme: 'var(--reader-scheme)' }}>
      
      {!showUi && <div className="absolute top-3 right-3 z-50 flex gap-2 rounded-xl bg-[var(--reader-surface)] border border-[var(--reader-line)] shadow p-2"><BackButton onClick={onClose} title="Kembali dari pembaca"/><button onClick={() => setShowUi(true)} className="px-3 py-2 text-sm font-semibold">Tampilkan kontrol</button></div>}
      {/* Sleek Header */}
      <div className={`bg-[var(--reader-surface)] text-[var(--app-text)] h-auto min-h-16 flex flex-wrap gap-y-2 justify-between items-center px-2 md:px-6 py-2 shadow-sm border-b border-[var(--reader-line)] z-30 transition-all duration-300 w-full shrink-0 ${showUi ? "relative" : "-translate-y-full opacity-0 absolute pointer-events-none"}`}>
        <div className="flex flex-wrap items-center gap-2 md:gap-4 w-full lg:w-auto">
          <BackButton onClick={onClose} title="Kembali dari pembaca"/>
          <div className="flex bg-[var(--reader-surface-alt)] rounded-lg p-1 gap-1">
            <button 
              onClick={() => changeFontSize(READER_FONT_SIZE.readerStep)}
              disabled={fontSize >= READER_FONT_SIZE.max}
              className="px-2 md:px-3 py-1 hover:bg-[var(--reader-surface)] rounded shadow-sm text-base md:text-lg font-bold disabled:opacity-40 disabled:hover:bg-transparent"
              title="Perbesar Huruf"
              aria-label={`Perbesar huruf (sekarang ${fontSize} px)`}
            >
              A+
            </button>
            <span className="self-center min-w-9 text-center text-xs text-[var(--reader-muted)] tabular-nums" aria-live="polite" title="Ukuran huruf tersimpan untuk kitab berikutnya">{fontSize}px</span>
            <button 
              onClick={() => changeFontSize(-READER_FONT_SIZE.readerStep)}
              disabled={fontSize <= READER_FONT_SIZE.min}
              className="px-2 md:px-3 py-1 hover:bg-[var(--reader-surface)] rounded shadow-sm text-base md:text-lg font-bold disabled:opacity-40 disabled:hover:bg-transparent"
              title="Perkecil Huruf"
              aria-label={`Perkecil huruf (sekarang ${fontSize} px)`}
            >
              A-
            </button>
          </div>
          <div className="flex items-center gap-1 md:gap-2 ml-1">
            <button onClick={toggleFavorite} className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] transition-colors" title={isFavorite ? "Hapus dari Favorit" : "Tambahkan ke Favorit"}>
              <Heart size={20} className={isFavorite ? "text-red-500" : ""} fill={isFavorite ? "currentColor" : "none"} />
            </button>
            <button onClick={toggleBookmark} className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] transition-colors" title={isBookmarked ? "Hapus Bookmark Halaman" : "Bookmark Halaman Ini"}>
              <Bookmark size={20} className={isBookmarked ? "text-yellow-500" : ""} fill={isBookmarked ? "currentColor" : "none"} />
            </button>
            <button type="button" onClick={copyPage} disabled={loading} className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] hover:text-[var(--reader-accent)] transition-colors disabled:opacity-40" title={copied === 'ok' ? 'Tersalin' : copied === 'fail' ? 'Browser menolak menyalin; pilih teks lalu salin manual' : 'Salin teks halaman ini'} aria-label="Salin teks halaman ini">
              {copied === 'ok' ? <Check size={20} className="text-emerald-600" /> : <Copy size={20} className={copied === 'fail' ? 'text-red-500' : ''} />}
            </button>
            <a href={`/api/download/${bookId}`} target="_blank" className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] hover:text-[var(--reader-accent)] transition-colors" title="Download Word" onClick={e => e.stopPropagation()}>
              <Download size={20} />
            </a>
            <a href={`/api/download/${bookId}/pdf`} target="_blank" rel="noopener noreferrer" className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] hover:text-[var(--reader-accent)] transition-colors" title="Download / Cetak PDF" onClick={e => e.stopPropagation()}>
              <FileText size={20} />
            </a>
            {linked.groups.length > 0 && <button type="button" onClick={(e) => { e.stopPropagation(); toggleLinked(!linkedHidden); }} aria-pressed={!linkedHidden}
              className={`px-2 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 border transition-colors ${linkedHidden ? 'text-[var(--reader-muted)] border-[var(--reader-line)] hover:bg-[var(--reader-surface-alt)]' : 'bg-[var(--app-primary-hover)] text-white border-transparent'}`}
              title={linkedHidden ? 'Tampilkan kitab terkait di samping' : 'Sembunyikan kitab terkait'}>
              <BookOpen size={16}/>{roleLabel(linked.groups[0].role)}{linked.groups.length > 1 ? ` ${linked.groups.length}` : ''}
            </button>}
            <button 
              onClick={(e) => { e.stopPropagation(); setShowSidebar(!showSidebar); loadToc(); }} 
              className="p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] transition-colors" 
              title="Daftar Isi & Pencarian"
            >
              <Menu size={20} />
            </button>
          </div>
        </div>
        
        <button onClick={() => setShowUi(false)} className="px-2 py-1 text-xs border border-[var(--reader-line)] rounded mr-2 hover:bg-[var(--reader-surface-alt)]" title="Sembunyikan kontrol pembaca">Mode fokus</button>
        {/* min-w keeps the title readable: when the row is too narrow it wraps to its own line instead of shrinking to "…" */}
        <h2 className="text-lg md:text-2xl font-bold flex-1 min-w-[12rem] text-center truncate px-2" dir="auto" title={bookInfo.bk} style={{ fontFamily: 'var(--arabic-font)' }}>{bookInfo.bk}</h2>
        
        <div className="hidden xl:block max-w-[16rem] shrink-0 text-end text-sm font-sans text-[var(--reader-muted)] font-medium truncate" title={bookInfo.author_inf ? bookInfo.auth : undefined}>
          {bookInfo.author_inf ? bookInfo.auth : 'al Maktabah As Sunniyyah'}
        </div>
      </div>

      {/* Sidebar Overlay */}
      {showSidebar && (
        <div 
          className="absolute inset-0 bg-black/20 z-[35] transition-opacity" 
          onClick={(e) => { e.stopPropagation(); setShowSidebar(false); }}
        />
      )}

      {/* Sidebar for TOC and Search */}
      <div className={`absolute right-0 top-0 bottom-0 w-80 max-w-[85vw] bg-[var(--reader-surface)] text-[var(--app-text)] border-s border-[var(--reader-line)] shadow-2xl z-[40] transform transition-transform duration-300 flex flex-col ${showSidebar ? 'translate-x-0' : 'translate-x-full'}`}>
        <div className="flex bg-[var(--reader-surface-alt)] p-2 gap-2 mt-16 md:mt-20">
          <button onClick={() => setSidebarTab('toc')} aria-pressed={sidebarTab === 'toc'} className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-2 ${sidebarTab === 'toc' ? 'bg-[var(--reader-surface)] shadow text-[var(--reader-accent)]' : 'text-[var(--reader-muted)] hover:bg-[var(--reader-surface)]'}`}><List size={16}/> Daftar Isi</button>
          <button onClick={() => setSidebarTab('search')} aria-pressed={sidebarTab === 'search'} className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-2 ${sidebarTab === 'search' ? 'bg-[var(--reader-surface)] shadow text-[var(--reader-accent)]' : 'text-[var(--reader-muted)] hover:bg-[var(--reader-surface)]'}`}><Search size={16}/> Cari</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 flex flex-col">
          {/* Both tabs stay mounted so search results survive switching to the table of contents and back. */}
            <div className={`flex flex-col gap-1 ${sidebarTab === 'toc' ? '' : 'hidden'}`}>
              {!tocLoaded ? <div role="status" className="text-center text-[var(--reader-muted)] p-4">Memuat daftar isi…</div> :
               toc.length === 0 ? <div className="text-center text-[var(--reader-muted)] p-4">Tidak ada daftar isi untuk kitab ini.</div> :
               toc.map(item => (
                 <button 
                   key={item.id} 
                   onClick={() => { setCurrentPageId(item.id); setShowSidebar(false); }}
                   className={`text-right p-2 hover:bg-[var(--reader-surface-alt)] rounded text-sm font-medium ${item.lvl === 1 ? 'font-bold text-[var(--app-text)]' : item.lvl === 2 ? 'pr-4 text-[var(--reader-accent)]' : 'pr-8 text-[var(--reader-muted)]'}`}
                   dir="auto"
                   style={{ fontFamily: 'var(--arabic-font)' }}
                 >
                   {item.tit}
                 </button>
               ))
              }
            </div>
            <div className={sidebarTab === 'search' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <ReaderBookSearch key={bookId} bookId={bookId} currentPageId={currentPage?.id} onOpen={(pageId, query) => { setLocalHighlight(query); setCurrentPageId(pageId); setShowSidebar(false); }}/>
            </div>
        </div>
      </div>
      
      {/* Content Area - Like physical pages on a desk */}
      <div 
        className={`flex-1 flex ${showSplit ? 'flex-col lg:flex-row' : 'flex-col'} overflow-hidden relative cursor-pointer lg:cursor-auto`}
        onClick={toggleUi}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        
        {/* Main Book Page */}
        <div className={`flex-1 p-0 md:p-4 lg:p-8 overflow-y-auto custom-scrollbar ${showUi ? "pb-24 md:pb-8" : "pb-4"}`}>
          <div className="w-full max-w-4xl mx-auto md:rounded-sm shadow-[0_0_25px_rgba(0,0,0,0.05)] border-0 md:border border-[var(--reader-line)] flex flex-col min-h-full" style={{ backgroundColor: 'var(--reader-paper)' }}>
            <div className="px-4 md:px-8 py-3 md:py-4 border-b border-[var(--reader-line)] flex justify-between items-center text-[var(--reader-muted)] font-sans text-xs md:text-sm">
              <span className="font-bold truncate max-w-[50%]" dir="auto" style={{ fontFamily: 'var(--arabic-font)' }}>{bookInfo?.bk}</span>
              <span>Jilid: {currentPage?.part} • Hal: {currentPage?.page}</span>
            </div>
            
            <div className="flex flex-wrap gap-2 px-4 md:px-8 py-3 border-b border-[var(--reader-line)] font-sans" onClick={e=>e.stopPropagation()}>
              <button type="button" disabled={loading||aiBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>askPage('explain')} className="min-h-11 rounded-xl px-4 py-2 bg-[var(--app-primary-hover)] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-40">Jelaskan halaman ini</button>
              <button type="button" disabled={loading||aiBusy} onMouseDown={e=>e.preventDefault()} onClick={()=>askPage('translate')} className="min-h-11 rounded-xl px-4 py-2 border border-[var(--app-primary)] text-[var(--app-text)] text-sm font-semibold hover:bg-[var(--reader-surface-alt)] disabled:opacity-40">Terjemahkan halaman ini</button>
              <button type="button" disabled={!selectedNarrator||loading} onMouseDown={e=>e.preventDefault()} onClick={()=>openRowa(selectedNarrator)} className="min-h-11 rounded-xl border border-[var(--reader-line)] px-4 py-2 text-sm font-semibold hover:bg-[var(--reader-surface-alt)] disabled:opacity-40">Bithaqah perawi pilihan</button>
              <button type="button" disabled={loading||harakatBusy||!hasArabic} onMouseDown={e=>e.preventDefault()} onClick={giveHarakat} aria-pressed={harakatShown} title={hasArabic?'AI memberi harakat pada teks Arab halaman ini':'Halaman ini tidak memuat teks Arab'} className={`min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-40 ${harakatShown?'bg-[var(--app-primary-hover)] text-white border-transparent':'border-[var(--app-primary)] text-[var(--app-text)] hover:bg-[var(--reader-surface-alt)]'}`}>{harakatBusy?'Memberi harakat…':harakatShown?'Tampilkan teks asli':harakat?.key===harakatKey?'Tampilkan harakat':'Beri harakat'}</button>
              {harakatShown&&<p role="status" className="w-full text-xs text-[var(--reader-muted)]">Harakat dibuat AI; periksa sebelum dipakai. Huruf teks tidak diubah.{harakat!.rejected?` ${harakat!.rejected} baris tetap tanpa harakat karena tidak lolos pemeriksaan.`:''}</p>}
              {harakatError&&<p role="alert" className="w-full text-xs text-red-600">{harakatError}</p>}
            </div>
            {aiRequest&&!loading&&aiRequest.source?.bookId===bookId&&aiRequest.source?.pageId===currentPage.id&&<ReaderAiPanel request={aiRequest} onBusyChange={onAiBusy} onClose={closeAi} onShowSource={()=>readingTextRef.current?.scrollIntoView({block:'start'})}/>}
            <div className="p-4 md:p-8 lg:p-12 flex-1">
              {loading ? (
                <div className="flex h-full items-center justify-center">
                  <div className="w-8 h-8 border-4 border-[var(--reader-muted)] border-t-transparent rounded-full animate-spin"></div>
                </div>
              ) : (
                <div ref={readingTextRef} key={pageKey} className={`flex flex-col ${slideDir ? 'animate-slide-' + slideDir : ''}`} style={{ fontSize: `${fontSize}px`, lineHeight: '2.2', fontFamily: 'var(--arabic-font)' }}>
                    <RowaLinkedText html={(() => {
                      let bmSection: BahtsulMasailSection = null;
                      return pageLines.map((original: string, index: number) => {
                        // With harakat shown, a vowelled Arabic line replaces the original (its inline formatting goes).
                        const line = harakatShown && harakat!.lines[index] && harakat!.lines[index] !== plainLines[index] ? escapeRowaHtml(harakat!.lines[index]) : original;
                        const bm = classifyBahtsulMasailLine(line, bmSection);
                        bmSection = bm.section;
                        const isArabicLine = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(line);
                        const sectionStyle = bm.isReference
                          ? `background-color:rgba(148,163,184,0.16);border:1px solid rgba(148,163,184,0.45);padding:6px 12px;border-radius:8px;margin-bottom:4px;${!isArabicLine ? 'font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:0.85em;' : ''}${bm.isHeading ? 'font-weight:700;' : ''}`
                          : bm.section === 'question'
                            ? `background-color:rgba(59,130,246,0.09);border-inline-start:4px solid #2563eb;padding:4px 12px;border-radius:4px;margin-bottom:4px;${bm.isHeading ? 'color:var(--reader-question);font-weight:700;' : ''}`
                            : bm.section === 'answer'
                              ? `background-color:rgba(16,185,129,0.09);border-inline-start:4px solid #059669;padding:4px 12px;border-radius:4px;margin-bottom:4px;${bm.isHeading ? 'color:var(--reader-answer);font-weight:700;' : ''}`
                              : '';
                        return `<div dir="auto" class="whitespace-pre-wrap text-justify" style="min-height:${line.trim()===''?'1.5em':'auto'};word-break:break-word;${sectionStyle}">${line}</div>`;
                      }).join('\n');
                    })()} highlight={localHighlight}/>

                  </div>
              )}
            </div>
          </div>
        </div>

        {/* Linked sharh/matn (split screen) */}
        {showSplit && (
          <div className={`flex-1 p-0 md:p-4 lg:p-8 overflow-y-auto custom-scrollbar ${showUi ? "pb-24 md:pb-8" : "pb-4"}`} style={{ backgroundColor: 'rgba(0,0,0,0.02)' }}>
            <ReaderLinkedPanel key={bookId} groups={linked.groups} fontSize={Math.max(fontSize - READER_FONT_SIZE.readerStep, READER_FONT_SIZE.min)} highlight={localHighlight}
              onClose={() => toggleLinked(true)} onOpenBook={(id, pageId) => onOpenBook?.(id, pageId)}/>
          </div>
        )}

      </div>

      {showUi && <details className="sm:hidden absolute bottom-24 right-3 z-30"><summary className="bg-[var(--reader-surface)] text-[var(--app-text)] rounded-xl shadow border border-[var(--reader-line)] px-3 py-2 text-sm cursor-pointer">Navigasi lainnya</summary><div className="absolute bottom-full right-0 mb-2 bg-[var(--reader-surface)] text-[var(--app-text)] shadow-xl rounded-xl border border-[var(--reader-line)] p-2 w-52 flex flex-col text-sm"><button onClick={firstPage} disabled={loading} className="p-2 text-left">Halaman pertama</button><button onClick={prevJuz} disabled={loading} className="p-2 text-left">Jilid sebelumnya</button><button onClick={nextJuz} disabled={loading} className="p-2 text-left">Jilid selanjutnya</button><button onClick={lastPage} disabled={loading} className="p-2 text-left">Halaman terakhir</button></div></details>}
      {/* Floating Bottom Navigation */}
      <div className={`absolute bottom-4 md:bottom-6 left-1/2 transform -translate-x-1/2 flex items-center bg-[var(--reader-surface)] shadow-2xl rounded-full p-1 md:p-2 border border-[var(--reader-line)] z-30 font-sans w-[95%] md:w-auto justify-between md:justify-center transition-all duration-300 ${showUi ? "translate-y-0 opacity-100" : "translate-y-24 opacity-0 pointer-events-none"} `}>
        <div className="flex gap-1 md:gap-2">
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); firstPage(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Halaman Pertama" title="Halaman Pertama">
            <SkipBack size={20} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); prevJuz(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Juz/Jilid Sebelumnya" title="Juz/Jilid Sebelumnya">
            <ChevronsLeft size={20} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); prevPage(); }} disabled={loading} className="bg-[var(--app-primary)] text-white hover:bg-[var(--app-primary-hover)] p-2 md:p-3 rounded-full transition-all disabled:opacity-50 shadow-md" title="Halaman Sebelumnya">
            <ChevronLeft size={24} />
          </button>
        </div>
        
        <div className="px-2 md:px-6 font-bold text-[var(--reader-accent)] flex flex-col items-center flex-1">
          <span className="text-[10px] md:text-sm text-[var(--reader-muted)] uppercase tracking-widest truncate max-w-full">Posisi</span>
          <span className="text-sm md:text-base whitespace-nowrap">Hal {currentPage?.page ?? '-'}</span>
        </div>
        
        <div className="flex gap-1 md:gap-2">
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); nextPage(); }} disabled={loading} className="bg-[var(--app-primary)] text-white hover:bg-[var(--app-primary-hover)] p-2 md:p-3 rounded-full transition-all disabled:opacity-50 shadow-md" title="Halaman Selanjutnya">
            <ChevronRight size={24} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); nextJuz(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Juz/Jilid Selanjutnya" title="Juz/Jilid Selanjutnya">
            <ChevronsRight size={20} />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); lastPage(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Halaman Terakhir" title="Halaman Terakhir">
            <SkipForward size={20} />
          </button>
        </div>
</div>

    </div>
  );
};

export default ReaderModal;
