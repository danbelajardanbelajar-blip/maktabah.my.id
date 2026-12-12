import {RowaLinkedText, escapeRowaHtml} from './RowaLinkedText';
import { classifyBahtsulMasailLine, type BahtsulMasailSection } from '../lib/bahtsul-masail-format';
import {useRowaCards} from './RowaCards';
import {ReaderAiPanel} from './ReaderAiPanel';
import {ReaderBookSearch} from './ReaderBookSearch';
import {ReaderLinkedPanel, useLinkedPages, linkedPanelHidden, rememberLinkedPanel, roleLabel} from './ReaderLinkedPanel';
import React, { useState, useEffect, useRef, useCallback, useMemo, useLayoutEffect } from 'react';
import {recordVisit} from '../lib/visit-tracker.js';
import { loadReaderData } from '../lib/reader-loader';
import { rememberReadingPosition, swipeDirection } from '../lib/reading-position';
import { useModalFocus } from '../lib/use-modal-focus';
import { BackButton } from './BackButton';
import type {AiRequest} from '../lib/ai-source';
import { normalizeReaderFontSize, stepReaderFontSize, READER_FONT_SIZE } from '../lib/app-settings';
import { readerApi } from '../lib/reader-api';
import { readerDisplay, pageKey, TEXT_WIDTHS } from '../lib/reader-display';
import { useReaderNotes, NOTE_COLORS, type NoteColor } from '../lib/reader-notes';
import { quoteRanges, type ShareSource } from '../lib/reader-text';
import { useReaderSpeech } from '../lib/reader-speech';
import { ReaderDisplayPanel } from './reader/ReaderDisplayPanel';
import { ReaderJump } from './reader/ReaderJump';
import { ReaderSelectionBar, type Selected } from './reader/ReaderSelectionBar';
import { ReaderNotesList } from './reader/ReaderNotesList';
import { ReaderShareMenu } from './reader/ReaderShareMenu';
import { ReaderSpeech } from './reader/ReaderSpeech';
import './reader/reader.css';
import { ChevronLeft, ChevronRight, ChevronDown, BookOpen, Sparkles, Languages, PenLine, Loader2, Heart, Bookmark, Download, FileText, ChevronsLeft, ChevronsRight, SkipBack, SkipForward, Menu, Search, List, Copy, Check, Share2, StickyNote, WifiOff, SlidersHorizontal } from 'lucide-react';

export interface ReaderModalProps {
  bookId: number;
  initialPageId?: number;
  highlightQuery?: string;
  settings?: any;
  /** Persists the reader font size (shared with the Settings page). */
  onFontSizeChange: (fontSize: number) => void;
  /** Saves display settings changed in the reader's "Aa" panel (theme, fonts, spacing, width, mode). */
  onSettingsChange?: (patch: Record<string, unknown>) => void;
  favorites?: any[];
  setFavorites?: any;
  bookmarks?: any[];
  setBookmarks?: any;
  onClose: () => void;
  onPageChange?: (bookId:number,pageId:number) => void;
  /** Opens another book in the reader (used by the linked sharh/matn panel). */
  onOpenBook?: (bookId:number,pageId:number) => void;
}

const LINE_SPLIT=/\r\n|\n|\r|<br\s*\/?>|<\/br>|\u2028|\u2029/i;
const splitLines=(text:string)=>(text||'').split(LINE_SPLIT) as string[];
const plainOf=(line:string)=>{const t=document.createElement('template');t.innerHTML=line;return (t.content.textContent||'').replace(/\s+/g,' ').trim();};

const ReaderModal: React.FC<ReaderModalProps> = ({ bookId, initialPageId, highlightQuery, settings, onFontSizeChange, onSettingsChange, onOpenBook, favorites = [], setFavorites, bookmarks = [], setBookmarks, onClose, onPageChange }) => {
  const api=useMemo(()=>readerApi(bookId),[bookId]);
  // Every page shown (one in page mode, several in continuous scrolling) sits inside textRootRef.
  const textRootRef=useRef<HTMLDivElement>(null);
  const scrollRef=useRef<HTMLDivElement>(null);
  const openRowa=useRowaCards(),[selectedNarrator,setSelectedNarrator]=useState('');
  const [selected,setSelected]=useState<Selected|null>(null);
  const selectionLocked=useRef(false);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const change=()=>{
      const selection=window.getSelection(),text=selection?.toString().trim()||'';
      const inside=Boolean(selection&&text&&textRootRef.current?.contains(selection.anchorNode)&&textRootRef.current?.contains(selection.focusNode));
      setSelectedNarrator(inside&&text.length>=2&&text.length<=250?text:'');
      clearTimeout(timer);
      if(!inside){if(!selectionLocked.current)setSelected(null);return;}
      // Wait until the selection settles before showing the actions.
      timer=setTimeout(()=>{
        const range=selection!.rangeCount?selection!.getRangeAt(0):null,rect=range?.getBoundingClientRect();
        const pageId=Number((selection!.anchorNode?.parentElement?.closest('[data-page-text]') as HTMLElement|null)?.dataset.pageText);
        if(!rect||!pageId||text.length>2000){setSelected(null);return;}
        setSelected({text,pageId,rect:{top:rect.top,bottom:rect.bottom,left:rect.left,width:rect.width}});
      },250);
    };
    document.addEventListener('selectionchange',change);
    return()=>{clearTimeout(timer);document.removeEventListener('selectionchange',change);};
  },[]);
  const [aiRequest,setAiRequest]=useState<AiRequest|null>(null),[aiBusy,setAiBusy]=useState(false);
  // The tools stay at the top while the text scrolls: an answer opening above the page is brought into view.
  const aiPanelRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(aiRequest)requestAnimationFrame(()=>aiPanelRef.current?.scrollIntoView({block:'start',behavior:'smooth'}));},[aiRequest]);
  const aiActive=useRef(false);
  const onAiBusy=useCallback((busy:boolean)=>{aiActive.current=busy;setAiBusy(busy);},[]);
  const closeAi=()=>{setAiRequest(null);onAiBusy(false);};

  const [bookInfo, setBookInfo] = useState<any>(null);
  const [currentPage, setCurrentPage] = useState<any>(null);
  const [currentPageId, setCurrentPageId] = useState<number | undefined>(initialPageId);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const currentText=()=>textRootRef.current?.querySelector<HTMLElement>(`[data-page-text="${currentPage?.id}"]`)??null;
  const askPage=(intent:'explain'|'translate')=>{
    if(loading||!currentPage||!bookInfo||aiActive.current)return;
    onAiBusy(true);
    const selection=window.getSelection(),root=currentText();
    const text=selection && root?.contains(selection.anchorNode) && root?.contains(selection.focusNode)?selection.toString().trim():'';
    setAiRequest({intent,source:{bookId,pageId:currentPage.id,title:bookInfo.bk,part:currentPage.part,page:currentPage.page,...(text?{text}:{})}});
  };
  useEffect(()=>{setAiRequest(null);onAiBusy(false);},[bookId,currentPageId,onAiBusy]);
  const [loadError, setLoadError] = useState('');
  const loadRequest = useRef(0);

  // Display settings ("Aa" panel and A+/A-)
  const fontSize = normalizeReaderFontSize(settings?.fontSize);
  const display = readerDisplay(settings);
  const changeFontSize = (delta: number) => { const next = stepReaderFontSize(fontSize, delta); if (next !== fontSize) onFontSizeChange(next); };
  const changeSettings = (patch: Record<string, unknown>) => {
    if (patch.fontSize !== undefined) { onFontSizeChange(normalizeReaderFontSize(patch.fontSize)); const {fontSize: _size, ...rest} = patch; patch = rest; }
    if (Object.keys(patch).length) onSettingsChange?.(patch);
  };
  const scrollMode = display.mode === 'scroll';
  const [showUi, setShowUi] = useState(true);
  const [slideDir, setSlideDir] = useState<'left'|'right'|''>('');
  const [pageKeyState, setPageKey] = useState(0);
  const [showSidebar, setShowSidebar] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'toc'|'search'|'notes'>('toc');
  const [sharePage, setSharePage] = useState(false);
  const dialogRef = useModalFocus(() => { if (showSidebar) setShowSidebar(false); else onClose(); });
  const [toc, setToc] = useState<any[]>([]);
  const [tocLoaded, setTocLoaded] = useState(false);

  const [localHighlight, setLocalHighlight] = useState(highlightQuery);

  const loadToc = async () => {
    if (tocLoaded) return;
    try {
      const res = await api.getToc();
      if (res.data) { setToc(res.data); setTocLoaded(true); }
    } catch { /* the sidebar says there is none */ }
  };

  // Linked sharh/matn panel (split screen)
  const linked = useLinkedPages(bookId, currentPage?.id);
  const [linkedHidden, setLinkedHidden] = useState(linkedPanelHidden);
  const toggleLinked = (hidden: boolean) => { setLinkedHidden(hidden); rememberLinkedPanel(hidden); };
  const showSplit = !linkedHidden && linked.groups.length > 0;

  // "Beri harakat": the AI vowels the page's Arabic lines; the server keeps only lines whose letters are unchanged.
  const pageLines = splitLines(currentPage?.text || '');
  const plainLines = pageLines.map(plainOf);
  const hasArabic = plainLines.some(line => /[؀-ۿ]/.test(line));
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
  const pageUrl = (pageId?: number) => `${window.location.origin}/#/read/${bookId}${pageId ? `/${pageId}` : ''}`;
  const copyPage = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = currentText()?.innerText.trim() || '';
    if (!text || !currentPage) return;
    const source = bookInfo?.source_url ? '' : `\n\n— ${bookInfo?.bk || ''}, Jilid ${currentPage.part} Hal. ${currentPage.page} (${pageUrl(currentPage.id)})`;
    try { await navigator.clipboard.writeText(text + source); setCopied('ok'); } catch { setCopied('fail'); }
    setTimeout(() => setCopied(''), 2500);
  };
  const shareSource = (page: any): ShareSource => ({ bookTitle: bookInfo?.bk || '', part: page?.part, page: page?.page, url: pageUrl(page?.id), sourceUrl: bookInfo?.source_url });

  // Highlights and notes
  const {notes, add: addNote, update: updateNote, remove: removeNote} = useReaderNotes(bookId);
  const [scrollPages, setScrollPages] = useState<any[]>([]);
  // "Halaman berikutnya" under the page: the following pages are added below the one being read, so text cut at a
  // page break can be read on. They belong to the page they were added to and go when another page is opened.
  const [extra, setExtra] = useState<{baseId?: number; pages: any[]; end: boolean; busy: boolean}>({pages: [], end: false, busy: false});
  const extraFor = !scrollMode && extra.baseId === currentPage?.id ? extra : {pages: [] as any[], end: false, busy: false};
  const shownPages = scrollMode ? scrollPages : currentPage ? [currentPage, ...extraFor.pages] : [];
  const pageOf = (pageId: number) => shownPages.find(p => p.id === pageId) ?? currentPage;
  const saveSelection = async (color: NoteColor, note = '') => {
    if (!selected || !bookInfo) return;
    const page = pageOf(selected.pageId);
    await addNote({bookId, pageId: selected.pageId, part: page?.part, page: page?.page, bookTitle: bookInfo.bk, quote: selected.text, note, color});
    selectionLocked.current = false;
    window.getSelection()?.removeAllRanges();
    setSelected(null);
  };
  const pageNotes = notes.filter(n => n.pageId === currentPage?.id);
  const lockSelection = useCallback((busy: boolean) => { selectionLocked.current = busy; }, []);

  // Read aloud
  const speech = useReaderSpeech();
  const [autoNext, setAutoNext] = useState(true);
  const continueSpeech = useRef(false);
  const speakPage = () => {
    const lines = harakatShown ? harakat!.lines : plainLines;
    speech.play(lines, () => { if (autoNext) { continueSpeech.current = true; void nextPage(); } });
  };

  const isFavorite = favorites.some((f: any) => f.bkid === bookId);
  const toggleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setFavorites) return;
    if (isFavorite) setFavorites((prev: any[]) => prev.filter(f => f.bkid !== bookId));
    else if (bookInfo) setFavorites((prev: any[]) => [{ bkid: bookInfo.bkid, bk: bookInfo.bk, author: bookInfo.auth }, ...prev]);
  };

  const isBookmarked = currentPage && bookmarks.some((b: any) => b.bkid === bookId && b.id === currentPage.id);
  const toggleBookmark = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!setBookmarks || !currentPage || !bookInfo) return;
    if (isBookmarked) {
      setBookmarks((prev: any[]) => prev.filter(b => !(b.bkid === bookId && b.id === currentPage.id)));
    } else {
      let snippet = currentPage.text.replace(/<[^>]*>?/gm, '');
      // eslint-disable-next-line no-control-regex
      snippet = snippet.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g, '');
      setBookmarks((prev: any[]) => [{ bkid: bookInfo.bkid, bk: bookInfo.bk, id: currentPage.id, juz: currentPage.part, page: currentPage.page, snippet: snippet.substring(0, 100) + '...' }, ...prev]);
    }
  };

  useEffect(() => { setCurrentPageId(initialPageId); setLocalHighlight(highlightQuery); }, [bookId, initialPageId, highlightQuery]);
  useEffect(() => { setToc([]); setTocLoaded(false); setShowSidebar(false); speech.stop(); }, [bookId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (bookInfo?.bkid !== bookId || !currentPage) return;
    onPageChange?.(bookId,currentPage.id);
    recordVisit(`/read/${bookId}/${currentPage.id}`);
    rememberReadingPosition(localStorage,{bookId,pageId:currentPage.id,page:currentPage.page,part:currentPage.part,title:bookInfo.bk,author:bookInfo.auth||'',updatedAt:Date.now()});
    window.dispatchEvent(new Event('readingPositionsUpdated'));
    try {
      const userToken = localStorage.getItem('userToken');
      if (userToken && !offline) {
        fetch('/api/user/opened-books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
          body: JSON.stringify({ bkid: bookId, bk: bookInfo.bk, author: bookInfo.auth || '', pageId: currentPage.id, part: currentPage.part, page: currentPage.page, timestamp: Date.now() }),
        }).catch(() => {});
      }
    } catch { /* storage disabled */ }
    // A reading that ended on the previous page goes on here.
    if (continueSpeech.current) { continueSpeech.current = false; setTimeout(() => speakPage(), 300); }
  },[bookId,bookInfo?.bkid,currentPage?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (bookInfo?.bkid === bookId && currentPage?.id === currentPageId) return;
    void loadBookAndPage();
    return () => { loadRequest.current++; };
  }, [bookId, currentPageId]); // eslint-disable-line react-hooks/exhaustive-deps

  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const handleTouchStart = (e: React.TouchEvent) => { touchStartX.current = e.touches[0].clientX; touchStartY.current = e.touches[0].clientY; };
  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX=touchStartX.current, startY=touchStartY.current;
    touchStartX.current=null; touchStartY.current=null;
    if (scrollMode || startX===null || startY===null || !e.changedTouches[0]) return;
    const direction=swipeDirection(startX-e.changedTouches[0].clientX,startY-e.changedTouches[0].clientY,loading,Boolean(window.getSelection()?.toString()));
    if(direction==='next'){setSlideDir('left');void nextPage();}
    if(direction==='previous'){setSlideDir('right');void prevPage();}
  };

  const toggleUi = (e: React.MouseEvent) => {
    // Prevent toggling if user is clicking a button or link inside, or finishing a text selection
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea, form') || window.getSelection()?.toString()) return;
    setShowUi(!showUi);
  };

  const loadBookAndPage = async () => {
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await loadReaderData(api, bookId, currentPageId, bookInfo);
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
          const userToken = localStorage.getItem('userToken');
          if (userToken) {
            fetch('/api/user/opened-books', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
              body: JSON.stringify({ bkid: data.book.bkid, bk: data.book.bk, author: data.book.auth, timestamp: Date.now() }),
            }).catch(() => {});
          }
        } catch { /* storage disabled */ }
      }
      setOffline(Boolean((data as any).offline));
      setCurrentPage(data.page);
      setScrollPages([data.page]);
      setScrollEnd(false);
      if (scrollMode && scrollRef.current) scrollRef.current.scrollTop = 0;
      setPageKey(k => k + 1);
      if (currentPageId !== data.page.id) setCurrentPageId(data.page.id);
    } catch (err) {
      if (request === loadRequest.current) setLoadError(err instanceof Error ? err.message : 'Kitab gagal dimuat. Periksa koneksi lalu coba lagi.');
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  };

  // Neighbouring pages are fetched ahead, so turning a page shows it at once.
  const neighbours = useRef(new Map<string, Promise<{data?: any; offline?: boolean}>>());
  useEffect(() => { neighbours.current.clear(); }, [bookId]);
  const neighbour = (direction: 'next' | 'prev', pageId: number) => {
    const key = `${direction}:${pageId}`;
    let request = neighbours.current.get(key);
    if (!request) {
      request = direction === 'next' ? api.getNextPage(bookId, pageId) : api.getPrevPage(bookId, pageId);
      request.catch(() => neighbours.current.delete(key));
      if (neighbours.current.size > 60) neighbours.current.delete(neighbours.current.keys().next().value!);
      neighbours.current.set(key, request);
    }
    return request;
  };
  useEffect(() => {
    if (!currentPage || offline || scrollMode) return;
    const timer = setTimeout(() => { void neighbour('next', currentPage.id).catch(() => {}); void neighbour('prev', currentPage.id).catch(() => {}); }, 400);
    return () => clearTimeout(timer);
  }, [currentPage?.id, offline, scrollMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // The new page replaces the old one directly (no second request, no spinner in between).
  const showPage = (page: any, fromOffline?: boolean) => {
    loadRequest.current++;
    setOffline(Boolean(fromOffline));
    setCurrentPage(page);
    setScrollPages([page]);
    setScrollEnd(false);
    setPageKey(k => k + 1);
    setCurrentPageId(page.id);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const move = async (request: () => Promise<{data?: any; offline?: boolean}>) => {
    setLoading(true);
    try {
      const res = await request();
      if (res.data) showPage(res.data, res.offline);
      else if (continueSpeech.current) continueSpeech.current = false;
    } catch (err) { console.error(err); continueSpeech.current = false; }
    setLoading(false);
  };
  const nextPage = () => currentPage ? move(() => neighbour('next', currentPage.id)) : Promise.resolve();
  const prevPage = () => currentPage ? move(() => neighbour('prev', currentPage.id)) : Promise.resolve();
  const appendNext = async () => {
    if (!currentPage || extraFor.busy || extraFor.end) return;
    const baseId = currentPage.id, after = shownPages.at(-1)!;
    setExtra({...extraFor, baseId, busy: true});
    const res = await neighbour('next', after.id).catch(() => null);
    setExtra(state => {
      if (state.baseId !== baseId) return state;
      if (!res?.data) return {...state, busy: false, end: Boolean(res)};
      if (state.pages.some(p => p.id === res.data.id)) return {...state, busy: false};
      return {baseId, pages: [...state.pages, res.data].slice(-30), end: false, busy: false};
    });
    if (res?.data) setTimeout(() => void neighbour('next', res.data.id).catch(() => {}), 400);
  };
  const firstPage = () => move(() => api.getFirstPage(bookId));
  const lastPage = () => move(() => api.getLastPage(bookId));
  const nextJuz = () => currentPageId === undefined ? Promise.resolve() : move(() => api.getNextJuz(bookId, currentPageId));
  const prevJuz = () => currentPageId === undefined ? Promise.resolve() : move(() => api.getPrevJuz(bookId, currentPageId));

  // Keyboard: ← → PageUp PageDown Home End turn pages (page mode).
  const keyActions = useRef({nextPage, prevPage, firstPage, lastPage});
  keyActions.current = {nextPage, prevPage, firstPage, lastPage};
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const action = pageKey(event, display.mode);
      if (!action || loading) return;
      const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role=dialog]')).filter(el => el.getClientRects().length > 0 && el !== dialogRef.current);
      if (dialogs.length) return;
      event.preventDefault();
      if (action === 'next') { setSlideDir('left'); void keyActions.current.nextPage(); }
      if (action === 'prev') { setSlideDir('right'); void keyActions.current.prevPage(); }
      if (action === 'first') { setSlideDir('right'); void keyActions.current.firstPage(); }
      if (action === 'last') { setSlideDir('left'); void keyActions.current.lastPage(); }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [display.mode, loading, dialogRef]);

  // Continuous scrolling: the next page loads as the end comes into view; the page at the top is the current one.
  const [scrollEnd, setScrollEnd] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const keepScroll = useRef<number | null>(null);
  const loadMore = useCallback(async () => {
    const last = scrollPages.at(-1);
    if (!scrollMode || loadingMore || scrollEnd || !last) return;
    setLoadingMore(true);
    try {
      const res = await api.getNextPage(bookId, last.id);
      if (res.data) setScrollPages(pages => pages.some(p => p.id === res.data.id) ? pages : [...pages, res.data].slice(-40));
      else setScrollEnd(true);
    } catch { /* tried again when the end is seen again */ }
    setLoadingMore(false);
  }, [api, bookId, loadingMore, scrollEnd, scrollMode, scrollPages]);
  const loadEarlier = async () => {
    const first = scrollPages[0];
    if (!first) return;
    const res = await api.getPrevPage(bookId, first.id).catch(() => null);
    if (!res?.data) return;
    keepScroll.current = scrollRef.current?.scrollHeight ?? null;
    setScrollPages(pages => [res.data, ...pages].slice(0, 40));
  };
  useLayoutEffect(() => {
    if (keepScroll.current === null || !scrollRef.current) return;
    scrollRef.current.scrollTop += scrollRef.current.scrollHeight - keepScroll.current;
    keepScroll.current = null;
  }, [scrollPages]);
  useEffect(() => {
    if (!scrollMode || !sentinelRef.current) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) void loadMore(); }, {root: scrollRef.current, rootMargin: '600px'});
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [scrollMode, loadMore, scrollPages.length]);
  useEffect(() => {
    const container = scrollRef.current;
    if (!scrollMode || !container) return;
    let frame = 0;
    const track = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = container.getBoundingClientRect().top + 120;
        const sections = Array.from(container.querySelectorAll<HTMLElement>('[data-page-section]'));
        const visible = sections.find(section => { const box = section.getBoundingClientRect(); return box.top <= top && box.bottom > top; }) ?? sections[0];
        const id = Number(visible?.dataset.pageSection);
        const page = scrollPages.find(p => p.id === id);
        if (page && page.id !== currentPage?.id) { setCurrentPage(page); setCurrentPageId(page.id); }
      });
    };
    container.addEventListener('scroll', track, {passive: true});
    return () => { cancelAnimationFrame(frame); container.removeEventListener('scroll', track); };
  }, [scrollMode, scrollPages, currentPage?.id]);
  // Switching to continuous scrolling starts from the page being read.
  useEffect(() => { if (scrollMode && currentPage) { setScrollPages([currentPage]); setScrollEnd(false); } }, [scrollMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlights are painted with the CSS Custom Highlight API: the page text itself is not changed.
  useEffect(() => {
    const registry = (globalThis as any).CSS?.highlights, Highlight = (globalThis as any).Highlight;
    if (!registry || !Highlight) return;
    const byColor = new Map<string, Range[]>(NOTE_COLORS.map(c => [c.id, []]));
    const frame = requestAnimationFrame(() => {
      for (const element of Array.from(textRootRef.current?.querySelectorAll<HTMLElement>('[data-page-text]') ?? [])) {
        const list = notes.filter(n => n.pageId === Number(element.dataset.pageText));
        quoteRanges(element, list.map(n => n.quote)).forEach((range, i) => { if (range) byColor.get(list[i].color)?.push(range); });
      }
      for (const [color, ranges] of byColor) registry.set(`reader-note-${color}`, new Highlight(...ranges));
    });
    return () => { cancelAnimationFrame(frame); for (const c of NOTE_COLORS) registry.delete(`reader-note-${c.id}`); };
  });

  const pageHtml = (page: any) => {
    const lines = splitLines(page?.text || '');
    const vowels = harakat && harakat.show && harakat.key === `${bookId}:${page?.id}` ? harakat.lines : null;
    const speaking = speech.state !== 'idle' && page?.id === currentPage?.id ? speech.line : -1;
    let bmSection: BahtsulMasailSection = null;
    return lines.map((original: string, index: number) => {
      // With harakat shown, a vowelled Arabic line replaces the original (its inline formatting goes).
      const line = vowels && vowels[index] && vowels[index] !== plainOf(original) ? escapeRowaHtml(vowels[index]) : original;
      const bm = classifyBahtsulMasailLine(line, bmSection);
      bmSection = bm.section;
      const isArabicLine = /[؀-ۿݐ-ݿࢠ-ࣿ]/.test(line);
      const sectionStyle = bm.isReference
        ? `background-color:rgba(148,163,184,0.16);border:1px solid rgba(148,163,184,0.45);padding:6px 12px;border-radius:8px;margin-bottom:4px;${!isArabicLine ? 'font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:0.85em;' : ''}${bm.isHeading ? 'font-weight:700;' : ''}`
        : bm.section === 'question'
          ? `background-color:rgba(59,130,246,0.09);border-inline-start:4px solid #2563eb;padding:4px 12px;border-radius:4px;margin-bottom:4px;${bm.isHeading ? 'color:var(--reader-question);font-weight:700;' : ''}`
          : bm.section === 'answer'
            ? `background-color:rgba(16,185,129,0.09);border-inline-start:4px solid #059669;padding:4px 12px;border-radius:4px;margin-bottom:4px;${bm.isHeading ? 'color:var(--reader-answer);font-weight:700;' : ''}`
            : '';
      const spoken = index === speaking ? 'background-color:rgba(250,204,21,0.25);border-radius:6px;' : '';
      return `<div dir="auto" class="whitespace-pre-wrap text-justify" style="min-height:${line.trim()===''?'1.5em':'auto'};word-break:break-word;${sectionStyle}${spoken}">${line}</div>`;
    }).join('\n');
  };
  const textStyle = { fontSize: `${fontSize}px`, lineHeight: String(display.lineHeight), fontFamily: 'var(--arabic-font)' };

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

  const tool = "inline-flex shrink-0 items-center gap-1.5 min-h-9 rounded-full border px-3.5 py-1 text-sm font-semibold disabled:opacity-40 transition-colors";
  const icon = "p-1 md:p-2 rounded-full hover:bg-[var(--reader-surface-alt)] text-[var(--reader-muted)] hover:text-[var(--reader-accent)] transition-colors";
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Pembaca kitab" tabIndex={-1} className="fixed inset-0 flex flex-col z-[70] shadow-2xl" dir="auto" style={{ backgroundColor: 'var(--reader-bg)', color: 'var(--app-text)', fontFamily: 'var(--latin-font)', colorScheme: 'var(--reader-scheme)' }}>

      {!showUi && (
        <button
          type="button"
          onClick={() => setShowUi(true)}
          title="Tampilkan kontrol"
          aria-label="Tampilkan kontrol"
          className="absolute top-3 right-3 z-50 inline-flex items-center justify-center w-10 h-10 rounded-full bg-[var(--reader-surface)]/90 backdrop-blur-xs text-[var(--app-text)] border border-[var(--reader-line)] shadow-md hover:bg-[var(--reader-surface-alt)] transition-colors"
        >
          <SlidersHorizontal size={18} />
        </button>
      )}
      {/* Sleek Header */}
      <div className={`bg-[var(--reader-surface)] text-[var(--app-text)] h-auto min-h-16 flex flex-wrap gap-y-2 justify-between items-center px-2 md:px-6 py-2 shadow-sm border-b border-[var(--reader-line)] z-30 transition-all duration-300 w-full shrink-0 ${showUi ? "relative" : "-translate-y-full opacity-0 absolute pointer-events-none"}`}>
        <div className="flex flex-wrap items-center gap-2 md:gap-4 w-full lg:w-auto">
          <BackButton onClick={onClose} title="Kembali dari pembaca"/>
          <div className="flex bg-[var(--reader-surface-alt)] rounded-lg p-1 gap-1">
            <button onClick={() => changeFontSize(READER_FONT_SIZE.readerStep)} disabled={fontSize >= READER_FONT_SIZE.max} className="px-2 md:px-3 py-1 hover:bg-[var(--reader-surface)] rounded shadow-sm text-base md:text-lg font-bold disabled:opacity-40 disabled:hover:bg-transparent" title="Perbesar Huruf" aria-label={`Perbesar huruf (sekarang ${fontSize} px)`}>A+</button>
            <span className="self-center min-w-9 text-center text-xs text-[var(--reader-muted)] tabular-nums" aria-live="polite" title="Ukuran huruf tersimpan untuk kitab berikutnya">{fontSize}px</span>
            <button onClick={() => changeFontSize(-READER_FONT_SIZE.readerStep)} disabled={fontSize <= READER_FONT_SIZE.min} className="px-2 md:px-3 py-1 hover:bg-[var(--reader-surface)] rounded shadow-sm text-base md:text-lg font-bold disabled:opacity-40 disabled:hover:bg-transparent" title="Perkecil Huruf" aria-label={`Perkecil huruf (sekarang ${fontSize} px)`}>A-</button>
          </div>
          <div className="flex flex-wrap items-center gap-1 md:gap-2 ml-1">
            <ReaderDisplayPanel settings={settings ?? {}} onChange={changeSettings} book={bookInfo} />
            <button onClick={toggleFavorite} className={icon} title={isFavorite ? "Hapus dari Favorit" : "Tambahkan ke Favorit"}>
              <Heart size={20} className={isFavorite ? "text-red-500" : ""} fill={isFavorite ? "currentColor" : "none"} />
            </button>
            <button onClick={toggleBookmark} className={icon} title={isBookmarked ? "Hapus Bookmark Halaman" : "Bookmark Halaman Ini"}>
              <Bookmark size={20} className={isBookmarked ? "text-yellow-500" : ""} fill={isBookmarked ? "currentColor" : "none"} />
            </button>
            <button type="button" onClick={copyPage} disabled={loading} className={`${icon} disabled:opacity-40`} title={copied === 'ok' ? 'Tersalin' : copied === 'fail' ? 'Browser menolak menyalin; pilih teks lalu salin manual' : 'Salin teks halaman ini'} aria-label="Salin teks halaman ini">
              {copied === 'ok' ? <Check size={20} className="text-emerald-600" /> : <Copy size={20} className={copied === 'fail' ? 'text-red-500' : ''} />}
            </button>
            <div className="relative">
              <button type="button" onClick={e => { e.stopPropagation(); setSharePage(v => !v); }} aria-expanded={sharePage} className={icon} title="Bagikan halaman ini" aria-label="Bagikan halaman ini"><Share2 size={20} /></button>
              {sharePage && <div className="absolute left-0 top-full z-50 mt-2"><ReaderShareMenu source={shareSource(currentPage)} onClose={() => setSharePage(false)} /></div>}
            </div>
            <ReaderSpeech speech={speech} onPlay={speakPage} autoNext={autoNext} onAutoNext={setAutoNext} />
            <a href={`/api/download/${bookId}`} target="_blank" className={icon} title="Download Word" onClick={e => e.stopPropagation()}>
              <Download size={20} />
            </a>
            <a href={`/api/download/${bookId}/pdf`} target="_blank" rel="noopener noreferrer" className={icon} title="Download / Cetak PDF" onClick={e => e.stopPropagation()}>
              <FileText size={20} />
            </a>
            <button type="button" onClick={e => { e.stopPropagation(); const open = !(showSidebar && sidebarTab === 'search'); setSidebarTab('search'); setShowSidebar(open); }} aria-pressed={showSidebar && sidebarTab === 'search'} className={icon} title="Cari dalam kitab ini" aria-label="Cari dalam kitab ini">
              <Search size={20} />
            </button>
            {linked.groups.length > 0 && <button type="button" onClick={(e) => { e.stopPropagation(); toggleLinked(!linkedHidden); }} aria-pressed={!linkedHidden}
              className={`px-2 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1 border transition-colors ${linkedHidden ? 'text-[var(--reader-muted)] border-[var(--reader-line)] hover:bg-[var(--reader-surface-alt)]' : 'bg-[var(--app-primary-hover)] text-white border-transparent'}`}
              title={linkedHidden ? 'Tampilkan kitab terkait di samping' : 'Sembunyikan kitab terkait'}>
              <BookOpen size={16}/>{roleLabel(linked.groups[0].role)}{linked.groups.length > 1 ? ` ${linked.groups.length}` : ''}
            </button>}
            <button onClick={(e) => { e.stopPropagation(); const open = !(showSidebar && sidebarTab !== 'search'); if (sidebarTab === 'search') setSidebarTab('toc'); setShowSidebar(open); loadToc(); }} className={`${icon} relative`} title="Daftar isi dan catatan">
              <Menu size={20} />
              {notes.length > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-[var(--app-primary)] px-1 text-[10px] font-bold leading-4 text-white">{notes.length}</span>}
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
      {/* AI tools: a fixed row under the header, outside the scrolling text, so they stay put while reading. */}
      {showUi && <div className="shrink-0 border-b border-[var(--reader-line)] bg-[var(--reader-surface)] font-sans z-20" onClick={e=>e.stopPropagation()}>
        <div role="toolbar" aria-label="Alat AI untuk halaman ini" className="mx-auto flex max-w-5xl items-center justify-start sm:justify-center gap-2 overflow-x-auto px-2 py-1.5 [scrollbar-width:none]">
          <button type="button" disabled={loading||aiBusy||offline} onMouseDown={e=>e.preventDefault()} onClick={()=>askPage('explain')} title="Jelaskan halaman ini dengan AI" className={`${tool} bg-[var(--app-primary-hover)] text-white border-transparent hover:opacity-90`}><Sparkles size={16}/>Jelaskan</button>
          <button type="button" disabled={loading||aiBusy||offline} onMouseDown={e=>e.preventDefault()} onClick={()=>askPage('translate')} title="Terjemahkan halaman ini dengan AI" className={`${tool} border-[var(--app-primary)] text-[var(--app-text)] hover:bg-[var(--reader-surface-alt)]`}><Languages size={16}/>Terjemahkan</button>
          <button type="button" disabled={loading||harakatBusy||!hasArabic||(offline&&!harakat)} onMouseDown={e=>e.preventDefault()} onClick={giveHarakat} aria-pressed={harakatShown} title={hasArabic?'AI memberi harakat pada teks Arab halaman ini':'Halaman ini tidak memuat teks Arab'} className={`${tool} ${harakatShown?'bg-[var(--app-primary-hover)] text-white border-transparent':'border-[var(--app-primary)] text-[var(--app-text)] hover:bg-[var(--reader-surface-alt)]'}`}>{harakatBusy?<Loader2 size={16} className="animate-spin"/>:<PenLine size={16}/>}{harakatBusy?'Memberi harakat…':harakatShown?'Teks asli':harakat?.key===harakatKey?'Tampilkan harakat':'Harakat'}</button>
        </div>
        {(harakatShown||harakatError)&&<p role={harakatError?'alert':'status'} className={`px-3 pb-1.5 text-center text-xs ${harakatError?'text-red-600':'text-[var(--reader-muted)]'}`}>{harakatError||`Harakat dibuat AI; periksa sebelum dipakai. Huruf teks tidak diubah.${harakat!.rejected?` ${harakat!.rejected} baris tetap tanpa harakat karena tidak lolos pemeriksaan.`:''}`}</p>}
      </div>}
      {offline && <div role="status" className="flex items-center justify-center gap-2 bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900 shrink-0"><WifiOff size={14} />Tanpa koneksi: menampilkan salinan offline di perangkat ini.</div>}

      {/* Sidebar Overlay */}
      {showSidebar && <div className="absolute inset-0 bg-black/20 z-[35] transition-opacity" onClick={(e) => { e.stopPropagation(); setShowSidebar(false); }} />}

      {/* Sidebar: contents, search in the book, highlights and notes */}
      <div className={`absolute right-0 top-0 bottom-0 w-80 max-w-[85vw] bg-[var(--reader-surface)] text-[var(--app-text)] border-s border-[var(--reader-line)] shadow-2xl z-[40] transform transition-transform duration-300 flex flex-col ${showSidebar ? 'translate-x-0' : 'translate-x-full'}`}>
        {sidebarTab === 'search' ? <div className="flex items-center gap-2 bg-[var(--reader-surface-alt)] px-4 py-3 mt-16 md:mt-20 font-sans">
          <Search size={16} className="text-[var(--reader-accent)]"/><span className="flex-1 text-sm font-bold">Cari dalam kitab ini</span>
          <button type="button" onClick={() => setShowSidebar(false)} className="rounded-lg px-2 py-1 text-xs font-semibold text-[var(--reader-muted)] hover:bg-[var(--reader-surface)]">Tutup</button>
        </div> : <div className="flex bg-[var(--reader-surface-alt)] p-2 gap-2 mt-16 md:mt-20">
          <button onClick={() => setSidebarTab('toc')} aria-pressed={sidebarTab === 'toc'} className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-1.5 ${sidebarTab === 'toc' ? 'bg-[var(--reader-surface)] shadow text-[var(--reader-accent)]' : 'text-[var(--reader-muted)] hover:bg-[var(--reader-surface)]'}`}><List size={16}/> Isi</button>
          <button onClick={() => setSidebarTab('notes')} aria-pressed={sidebarTab === 'notes'} className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-1.5 ${sidebarTab === 'notes' ? 'bg-[var(--reader-surface)] shadow text-[var(--reader-accent)]' : 'text-[var(--reader-muted)] hover:bg-[var(--reader-surface)]'}`}><StickyNote size={16}/> Catatan</button>
        </div>}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col">
          {/* All tabs stay mounted so search results survive switching tabs and back. */}
          <div className={`flex flex-col gap-1 ${sidebarTab === 'toc' ? '' : 'hidden'}`}>
            {!tocLoaded ? <div role="status" className="text-center text-[var(--reader-muted)] p-4">Memuat daftar isi…</div> :
             toc.length === 0 ? <div className="text-center text-[var(--reader-muted)] p-4">Tidak ada daftar isi untuk kitab ini.</div> :
             toc.map((item, index) => (
               <button key={`${item.id}-${index}`} onClick={() => { setCurrentPageId(item.id); setShowSidebar(false); }}
                 className={`text-right p-2 hover:bg-[var(--reader-surface-alt)] rounded text-sm font-medium ${item.lvl === 1 ? 'font-bold text-[var(--app-text)]' : item.lvl === 2 ? 'pr-4 text-[var(--reader-accent)]' : 'pr-8 text-[var(--reader-muted)]'}`}
                 dir="auto" style={{ fontFamily: 'var(--arabic-font)' }}>{item.tit}</button>
             ))}
          </div>
          <div className={sidebarTab === 'search' ? 'flex flex-col flex-1 min-h-0' : 'hidden'}>
            <ReaderBookSearch key={bookId} bookId={bookId} active={showSidebar && sidebarTab === 'search'} currentPageId={currentPage?.id} onOpen={(pageId, query) => { setLocalHighlight(query); setCurrentPageId(pageId); setShowSidebar(false); }}/>
          </div>
          <div className={sidebarTab === 'notes' ? 'space-y-2' : 'hidden'}>
            {notes.length === 0 ? <p className="p-4 text-center text-sm text-[var(--reader-muted)]">Belum ada sorotan di kitab ini. Pilih teks di halaman, lalu pilih warna atau Catatan.</p> :
              <ReaderNotesList notes={[...notes].sort((a, b) => a.pageId - b.pageId)} showPlace onUpdate={updateNote} onRemove={removeNote} onOpen={note => { setCurrentPageId(note.pageId); setShowSidebar(false); }} />}
          </div>
        </div>
      </div>

      {/* Content Area - Like physical pages on a desk */}
      <div className={`flex-1 flex ${showSplit ? 'flex-col lg:flex-row' : 'flex-col'} overflow-hidden relative cursor-pointer lg:cursor-auto`} onClick={toggleUi} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>

        {/* Main Book Page */}
        <div ref={scrollRef} className={`flex-1 p-0 md:p-4 lg:p-8 overflow-y-auto custom-scrollbar ${showUi ? "pb-24 md:pb-8" : "pb-4"}`}>
          <div className="w-full mx-auto md:rounded-sm shadow-[0_0_25px_rgba(0,0,0,0.05)] border-0 md:border border-[var(--reader-line)] flex flex-col min-h-full" style={{ backgroundColor: 'var(--reader-paper)', maxWidth: TEXT_WIDTHS[display.width].css }}>
            <div className="px-4 md:px-8 py-3 md:py-4 border-b border-[var(--reader-line)] flex justify-between items-center text-[var(--reader-muted)] font-sans text-xs md:text-sm">
              <span className="font-bold truncate max-w-[50%]" dir="auto" style={{ fontFamily: 'var(--arabic-font)' }}>{bookInfo?.bk}</span>
              <span>Jilid: {currentPage?.part} • Hal: {currentPage?.page}</span>
            </div>

            {aiRequest&&!loading&&aiRequest.source?.bookId===bookId&&aiRequest.source?.pageId===currentPage.id&&<div ref={aiPanelRef} className="scroll-mt-2"><ReaderAiPanel request={aiRequest} onBusyChange={onAiBusy} onClose={closeAi} onShowSource={()=>currentText()?.scrollIntoView({block:'start'})}/></div>}
            <div className="p-4 md:p-8 lg:p-12 flex-1">
              {/* While the next page loads the current one stays, slightly faded: no blank flash between pages. */}
              {loading && !scrollMode && <div className="reader-progress" role="status" aria-label="Memuat halaman" />}
              {!currentPage ? (
                <div className="flex h-full items-center justify-center">
                  <div className="w-8 h-8 border-4 border-[var(--reader-muted)] border-t-transparent rounded-full animate-spin"></div>
                </div>
              ) : (
                <div ref={textRootRef} className={`flex flex-col transition-opacity duration-200 ${loading && !scrollMode ? 'opacity-60' : 'opacity-100'}`}>
                  {scrollMode && <button type="button" onClick={e => { e.stopPropagation(); void loadEarlier(); }} className="mb-6 self-center rounded-xl border border-[var(--reader-line)] px-4 py-2 font-sans text-sm font-semibold text-[var(--reader-muted)] hover:bg-[var(--reader-surface-alt)]">Muat halaman sebelumnya</button>}
                  {shownPages.map((page, index) => (
                    <section key={scrollMode || index ? page.id : `p${pageKeyState}`} data-page-section={page.id} className={`${index ? 'mt-10 border-t border-dashed border-[var(--reader-line)] pt-6' : ''} ${!scrollMode && index ? 'reader-page-in' : ''}`}>
                      {index > 0 && <p className="mb-4 text-center font-sans text-xs font-semibold text-[var(--reader-muted)]">Jilid {page.part} • Hal {page.page}</p>}
                      <div data-page-text={page.id} className={`flex flex-col ${!scrollMode && !index && slideDir ? (slideDir === 'left' ? 'reader-page-next' : 'reader-page-prev') : ''}`} style={textStyle}>
                        <RowaLinkedText html={pageHtml(page)} highlight={localHighlight}/>
                      </div>
                    </section>
                  ))}
                  {!scrollMode && <div className="mt-10 mb-20 flex justify-center font-sans" onClick={e => e.stopPropagation()}>
                    {extraFor.end ? <p className="text-sm text-[var(--reader-muted)]">Akhir kitab.</p> :
                      <button type="button" onClick={() => void appendNext()} disabled={extraFor.busy || loading}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--app-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--reader-accent)] hover:bg-[var(--reader-surface-alt)] disabled:opacity-50"
                        title="Tampilkan halaman berikutnya di bawah halaman ini, tanpa meninggalkannya">
                        {extraFor.busy ? 'Memuat…' : 'Halaman berikutnya'}<ChevronDown size={18} />
                      </button>}
                  </div>}
                  {scrollMode && <div ref={sentinelRef} className="py-8 text-center font-sans text-sm text-[var(--reader-muted)]">{scrollEnd ? 'Akhir kitab.' : loadingMore ? 'Memuat halaman berikutnya…' : ''}</div>}
                </div>
              )}
              {pageNotes.length > 0 && !loading && <details className="mt-8 rounded-xl border border-[var(--reader-line)] p-3 font-sans text-sm" onClick={e => e.stopPropagation()} open>
                <summary className="cursor-pointer font-semibold">Sorotan & catatan di halaman ini ({pageNotes.length})</summary>
                <div className="mt-3"><ReaderNotesList notes={pageNotes} onUpdate={updateNote} onRemove={removeNote} /></div>
              </details>}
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

      {selected && <ReaderSelectionBar key={`${selected.pageId}:${selected.text}`} selected={selected} source={shareSource(pageOf(selected.pageId))}
        onHighlight={color => void saveSelection(color)} onNote={(note, color) => void saveSelection(color, note)}
        onRowa={selectedNarrator ? () => openRowa(selectedNarrator) : undefined}
        onBusy={lockSelection} onDone={() => { selectionLocked.current = false; window.getSelection()?.removeAllRanges(); setSelected(null); }} />}

      {showUi && <details className="sm:hidden absolute bottom-24 right-3 z-30"><summary className="bg-[var(--reader-surface)] text-[var(--app-text)] rounded-xl shadow border border-[var(--reader-line)] px-3 py-2 text-sm cursor-pointer">Navigasi lainnya</summary><div className="absolute bottom-full right-0 mb-2 bg-[var(--reader-surface)] text-[var(--app-text)] shadow-xl rounded-xl border border-[var(--reader-line)] p-2 w-52 flex flex-col text-sm"><button onClick={firstPage} disabled={loading} className="p-2 text-left">Halaman pertama</button><button onClick={prevJuz} disabled={loading} className="p-2 text-left">Jilid sebelumnya</button><button onClick={nextJuz} disabled={loading} className="p-2 text-left">Jilid selanjutnya</button><button onClick={lastPage} disabled={loading} className="p-2 text-left">Halaman terakhir</button></div></details>}
      {/* Floating Bottom Navigation */}
      <div className={`absolute bottom-4 md:bottom-6 left-1/2 transform -translate-x-1/2 flex items-center bg-[var(--reader-surface)] shadow-2xl rounded-full p-1 md:p-2 border border-[var(--reader-line)] z-30 font-sans w-[95%] md:w-auto justify-between md:justify-center transition-all duration-300 ${showUi ? "translate-y-0 opacity-100" : "translate-y-24 opacity-0 pointer-events-none"} `}>
        <div className="flex gap-1 md:gap-2">
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); firstPage(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Halaman Pertama" title="Halaman Pertama (Home)"><SkipBack size={20} /></button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); prevJuz(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Juz/Jilid Sebelumnya" title="Juz/Jilid Sebelumnya"><ChevronsLeft size={20} /></button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('right'); prevPage(); }} disabled={loading} className="bg-[var(--app-primary)] text-white hover:bg-[var(--app-primary-hover)] p-2 md:p-3 rounded-full transition-all disabled:opacity-50 shadow-md" title="Halaman Sebelumnya (←)" aria-label="Halaman Sebelumnya"><ChevronLeft size={24} /></button>
        </div>

        <ReaderJump api={api} pageId={currentPage.id} part={currentPage.part} page={currentPage.page} disabled={loading} onOpen={page => { setSlideDir(''); setCurrentPageId(page.id); }} />

        <div className="flex gap-1 md:gap-2">
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); nextPage(); }} disabled={loading} className="bg-[var(--app-primary)] text-white hover:bg-[var(--app-primary-hover)] p-2 md:p-3 rounded-full transition-all disabled:opacity-50 shadow-md" title="Halaman Selanjutnya (→)" aria-label="Halaman Selanjutnya"><ChevronRight size={24} /></button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); nextJuz(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Juz/Jilid Selanjutnya" title="Juz/Jilid Selanjutnya"><ChevronsRight size={20} /></button>
          <button onClick={(e) => { e.stopPropagation(); setSlideDir('left'); lastPage(); }} disabled={loading} className="hidden sm:inline-flex bg-[var(--reader-surface-alt)] text-[var(--reader-accent)] hover:bg-[var(--app-primary)] hover:text-white p-2 md:p-3 rounded-full transition-all disabled:opacity-50" aria-label="Halaman Terakhir" title="Halaman Terakhir (End)"><SkipForward size={20} /></button>
        </div>
      </div>
    </div>
  );
};

export default ReaderModal;
