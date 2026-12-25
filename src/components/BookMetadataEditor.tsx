import React, { useEffect, useState } from 'react';
import { CheckCircle2, Edit2, Loader2, Save, X } from 'lucide-react';
import { webAPI } from '../api';
import type { AdminBook, AdminCategory } from '../lib/admin-loader';

function useBookMetadataForm({
  book,
  token,
  enabled,
  onLogout,
  onSaved,
}: {
  book: AdminBook | null;
  token: string;
  enabled: boolean;
  onLogout: () => void;
  onSaved: (updated: AdminBook) => void;
}) {
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [catId, setCatId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    if (!book) return;
    setTitle(book.bk ?? '');
    setAuthor(book.auth ?? '');
    setCatId(book.cat !== null && book.cat !== undefined ? String(book.cat) : '');
    setError('');
    setSavedMsg('');
  }, [book?.bkid, book?.bk, book?.auth, book?.cat]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    webAPI.getAdminCategories(token)
      .then((res) => {
        if (!cancelled && res?.data) setCategories(res.data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg === '401' || msg.includes('401')) onLogout();
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, token, onLogout]);

  const submit = async (e: React.FormEvent, { includeTitle = true } = {}) => {
    e.preventDefault();
    if (!book || saving) return;
    const trimmedTitle = title.trim();
    if (includeTitle && !trimmedTitle) {
      setError('Judul kitab wajib diisi.');
      return;
    }
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const payload = {
        bk: includeTitle ? trimmedTitle : (book.bk ?? ''),
        cat: catId !== '' ? Number(catId) : null,
        author,
      };
      const res = await webAPI.updateAdminBook(token, book.bkid, payload);
      const updated: AdminBook = res?.book
        ? { ...book, ...res.book }
        : {
            ...book,
            bk: payload.bk,
            cat: payload.cat,
            cat_name: categories.find((c) => c.id === payload.cat)?.name ?? book.cat_name,
            auth: author.trim() || null,
          };
      setSavedMsg('Perubahan kitab berhasil disimpan.');
      onSaved(updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan perubahan kitab.';
      if (msg === '401' || msg.includes('401')) onLogout();
      else setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return {
    categories,
    title,
    setTitle,
    author,
    setAuthor,
    catId,
    setCatId,
    saving,
    error,
    setError,
    savedMsg,
    setSavedMsg,
    submit,
  };
}

export function BookEditModal({
  book,
  token,
  onLogout,
  onClose,
  onSaved,
}: {
  book: AdminBook | null;
  token: string;
  onLogout: () => void;
  onClose: () => void;
  onSaved: (updated: AdminBook) => void;
}) {
  const form = useBookMetadataForm({
    book,
    token,
    enabled: Boolean(book),
    onLogout,
    onSaved: (updated) => {
      onSaved(updated);
      onClose();
    },
  });

  useEffect(() => {
    if (!book) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !form.saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [book, form.saving, onClose]);

  if (!book) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-book-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !form.saving) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-xl border border-gray-100 w-full max-w-lg overflow-hidden">
        <div className="px-5 py-4 border-b bg-gray-50 flex items-center justify-between gap-3">
          <h3 id="edit-book-modal-title" className="font-bold text-gray-800 flex items-center gap-2 text-base">
            <Edit2 size={17} className="text-[var(--app-primary)]" />
            Edit Kitab #{book.bkid}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={form.saving}
            aria-label="Tutup modal edit kitab"
            className="text-gray-400 hover:text-gray-700 p-1 rounded-lg hover:bg-gray-200/70 disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>
        <form onSubmit={(e) => form.submit(e, { includeTitle: true })} className="p-5 space-y-4">
          {form.error && (
            <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center justify-between gap-2">
              <span>{form.error}</span>
              <button type="button" onClick={() => form.setError('')} aria-label="Tutup pesan error">
                <X size={15} />
              </button>
            </div>
          )}
          <label className="block text-xs font-semibold text-gray-700">
            Judul Kitab *
            <input
              required
              autoFocus
              value={form.title}
              onChange={(e) => form.setTitle(e.target.value)}
              dir="auto"
              placeholder="Judul kitab..."
              className="mt-1.5 w-full border rounded-lg px-3 py-2 text-base bg-white font-normal focus:outline-none focus:ring-2 focus:ring-[var(--app-primary)]"
              style={{ fontFamily: 'var(--arabic-font)' }}
            />
          </label>
          <label className="block text-xs font-semibold text-gray-700">
            Penulis
            <input
              value={form.author}
              onChange={(e) => form.setAuthor(e.target.value)}
              dir="auto"
              maxLength={200}
              placeholder="Nama penulis (kosongkan jika tidak ada)..."
              className="mt-1.5 w-full border rounded-lg px-3 py-2 text-base bg-white font-normal focus:outline-none focus:ring-2 focus:ring-[var(--app-primary)]"
              style={{ fontFamily: 'var(--arabic-font)' }}
            />
            <span className="block text-[11px] font-normal text-gray-500 mt-1">
              Nama penulis yang sama akan ditautkan ke data penulis, atau dibuat baru jika belum ada.
            </span>
          </label>
          <label className="block text-xs font-semibold text-gray-700">
            Kategori
            <select
              value={form.catId}
              onChange={(e) => form.setCatId(e.target.value)}
              className="mt-1.5 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal focus:outline-none focus:ring-2 focus:ring-[var(--app-primary)]"
              style={{ fontFamily: 'var(--arabic-font)' }}
            >
              <option value="">-- Pilih Kategori --</option>
              {form.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={form.saving}
              className="px-4 py-2 rounded-lg border text-sm font-semibold text-gray-700 bg-white hover:bg-gray-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={form.saving || !form.title.trim()}
              className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {form.saving ? (
                <>
                  <Loader2 size={15} className="animate-spin" /> Menyimpan...
                </>
              ) : (
                <>
                  <Save size={15} /> Simpan Perubahan
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function BookMetadataBar({
  book,
  token,
  onLogout,
  onSaved,
}: {
  book: AdminBook;
  token: string;
  onLogout: () => void;
  onSaved: (updated: AdminBook) => void;
}) {
  const form = useBookMetadataForm({
    book,
    token,
    enabled: true,
    onLogout,
    onSaved,
  });

  return (
    <form
      onSubmit={(e) => form.submit(e, { includeTitle: false })}
      className="mx-4 mt-4 mb-2 p-4 rounded-xl border border-gray-200 bg-gray-50/70 space-y-3"
    >
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
        <label className="block text-xs font-semibold text-gray-700">
          Penulis Kitab
          <input
            value={form.author}
            onChange={(e) => form.setAuthor(e.target.value)}
            dir="auto"
            maxLength={200}
            placeholder="Nama penulis..."
            className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal focus:outline-none focus:ring-2 focus:ring-[var(--app-primary)]"
            style={{ fontFamily: 'var(--arabic-font)' }}
          />
        </label>
        <label className="block text-xs font-semibold text-gray-700">
          Kategori Kitab
          <select
            value={form.catId}
            onChange={(e) => form.setCatId(e.target.value)}
            className="mt-1 w-full border rounded-lg px-3 py-2 text-sm bg-white font-normal focus:outline-none focus:ring-2 focus:ring-[var(--app-primary)]"
            style={{ fontFamily: 'var(--arabic-font)' }}
          >
            <option value="">-- Pilih Kategori --</option>
            {form.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={form.saving}
          className="px-4 py-2 rounded-lg bg-[var(--app-primary)] text-white text-sm font-bold hover:bg-[var(--app-primary-hover)] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 h-[38px]"
        >
          {form.saving ? (
            <>
              <Loader2 size={15} className="animate-spin" /> Menyimpan...
            </>
          ) : (
            <>
              <Save size={15} /> Simpan
            </>
          )}
        </button>
      </div>
      {form.error && (
        <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{form.error}</span>
          <button type="button" onClick={() => form.setError('')} aria-label="Tutup pesan error">
            <X size={14} />
          </button>
        </div>
      )}
      {form.savedMsg && (
        <div role="status" className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
          <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
          <span>{form.savedMsg}</span>
        </div>
      )}
    </form>
  );
}
