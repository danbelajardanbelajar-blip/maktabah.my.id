import { pushLocation } from '../lib/back-navigation';
import React, { useState, useEffect, useCallback, useRef, useId } from 'react';
import { webAPI } from '../api';
import { BookTransfer } from './BookTransfer';
import { NuOnlineImport } from './NuOnlineImport';
import { NuKhutbahImport } from './NuKhutbahImport';
import { RowaDatabase } from './RowaDatabase';
import { AuthorDatabase } from './AuthorDatabase';
import { AuthorReview } from './AuthorReview';
import { AiSettings } from './AiSettings';
import { useModalFocus } from '../lib/use-modal-focus';
import { adminParent, adminTitle, adminGroup, adminLocation } from '../lib/admin-navigation';
import { AdminNavigation } from './AdminNavigation';
import { AdminMessages } from './AdminMessages';
import { useAdminInbox } from '../lib/use-admin-inbox';
import { restoreAdminEntities } from '../lib/admin-loader';
import { StorageCleanup } from './StorageCleanup';
import { AdminUsers } from './AdminUsers';
import { AskLogDetail } from './AskLogDetail';
import { KhutbahLogDetail } from './KhutbahLogDetail';
import { LibraryLogData } from './LibraryLogData';
import {AdminLogSummary} from './AdminLogSummary';
import { BackButton } from './BackButton';
import { navigationHash, parseNavigation, routePage } from '../lib/navigation';
import type { AdminView } from '../lib/admin-navigation';
import { LogIn, Edit2, Trash2, Save, X, Search, ChevronLeft, ChevronRight, LogOut, Globe, FolderOpen, BookOpen, FileText, Eye, AlertTriangle, MessageSquare, BookPlus, Upload, Download, FolderSync, Activity, Calendar, BarChart2, CheckCircle2, Loader2, GitMerge, Layers, Star, ThumbsUp, Clock, XCircle, Hash, Folder } from 'lucide-react';
import { CategoryMergeModal } from './CategoryMergeModal';
import { AdminDailyChart } from './AdminDailyChart';
import { GoogleLoginButton } from './GoogleLoginButton';
import { SubmissionConversationAction } from './SubmissionConversation';
import type { SubmissionKind } from '../lib/submission-conversations';

// ==================== TYPES ====================
interface Category { id: number; name: string; catord: number; lvl: number; book_count: number; }
interface Book { bkid: number; bk: string | null; cat: number | null; cat_name: string; }
interface PageRow { id: number; book_id: number; part: number; page: number; preview: string; }

// ==================== HELPERS ====================

const downloadCSV = (data: any[], filename: string) => {
  if (!data || data.length === 0) return;
  const keys = Object.keys(data[0]);
  const csvContent = [
    keys.join(','),
    ...data.map(row => keys.map(k => '"' + String(row[k] ?? '').replace(/"/g, '""') + '"').join(','))
  ].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const formatIntervalDuration = (seconds: number | null | undefined) => {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const totalSec = Math.max(0, Math.round(seconds));
  if (totalSec < 60) return `${totalSec} dtk`;
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return s > 0 ? `${m} mnt ${s} dtk` : `${m} mnt`;
  }
  if (totalSec < 86400) {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
  }
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  return h > 0 ? `${d} hr ${h} jam` : `${d} hr`;
};

const SelectionBar = ({ count, onDownload, extraActions }: { count: number, onDownload: () => void, extraActions?: React.ReactNode }) => {
  if (count === 0) return null;
  return (
    <div className="bg-[var(--app-primary)] text-white px-4 py-3 flex flex-wrap gap-3 items-center justify-between mb-4 rounded-xl shadow-md">
      <span className="font-bold">{count} item dipilih</span>
      <div className="flex flex-wrap gap-2">
        {extraActions}
        <button onClick={onDownload} className="bg-white text-[var(--app-primary)] px-3 py-1.5 rounded font-bold text-sm flex items-center gap-2 hover:bg-gray-50 transition-colors">
          <Download size={16}/> Download CSV
        </button>
      </div>
    </div>
  );
};

const adminFetch = (_token: string, fn: () => Promise<any>, onLogout: () => void, setErr: (e: string) => void) =>
  fn().catch((err: any) => {
    if (err.message === '401') { onLogout(); } else { setErr(err.message || 'Terjadi kesalahan'); }
    return null;
  });

const Pagination = ({ page, total, limit, onChange, loading, onLimitChange }: any) => {
  const totalPages = Math.ceil(total / limit);
  if (total <= 0) return null;
  return (
    <div className="flex justify-between items-center px-4 py-3 border-t bg-gray-50 flex-wrap gap-3">
      <div className="flex items-center gap-3">
        <span className="text-sm text-gray-500">Hal {page} dari {totalPages} ({total} item)</span>
        {onLimitChange && (
          <select 
            value={limit} 
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="text-sm border border-gray-300 rounded-md py-1 px-2 bg-white outline-none cursor-pointer"
          >
            <option value={15}>15 per hal</option>
            <option value={20}>20 per hal</option>
            <option value={25}>25 per hal</option>
            <option value={30}>30 per hal</option>
            <option value={50}>50 per hal</option>
            <option value={100}>100 per hal</option>
            <option value={500}>500 per hal</option>
          </select>
        )}
      </div>
      <div className="flex gap-2">
        <button aria-label="Halaman sebelumnya" onClick={() => onChange(page - 1)} disabled={page === 1 || loading} className="p-2 rounded-lg border bg-white shadow-sm hover:bg-gray-50 disabled:opacity-40"><ChevronLeft size={18} /></button>
        <button aria-label="Halaman berikutnya" onClick={() => onChange(page + 1)} disabled={page >= totalPages || loading} className="p-2 rounded-lg border bg-white shadow-sm hover:bg-gray-50 disabled:opacity-40"><ChevronRight size={18} /></button>
      </div>
    </div>
  );
};

const ErrorBanner = ({ msg, onClose }: { msg: string, onClose: () => void }) => (
  <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-start gap-2 mb-4">
    <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
    <span className="flex-1 text-sm">{msg}</span>
    <button onClick={onClose}><X size={16} /></button>
  </div>
);

// ==================== LOGIN ====================
const LoginForm = ({ onLogin, onClose }: { onLogin: (t: string) => void, onClose: () => void }) => {
  const dialogRef = useModalFocus(onClose);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await webAPI.adminLogin({ username, password });
      if (res.success) onLogin(res.token);
    } catch { setError('Username atau password salah'); }
    setLoading(false);
  };

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Login administrator" tabIndex={-1} className="fixed inset-0 bg-black/50 flex justify-center items-center z-[80] p-4">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl relative">
        <div className="px-6 pt-5"><BackButton onClick={onClose} title="Kembali ke beranda"/></div>
        <button onClick={onClose} className="absolute top-4 right-4 text-gray-400 hover:text-gray-700 p-1"><X size={20} /></button>
        <div className="p-8">
          <div className="text-center mb-8">
            <div className="w-16 h-16 bg-[var(--app-primary)]/10 text-[var(--app-primary)] rounded-full flex items-center justify-center mx-auto mb-4"><LogIn size={32} /></div>
            <h2 className="text-2xl font-bold text-gray-800">Admin Login</h2>
          </div>
          {error && <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm text-center mb-4 border border-red-100">{error}</div>}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Username</label>
              <input type="text" value={username} onChange={e => setUsername(e.target.value)} required autoFocus className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[var(--app-primary)]" />
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} required className="w-full border-2 border-gray-200 rounded-xl px-4 py-3 focus:outline-none focus:border-[var(--app-primary)]" />
            </div>
            <button type="submit" disabled={loading} className="w-full bg-[var(--app-primary)] text-white font-bold py-3 rounded-xl hover:bg-[var(--app-primary-hover)] disabled:opacity-50 mt-2">
              {loading ? 'Memproses...' : 'Masuk'}
            </button>
          </form>
          <div className="mt-5 pt-5 border-t border-gray-100 space-y-2">
            <p className="text-xs text-center text-gray-500">Atau masuk sebagai admin menggunakan Google</p>
            <GoogleLoginButton onSuccess={(r) => { if (r.adminToken) onLogin(r.adminToken); else onClose(); }} />
          </div>
        </div>
      </div>
    </div>
  );
};

// Keep deletion feedback visible even when the deleted row disappears or the user has scrolled.
const useDeletionFeedback = (token: string, onLogout: () => void, setError: (message: string) => void, onRecovered: () => void) => {
  const locked = useRef(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'pending' | 'success' | 'error'; message: string } | null>(null);
  const run = async (action: (onProgress: (message: string) => void) => Promise<any>, message: (result: any) => string, onSuccess: () => void) => {
    if (locked.current) return;
    locked.current = true;
    setPending(true);
    setError('');
    setNotice({ kind: 'pending', message: 'Sedang menghapus data. Mohon tunggu…' });
    let result;
    try {
      result = await action(message => setNotice({ kind: 'pending', message }));
      if (!result?.success) throw new Error(result?.error || 'Server belum mengonfirmasi penghapusan.');
    } catch (error: any) {
      const message = error.message === '401' ? 'Sesi berakhir. Silakan masuk kembali.' : error.message || 'Penghapusan tidak berhasil dikonfirmasi. Silakan periksa koneksi dan muat ulang daftar.';
      setError(message);
      setNotice({ kind: 'error', message });
      if (error.message === '401') onLogout();
      return;
    } finally {
      locked.current = false;
      setPending(false);
    }
    setNotice({ kind: 'success', message: message(result) });
    onSuccess();
  };
  const recoveryCallback = useRef(onRecovered);
  recoveryCallback.current = onRecovered;
  useEffect(() => {
    let disposed = false;
    webAPI.resumeDeletion(token, message => {
      if (!disposed) { locked.current = true; setPending(true); setNotice({ kind: 'pending', message }); }
    }).then(result => {
      if (!disposed && result) {
        setNotice({ kind: 'success', message: `Penghapusan selesai: ${result.deleted.books} kitab, ${result.deleted.pages} halaman, dan ${result.deleted.titles} entri daftar isi dihapus.` });
        recoveryCallback.current();
      }
    }).catch(error => {
      if (!disposed) { setNotice({ kind: 'error', message: error.message }); if (error.message === '401') onLogout(); }
    }).finally(() => { if (!disposed) { locked.current = false; setPending(false); } });
    return () => { disposed = true; };
  }, [token]);
  const feedback = notice && (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-xl" aria-live="polite" aria-atomic="true">
      <div role={notice.kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 p-4 rounded-xl border shadow-lg ${notice.kind === 'success' ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : notice.kind === 'error' ? 'bg-red-50 border-red-300 text-red-900' : 'bg-blue-50 border-blue-300 text-blue-900'}`}>
        {notice.kind === 'pending' ? <Loader2 className="animate-spin shrink-0" size={22} /> : notice.kind === 'success' ? <CheckCircle2 className="shrink-0" size={22} /> : <AlertTriangle className="shrink-0" size={22} />}
        <p className="flex-1 text-sm font-semibold break-words">{notice.message}</p>
        {notice.kind !== 'pending' && <button type="button" onClick={() => setNotice(null)} aria-label="Tutup pemberitahuan" className="p-1 rounded hover:bg-black/5"><X size={18} /></button>}
      </div>
    </div>
  );
  return { pending, run, feedback };
};

const ShortBooksView = ({ token, onLogout, onChanged }: {
  token: string;
  onLogout: () => void;
  onChanged: () => void;
}) => {
  const params = parseNavigation(window.location.hash).params;
  const [criteria, setCriteria] = useState(() => {
    const saved = Number(params.get('chars'));
    return { threshold: Number.isInteger(saved) && saved >= 1 && saved <= 5000 ? saved : 1500, page: routePage(params.get('sp')) };
  });
  const [draft, setDraft] = useState(String(criteria.threshold));
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [editing, setEditing] = useState<Book | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof webAPI.getAdminShortBooks>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = () => { setVersion(value => value + 1); onChanged(); };
  const openEditor = (book: Book, button: HTMLButtonElement) => {
    opener.current = button;
    setEditing(book);
  };
  const closeEditor = () => {
    const button = opener.current;
    setEditing(null);
    requestAnimationFrame(() => button?.focus({ preventScroll: true }));
  };
  const deletion = useDeletionFeedback(token, onLogout, setError, () => {
    setSelected(new Set());
    reload();
  });
  const pageIds = result?.data.filter(book => book.editable).map(book => book.bkid) ?? [];
  const selectedOnPage = pageIds.filter(id => selected.has(id)).length;
  const blocked = loading || deletion.pending;

  const selectBooks = (ids: number[], checked: boolean) => {
    setSelected(current => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    webAPI.getAdminShortBooks(token, criteria.threshold, criteria.page, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setResult(data);
        const route = parseNavigation(window.location.hash);
        if (route.tab === 'admin' && route.params.get('view') === 'short_books') {
          route.params.set('chars', String(criteria.threshold));
          route.params.set('sp', String(data.page));
          window.history.replaceState(window.history.state, '', '#/admin?' + route.params);
        }
      }).catch(reason => {
        if (controller.signal.aborted) return;
        if (reason.message === '401') onLogout();
        else setError(reason.message || 'Gagal memuat daftar kitab.');
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, criteria, version, onLogout]);

  const remove = async (book: Book) => {
    if (deletion.pending || !window.confirm('Hapus kitab "' + (book.bk || 'ID ' + book.bkid) + '" beserta halaman, daftar isi, dan relasinya? Tindakan ini tidak dapat dibatalkan.')) return;
    await deletion.run(progress => webAPI.deleteAdminBook(token, book.bkid, progress),
      response => `Kitab #${book.bkid} dihapus beserta ${response.deleted.pages} halaman.`,
      () => { selectBooks([book.bkid], false); reload(); });
  };

  const removeSelected = async () => {
    if (blocked || !selected.size) return;
    const ids = Array.from(selected);
    if (!window.confirm('Hapus ' + ids.length + ' kitab terpilih beserta seluruh halaman, daftar isi, dan relasinya? Tindakan ini tidak dapat dibatalkan.')) return;
    await deletion.run(progress => webAPI.bulkDeleteBooks(token, ids, progress),
      response => `${response.deleted.books} kitab berhasil dihapus beserta ${response.deleted.pages} halaman.`,
      () => { selectBooks(ids, false); reload(); });
  };

  return <section className="space-y-4">
    {deletion.feedback}
    <header>
      <h1 className="text-2xl font-bold">Deteksi Kitab Pendek</h1>
      <p className="mt-2 text-sm text-gray-600">Daftar ini menandai kitab yang seluruh isi teksnya di bawah ambang. Angka 1.500 karakter adalah perkiraan satu halaman A4. Periksa isi sebelum mengedit atau menghapus.</p>
    </header>
    <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4" onSubmit={event => {
      event.preventDefault();
      const threshold = Number(draft);
      if (threshold !== criteria.threshold) setSelected(new Set());
      setCriteria({ threshold, page: 1 });
    }}>
      <label className="text-sm font-semibold">Ambang karakter
        <input type="number" min="1" max="5000" required value={draft} onChange={event => setDraft(event.target.value)} className="mt-1 block w-36 rounded-lg border p-2" />
      </label>
      <button type="submit" disabled={loading || deletion.pending} className="rounded-lg bg-[var(--app-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Periksa kitab</button>
    </form>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    {loading && <p role="status" className="text-sm text-gray-600">Memindai teks kitab. Mohon tunggu…</p>}
    {!error && result && <>
      {!loading && <p role="status" className="text-sm font-semibold">{result.total.toLocaleString('id-ID')} kitab di bawah {criteria.threshold.toLocaleString('id-ID')} karakter</p>}
      {(pageIds.length > 0 || selected.size > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-4 py-3">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4"
              checked={pageIds.length > 0 && selectedOnPage === pageIds.length}
              ref={input => { if (input) input.indeterminate = selectedOnPage > 0 && selectedOnPage < pageIds.length; }}
              onChange={event => selectBooks(pageIds, event.currentTarget.checked)} disabled={blocked || !pageIds.length} />
            Pilih semua di halaman ini
          </label>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span aria-live="polite">{selected.size.toLocaleString('id-ID')} dipilih</span>
            {selected.size > 0 && <>
              <button type="button" onClick={() => setSelected(new Set())} disabled={deletion.pending} className="rounded-lg border px-3 py-2 disabled:opacity-50">Batalkan pilihan</button>
              <button type="button" onClick={() => void removeSelected()} disabled={blocked}
                className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Hapus terpilih</button>
            </>}
          </div>
        </div>
      )}
      {!result.data.length ? (!loading && <p className="rounded-xl border bg-white p-4 text-sm text-gray-600">Tidak ada kitab yang sesuai.</p>) :
        <ul className="divide-y rounded-xl border bg-white">
          {result.data.map(book => {
            const description = <>ID {book.bkid} · {book.cat_name || 'Tanpa kategori'} · {book.characters.toLocaleString('id-ID')} karakter · {book.pages.toLocaleString('id-ID')} halaman tersimpan</>;
            return <li key={book.bkid} className={`flex flex-wrap items-stretch justify-between ${selected.has(book.bkid) ? 'bg-amber-50' : ''}`}>
              {book.editable ? <>
                <label className="flex shrink-0 cursor-pointer items-center pl-4 pr-1">
                  <input type="checkbox" className="size-4"
                    aria-label={'Pilih ' + (book.bk || 'kitab #' + book.bkid)}
                    checked={selected.has(book.bkid)} disabled={blocked}
                    onChange={event => selectBooks([book.bkid], event.currentTarget.checked)} />
                </label>
                <button type="button" aria-haspopup="dialog" disabled={deletion.pending}
                  onClick={event => openEditor(book, event.currentTarget)}
                  className="min-w-0 flex-1 basis-32 px-4 py-3 text-start transition-colors hover:bg-emerald-50 disabled:opacity-50">
                  <span className="block font-bold wrap-anywhere" dir="auto">{book.bk || 'Tanpa judul'}</span>
                  <span className="mt-1 block text-sm text-gray-600">{description}</span>
                </button>
                <div className="flex shrink-0 items-center gap-2 px-4 py-3">
                  <button type="button" aria-haspopup="dialog" disabled={deletion.pending} onClick={event => openEditor(book, event.currentTarget)}
                    className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50">Edit</button>
                  <button type="button" disabled={loading || deletion.pending} onClick={() => void remove(book)}
                    className="rounded-lg border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">Hapus</button>
                </div>
              </> : <div className="p-4">
                <h2 className="font-bold wrap-anywhere" dir="auto">{book.bk || 'Tanpa judul'}</h2>
                <p className="mt-1 text-sm text-gray-600">{description}</p>
                <p className="mt-1 text-xs text-gray-600">Sumber tambahan · hanya baca</p>
              </div>}
            </li>;
          })}
        </ul>}
      {result.total > result.limit && <Pagination page={result.page} total={result.total} limit={result.limit}
        onChange={(page: number) => setCriteria({ ...criteria, page })} loading={loading || deletion.pending} />}
    </>}
    {editing && <ShortBookEditModal token={token} onLogout={onLogout} book={editing}
      onClose={closeEditor} onSaved={() => { selectBooks([editing.bkid], false); closeEditor(); reload(); }} />}
  </section>;
};

// ==================== CATEGORIES VIEW ====================
const CategoriesView = ({ token, onLogout, onSelectCategory, onChanged }: { token: string, onLogout: () => void, onSelectCategory: (cat: Category) => void, onChanged: () => void }) => {
  const [cats, setCats] = useState<Category[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.id === item.id)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.id === s.id)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.id !== item.id));
  };

  const [currentPage, setCurrentPage] = useState(() => routePage(parseNavigation(window.location.hash).params.get('cpage')));
  const [limit, setLimit] = useState(() => {const n=Number(parseNavigation(window.location.hash).params.get('csize')); return [15,20,25,30,50,100,500].includes(n)?n:15;});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const deletion = useDeletionFeedback(token, onLogout, setError, () => { load(); onChanged(); });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [query, setQuery] = useState(() => parseNavigation(window.location.hash).params.get('cq') || '');
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeSuccessMsg, setMergeSuccessMsg] = useState('');
  const [addCatMode, setAddCatMode] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);
  useEffect(() => {
    const current=parseNavigation(window.location.hash);
    if (current.tab !== 'admin' || adminLocation(window.location.hash).view !== 'categories') return;
    current.params.set('cpage',String(currentPage)); current.params.set('csize',String(limit)); current.params.set('cq',query);
    window.history.replaceState(window.history.state,'',`#/admin?${current.params}`);
  },[currentPage,limit,query]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getAdminCategories(token), onLogout, setError);
    if (res) setCats(res.data);
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const filtered = cats.filter(c => !query || c.name.includes(query));

  const handleEdit = async (cat: Category) => {
    if (editingId === cat.id) {
      const res = await adminFetch(token, () => webAPI.updateAdminCategory(token, cat.id, { name: editName }), onLogout, setError);
      if (res?.success) { setEditingId(null); load(); }
    } else {
      setEditingId(cat.id);
      setEditName(cat.name);
    }
  };

  const handleDelete = async (cat: Category) => {
    if (deletion.pending) return;
    if (!confirm(`Hapus kategori "${cat.name}" beserta seluruh ${cat.book_count} kitab di dalamnya? Semua teks halaman, daftar isi, dan relasi kitab akan dihapus. Tindakan ini tidak dapat dibatalkan.`)) return;
    await deletion.run(progress => webAPI.deleteAdminCategory(token, cat.id, progress),
      res => `Kategori "${cat.name}" berhasil dihapus beserta ${res.deleted.books} kitab, ${res.deleted.pages} halaman, dan ${res.deleted.titles} entri daftar isi.`,
      () => { setSelected(items => items.filter(item => item.id !== cat.id)); load(); onChanged(); });
  };

  const paginated = filtered.slice((currentPage - 1) * limit, currentPage * limit);
  const handleBulkDelete = async () => {
    if (deletion.pending || !selected.length) return;
    const ids = selected.map(item => item.id);
    const bookCount = selected.reduce((count, item) => count + item.book_count, 0);
    if (!window.confirm(`Hapus ${ids.length} kategori terpilih beserta seluruh ${bookCount} kitab di dalamnya? Semua teks halaman, daftar isi, dan relasi kitab ikut dihapus. Tindakan ini tidak dapat dibatalkan.`)) return;
    await deletion.run(progress => webAPI.bulkDeleteCategories(token, ids, progress),
      res => `${res.deleted.categories} kategori berhasil dihapus beserta ${res.deleted.books} kitab, ${res.deleted.pages} halaman, dan ${res.deleted.titles} entri daftar isi.`,
      () => { setSelected([]); setCurrentPage(1); load(); onChanged(); });
  };
  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim() || creatingCat) return;
    setCreatingCat(true);
    setError('');
    const res = await adminFetch(token, () => webAPI.createAdminCategory(token, newCatName.trim()), onLogout, setError);
    if (res?.success && res.category) {
      setMergeSuccessMsg(`Kategori "${res.category.name}" (ID #${res.category.id}) berhasil ditambahkan.`);
      setNewCatName('');
      setAddCatMode(false);
      await load();
      onChanged();
    }
    setCreatingCat(false);
  };
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {deletion.feedback}
      <div className="p-5 border-b bg-gray-50/50 flex flex-col md:flex-row gap-3 justify-between items-center">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-bold text-gray-800 flex items-center gap-2"><FolderOpen size={20} className="text-[var(--app-primary)]" /> Kategori ({cats.length})</h2>
          <button type="button" onClick={() => setAddCatMode(v => !v)} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--app-primary)] hover:bg-[var(--app-primary-hover)] text-white rounded-lg text-xs font-bold transition-all shadow-sm">
            <Folder size={15} /> {addCatMode ? 'Tutup Form' : '+ Tambah Kategori'}
          </button>
          <button onClick={() => setMergeModalOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold transition-all shadow-sm" title="Gabungkan banyak kategori yang sama / serupa">
            <GitMerge size={15} /> Gabung Kategori
          </button>
        </div>
        <div className="relative w-full md:w-64">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={query} onChange={e => {setQuery(e.target.value);setCurrentPage(1);}} placeholder="Cari kategori..." className="pl-9 pr-4 py-2 border rounded-lg w-full focus:outline-none focus:border-[var(--app-primary)] text-sm" />
        </div>
      </div>
      {addCatMode && (
        <form onSubmit={handleCreateCategory} className="m-4 p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="text-xs font-semibold text-gray-700 flex-1">
            Nama Kategori Baru *
            <input
              required
              value={newCatName}
              onChange={e => setNewCatName(e.target.value)}
              dir="auto"
              placeholder="Contoh: Hasil Bahtsul Masail NU Online atau تصوف..."
              className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal"
              style={{ fontFamily: 'var(--arabic-font)' }}
            />
          </label>
          <div className="flex gap-2 shrink-0">
            <button type="button" onClick={() => setAddCatMode(false)} className="px-3.5 py-2 rounded-lg border text-sm bg-white hover:bg-gray-50">Batal</button>
            <button type="submit" disabled={creatingCat || !newCatName.trim()} className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 inline-flex items-center gap-1.5">
              {creatingCat ? <><Loader2 size={15} className="animate-spin" /> Menyimpan...</> : <><Save size={15} /> Simpan Kategori</>}
            </button>
          </div>
        </form>
      )}
      {/* Infografis Statistik Kategori & Kitab */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 p-4 border-b bg-white">
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg"><FolderOpen size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Kategori</div><div className="text-xl font-bold text-gray-800">{cats.length.toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 bg-blue-100 text-blue-700 rounded-lg"><BookOpen size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Kitab</div><div className="text-xl font-bold text-gray-800">{cats.reduce((acc, c) => acc + (c.book_count || 0), 0).toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-purple-50/50 border-purple-100">
          <div className="p-2.5 bg-purple-100 text-purple-700 rounded-lg"><BarChart2 size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Rata-rata Kitab / Kat.</div><div className="text-xl font-bold text-gray-800">{Math.round(cats.reduce((acc, c) => acc + (c.book_count || 0), 0) / (cats.length || 1)).toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-amber-50/50 border-amber-100">
          <div className="p-2.5 bg-amber-100 text-amber-700 rounded-lg"><Folder size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Kategori Terisi</div><div className="text-xl font-bold text-gray-800">{cats.filter(c => c.book_count > 0).length} <span className="text-xs font-normal text-gray-500">({cats.filter(c => !c.book_count || c.book_count === 0).length} kosong)</span></div></div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      {mergeSuccessMsg && (
        <div className="mx-5 mb-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span className="font-medium">{mergeSuccessMsg}</span>
          </div>
          <button onClick={() => setMergeSuccessMsg('')} className="text-emerald-600 hover:text-emerald-800 p-1"><X size={16} /></button>
        </div>
      )}
      
      <p className="px-5 py-2 text-xs text-gray-500">Checkbox judul tabel memilih kategori pada halaman ini.{selected.length > 0 && ` ${selected.length} kategori dipilih, termasuk ${selected.filter(item => !paginated.some(c => c.id === item.id)).length} di luar halaman ini.`}</p>
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'categoriesview_export.csv')} extraActions={
        <>
          {filtered.some(cat => !selected.some(item => item.id === cat.id)) && filtered.length > paginated.length && <button disabled={deletion.pending} onClick={() => setSelected(current => [...current, ...filtered.filter(cat => !current.some(item => item.id === cat.id))])} className="bg-white/15 px-3 py-1.5 rounded text-sm font-bold disabled:opacity-40">Pilih semua {filtered.length} hasil</button>}
          <button onClick={() => setMergeModalOpen(true)} disabled={deletion.pending} className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded font-bold text-sm flex items-center gap-1.5 shadow-xs"><GitMerge size={16} /> Gabungkan ({selected.length})</button>
          <button onClick={handleBulkDelete} disabled={deletion.pending} className="bg-red-600 text-white px-3 py-1.5 rounded font-bold text-sm flex items-center gap-2 hover:bg-red-700 disabled:opacity-40 disabled:cursor-wait"><Trash2 size={16} />{deletion.pending ? 'Menghapus…' : 'Hapus terpilih'}</button>
          <button onClick={() => setSelected([])} disabled={deletion.pending} className="bg-white/15 text-white px-3 py-1.5 rounded font-bold text-sm disabled:opacity-40">Batalkan pilihan</button>
        </>
      } />
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-gray-500 text-xs uppercase border-b">
            <tr><th className="p-3 w-10 text-center"><input type="checkbox" disabled={deletion.pending} aria-label="Pilih semua kategori di halaman ini" checked={paginated.length > 0 && paginated.every((item: any) => selected.find((s: any) => s.id === item.id))} onChange={(e) => toggleAll(e, paginated)} /></th><th className="px-4 py-3 w-12">ID</th><th className="px-4 py-3">Nama Kategori</th><th className="px-4 py-3 w-20 text-center">Kitab</th><th className="px-4 py-3 w-28 text-center">Aksi</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={5} className="p-8 text-center text-gray-400">Memuat...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-gray-400">Tidak ada kategori</td></tr>
            ) : paginated.map(cat => (
              <tr key={cat.id} className="hover:bg-gray-50/50">
                <td className="p-3 text-center"><input type="checkbox" disabled={deletion.pending} aria-label={`Pilih kategori ${cat.name}`} checked={!!selected.find(s => s.id === cat.id)} onChange={(e) => toggleOne(e, cat)} onClick={(e) => e.stopPropagation()} /></td>
                <td className="px-4 py-3 text-gray-400 text-sm">{cat.id}</td>
                <td className="px-4 py-3">
                  {editingId === cat.id ? (
                    <input value={editName} onChange={e => setEditName(e.target.value)} autoFocus dir="rtl"
                      className="border-2 border-[var(--app-primary)] rounded-lg px-3 py-1.5 w-full text-right focus:outline-none text-lg"
                      style={{ fontFamily: 'var(--arabic-font)' }} />
                  ) : (
                    <button onClick={() => onSelectCategory(cat)} className="font-bold text-gray-800 hover:text-[var(--app-primary)] transition-colors text-lg w-full text-right" dir="auto" style={{ fontFamily: 'var(--arabic-font)', textAlign: 'right' }}>
                      {cat.name}
                    </button>
                  )}
                </td>
                <td className="px-4 py-3 text-center">
                  <span className="bg-[var(--app-primary)]/10 text-[var(--app-primary)] text-xs font-bold px-2 py-1 rounded-full">{cat.book_count}</span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-center gap-1">
                    {editingId === cat.id ? (
                      <>
                        <button onClick={() => handleEdit(cat)} className="bg-green-500 text-white p-1.5 rounded-lg hover:bg-green-600"><Save size={15} /></button>
                        <button onClick={() => setEditingId(null)} className="bg-gray-200 text-gray-700 p-1.5 rounded-lg hover:bg-gray-300"><X size={15} /></button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => handleEdit(cat)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded-lg" title="Edit"><Edit2 size={16} /></button>
                        <button onClick={() => handleDelete(cat)} disabled={deletion.pending} className="disabled:opacity-40 disabled:cursor-wait text-red-400 hover:bg-red-50 p-1.5 rounded-lg" title="Hapus"><Trash2 size={16} /></button>
                        <button onClick={() => onSelectCategory(cat)} className="text-[var(--app-primary)] hover:bg-[var(--app-primary)]/10 p-1.5 rounded-lg" title="Lihat Kitab"><BookOpen size={16} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    
      <Pagination page={currentPage} total={filtered.length} limit={limit} onLimitChange={(l: any) => { setLimit(l); setCurrentPage(1); }} onChange={(p: number) => setCurrentPage(p)} loading={loading} />
      <CategoryMergeModal
        isOpen={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        categories={cats}
        initialSelected={selected}
        token={token}
        onMerged={(msg) => {
          setMergeSuccessMsg(msg);
          setSelected([]);
          load();
          onChanged();
          setTimeout(() => setMergeSuccessMsg(''), 8000);
        }}
        onLogout={onLogout}
      />
    </div>
  );
};

// ==================== BOOKS VIEW ====================
const BooksView = ({ token, onLogout, category, onSelectBook, onChanged }: { token: string, onLogout: () => void, category: Category, onSelectBook: (book: Book) => void, onChanged: () => void }) => {
  const [books, setBooks] = useState<Book[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.bkid === item.bkid)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.bkid === s.bkid)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.bkid !== item.bkid));
  };

  const [bulkMoveMode, setBulkMoveMode] = useState(false);
  const [targetCat, setTargetCat] = useState('');
  const [allCategories, setAllCategories] = useState<any[]>([]);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (bulkMoveMode && allCategories.length === 0) {
      adminFetch(token, () => webAPI.getAdminCategories(token), onLogout, setError).then(res => { if (res && res.data) setAllCategories(res.data); });
    }
  }, [bulkMoveMode]);

  const handleBulkDelete = async () => {
    if (deletion.pending) return;
    if (!window.confirm(`Hapus ${selected.length} kitab beserta seluruh teks halaman, daftar isi, dan relasinya? Tindakan ini tidak dapat dibatalkan.`)) return;
    const ids = selected.map(s => s.bkid);
    await deletion.run(progress => webAPI.bulkDeleteBooks(token, ids, progress),
      res => `${res.deleted.books} kitab berhasil dihapus beserta ${res.deleted.pages} halaman dan ${res.deleted.titles} entri daftar isi.`,
      () => { setSelected([]); load(); onChanged(); });
  };
  
  const handleBulkMove = async () => {
    if (!targetCat) return;
    setMoving(true);
    const ids = selected.map(s => s.bkid);
    const res = await adminFetch(token, () => webAPI.bulkMoveBooks(token, ids, parseInt(targetCat)), onLogout, setError);
    if (res?.success) { setSelected([]); setBulkMoveMode(false); load(); }
    setMoving(false);
  };

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const deletion = useDeletionFeedback(token, onLogout, setError, () => { load(); onChanged(); });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [addMode, setAddMode] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const [newInf, setNewInf] = useState('');
  const [newPart, setNewPart] = useState('1');
  const [newPage, setNewPage] = useState('1');
  const [newNass, setNewNass] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdBook, setCreatedBook] = useState<Book | null>(null);
  const [query, setQuery] = useState(() => parseNavigation(window.location.hash).params.get('bq') || '');
  const [page, setPage] = useState(() => routePage(parseNavigation(window.location.hash).params.get('bpage')));
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(() => { const n = Number(parseNavigation(window.location.hash).params.get('bsize')); return [15,20,25,30,50,100,500].includes(n)?n:30; });

  const load = useCallback(async (p = 1, q = query, l = limit) => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getAdminBooks(token, p, q, category.id, l), onLogout, setError);
    if (res) {
      setBooks(res.data); setTotal(res.total); setPage(res.page);
      const current = parseNavigation(window.location.hash);
      if (current.tab === 'admin' && current.params.get('view') === 'books' && Number(current.params.get('cat')) === category.id) {
        current.params.set('bq',q); current.params.set('bpage',String(res.page)); current.params.set('bsize',String(l));
        window.history.replaceState(window.history.state,'',`#/admin?${current.params}`);
      }
    }
    setLoading(false);
  }, [token, category.id, query, limit]);

  useEffect(() => { load(page, query, limit); }, [category.id]);

  const handleSearch = (e: React.FormEvent) => { e.preventDefault(); load(1, query, limit); };

  const handleEdit = async (book: Book) => {
    if (editingId === book.bkid) {
      const res = await adminFetch(token, () => webAPI.updateAdminBook(token, book.bkid, { bk: editTitle, cat: book.cat, inf: null }), onLogout, setError);
      if (res?.success) { setEditingId(null); load(page); }
    } else {
      setEditingId(book.bkid);
      setEditTitle(book.bk ?? '');
    }
  };

  const handleDelete = async (book: Book) => {
    if (deletion.pending) return;
    if (!confirm(`Hapus kitab "${book.bk}"? Seluruh teks halaman, daftar isi, dan relasinya akan dihapus. Tindakan ini tidak dapat dibatalkan.`)) return;
    await deletion.run(progress => webAPI.deleteAdminBook(token, book.bkid, progress),
      res => `Kitab "${book.bk}" berhasil dihapus beserta ${res.deleted.pages} halaman dan ${res.deleted.titles} entri daftar isi.`,
      () => { setSelected(items => items.filter(item => item.bkid !== book.bkid)); load(page); onChanged(); });
  };

  const handleCreateBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    setError('');
    setCreatedBook(null);
    const res = await adminFetch(token, () => webAPI.createAdminBook(token, {
      title: newTitle.trim(),
      catId: category.id,
      author: newAuthor.trim() || undefined,
      inf: newInf.trim() || undefined,
      initialPart: newPart.trim() || 1,
      initialPage: newPage.trim() || 1,
      initialNass: newNass.trim() || undefined,
    }), onLogout, setError);
    if (res?.success && res.book) {
      setCreatedBook({ bkid: res.book.bkid, bk: res.book.bk, cat: res.book.cat, cat_name: category.name });
      setNewTitle(''); setNewAuthor(''); setNewInf(''); setNewPart('1'); setNewPage('1'); setNewNass('');
      setAddMode(false);
      await load(1, query, limit);
      onChanged();
    }
    setCreating(false);
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {deletion.feedback}
      <div className="p-5 border-b bg-gray-50/50 flex flex-col md:flex-row gap-3 justify-between items-center">
        <h2 className="font-bold text-gray-800 flex items-center gap-2">
          <BookOpen size={20} className="text-[var(--app-primary)]" />
          <span dir="auto" style={{ fontFamily: 'var(--arabic-font)' }}>{category.name}</span>
          <span className="text-gray-400 text-sm font-normal">({total} kitab)</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
          <button
            type="button"
            onClick={() => { setAddMode(v => !v); setCreatedBook(null); }}
            className="inline-flex items-center gap-1.5 bg-[var(--app-primary)] text-white px-3.5 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--app-primary-hover)] transition-colors"
          >
            <BookPlus size={16} /> {addMode ? 'Tutup Form' : 'Tambah Kitab Manual'}
          </button>
          <form onSubmit={handleSearch} className="flex w-full md:w-64">
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari judul..." className="border rounded-l-lg px-3 py-2 w-full focus:outline-none focus:border-[var(--app-primary)] text-sm" />
            <button type="submit" className="bg-[var(--app-primary)] text-white px-3 py-2 rounded-r-lg hover:bg-[var(--app-primary-hover)]"><Search size={16} /></button>
          </form>
        </div>
      </div>
      {createdBook && (
        <div className="m-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
            <span>Kitab <strong dir="auto">{createdBook.bk}</strong> (ID #{createdBook.bkid}) berhasil ditambahkan.</span>
          </span>
          <button type="button" onClick={() => onSelectBook(createdBook)} className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold text-xs hover:bg-emerald-800">
            Kelola / Tambah Halaman →
          </button>
        </div>
      )}
      {addMode && (
        <form onSubmit={handleCreateBook} className="m-4 p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3">
          <div className="font-bold text-gray-800 flex items-center gap-2 text-sm">
            <BookPlus size={18} className="text-[var(--app-primary)]" /> Tambah Kitab Baru ke Kategori "{category.name}"
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-gray-700">
              Judul Kitab *
              <input required value={newTitle} onChange={e => setNewTitle(e.target.value)} dir="auto" placeholder="Contoh: فتح الباري atau Judul kitab..." className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal" style={{ fontFamily: 'var(--arabic-font)' }} />
            </label>
            <label className="text-xs font-semibold text-gray-700">
              Pengarang (Opsional)
              <input value={newAuthor} onChange={e => setNewAuthor(e.target.value)} dir="auto" placeholder="Nama pengarang..." className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal" style={{ fontFamily: 'var(--arabic-font)' }} />
            </label>
          </div>
          <label className="block text-xs font-semibold text-gray-700">
            Keterangan / Deskripsi Kitab (Opsional)
            <input value={newInf} onChange={e => setNewInf(e.target.value)} dir="auto" placeholder="Ringkasan atau informasi edisi kitab..." className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal" />
          </label>
          <div className="pt-2 border-t border-emerald-200/70 space-y-2">
            <div className="text-xs font-semibold text-gray-700">Halaman Pertama (Opsional — bisa diisi sekarang atau nanti di Kelola Halaman)</div>
            <div className="flex flex-wrap gap-3">
              <label className="text-xs text-gray-600 w-24">
                Juz
                <input value={newPart} onChange={e => setNewPart(e.target.value)} className="mt-1 w-full border rounded-lg px-2.5 py-1.5 text-sm bg-white" />
              </label>
              <label className="text-xs text-gray-600 w-24">
                Halaman
                <input value={newPage} onChange={e => setNewPage(e.target.value)} className="mt-1 w-full border rounded-lg px-2.5 py-1.5 text-sm bg-white" />
              </label>
            </div>
            <textarea rows={4} value={newNass} onChange={e => setNewNass(e.target.value)} dir="auto" placeholder="Teks halaman pertama (opsional)..." className="w-full border rounded-lg px-3 py-2 text-sm bg-white" style={{ fontFamily: 'var(--arabic-font)' }} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddMode(false)} className="px-4 py-2 rounded-lg border text-sm bg-white hover:bg-gray-50">Batal</button>
            <button type="submit" disabled={creating || !newTitle.trim()} className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 inline-flex items-center gap-1.5">
              {creating ? <><Loader2 size={15} className="animate-spin" /> Menyimpan...</> : <><Save size={15} /> Simpan Kitab</>}
            </button>
          </div>
        </form>
      )}
      {/* Statistik Kitab dalam Kategori */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 border-b bg-white">
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg"><Folder size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Kategori Terpilih</div><div className="text-base font-bold text-gray-800 truncate max-w-[220px]" dir="auto">{category.name}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 bg-blue-100 text-blue-700 rounded-lg"><BookOpen size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Kitab dalam Kategori</div><div className="text-xl font-bold text-gray-800">{total.toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-gray-50/70 border-gray-200">
          <div className="p-2.5 bg-gray-200 text-gray-700 rounded-lg"><Hash size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">ID Kategori</div><div className="text-xl font-bold text-gray-800">#{category.id}</div></div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'books_export.csv')} extraActions={
        <>
          <button onClick={() => setBulkMoveMode(true)} className="bg-yellow-500 text-white px-3 py-1.5 rounded font-bold text-sm flex items-center gap-2 hover:bg-yellow-600 transition-colors"><FolderSync size={16}/> Pindah Kategori</button>
          <button onClick={handleBulkDelete} disabled={deletion.pending} className="disabled:opacity-40 disabled:cursor-wait bg-red-500 text-white px-3 py-1.5 rounded font-bold text-sm flex items-center gap-2 hover:bg-red-600 transition-colors"><Trash2 size={16}/> Hapus</button>
        </>
      } />
      {bulkMoveMode && (
        <div className="mb-4 p-4 border rounded-xl bg-gray-50 flex items-center gap-3">
          <span className="font-bold">Pindah ke kategori:</span>
          <select value={targetCat} onChange={e => setTargetCat(e.target.value)} className="border p-2 rounded flex-1">
            <option value="">-- Pilih Kategori --</option>
            {allCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button onClick={handleBulkMove} disabled={!targetCat || moving} className="bg-[var(--app-primary)] text-white px-4 py-2 rounded font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50">{moving ? 'Memproses...' : 'Pindahkan'}</button>
          <button onClick={() => setBulkMoveMode(false)} className="text-gray-500 hover:text-gray-800">Batal</button>
        </div>
      )}
      
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-gray-500 text-xs uppercase border-b">
            <tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={books.length > 0 && books.every((item: any) => selected.find((s: any) => s.bkid === item.bkid))} onChange={(e) => toggleAll(e, books)} /></th><th className="px-4 py-3 w-12">ID</th><th className="px-4 py-3">Judul Kitab</th><th className="px-4 py-3 w-32 text-center">Aksi</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={6} className="p-8 text-center text-gray-400">Memuat...</td></tr>
            ) : books.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-gray-400">Tidak ada kitab</td></tr>
            ) : books.map(book => (
              <tr key={book.bkid} className="hover:bg-gray-50/50">
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => s.bkid === book.bkid)} onChange={(e) => toggleOne(e, book)} onClick={(e) => e.stopPropagation()} /></td>
                <td className="px-4 py-3 text-gray-400 text-sm">{book.bkid}</td>
                <td className="px-4 py-3">
                  {editingId === book.bkid ? (
                    <input value={editTitle} onChange={e => setEditTitle(e.target.value)} autoFocus dir="rtl"
                      className="border-2 border-[var(--app-primary)] rounded-lg px-3 py-1.5 w-full text-right focus:outline-none text-lg"
                      style={{ fontFamily: 'var(--arabic-font)' }} />
                  ) : (
                    <button onClick={() => onSelectBook(book)} className="font-bold text-gray-800 hover:text-[var(--app-primary)] transition-colors text-base w-full text-right" dir="auto" style={{ fontFamily: 'var(--arabic-font)', textAlign: 'right' }}>
                      {book.bk}
                    </button>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-center gap-1">
                    {editingId === book.bkid ? (
                      <>
                        <button onClick={() => handleEdit(book)} className="bg-green-500 text-white p-1.5 rounded-lg hover:bg-green-600"><Save size={15} /></button>
                        <button onClick={() => setEditingId(null)} className="bg-gray-200 text-gray-700 p-1.5 rounded-lg"><X size={15} /></button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => handleEdit(book)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded-lg" title="Edit Judul"><Edit2 size={16} /></button>
                        <button onClick={() => handleDelete(book)} disabled={deletion.pending} className="disabled:opacity-40 disabled:cursor-wait text-red-400 hover:bg-red-50 p-1.5 rounded-lg" title="Hapus Kitab"><Trash2 size={16} /></button>
                        <button onClick={() => onSelectBook(book)} className="text-[var(--app-primary)] hover:bg-[var(--app-primary)]/10 p-1.5 rounded-lg" title="Lihat Isi"><Eye size={16} /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} total={total} limit={limit} onLimitChange={(l: any) => { setLimit(l); setPage(1); load(1, query, l); }} onChange={(p: number) => load(p, query, limit)} loading={loading} />
    </div>
  );
};

// ==================== PAGES VIEW ====================
const PagesView = ({ token, onLogout, book, onEditPage }: { token: string, onLogout: () => void, book: Book, onEditPage: (p: PageRow) => void }) => {
  const [pages, setPages] = useState<PageRow[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.id === item.id)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.id === s.id)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.id !== item.id));
  };

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const deletion = useDeletionFeedback(token, onLogout, setError, () => { load(); });
  const [page, setPage] = useState(() => routePage(parseNavigation(window.location.hash).params.get('ppage')));
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(() => {const n=Number(parseNavigation(window.location.hash).params.get('psize')); return [15,20,25,30,50,100,500].includes(n)?n:20;});
  const [addMode, setAddMode] = useState(false);
  const [newPart, setNewPart] = useState('1');
  const [newPage, setNewPage] = useState('');
  const [newNass, setNewNass] = useState('');
  const [creating, setCreating] = useState(false);
  const [addedMsg, setAddedMsg] = useState('');

  const load = useCallback(async (p = 1, l = limit) => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getAdminBookPages(token, book.bkid, p, l), onLogout, setError);
    if (res) {
      setPages(res.data); setTotal(res.total); setPage(res.page);
      const current=parseNavigation(window.location.hash);
      if (current.tab === 'admin' && current.params.get('view') === 'pages' && Number(current.params.get('book')) === book.bkid) {
        current.params.set('ppage',String(res.page)); current.params.set('psize',String(l));
        window.history.replaceState(window.history.state,'',`#/admin?${current.params}`);
      }
    }
    setLoading(false);
  }, [token, book.bkid, limit]);

  useEffect(() => { load(page, limit); }, [book.bkid]);

  const handleDeletePage = async (pg: PageRow) => {
    if (deletion.pending) return;
    if (!confirm(`Hapus halaman Juz ${pg.part} Hal ${pg.page}?`)) return;
    await deletion.run(() => webAPI.deleteAdminPage(token, book.bkid, pg.id),
      () => `Halaman Juz ${pg.part} Hal ${pg.page} berhasil dihapus.`,
      () => { setSelected(items => items.filter(item => item.id !== pg.id)); load(page); });
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNass.trim() || creating) return;
    setCreating(true);
    setError('');
    setAddedMsg('');
    const res = await adminFetch(token, () => webAPI.createAdminPage(token, book.bkid, {
      part: newPart.trim() || 1,
      page: newPage.trim() || '',
      nass: newNass.trim(),
    }), onLogout, setError);
    if (res?.success && res.page) {
      setAddedMsg(`Halaman Juz ${res.page.part} Hal ${res.page.page} berhasil ditambahkan.`);
      setNewNass('');
      const nextPageNum = Number(res.page.page);
      setNewPage(Number.isFinite(nextPageNum) ? String(nextPageNum + 1) : '');
      await load(page, limit);
    }
    setCreating(false);
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {deletion.feedback}
      <div className="p-5 border-b bg-gray-50/50 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-gray-800 flex items-center gap-2 text-sm">
          <FileText size={18} className="text-[var(--app-primary)]" />
          <span dir="auto" style={{ fontFamily: 'var(--arabic-font)' }} className="text-base">{book.bk}</span>
          <span className="text-gray-400 font-normal">({total} halaman)</span>
        </h2>
        <button
          type="button"
          onClick={() => { setAddMode(v => !v); setAddedMsg(''); }}
          className="inline-flex items-center gap-1.5 bg-[var(--app-primary)] text-white px-3.5 py-2 rounded-lg text-sm font-semibold hover:bg-[var(--app-primary-hover)] transition-colors"
        >
          <FileText size={16} /> {addMode ? 'Tutup Form' : '+ Tambah Halaman Manual'}
        </button>
      </div>
      {addedMsg && (
        <div className="m-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-center gap-2">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          <span>{addedMsg}</span>
        </div>
      )}
      {addMode && (
        <form onSubmit={handleCreatePage} className="m-4 p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3">
          <div className="font-bold text-gray-800 text-sm">Tambah Halaman Baru</div>
          <div className="flex flex-wrap gap-3">
            <label className="text-xs font-semibold text-gray-700 w-28">
              Juz
              <input value={newPart} onChange={e => setNewPart(e.target.value)} className="mt-1 w-full border rounded-lg px-2.5 py-1.5 text-sm bg-white font-normal" />
            </label>
            <label className="text-xs font-semibold text-gray-700 w-36">
              Nomor Halaman
              <input value={newPage} onChange={e => setNewPage(e.target.value)} placeholder="Otomatis jika kosong" className="mt-1 w-full border rounded-lg px-2.5 py-1.5 text-sm bg-white font-normal" />
            </label>
          </div>
          <label className="block text-xs font-semibold text-gray-700">
            Isi Teks Halaman *
            <textarea required rows={6} value={newNass} onChange={e => setNewNass(e.target.value)} dir="auto" placeholder="Ketik atau tempel teks isi halaman kitab..." className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal" style={{ fontFamily: 'var(--arabic-font)' }} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAddMode(false)} className="px-4 py-2 rounded-lg border text-sm bg-white hover:bg-gray-50">Tutup</button>
            <button type="submit" disabled={creating || !newNass.trim()} className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 inline-flex items-center gap-1.5">
              {creating ? <><Loader2 size={15} className="animate-spin" /> Menyimpan...</> : <><Save size={15} /> Simpan Halaman</>}
            </button>
          </div>
        </form>
      )}
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'pagesview_export.csv')} />
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 text-gray-500 text-xs uppercase border-b">
            <tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={pages.length > 0 && pages.every((item: any) => selected.find((s: any) => s.id === item.id))} onChange={(e) => toggleAll(e, pages)} /></th><th className="px-4 py-3 w-16">Juz</th><th className="px-4 py-3 w-16">Hal</th><th className="px-4 py-3">Pratinjau Isi</th><th className="px-4 py-3 w-24 text-center">Aksi</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading ? (
              <tr><td colSpan={4} className="p-8 text-center text-gray-400">Memuat...</td></tr>
            ) : pages.length === 0 ? (
              <tr><td colSpan={4} className="p-8 text-center text-gray-400">Tidak ada halaman</td></tr>
            ) : pages.map(pg => (
              <tr key={pg.id} className="hover:bg-gray-50/50">
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => s.id === pg.id)} onChange={(e) => toggleOne(e, pg)} onClick={(e) => e.stopPropagation()} /></td>
                <td className="px-4 py-3 text-gray-600 font-semibold text-sm text-center">{pg.part}</td>
                <td className="px-4 py-3 text-gray-600 text-sm text-center">{pg.page}</td>
                <td className="px-4 py-3">
                  <div className="text-gray-600 text-sm truncate max-w-xs" dir="auto" style={{ fontFamily: 'var(--arabic-font)', textAlign: 'right' }}>
                    {pg.preview?.replace(/\n/g, ' ')?.substring(0, 100) || '—'}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-center gap-1">
                    <button onClick={() => onEditPage(pg)} className="text-blue-500 hover:bg-blue-50 p-1.5 rounded-lg" title="Edit Isi"><Edit2 size={16} /></button>
                    <button onClick={() => handleDeletePage(pg)} disabled={deletion.pending} className="disabled:opacity-40 disabled:cursor-wait text-red-400 hover:bg-red-50 p-1.5 rounded-lg" title="Hapus Halaman"><Trash2 size={16} /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={page} total={total} limit={limit} onLimitChange={(l: any) => { setLimit(l); setPage(1); load(1, l); }} onChange={(p: number) => load(p, limit)} loading={loading} />
    </div>
  );
};

// ==================== EDIT PAGE VIEW ====================
const EditPageView = ({ token, onLogout, book, pageRow, onSaved, onCancel, onDirtyChange, onSavingChange }: {
  token: string;
  onLogout: () => void;
  book: Book;
  pageRow: PageRow | null;
  onSaved: () => void;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
}) => {
  const pageId = pageRow?.id;
  const [loading, setLoading] = useState(pageId !== undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [nass, setNass] = useState<string | null>(pageId === undefined ? '' : null);
  const [part, setPart] = useState(pageRow?.part ?? 1);
  const [pageno, setPageno] = useState(pageRow?.page ?? 1);

  useEffect(() => {
    if (pageId === undefined) return;
    let active = true;
    adminFetch(token, () => webAPI.getAdminPage(token, book.bkid, pageId), onLogout, message => { if (active) setError(message); })
      .then(response => {
        if (!active) return;
        if (response?.data) setNass(response.data.nass || '');
        else setError(message => message || 'Halaman belum dapat dimuat.');
        setLoading(false);
      });
    return () => { active = false; };
  }, [book.bkid, onLogout, pageId, token]);

  const invalid = nass === null || (pageId === undefined && !nass.trim());
  const handleSave = async () => {
    if (invalid || saving) return;
    setError('');
    setSaving(true);
    onSavingChange?.(true);
    try {
      const fields = { nass, part, page: pageno };
      const response = await adminFetch(token, () => pageId === undefined
        ? webAPI.createAdminPage(token, book.bkid, fields)
        : webAPI.updateAdminPage(token, book.bkid, pageId, fields), onLogout, setError);
      if (response?.success) onSaved();
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  if (loading) return <div className="p-16 text-center text-gray-400">Memuat konten halaman...</div>;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      <div className="p-5 border-b bg-gray-50/50 flex flex-col md:flex-row gap-3 justify-between items-center">
        <h2 className="font-bold text-gray-800 flex items-center gap-2 text-sm">
          <Edit2 size={18} className="text-[var(--app-primary)]" />
          {pageRow ? 'Edit Halaman — Juz ' + pageRow.part + ', Hal ' + pageRow.page : 'Tambah Halaman Pertama'}
        </h2>
        <div className="flex flex-wrap gap-3 items-center">
          <div className="flex items-center gap-2 text-sm">
            <label className="text-gray-600">Juz:</label>
            <input type="number" value={part} disabled={saving || nass === null} onChange={e => { setPart(+e.target.value); onDirtyChange?.(true); }} className="border rounded-lg px-2 py-1 w-16 focus:outline-none focus:border-[var(--app-primary)]" />
          </div>
          <div className="flex items-center gap-2 text-sm">
            <label className="text-gray-600">Hal:</label>
            <input type="number" value={pageno} disabled={saving || nass === null} onChange={e => { setPageno(+e.target.value); onDirtyChange?.(true); }} className="border rounded-lg px-2 py-1 w-16 focus:outline-none focus:border-[var(--app-primary)]" />
          </div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      <div className="p-4">
        <div className="text-xs text-gray-500 mb-2 text-right">Isi konten halaman (nass) — {nass?.length ?? 0} karakter</div>
        <textarea
          value={nass ?? ''}
          disabled={nass === null || saving}
          onChange={e => { setNass(e.target.value); onDirtyChange?.(true); }}
          dir="rtl"
          rows={onCancel ? 10 : 20}
          className="w-full border-2 border-gray-200 rounded-xl p-4 text-right text-lg leading-loose focus:outline-none focus:border-[var(--app-primary)] resize-y"
          style={{ fontFamily: 'var(--arabic-font)', lineHeight: '2.2' }}
          placeholder="Isi konten halaman..."
        />
      </div>
      <div className="p-4 border-t flex justify-end gap-3">
        <button onClick={onCancel ?? onSaved} disabled={saving} className="px-6 py-2 border rounded-xl text-gray-600 hover:bg-gray-50 font-semibold">Batal</button>
        <button onClick={handleSave} disabled={saving || invalid} className="px-6 py-2 bg-[var(--app-primary)] text-white rounded-xl font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 flex items-center gap-2">
          {saving ? 'Menyimpan...' : <><Save size={16} /> Simpan Perubahan</>}
        </button>
      </div>
    </div>
  );
};


const ShortBookEditModal = ({ token, onLogout, book, onClose, onSaved }: {
  token: string;
  onLogout: () => void;
  book: Book;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [position, setPosition] = useState(1);
  const [result, setResult] = useState<{ page: PageRow | null; total: number } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let active = true;
    webAPI.getAdminBookPages(token, book.bkid, position, 1).then(response => {
      if (!active) return;
      const page = response.data[0] ?? null;
      if (!page && response.total > 0) {
        if (position > response.total) setPosition(response.total);
        else setError('Halaman kitab belum dapat dimuat.');
        return;
      }
      setResult({ page, total: response.total });
    }).catch(reason => {
      if (!active) return;
      if (reason.message === '401') onLogout();
      else setError(reason.message || 'Halaman kitab belum dapat dimuat.');
    });
    return () => { active = false; };
  }, [token, book.bkid, position, retry, onLogout]);

  const canLeaveEditor = () => !saving && (!dirty || window.confirm('Buang perubahan yang belum disimpan?'));
  const close = () => { if (canLeaveEditor()) onClose(); };
  const turn = (next: number) => {
    if (!canLeaveEditor()) return;
    setResult(null);
    setError('');
    setDirty(false);
    setPosition(next);
  };

  return <dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}
    className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-3xl flex-col overflow-hidden rounded-2xl border bg-white text-gray-800 shadow-xl open:flex backdrop:bg-black/50">
    <header className="flex shrink-0 items-start justify-between gap-3 border-b bg-gray-50 px-4 py-3">
      <h2 id={titleId} className="min-w-0 text-lg font-bold">
        Edit Kitab <span className="block text-sm font-semibold wrap-anywhere" dir="auto">{book.bk || 'Kitab #' + book.bkid}</span>
      </h2>
      <button type="button" onClick={close} disabled={saving} className="shrink-0 rounded-lg border bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50">Tutup editor</button>
    </header>
    <div className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4">
      {error ? <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">
        <p>{error}</p>
        <button type="button" className="mt-2 underline" onClick={() => { setError(''); setRetry(value => value + 1); }}>Muat ulang halaman</button>
      </div> : !result ? <p role="status" className="p-4 text-sm text-gray-600">Memuat halaman kitab…</p> : <>
        {result.total > 1 && <nav aria-label="Halaman kitab" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <button type="button" onClick={() => turn(position - 1)} disabled={saving || position === 1} className="rounded-lg border px-3 py-2 disabled:opacity-50">Sebelumnya</button>
          <span>Halaman {position} dari {result.total}</span>
          <button type="button" onClick={() => turn(position + 1)} disabled={saving || position >= result.total} className="rounded-lg border px-3 py-2 disabled:opacity-50">Berikutnya</button>
        </nav>}
        <EditPageView key={result.page?.id ?? 'new'} token={token} onLogout={onLogout} book={book} pageRow={result.page}
          onSaved={onSaved} onCancel={close} onDirtyChange={setDirty} onSavingChange={setSaving} />
      </>}
    </div>
  </dialog>;
};

function AdminSubmissionReply({ item, kind, token, reload }: {
  item: { id: number; email: string; can_reply: boolean; unread_replies: number; book_title?: string; message?: string; notes?: string; file_name?: string };
  kind: SubmissionKind;
  token: string;
  reload: () => void;
}) {
  if (!item.can_reply) {
    return <a href={`mailto:${encodeURIComponent(item.email || '').replace('%40', '@')}`} className="whitespace-nowrap rounded-lg px-2 py-1 text-sm font-semibold text-emerald-800 underline">Balas via email</a>;
  }
  const context = [item.message || item.notes, item.file_name].filter(Boolean).join('\n');
  return <SubmissionConversationAction kind={kind} id={item.id} title={item.book_title || 'Feedback pengguna'}
    context={context} unread={item.unread_replies} adminToken={token} onClose={reload} />;
}

// ==================== FEEDBACK VIEW ====================
const FeedbackView = ({ token, onLogout }: { token: string, onLogout: () => void }) => {
  const [data, setData] = useState<any[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.id === item.id)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.id === s.id)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.id !== item.id));
  };

  const [currentPage, setCurrentPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [stats, setStats] = useState({ total: 0, average: null as number | null, positive: 0, recent: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getFeedback(token, currentPage, limit), onLogout, setError);
    if (res) {
      setData(res.data || []);
      if (res.stats) setStats(res.stats);
      const lastPage = Math.max(1, Math.ceil((res.total || 0) / limit));
      if (currentPage > lastPage) setCurrentPage(lastPage);
    }
    setLoading(false);
  }, [token, currentPage, limit]);
  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: number) => {
    if (!window.confirm('Yakin ingin menghapus feedback ini?')) return;
    const res = await adminFetch(token, () => webAPI.deleteFeedback(token, id), onLogout, setError);
    if (res && res.success) load();
  };

  const paginated = data;
  return (
    <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
      <div className="p-4 border-b bg-gray-50 font-bold flex items-center gap-2"><MessageSquare size={18} className="text-gray-500" /> Feedback Pengguna</div>
      {/* Infografis Statistik Feedback */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 p-4 border-b bg-white">
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 bg-blue-100 text-blue-700 rounded-lg"><MessageSquare size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Feedback</div><div className="text-xl font-bold text-gray-800">{stats.total}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-amber-50/50 border-amber-100">
          <div className="p-2.5 bg-amber-100 text-amber-700 rounded-lg"><Star size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Rating Rata-rata</div><div className="text-xl font-bold text-gray-800">{stats.average === null ? '-' : stats.average.toFixed(1) + ' / 5'}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg"><ThumbsUp size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Rating Positif (4-5★)</div><div className="text-xl font-bold text-gray-800">{stats.positive}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-purple-50/50 border-purple-100">
          <div className="p-2.5 bg-purple-100 text-purple-700 rounded-lg"><Calendar size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">30 Hari Terakhir</div><div className="text-xl font-bold text-gray-800">{stats.recent}</div></div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      {loading ? <div className="p-8 text-center text-gray-500">Memuat...</div> : ( <>
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'feedbackview_export.csv')} />
      <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 text-left"><tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={data.length > 0 && data.every((item: any) => selected.find((s: any) => s.id === item.id))} onChange={(e) => toggleAll(e, data)} /></th><th className="p-3">Waktu</th><th className="p-3">Email</th><th className="p-3">Rating</th><th className="p-3">Pesan</th><th className="p-3 text-center">Aksi</th></tr></thead>
            <tbody>
              {paginated.map(d => (
                <tr key={d.id} className="border-b hover:bg-gray-50">
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => s.id === d.id)} onChange={(e) => toggleOne(e, d)} onClick={(e) => e.stopPropagation()} /></td>
                  <td className="p-3 whitespace-nowrap">{new Date((d.created_at || '').replace(' ', 'T') + 'Z').toLocaleDateString()}</td>
                  <td className="p-3">{d.email}</td>
                  <td className="p-3 font-bold text-amber-500">{d.rating}/5</td>
                  <td className="p-3 min-w-[300px]">{d.message}</td>
                  <td className="p-3 text-center whitespace-nowrap"><AdminSubmissionReply item={d} kind="feedback" token={token} reload={load} /><button aria-label="Hapus kiriman" onClick={() => handleDelete(d.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg" title="Hapus"><Trash2 size={16}/></button></td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-gray-500">Belum ada feedback.</td></tr>}
            </tbody>
          </table>
        </div>
      </>
      )}
    
      <Pagination page={currentPage} total={stats.total} limit={limit} onLimitChange={(l: any) => { setLimit(l); setCurrentPage(1); }} onChange={(p: number) => setCurrentPage(p)} loading={loading} />
    </div>
  );
};

// ==================== REQUESTS VIEW ====================
const RequestsView = ({ token, onLogout }: { token: string, onLogout: () => void }) => {
  const [data, setData] = useState<any[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.id === item.id)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.id === s.id)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.id !== item.id));
  };

  const [currentPage, setCurrentPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getBookRequests(token, currentPage, limit), onLogout, setError);
    if (res) {
      setData(res.data || []);
      if (res.stats) setStats(res.stats);
      const lastPage = Math.max(1, Math.ceil((res.total || 0) / limit));
      if (currentPage > lastPage) setCurrentPage(lastPage);
    }
    setLoading(false);
  }, [token, currentPage, limit]);
  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: number) => {
    if (!window.confirm('Yakin ingin menghapus request ini?')) return;
    const res = await adminFetch(token, () => webAPI.deleteBookRequest(token, id), onLogout, setError);
    if (res && res.success) load();
  };
  const handleStatus = async (id: number, status: string) => {
    const res = await adminFetch(token, () => webAPI.updateBookRequestStatus(token, id, status), onLogout, setError);
    if (res && res.success) load();
  };

  const paginated = data;
  return (
    <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
      <div className="p-4 border-b bg-gray-50 font-bold flex items-center gap-2"><BookPlus size={18} className="text-gray-500" /> Request Kitab</div>
      {/* Infografis Statistik Request Kitab */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 p-4 border-b bg-white">
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 bg-blue-100 text-blue-700 rounded-lg"><BookPlus size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Permintaan</div><div className="text-xl font-bold text-gray-800">{stats.total}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-amber-50/50 border-amber-100">
          <div className="p-2.5 bg-amber-100 text-amber-700 rounded-lg"><Clock size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Menunggu (Pending)</div><div className="text-xl font-bold text-amber-800">{stats.pending}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg"><CheckCircle2 size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Disetujui</div><div className="text-xl font-bold text-emerald-800">{stats.approved}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-red-50/50 border-red-100">
          <div className="p-2.5 bg-red-100 text-red-700 rounded-lg"><XCircle size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Ditolak</div><div className="text-xl font-bold text-red-800">{stats.rejected}</div></div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      {loading ? <div className="p-8 text-center text-gray-500">Memuat...</div> : ( <>
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'requestsview_export.csv')} />
      <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 text-left"><tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={data.length > 0 && data.every((item: any) => selected.find((s: any) => s.id === item.id))} onChange={(e) => toggleAll(e, data)} /></th><th className="p-3">Waktu</th><th className="p-3">Pengusul</th><th className="p-3">Judul Kitab</th><th className="p-3">Keterangan</th><th className="p-3">Status</th><th className="p-3 text-center">Aksi</th></tr></thead>
            <tbody>
              {paginated.map(d => (
                <tr key={d.id} className="border-b hover:bg-gray-50">
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => s.id === d.id)} onChange={(e) => toggleOne(e, d)} onClick={(e) => e.stopPropagation()} /></td>
                  <td className="p-3 whitespace-nowrap">{new Date((d.created_at || '').replace(' ', 'T') + 'Z').toLocaleDateString()}</td>
                  <td className="p-3">{d.email}<br/><span className="text-gray-400 text-xs">{d.name}</span></td>
                  <td className="p-3 font-semibold">{d.book_title}<br/><span className="text-gray-500 font-normal">{d.book_author}</span></td>
                  <td className="p-3 min-w-[200px]">{d.notes}</td>
                  <td className="p-3">
                    <select value={d.status || 'pending'} onChange={(e) => handleStatus(d.id, e.target.value)} className="border rounded p-1 text-xs">
                      <option value="pending">Pending</option>
                      <option value="approved">Disetujui</option>
                      <option value="rejected">Ditolak</option>
                    </select>
                  </td>
                  <td className="p-3 text-center whitespace-nowrap"><AdminSubmissionReply item={d} kind="book-request" token={token} reload={load} /><button aria-label="Hapus kiriman" onClick={() => handleDelete(d.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><Trash2 size={16}/></button></td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={6} className="p-8 text-center text-gray-500">Belum ada request.</td></tr>}
            </tbody>
          </table>
        </div>
      </>
      )}
    
      <Pagination page={currentPage} total={stats.total} limit={limit} onLimitChange={(l: any) => { setLimit(l); setCurrentPage(1); }} onChange={(p: number) => setCurrentPage(p)} loading={loading} />
    </div>
  );
};

// ==================== SUBMISSIONS VIEW ====================
const SubmissionsView = ({ token, onLogout }: { token: string, onLogout: () => void }) => {
  const [data, setData] = useState<any[]>([]);
  const [selected, setSelected] = useState<any[]>([]);
  const toggleAll = (e: any, list: any[]) => {
    if (e.target.checked) {
      const newSel = [...selected];
      list.forEach(item => { if (!newSel.find(s => s.id === item.id)) newSel.push(item); });
      setSelected(newSel);
    } else {
      setSelected(selected.filter(s => !list.find(item => item.id === s.id)));
    }
  };
  const toggleOne = (e: any, item: any) => {
    if (e.target.checked) setSelected([...selected, item]);
    else setSelected(selected.filter(s => s.id !== item.id));
  };

  const [currentPage, setCurrentPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminFetch(token, () => webAPI.getBookSubmissions(token, currentPage, limit), onLogout, setError);
    if (res) {
      setData(res.data || []);
      setTotal(res.total ?? (res.data?.length || 0));
      if (res.stats) setStats(res.stats);
      const lastPage = Math.max(1, Math.ceil((res.total || 0) / limit));
      if (currentPage > lastPage) setCurrentPage(lastPage);
    }
    setLoading(false);
  }, [token, currentPage, limit]);
  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id: number) => {
    if (!window.confirm('Yakin ingin menghapus kiriman ini?')) return;
    const res = await adminFetch(token, () => webAPI.deleteBookSubmission(token, id), onLogout, setError);
    if (res && res.success) load();
  };
  const handleStatus = async (id: number, status: string) => {
    const res = await adminFetch(token, () => webAPI.updateBookSubmissionStatus(token, id, status), onLogout, setError);
    if (res && res.success) load();
  };
  const handleDownload = async (item: any) => {
    setDownloadingId(item.id);
    setError('');
    try {
      await webAPI.downloadBookSubmission(token, item.id, item.file_name);
    } catch (e: any) {
      if (e?.message === '401') onLogout();
      else setError(e?.message || 'Gagal mengunduh file kiriman.');
    } finally {
      setDownloadingId(null);
    }
  };

  const paginated = data;
  return (
    <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
      <div className="p-4 border-b bg-gray-50 font-bold flex items-center gap-2"><Upload size={18} className="text-gray-500" /> Submit Kitab (File)</div>
      {/* Infografis Statistik Kiriman Kitab */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 p-4 border-b bg-white">
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 bg-blue-100 text-blue-700 rounded-lg"><Upload size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Total Kiriman</div><div className="text-xl font-bold text-gray-800">{stats.total}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-amber-50/50 border-amber-100">
          <div className="p-2.5 bg-amber-100 text-amber-700 rounded-lg"><Clock size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Menunggu (Pending)</div><div className="text-xl font-bold text-amber-800">{stats.pending}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-lg"><CheckCircle2 size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Disetujui</div><div className="text-xl font-bold text-emerald-800">{stats.approved}</div></div>
        </div>
        <div className="flex items-center gap-3 p-3 rounded-xl border shadow-2xs bg-red-50/50 border-red-100">
          <div className="p-2.5 bg-red-100 text-red-700 rounded-lg"><XCircle size={20} /></div>
          <div><div className="text-xs text-gray-500 font-medium">Ditolak</div><div className="text-xl font-bold text-red-800">{stats.rejected}</div></div>
        </div>
      </div>
      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      {loading ? <div className="p-8 text-center text-gray-500">Memuat...</div> : ( <>
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, 'submissionsview_export.csv')} />
      <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-100 text-left"><tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={paginated.length > 0 && paginated.every((item: any) => selected.find((s: any) => s.id === item.id))} onChange={(e) => toggleAll(e, paginated)} /></th><th className="p-3">Waktu</th><th className="p-3">Pengirim</th><th className="p-3">Judul Kitab</th><th className="p-3">File</th><th className="p-3">Status</th><th className="p-3 text-center">Aksi</th></tr></thead>
            <tbody>
              {paginated.map(d => (
                <tr key={d.id} className="border-b hover:bg-gray-50">
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => s.id === d.id)} onChange={(e) => toggleOne(e, d)} onClick={(e) => e.stopPropagation()} /></td>
                  <td className="p-3 whitespace-nowrap">{new Date((d.created_at || '').replace(' ', 'T') + 'Z').toLocaleDateString()}</td>
                  <td className="p-3">{d.email}<br/><span className="text-gray-400 text-xs">{d.name}</span></td>
                  <td className="p-3 font-semibold">{d.book_title}<br/><span className="text-gray-500 font-normal">{d.book_author}</span></td>
                  <td className="p-3">
                    {d.file_name ? (
                      <div className="flex flex-col gap-1">
                        <span className="font-mono text-xs max-w-[150px] truncate" title={d.file_name}>{d.file_name}</span>
                        <button type="button" disabled={downloadingId === d.id} onClick={() => handleDownload(d)} className="text-[var(--app-primary)] hover:underline flex items-center gap-1 text-xs disabled:opacity-50 w-fit"><Upload size={12}/> {downloadingId === d.id ? 'Mengunduh...' : 'Unduh'}</button>
                      </div>
                    ) : <span className="text-gray-400 italic">Tanpa File</span>}
                  </td>
                  <td className="p-3">
                    <select value={d.status || 'pending'} onChange={(e) => handleStatus(d.id, e.target.value)} className="border rounded p-1 text-xs">
                      <option value="pending">Pending</option>
                      <option value="approved">Disetujui</option>
                      <option value="rejected">Ditolak</option>
                    </select>
                  </td>
                  <td className="p-3 text-center whitespace-nowrap"><AdminSubmissionReply item={d} kind="book-submit" token={token} reload={load} /><button aria-label="Hapus kiriman" onClick={() => handleDelete(d.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg"><Trash2 size={16}/></button></td>
                </tr>
              ))}
              {data.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-gray-500">Belum ada kiriman file.</td></tr>}
            </tbody>
          </table>
        </div>
      </>
      )}
    
      <Pagination page={currentPage} total={total} limit={limit} onLimitChange={(l: any) => { setLimit(l); setCurrentPage(1); }} onChange={(p: number) => setCurrentPage(p)} loading={loading} />
    </div>
  );
};


// ==================== LOGS VIEW ====================

const getAskLogStatus = (row: any) => {
  let meta: any = null;
  if (row.meta_json) {
    try {
      meta = typeof row.meta_json === 'string' ? JSON.parse(row.meta_json) : row.meta_json;
    } catch {
      meta = null;
    }
  }

  // 1. Surrender / could not answer (explicit mode no_context or rejection exists)
  if (meta?.mode === 'no_context' || meta?.rejection) {
    const stage = meta?.rejection?.stage;
    const stageLabel = stage === 'retrieval' ? 'Rujukan tidak ditemukan'
      : stage === 'verification' ? 'Kutipan tidak cocok'
      : stage === 'topic' ? 'Di luar topik'
      : stage === 'review' ? 'Gagal verifikasi'
      : meta?.rejection?.reason ? 'Tidak terverifikasi'
      : undefined;
    return {
      type: 'surrender',
      label: 'Menyerah / Tidak Terjawab',
      sublabel: stageLabel,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      icon: <XCircle size={13} className="shrink-0 text-rose-600" />,
      rowBorder: 'border-l-4 border-l-rose-400',
    };
  }

  // 2. Answered grounded (from book references)
  if (meta?.mode === 'grounded' || meta?.reviewed) {
    const refCount = Array.isArray(meta?.references) ? meta.references.length : 0;
    return {
      type: 'answered',
      label: 'Terjawab',
      sublabel: refCount > 0 ? (refCount + ' rujukan kitab') : 'Terverifikasi rujukan',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      icon: <CheckCircle2 size={13} className="shrink-0 text-emerald-600" />,
      rowBorder: 'border-l-4 border-l-emerald-400',
    };
  }

  // 3. Answered catalogue
  if (meta?.mode === 'catalogue') {
    return {
      type: 'catalogue',
      label: 'Terjawab (Katalog)',
      sublabel: 'Daftar kitab',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
      icon: <CheckCircle2 size={13} className="shrink-0 text-blue-600" />,
      rowBorder: 'border-l-4 border-l-blue-400',
    };
  }

  // 4. Conversation
  if (meta?.mode === 'conversation') {
    return {
      type: 'conversation',
      label: 'Percakapan Umum',
      sublabel: 'Sapaan / dialog',
      badgeClass: 'bg-gray-100 text-gray-700 border-gray-200',
      icon: <MessageSquare size={13} className="shrink-0 text-gray-500" />,
      rowBorder: 'border-l-4 border-l-gray-300',
    };
  }

  // 5. Fallback for legacy logs without meta_json
  const resp = (row.response || '').trim();
  const surrenderPhrases = [
    'belum dapat memastikan',
    'belum menemukan teks',
    'belum dapat memverifikasi',
    'tidak menemukan teks',
    'لم أتمكن من التحقق',
    'لم أجد نصا',
    'tidak dapat menjawab',
    'tidak menemukan rujukan'
  ];
  const isSurrender = surrenderPhrases.some(p => resp.toLowerCase().includes(p.toLowerCase())) || resp.length === 0;

  if (isSurrender) {
    return {
      type: 'surrender',
      label: 'Menyerah / Tidak Terjawab',
      sublabel: 'Tanpa rujukan valid',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
      icon: <XCircle size={13} className="shrink-0 text-rose-600" />,
      rowBorder: 'border-l-4 border-l-rose-400',
    };
  }

  return {
    type: 'answered',
    label: 'Terjawab',
    sublabel: undefined,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    icon: <CheckCircle2 size={13} className="shrink-0 text-emerald-600" />,
    rowBorder: 'border-l-4 border-l-emerald-400',
  };
};

const LogsView = ({ token, onLogout, type, title }: { token: string, onLogout: () => void, type: string, title: string }) => {
  const [data,setData]=useState<any[]>([]),[selected,setSelected]=useState<any[]>([]);
  const [currentPage,setCurrentPage]=useState(1),[limit,setLimit]=useState(20);
  const [loading,setLoading]=useState(true),[deleting,setDeleting]=useState(false),[detail,setDetail]=useState<any>(null),[error,setError]=useState('');
  const [refresh,setRefresh]=useState(0),[logFilter,setLogFilter]=useState(''),[search,setSearch]=useState('');
  const [actionFilter,setActionFilter]=useState(''),[outcome,setOutcome]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [group,setGroup]=useState({dimension:'',value:''});
  const [top,setTop]=useState<Record<string,{value:string;count:number}[]>>({});
  const [capabilities,setCapabilities]=useState({action:false,outcome:false,status:false});
  const [matchedTotal,setMatchedTotal]=useState(0);
  const [preview,setPreview]=useState<{key:string;filters:Record<string,string>;snapshotId:number;total:number}|null>(null);
  const [stats,setStats]=useState<any>({total:0,today:0,weekly:0,monthly:0,unique_ips:0,answered:0,failed:0,interval:null});
  const filters={q:search,action:actionFilter,outcome,status:statusFilter,from,to,...group};
  const filterKey=JSON.stringify([type,filters]);
  const readyPreview=!loading&&!deleting&&preview?.key===filterKey&&logFilter.trim()===search;
  const hasFilter=Object.values(filters).some(Boolean);
  useEffect(()=>{if(logFilter.trim()===search)return;const timer=setTimeout(()=>{setSearch(logFilter.trim());setCurrentPage(1);},300);return()=>clearTimeout(timer);},[logFilter,search]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setSelected([]);setData([]);setError('');
    webAPI.getAdminLogs(token,type,{...JSON.parse(filterKey)[1],page:String(currentPage),limit:String(limit)},controller.signal).then(res=>{
      if(controller.signal.aborted)return;
      if(!res.top||!res.capabilities||!Number.isInteger(res.page))throw new Error('Layanan riwayat admin belum diperbarui. Muat ulang setelah backend direstart.');
      setData(res.data||[]);setStats(res.stats);setTop(res.top||{});setMatchedTotal(res.total||0);setCapabilities(res.capabilities);
      setPreview({key:filterKey,filters:res.filters,snapshotId:res.snapshotId,total:res.total});
      if(res.page!==currentPage)setCurrentPage(res.page);
    }).catch(err=>{if(!controller.signal.aborted){if(err.message==='401')onLogout();else setError(err.message);setPreview(null);}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,type,filterKey,currentPage,limit,refresh]);
  const rowKey=(item:any)=>type==='tracking'?`${item.source_table}:${item.id}`:String(item.id);
  const toggleAll=(event:any,list:any[])=>setSelected(event.target.checked?list:[]);
  const toggleOne=(event:any,item:any)=>setSelected(old=>event.target.checked?[...old,item]:old.filter(row=>rowKey(row)!==rowKey(item)));
  const remove=async(all=false)=>{
    if(!readyPreview||!preview)return;
    const count=all?preview.total:selected.length;
    if(!count||!window.confirm(`Hapus ${count} catatan log ${title}${all?' sesuai filter aktif':' yang dipilih'}?`))return;
    setDeleting(true);setError('');
    try{
      const payload = all
        ? {filters:preview.filters,throughId:preview.snapshotId,expectedCount:preview.total,confirm:'DELETE_MATCHING_LOGS'}
        : type==='tracking'
          ? {items:selected.map(row=>({source:row.source_table,id:row.id}))}
          : {ids:selected.map(row=>row.id)};
      await webAPI.deleteAdminLogs(token,type,payload);
      setSelected([]);setRefresh(n=>n+1);window.dispatchEvent(new Event('maktabah:logs-changed'));
    }catch(err:any){if(err.message==='401')onLogout();else setError(err.message);}
    finally{setDeleting(false);}
  };
  const choose=(dimension:string,value:string)=>{setGroup({dimension,value});setCurrentPage(1);};
  const reset=()=>{setLogFilter('');setSearch('');setActionFilter('');setOutcome('');setStatusFilter('');setFrom('');setTo('');setGroup({dimension:'',value:''});setCurrentPage(1);};
  // Quick ranges fill the same Dari/Sampai filters (WIB dates, inclusive), so the summary cards and table follow them.
  const wibDate=(daysAgo=0)=>new Date(Date.now()+7*3600e3-daysAgo*86400e3).toISOString().slice(0,10);
  const ranges:[string,number|null][]=[['Semua waktu',null],['Hari ini',0],['Minggu ini',6],['Bulan ini',29],['3 bulan terakhir',89],['6 bulan terakhir',179],['Setahun ini',364]];
  const rangeFrom=(days:number|null)=>days===null?'':wibDate(days);
  const rangeTo=(days:number|null)=>days===null?'':wibDate();
  const applyRange=(days:number|null)=>{setFrom(rangeFrom(days));setTo(rangeTo(days));setCurrentPage(1);};
  const paginated=data;
  return (
    <div className="bg-white rounded-2xl shadow-sm border overflow-hidden">
      <div className="p-4 border-b bg-gray-50 flex items-center justify-between flex-wrap gap-2">
        <span className="font-bold text-gray-800">{title}</span>
        {stats.unique_ips > 0 && (
          <span className="text-xs font-semibold text-gray-600 bg-white border border-gray-200 px-3 py-1 rounded-full shadow-2xs">
            {stats.unique_ips} IP Pengguna Unik
          </span>
        )}
      </div>
      
      {/* Infografis Statistik Log */}
      <div className={`grid gap-3 md:gap-4 p-4 border-b bg-white ${type === 'ask' || type === 'tracking' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6' : type === 'search' ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5' : 'grid-cols-2 md:grid-cols-4'}`}>
        <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs bg-gray-50/70 border-gray-200">
          <div className="p-2.5 md:p-3 bg-gray-200 text-gray-700 rounded-lg"><Layers size={22} /></div>
          <div><div className="text-xs md:text-sm text-gray-500 font-medium">{type === 'ask' ? 'Total Pertanyaan' : type === 'visit' ? 'Total Kunjungan' : type === 'tracking' ? 'Total Track' : 'Total Aktivitas'}</div><div className="text-xl md:text-2xl font-bold text-gray-800">{stats.total.toLocaleString('id-ID')}</div></div>
        </div>

        {type === 'tracking' && (
          <>
            <div
              role="button"
              tabIndex={0}
              onClick={() => { setActionFilter(actionFilter === 'visit' ? '' : 'visit'); setCurrentPage(1); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setActionFilter(actionFilter === 'visit' ? '' : 'visit'); setCurrentPage(1); } }}
              title="Klik untuk memfilter hanya kunjungan halaman"
              className={`flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs cursor-pointer transition-all ${actionFilter === 'visit' ? 'bg-emerald-100/90 border-emerald-500 ring-2 ring-emerald-400' : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-100/50'}`}>
              <div className="p-2.5 md:p-3 bg-emerald-100 text-emerald-700 rounded-lg"><Eye size={22} /></div>
              <div className="min-w-0">
                <div className="text-xs md:text-sm text-emerald-800 font-bold">Kunjungan Halaman</div>
                <div className="text-xl md:text-2xl font-bold text-emerald-900">{(stats.visits_total ?? 0).toLocaleString('id-ID')}</div>
                {(stats.visits_today ?? 0) > 0 && <div className="text-[11px] text-emerald-700 font-medium mt-0.5">+{stats.visits_today.toLocaleString('id-ID')} hari ini</div>}
              </div>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => { setActionFilter(actionFilter === 'all_clicks' ? '' : 'all_clicks'); setCurrentPage(1); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setActionFilter(actionFilter === 'all_clicks' ? '' : 'all_clicks'); setCurrentPage(1); } }}
              title="Klik untuk memfilter hanya klik elemen"
              className={`flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs cursor-pointer transition-all ${actionFilter === 'all_clicks' ? 'bg-amber-100/90 border-amber-500 ring-2 ring-amber-400' : 'bg-amber-50/60 border-amber-200 hover:bg-amber-100/50'}`}>
              <div className="p-2.5 md:p-3 bg-amber-100 text-amber-700 rounded-lg"><Activity size={22} /></div>
              <div className="min-w-0">
                <div className="text-xs md:text-sm text-amber-800 font-bold">Klik Elemen</div>
                <div className="text-xl md:text-2xl font-bold text-amber-900">{(stats.clicks_total ?? 0).toLocaleString('id-ID')}</div>
                {(stats.clicks_today ?? 0) > 0 && <div className="text-[11px] text-amber-700 font-medium mt-0.5">+{stats.clicks_today.toLocaleString('id-ID')} hari ini</div>}
              </div>
            </div>
          </>
        )}

        {type === 'search' && (
          <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs bg-amber-50/60 border-amber-200 col-span-2 sm:col-span-1">
            <div className="p-2.5 md:p-3 bg-amber-100 text-amber-700 rounded-lg shrink-0"><Clock size={22} /></div>
            <div className="min-w-0 flex-1">
              <div className="text-xs md:text-sm text-amber-800 font-bold">Interval Pencarian</div>
              {stats.interval && stats.interval.count > 0 ? (
                <div className="mt-1 space-y-0.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Rata-rata</span>
                    <span className="font-bold text-amber-950">{formatIntervalDuration(stats.interval.avgSeconds)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Tercepat</span>
                    <span className="font-semibold text-emerald-700">{formatIntervalDuration(stats.interval.minSeconds)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Terlama</span>
                    <span className="font-semibold text-rose-700">{formatIntervalDuration(stats.interval.maxSeconds)}</span>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-amber-700/80 mt-0.5">Belum cukup data</div>
              )}
            </div>
          </div>
        )}

        {type === 'ask' && (
          <>
            <div 
              role="button" 
              tabIndex={0} 
              onClick={() => { setStatusFilter(statusFilter === 'answered' ? '' : 'answered'); setCurrentPage(1); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setStatusFilter(statusFilter === 'answered' ? '' : 'answered'); setCurrentPage(1); } }}
              title="Klik untuk memfilter log hanya yang sukses terjawab"
              className={`flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs cursor-pointer transition-all ${statusFilter === 'answered' ? 'bg-emerald-100/90 border-emerald-500 ring-2 ring-emerald-400' : 'bg-emerald-50/60 border-emerald-200 hover:bg-emerald-100/50'}`}>
              <div className="p-2.5 md:p-3 bg-emerald-100 text-emerald-700 rounded-lg"><CheckCircle2 size={22} /></div>
              <div className="min-w-0">
                <div className="text-xs md:text-sm text-emerald-800 font-bold flex items-center gap-1.5 flex-wrap">
                  <span>Sukses Terjawab</span>
                  {stats.total > 0 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-200/80 text-emerald-900">
                      {Math.round(((stats.answered ?? 0) / stats.total) * 100)}%
                    </span>
                  )}
                </div>
                <div className="text-xl md:text-2xl font-bold text-emerald-900">{(stats.answered ?? 0).toLocaleString('id-ID')}</div>
                {stats.answered_today != null && stats.answered_today > 0 && (
                  <div className="text-[11px] text-emerald-700 font-medium mt-0.5">+{stats.answered_today.toLocaleString('id-ID')} hari ini</div>
                )}
              </div>
            </div>

            <div 
              role="button" 
              tabIndex={0} 
              onClick={() => { setStatusFilter(statusFilter === 'failed' ? '' : 'failed'); setCurrentPage(1); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setStatusFilter(statusFilter === 'failed' ? '' : 'failed'); setCurrentPage(1); } }}
              title="Klik untuk memfilter log hanya yang gagal / menyerah"
              className={`flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs cursor-pointer transition-all ${statusFilter === 'failed' ? 'bg-rose-100/90 border-rose-500 ring-2 ring-rose-400' : 'bg-rose-50/60 border-rose-200 hover:bg-rose-100/50'}`}>
              <div className="p-2.5 md:p-3 bg-rose-100 text-rose-700 rounded-lg"><XCircle size={22} /></div>
              <div className="min-w-0">
                <div className="text-xs md:text-sm text-rose-800 font-bold flex items-center gap-1.5 flex-wrap">
                  <span>Gagal Jawab</span>
                  {stats.total > 0 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-rose-200/80 text-rose-900">
                      {Math.round(((stats.failed ?? 0) / stats.total) * 100)}%
                    </span>
                  )}
                </div>
                <div className="text-xl md:text-2xl font-bold text-rose-900">{(stats.failed ?? 0).toLocaleString('id-ID')}</div>
                {stats.failed_today != null && stats.failed_today > 0 && (
                  <div className="text-[11px] text-rose-700 font-medium mt-0.5">+{stats.failed_today.toLocaleString('id-ID')} hari ini</div>
                )}
              </div>
            </div>
          </>
        )}

        <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs bg-blue-50/50 border-blue-100">
          <div className="p-2.5 md:p-3 bg-blue-100 text-blue-600 rounded-lg"><Activity size={22} /></div>
          <div><div className="text-xs md:text-sm text-gray-500 font-medium">Hari Ini (sejak 00:00 WIB)</div><div className="text-xl md:text-2xl font-bold text-blue-800">{stats.today.toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs bg-emerald-50/50 border-emerald-100">
          <div className="p-2.5 md:p-3 bg-emerald-100 text-emerald-600 rounded-lg"><Calendar size={22} /></div>
          <div><div className="text-xs md:text-sm text-gray-500 font-medium">Minggu Ini (7 Hari)</div><div className="text-xl md:text-2xl font-bold text-emerald-800">{stats.weekly.toLocaleString('id-ID')}</div></div>
        </div>
        <div className="flex items-center gap-3 md:gap-4 p-3 md:p-4 rounded-xl border shadow-2xs bg-purple-50/50 border-purple-100">
          <div className="p-2.5 md:p-3 bg-purple-100 text-purple-600 rounded-lg"><BarChart2 size={22} /></div>
          <div><div className="text-xs md:text-sm text-gray-500 font-medium">Bulan Ini (30 Hari)</div><div className="text-xl md:text-2xl font-bold text-purple-800">{stats.monthly.toLocaleString('id-ID')}</div></div>
        </div>
      </div>

      {error && <div className="p-4"><ErrorBanner msg={error} onClose={() => setError('')} /></div>}
      <div className="px-4 pt-4 flex flex-wrap gap-2" role="group" aria-label="Rentang waktu ringkasan dan tabel">
        {ranges.map(([label,days])=>{const active=from===rangeFrom(days)&&to===rangeTo(days);return <button key={label} type="button" aria-pressed={active} disabled={loading||deleting} onClick={()=>applyRange(days)}
          title={days===null?'Tampilkan seluruh riwayat':`${rangeFrom(days)} s.d. ${rangeTo(days)} (WIB)`}
          className={`px-3 py-1 rounded-full border text-xs font-semibold transition-colors disabled:opacity-50 ${active?'bg-blue-600 border-blue-600 text-white':'bg-white text-gray-700 hover:bg-gray-100'}`}>{label}</button>;})}
      </div>
      <AdminLogSummary type={type} top={top} total={matchedTotal} disabled={loading||deleting} onChoose={choose} />
      <div className="p-4 border-b bg-gray-50 space-y-3">
        <p className="text-xs text-gray-500">Filter berlaku pada seluruh riwayat. Waktu dan tanggal dalam WIB. Aktivitas admin terautentikasi tidak dicatat sebagai aktivitas pengunjung.</p>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Cari aktivitas" placeholder="Cari pencarian, pertanyaan, halaman, atau IP…" value={logFilter} onChange={e=>setLogFilter(e.target.value)} className="border rounded-lg px-3 py-2 text-sm w-full sm:w-auto sm:flex-1 min-w-0 bg-white" />
          {capabilities.action&&<select aria-label="Jenis aktivitas" value={actionFilter} onChange={e=>{setActionFilter(e.target.value);setCurrentPage(1);}} className="border rounded-lg px-3 py-2 text-sm bg-white">
            <option value="">Semua aktivitas</option>{type === 'tracking' && <><option value="visit">Kunjungan halaman</option><option value="all_clicks">Semua klik</option><option value="click">Klik elemen umum</option><option value="qris_view">Klik lihat QRIS</option><option value="qris_download">Klik unduh QRIS</option></>}{type === 'activity' && <><option value="click">Klik elemen umum</option><option value="qris_view">Klik lihat QRIS</option><option value="qris_download">Klik unduh QRIS</option></>}{type !== 'activity' && type !== 'tracking' && <><option value="browse">Telusur & filter</option><option value="search">Pencarian</option><option value="profile">Profil penulis</option><option value="timeline">Muat linimasa</option><option value="timeline_year">Pilih tahun</option><option value="read_book">Buka pembaca</option><option value="book_detail">Detail kitab</option><option value="edition">Pilih edisi</option></>}
          </select>}
          {capabilities.outcome&&<select aria-label="Hasil pencarian" value={outcome} onChange={e=>{setOutcome(e.target.value);setCurrentPage(1);}} className="border rounded-lg px-3 py-2 text-sm bg-white">
            <option value="">Semua hasil</option><option value="zero">Hasil nol</option><option value="positive">Ada hasil</option><option value="unknown">Jumlah hasil tidak dicatat</option>
          </select>}
          {capabilities.status&&<select aria-label="Status jawaban" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setCurrentPage(1);}} className="border rounded-lg px-3 py-2 text-sm bg-white font-medium">
            <option value="">Semua status jawaban</option><option value="answered">✓ Sukses terjawab</option><option value="failed">✕ Gagal / menyerah</option>
          </select>}
          <label className="text-xs">Dari (WIB)<input aria-label="Tanggal awal" type="date" value={from} onChange={e=>{setFrom(e.target.value);setCurrentPage(1);}} className="block border rounded-lg px-2 py-2 bg-white" /></label>
          <label className="text-xs">Sampai (WIB)<input aria-label="Tanggal akhir" type="date" value={to} onChange={e=>{setTo(e.target.value);setCurrentPage(1);}} className="block border rounded-lg px-2 py-2 bg-white" /></label>
          <button disabled={loading||deleting} onClick={()=>setRefresh(n=>n+1)} className="border rounded-lg px-3 py-2 text-sm bg-white disabled:opacity-50">Muat ulang</button>
          <button onClick={reset} className="border rounded-lg px-3 py-2 text-sm bg-white">Reset filter</button>
        </div>
        {group.dimension&&<p className="text-xs break-words">Filter ringkasan ({({query:'Pencarian',question:'Pertanyaan',ip:'IP',page:'Halaman / sumber',target:'Elemen diklik'} as Record<string,string>)[group.dimension]}): <strong dir="auto">{group.value}</strong> <button className="underline ml-2" onClick={()=>{setGroup({dimension:'',value:''});setCurrentPage(1);}}>Hapus filter ringkasan</button></p>}
        {type === 'ask' && (
          <div className="flex items-center gap-2 text-xs text-gray-600 flex-wrap pt-1 border-t border-gray-200">
            <span className="font-medium text-gray-500">Filter cepat status:</span>
            <button 
              type="button"
              onClick={() => { setStatusFilter(''); setCurrentPage(1); }}
              className={`px-2.5 py-0.5 rounded-full font-semibold border text-xs transition-colors ${!statusFilter ? 'bg-gray-800 text-white border-gray-800' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-300'}`}>
              Semua ({stats.total.toLocaleString('id-ID')})
            </button>
            <button 
              type="button"
              onClick={() => { setStatusFilter(statusFilter === 'answered' ? '' : 'answered'); setCurrentPage(1); }}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border text-xs transition-colors ${statusFilter === 'answered' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border-emerald-300'}`}>
              <CheckCircle2 size={12} className={statusFilter === 'answered' ? 'text-white' : 'text-emerald-600'} /> Sukses Terjawab ({(stats.answered ?? 0).toLocaleString('id-ID')})
            </button>
            <button 
              type="button"
              onClick={() => { setStatusFilter(statusFilter === 'failed' ? '' : 'failed'); setCurrentPage(1); }}
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border text-xs transition-colors ${statusFilter === 'failed' ? 'bg-rose-700 text-white border-rose-700' : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border-rose-300'}`}>
              <XCircle size={12} className={statusFilter === 'failed' ? 'text-white' : 'text-rose-600'} /> Gagal Jawab ({(stats.failed ?? 0).toLocaleString('id-ID')})
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-gray-500">{matchedTotal.toLocaleString('id-ID')} aktivitas sesuai filter.</p>
          <button disabled={!readyPreview||!hasFilter||!matchedTotal} onClick={()=>void remove(true)} className="text-xs border border-red-200 text-red-700 rounded-lg px-3 py-2 disabled:opacity-40">Hapus seluruh hasil filter ({matchedTotal})</button>
        </div>
      </div>
      <SelectionBar count={selected.length} onDownload={() => downloadCSV(selected, `${type}_logs.csv`)} extraActions={<button disabled={!readyPreview} onClick={()=>void remove()} className="bg-red-700 text-white px-3 py-1.5 rounded font-bold text-sm disabled:opacity-40">Hapus terpilih ({selected.length})</button>} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-gray-100">
            <tr><th className="p-3 w-10 text-center"><input type="checkbox" checked={paginated.length > 0 && paginated.every((item: any) => selected.find((s: any) => rowKey(s) === rowKey(item)))} onChange={(e) => toggleAll(e, paginated)} /></th>
              <th className="p-3 w-16">ID</th>
              <th className="p-3 w-48">Waktu</th>
              <th className="p-3">Data</th>
              <th className="p-3 w-32">IP Address</th>
              <th className="p-3 w-48 hidden md:table-cell">Perangkat / Browser</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {loading ? <tr><td colSpan={6} className="p-8 text-center text-gray-400">Memuat...</td></tr> : 
              data.length === 0 ? <tr><td colSpan={6} className="p-8 text-center text-gray-400">{hasFilter ? 'Tidak ada aktivitas sesuai filter.' : 'Belum ada log'}</td></tr> :
              paginated.map(d => {
                const askStatus = type === 'ask' ? getAskLogStatus(d) : null;
                const clickable = type === 'ask' || type === 'khutbah';
                return (
                <tr key={rowKey(d)} className={type === 'ask' ? ('hover:bg-blue-50/60 cursor-pointer ' + (askStatus?.rowBorder || '')) : clickable ? 'hover:bg-emerald-50/50 cursor-pointer' : 'hover:bg-gray-50'}
                  onClick={clickable ? () => setDetail(d) : undefined}
                  onKeyDown={clickable ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setDetail(d); } } : undefined}
                  tabIndex={clickable ? 0 : undefined} title={type === 'ask' ? 'Klik untuk melihat pertanyaan dan jawaban lengkap' : type === 'khutbah' ? 'Klik untuk melihat detail & isi khutbah' : undefined}>
                <td className="p-3 text-center"><input type="checkbox" checked={!!selected.find(s => rowKey(s) === rowKey(d))} onChange={(e) => toggleOne(e, d)} onClick={(e) => e.stopPropagation()} /></td>
                  <td className="p-3 text-gray-500">{d.id}</td>
                  <td className="p-3 whitespace-nowrap text-gray-600">{new Date((d.created_at || '').replace(' ', 'T') + 'Z').toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB</td>
                  <td className="p-3 font-medium">
                    {type === 'tracking' && (d.event_type === 'visit'
                      ? <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold px-2 py-0.5 rounded-md uppercase bg-emerald-100 text-emerald-800">Kunjungan</span><span className="break-all">{d.path}</span></div>
                      : <div className="space-y-1"><div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold px-2 py-0.5 rounded-md uppercase bg-amber-100 text-amber-800">{d.action === 'qris_download' ? 'Unduh QRIS' : d.action === 'qris_view' ? 'Lihat QRIS' : 'Klik'}</span><span dir="auto" className="break-words">{d.target || d.action}</span></div><p className="text-xs text-gray-500 break-all">Halaman: {d.path}{(() => { try { const m = d.meta_json ? JSON.parse(d.meta_json) : null; return m?.href ? ` · Tautan: ${m.href}` : m?.tag ? ` · <${m.tag}>` : ''; } catch { return ''; } })()}</p></div>)}
                    {type === 'activity' && (d.action === 'click'
                      ? <div><span dir="auto">{d.target || 'Klik elemen'}</span><p className="text-xs text-gray-500 mt-1 break-all">{d.path}</p></div>
                      : <div><span>{d.action === 'qris_download' ? 'Klik unduh QRIS' : 'Klik lihat QRIS'}</span><p className="text-xs text-gray-500 mt-1">{d.path} · Klik ini bukan bukti pembayaran.</p></div>)}
                    {type === 'search' && <div><span dir="auto">{d.query}</span><p className="text-xs text-gray-500 mt-1">{d.mode==='title'?'Judul kitab':'Isi kitab'} · {d.result_count==null?'Jumlah hasil belum dicatat':`${d.result_count} hasil`}</p></div>}
                    {type === 'download' && (() => {
                      let t = d.book_title || '';
                      let badge = 'Kitab (Word)';
                      let badgeColor = 'bg-green-100 text-green-800';
                      let idText = d.book_id ? ` (ID: ${d.book_id})` : '';
                      
                      if (t.startsWith('[PDF Scholarium] ')) {
                        badge = 'Scholarium (PDF)';
                        badgeColor = 'bg-yellow-100 text-yellow-800';
                        t = t.replace('[PDF Scholarium] ', '');
                        idText = '';
                      } else if (t.startsWith('[PDF Archive] ')) {
                        badge = 'Archive (PDF)';
                        badgeColor = 'bg-blue-100 text-blue-800';
                        t = t.replace('[PDF Archive] ', '');
                        idText = '';
                      }
                      return (
                        <div className="flex flex-col md:flex-row md:items-center gap-2">
                          <span className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${badgeColor} whitespace-nowrap`}>{badge}</span>
                          <span>{t}{idText}</span>
                        </div>
                      );
                    })()}
                    {type === 'visit' && <span>Path: {d.path}</span>}
                    {type === 'quran' && <span>Surah ID: {d.surah_id}</span>}
                    {type === 'rowa' && <span>{d.rowa_name} (ID: {d.rowa_id})</span>}
                    {(type === 'hadith' || type === 'authors') && <LibraryLogData row={d} />}
                    {type === 'ask' && askStatus && (
                      <div className="flex flex-col gap-1.5 py-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={'inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border shadow-2xs ' + askStatus.badgeClass}>
                            {askStatus.icon}
                            <span>{askStatus.label}</span>
                          </span>
                          {askStatus.sublabel && (
                            <span className="text-[11px] text-gray-500 font-normal">
                              • {askStatus.sublabel}
                            </span>
                          )}
                        </div>
                        <span className="font-semibold text-blue-700 line-clamp-2 break-words text-sm" dir="auto">Q: {d.question}</span>
                        <span className="text-gray-500 text-xs truncate max-w-md" dir="auto">A: {d.response || '(tidak ada jawaban tersimpan)'}</span>
                        <span className="text-[11px] text-blue-600 font-medium hover:underline flex items-center gap-1">Lihat detail jawaban & rujukan →</span>
                      </div>
                    )}
                    {type === 'khutbah' && (() => {
                      let meta: any = null;
                      try { if (d.meta_json) meta = JSON.parse(d.meta_json); } catch {}
                      const actionLabels: Record<string, string> = { dalil: 'Cari Dalil', compose: 'Susun AI', export_docx: 'Unduh Word', save: 'Simpan Akun', delete: 'Hapus' };
                      const badge = d.status === 'success'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : d.status === 'rejected'
                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                          : 'bg-rose-100 text-rose-800 border-rose-200';
                      return (
                        <div className="flex flex-col gap-1 py-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-800 border border-gray-200">
                              {actionLabels[d.action] || d.action}
                            </span>
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${badge}`}>
                              {d.status === 'success' ? 'Sukses' : d.status === 'rejected' ? 'Ditolak Pemeriksa' : 'Gagal'}
                            </span>
                            {d.provider && <span className="text-[11px] text-gray-600 font-medium">{d.provider}{d.model ? ` (${d.model})` : ''}</span>}
                            {(d.khutbah_type || d.language) && <span className="text-[11px] text-gray-500">• {[d.khutbah_type, d.language].filter(Boolean).join(' · ')}</span>}
                            {meta?.elapsedMs != null && <span className="text-[11px] text-gray-400">• {(meta.elapsedMs / 1000).toFixed(1)}s</span>}
                          </div>
                          {d.theme && <span className="font-semibold text-gray-800 text-sm" dir="auto">{d.theme}</span>}
                          {meta && (meta.quranCount != null || meta.dalilCount != null) && (
                            <span className="text-xs text-gray-500">
                              {meta.quranCount != null && `Ayat: ${meta.quranCount}, Hadis: ${meta.hadithCount ?? 0}, Kitab: ${meta.ulamaCount ?? 0}`}
                              {meta.dalilCount != null && `Dalil: ${meta.dalilCount}${meta.length ? ` · ${meta.length}` : ''}${meta.minutes ? ` · ${meta.minutes} mnt` : ''}${meta.attempts ? ` · ${meta.attempts}x` : ''}`}
                            </span>
                          )}
                          {d.reason && <span className="text-xs text-rose-700 whitespace-pre-wrap break-words line-clamp-2">{d.reason}</span>}
                          <span className="text-[11px] text-emerald-700 font-medium hover:underline flex items-center gap-1">Lihat detail &amp; isi khutbah →</span>
                        </div>
                      );
                    })()}
                  </td>
                  <td className="p-3 text-xs text-gray-500">{d.ip || '-'}</td>
                  <td className="p-3 text-xs text-gray-500 max-w-[200px] truncate hidden md:table-cell" title={d.user_agent || ''}>
                    {d.user_agent || '-'}
                  </td>
                </tr>
              );})
            }
          </tbody>
        </table>
      </div>
    
      <Pagination page={currentPage} total={matchedTotal} limit={limit} onLimitChange={(l: any) => { setLimit(l); setCurrentPage(1); }} onChange={(p: number) => setCurrentPage(p)} loading={loading} />
      {detail && type === 'ask' && <AskLogDetail row={detail} onClose={() => setDetail(null)} />}
      {detail && type === 'khutbah' && <KhutbahLogDetail row={detail} onClose={() => setDetail(null)} />}
    </div>
  );
};

// ==================== DASHBOARD ====================

const AdminDashboard = ({ token, onLogout, onClose }: { token: string, onLogout: () => void, onClose: () => void }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const dialogRef = useModalFocus(undefined, !menuOpen);
  const drawerRef = useModalFocus(() => setMenuOpen(false), menuOpen);
  const [view, setViewState] = useState<AdminView>(() => adminLocation(window.location.hash).view);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [selectedPage, setSelectedPage] = useState<PageRow | null>(null);
  const [stats, setStats] = useState<any>({});
  const [restoring, setRestoring] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [restoredHash, setRestoredHash] = useState(window.location.hash);
  const requestId = useRef(0);
  type Context = {category?: Category; book?: Book; page?: PageRow};
  const restoreRef = useRef<(context?: Context) => void>(() => {});
  restoreRef.current = async (context = {}) => {
    if (parseNavigation(window.location.hash, window.location.search).tab !== 'admin') return;
    const route = adminLocation(window.location.hash), id = ++requestId.current;
    setViewState(route.view); setRestoredHash(window.location.hash); setMenuOpen(false); setRouteError(''); setRestoring(false);
    const nested = ['books','pages','edit_page'].includes(route.view);
    if (!nested) { setSelectedCategory(null); setSelectedBook(null); setSelectedPage(null); return; }
    setRestoring(true);
    try {
      const {category,book,page} = await restoreAdminEntities(route, {
        category:context.category || selectedCategory || undefined,
        book:context.book || selectedBook || undefined,
        page:context.page || selectedPage || undefined,
      }, {
        book:webAPI.getBookInfo,
        categories:() => webAPI.getAdminCategories(token),
        page:(bookId,pageId) => webAPI.getAdminPage(token,bookId,pageId),
      });
      if (id !== requestId.current) return;
      setSelectedCategory(category); setSelectedBook(book); setSelectedPage(page);
    } catch (error) {
      if (id !== requestId.current) return;
      const message = error instanceof Error ? error.message : 'Gagal memulihkan lokasi admin.';
      if (message === '401') onLogout(); else setRouteError(message);
    } finally { if (id === requestId.current) setRestoring(false); }
  };
  const setView = (next:AdminView, context:Context = {}) => {
    const previous = adminLocation(window.location.hash);
    const nested = ['books','pages','edit_page'].includes(next);
    const category = context.category || selectedCategory;
    const book = context.book || selectedBook;
    const page = context.page || selectedPage;
    const params:Record<string,string|number|undefined> = {view:next};
    const fromShortBooks = previous.view === 'short_books' || previous.fromShortBooks;
    const shortEditor = fromShortBooks && (next === 'pages' || next === 'edit_page');
    if (shortEditor || (fromShortBooks && next === 'short_books')) {
      const old = parseNavigation(window.location.hash).params;
      for (const key of ['chars', 'sp']) params[key] = old.get(key) ?? undefined;
      if (shortEditor) params.from = 'short_books';
    }
    if (nested || next === 'categories') {
      const old=parseNavigation(window.location.hash).params;
      for (const key of ['cq','cpage','csize']) params[key]=old.get(key) ?? undefined;
    }
    if (nested) {
      params.cat = category?.id ?? book?.cat ?? previous.categoryId;
      if (next !== 'books') params.book = book?.bkid ?? previous.bookId;
      if (next === 'edit_page') params.pid = page?.id ?? previous.pageId;
      if (params.cat === previous.categoryId) {
        const old = parseNavigation(window.location.hash).params;
        for (const key of ['bq','bpage','bsize']) params[key] = old.get(key) ?? undefined;
        if (params.book === previous.bookId) for (const key of ['ppage','psize']) params[key] = old.get(key) ?? undefined;
      }
    }
    const hash = navigationHash('admin', params);
    if (hash !== window.location.hash) pushLocation(hash);
    restoreRef.current(context);
  };
  useEffect(() => {
    const restore = () => restoreRef.current();
    restore();
    window.addEventListener('popstate',restore); window.addEventListener('hashchange',restore);
    window.addEventListener('maktabah:navigate',restore);
    return () => { ++requestId.current; window.removeEventListener('popstate',restore); window.removeEventListener('hashchange',restore); window.removeEventListener('maktabah:navigate',restore); };
  },[token]);

  const fetchStats = useCallback(() => {
    adminFetch(token, () => webAPI.getAdminStats(token), onLogout, () => {}).then(res => {
      if (res && res.data) setStats(res.data);
    });
  }, [token, onLogout]);

  const inbox = useAdminInbox({
    token, onAuthError:onLogout, onUnreadChange:fetchStats,
    isViewing:() => view === 'messages' && !restoring && !routeError,
    onNotificationClick:id => { setView('messages'); void inbox.openThread(id); },
  });
  const {closeThread} = inbox;
  useEffect(() => { if (view !== 'messages') closeThread(); }, [view, closeThread]);

  useEffect(() => {
    fetchStats();window.addEventListener('maktabah:logs-changed',fetchStats);
    return()=>window.removeEventListener('maktabah:logs-changed',fetchStats);
  }, [fetchStats]);

  const breadcrumb = [
    {label:'Admin',onClick:() => setView('categories')},
    {label:adminGroup(view),onClick:() => setView(['books','pages','edit_page'].includes(view)?'categories':view)},
    ...(!['categories','books','pages','edit_page'].includes(view)?[{label:adminTitle(view),onClick:() => {}}]:[]),
    ...(['books','pages','edit_page'].includes(view) && selectedCategory ? [{label:selectedCategory.name,onClick:() => setView('books')}] : []),
    ...(['pages','edit_page'].includes(view) && selectedBook ? [{label:selectedBook.bk,onClick:() => setView('pages')}] : []),
    ...(view === 'edit_page' && selectedPage ? [{label:`Juz ${selectedPage.part} Hal ${selectedPage.page}`,onClick:() => {}}] : []),
  ];
  const parentView = view === 'pages' && adminLocation(restoredHash).fromShortBooks ? 'short_books' : adminParent(view);
  const goBack = () => setView(parentView);

  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Panel administrator" tabIndex={-1} className="fixed inset-0 bg-gray-100 text-gray-800 flex flex-col z-[80] overflow-hidden font-sans">
      {/* Header */}
      <div className="bg-white border-b px-3 md:px-6 py-3 flex flex-wrap justify-between items-center gap-2 shadow-sm flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="admin-menu" className="lg:hidden px-3 py-2 rounded-lg bg-gray-100 text-sm font-semibold">Menu</button>
          <BackButton onClick={view==='categories'?onClose:goBack} title={view==='categories'?'Kembali ke beranda':`Kembali ke ${adminTitle(parentView)}`}/>
          {/* Breadcrumb */}
          <nav aria-label="Lokasi administrator" className="hidden sm:flex items-center gap-1 text-sm overflow-x-auto min-w-0">
            {breadcrumb.map((b, i) => (
              <React.Fragment key={i}>
                {i > 0 && <ChevronRight size={14} className="text-gray-400" />}
                <button onClick={b.onClick} aria-current={i === breadcrumb.length - 1 ? 'page' : undefined} className={`shrink-0 font-semibold transition-colors max-w-[200px] truncate ${i === breadcrumb.length - 1 ? 'text-[var(--app-primary)]' : 'text-gray-500 hover:text-gray-800'}`} dir="auto" style={i > 0 ? { fontFamily: 'var(--arabic-font)' } : {}}>
                  {b.label}
                </button>
              </React.Fragment>
            ))}
          </nav>
        </div>
        <AdminDailyChart stats={stats} />
        <div className="flex items-center gap-3">
          <a href="/" target="_blank" rel="noopener noreferrer" className="text-gray-400 hover:text-[var(--app-primary)] p-1.5 rounded-lg hover:bg-emerald-50 transition-colors" title="Lihat Web" aria-label="Lihat Web (buka di tab baru)"><Globe size={18} /></a>
          <button onClick={onLogout} className="text-gray-400 hover:text-red-500 p-1.5 rounded-lg hover:bg-red-50 transition-colors" title="Logout"><LogOut size={18} /></button>
          <button onClick={onClose} className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors">Tutup</button>
        </div>
      </div>

      
      <div className="flex flex-1 min-h-0 relative">
        {menuOpen && <button className="absolute inset-0 z-40 bg-black/40 lg:hidden" aria-label="Tutup menu admin" onClick={() => setMenuOpen(false)} />}
        <div ref={drawerRef} id="admin-menu" tabIndex={-1} role={menuOpen?'dialog':undefined} aria-modal={menuOpen?true:undefined} aria-label="Menu admin" className={`${menuOpen?'absolute inset-y-0 left-0 z-50':'hidden'} lg:static lg:block w-64 max-w-[85vw] shrink-0 bg-white border-r overflow-y-auto`}>
          <div className="lg:hidden m-4"><BackButton onClick={() => setMenuOpen(false)} title="Kembali ke halaman admin"/></div>
          <AdminNavigation view={view} onNavigate={next => setView(next)} stats={stats} />
        </div>
        <div className="flex-1 min-w-0 overflow-auto p-4 md:p-6">
        <div className="max-w-5xl mx-auto">
          {restoring ? <p role="status" className="p-8 text-center">Memuat lokasi admin…</p> : routeError ? <div role="alert" className="p-5 bg-white border rounded-xl space-y-3"><p>{routeError}</p><button onClick={() => restoreRef.current()} className="underline mr-4">Coba lagi</button><button onClick={() => setView('categories')} className="underline">Kembali ke kategori</button></div> : <>
          {view === 'storage' && <section><h1 className="text-xl font-bold mb-4">Backup & Penyimpanan</h1><StorageCleanup token={token} busy={false} onLogout={onLogout} onCleaned={fetchStats} /></section>}
          {view === 'users' && <AdminUsers token={token} onLogout={onLogout} onChanged={fetchStats} />}
          {['categories', 'books', 'pages', 'edit_page'].includes(view) && <div className="flex justify-end mb-4"><button onClick={() => { setView('transfer'); setSelectedCategory(null); setSelectedBook(null); setSelectedPage(null); }} className="inline-flex items-center gap-2 bg-[var(--app-primary)] text-white font-semibold text-sm px-4 py-2.5 rounded-xl"><FolderSync size={18} /> Import / Export Kitab</button></div>}
          {view === 'ai_settings' && <AiSettings token={token} onLogout={onLogout} />}
          {view === 'transfer' && <BookTransfer token={token} onLogout={onLogout} onBack={() => setView('categories')} onChanged={fetchStats} onStorage={() => setView('storage')} />}
          {view === 'nu_online' && <NuOnlineImport token={token} onLogout={onLogout} onBack={() => setView('categories')} onChanged={fetchStats} />}
          {view === 'nu_khutbah' && <NuKhutbahImport token={token} onLogout={onLogout} />}
          {view === 'rowa_database' && <RowaDatabase token={token} onLogout={onLogout} />}
          {view === 'short_books' && <ShortBooksView token={token} onLogout={onLogout} onChanged={fetchStats} />}
          {view === 'authors_database' && <AuthorDatabase token={token} onLogout={onLogout} onReview={()=>setView('authors_review')} />}
          {view === 'authors_review' && <AuthorReview token={token} onLogout={onLogout} />}
          {view === 'categories' && (
            <CategoriesView key={restoredHash} token={token} onLogout={onLogout} onChanged={fetchStats} onSelectCategory={cat => setView('books',{category:cat})} />
          )}
          {view === 'books' && selectedCategory && (
            <BooksView key={restoredHash} token={token} onLogout={onLogout} onChanged={fetchStats} category={selectedCategory} onSelectBook={book => setView('pages',{book})} />
          )}
          {view === 'pages' && selectedBook && (
            <PagesView key={restoredHash} token={token} onLogout={onLogout} book={selectedBook} onEditPage={page => setView('edit_page',{page})} />
          )}
          {view === 'edit_page' && selectedBook && selectedPage && (
            <EditPageView token={token} onLogout={onLogout} book={selectedBook} pageRow={selectedPage} onSaved={() => { setView('pages'); setSelectedPage(null); }} />
          )}
          {view === 'messages' && <AdminMessages token={token} inbox={inbox} />}
          {view === 'feedback' && <FeedbackView token={token} onLogout={onLogout} />}
          {view === 'requests' && <RequestsView token={token} onLogout={onLogout} />}
                    {view === 'submissions' && <SubmissionsView token={token} onLogout={onLogout} />}
          {view === 'log_tracking' && <LogsView token={token} onLogout={onLogout} type="tracking" title="Track Lengkap (Kunjungan & Klik)" />}
          {view === 'log_search' && <LogsView token={token} onLogout={onLogout} type="search" title="Log Pencarian" />}
          {view === 'log_download' && <LogsView token={token} onLogout={onLogout} type="download" title="Log Download" />}
          {view === 'log_activity' && <LogsView token={token} onLogout={onLogout} type="activity" title="Log Aktivitas Situs" />}
          {view === 'log_visit' && <LogsView token={token} onLogout={onLogout} type="visit" title="Log Kunjungan Halaman" />}
          {view === 'log_quran' && <LogsView token={token} onLogout={onLogout} type="quran" title="Log Penggunaan Al Qur'an" />}
          {view === 'log_rowa' && <LogsView token={token} onLogout={onLogout} type="rowa" title="Log Kamus Perawi" />}
          {view === 'log_hadith' && <LogsView key="hadith" token={token} onLogout={onLogout} type="hadith" title="Log Kutub Hadis" />}
          {view === 'log_authors' && <LogsView key="authors" token={token} onLogout={onLogout} type="authors" title="Log Penulis & Karya" />}
          {view === 'log_ask' && <LogsView token={token} onLogout={onLogout} type="ask" title="Log Tanya AI" />}
          {view === 'log_khutbah' && <LogsView token={token} onLogout={onLogout} type="khutbah" title="Log Buat Khutbah" />}
          </>}
        </div>
        </div>
      </div>
    </div>
  );
}
;

// ==================== MAIN EXPORT ====================
export const Admin = ({ onClose }: { onClose: () => void }) => {
  const [token, setToken] = useState(localStorage.getItem('adminToken') || '');

  useEffect(() => {
    const sync = () => setToken(localStorage.getItem('adminToken') || '');
    window.addEventListener('userAuthUpdated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('userAuthUpdated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (!token) {
    return <LoginForm onLogin={(t) => { setToken(t); localStorage.setItem('adminToken', t); }} onClose={onClose} />;
  }
  return <AdminDashboard token={token} onLogout={() => { setToken(''); localStorage.removeItem('adminToken'); }} onClose={onClose} />;
};
