import { useCallback, useEffect, useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { userAuthHeaders } from '../lib/user-auth';
import { KHUTBAH_STORAGE_KEY, khutbahName, loadKhutbah, type KhutbahDraft } from '../lib/khutbah';

interface Saved { id: number; title: string; updated_at: string }

async function api(path: string, init: RequestInit = {}) {
  const response = await fetch(`/api/khutbah/saved${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...userAuthHeaders() }, signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 401 ? 'Sesi masuk berakhir. Masuk kembali lalu coba lagi.' : data.error || 'Penyimpanan khutbah belum berhasil.');
  return data;
}

export default function KhutbahSaved({ draft, loggedIn, onLoad, onSaved }: {
  draft: KhutbahDraft;
  loggedIn: boolean;
  onLoad: (draft: KhutbahDraft) => void;
  onSaved: (id: number | undefined) => void;
}) {
  const [list, setList] = useState<Saved[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await work(); }
    catch (e) { setError(e instanceof Error && e.name === 'Error' ? e.message : 'Periksa koneksi lalu coba lagi.'); }
    setBusy(false);
  }, []);
  const refresh = async () => setList((await api('')).data);
  useEffect(() => { if (loggedIn) void run(async () => setList((await api('')).data)); else setList([]); }, [loggedIn, run]);

  if (!loggedIn) return <p className="text-sm opacity-70">Draf tersimpan di perangkat ini. Masuk dengan akun Google (di bagian Susun dengan AI) untuk menyimpan khutbah ke akun.</p>;

  const save = () => run(async () => {
    const title = `${khutbahName(draft)}: ${draft.theme.trim() || 'tanpa tema'}`;
    const { id } = await api('', { method: 'POST', body: JSON.stringify({ id: draft.savedId, title, draft }) });
    onSaved(id);
    await refresh();
    setMessage('Tersimpan di akun Anda.');
  });
  const open = (item: Saved) => run(async () => {
    if (!window.confirm(`Muat "${item.title}"? Draf yang sedang dibuka akan diganti.`)) return;
    const { draft: json } = await api(`/${item.id}`);
    // The same validation as the browser draft, whatever was stored.
    onLoad({ ...loadKhutbah({ getItem: key => key === KHUTBAH_STORAGE_KEY ? json : null }), savedId: item.id });
  });
  const remove = (item: Saved) => run(async () => {
    if (!window.confirm(`Hapus "${item.title}" dari akun? Tindakan ini tidak dapat dibatalkan.`)) return;
    await api(`/${item.id}`, { method: 'DELETE' });
    if (draft.savedId === item.id) onSaved(undefined);
    await refresh();
  });

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Khutbah tersimpan</h2>
      <button type="button" onClick={save} disabled={busy} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold disabled:opacity-50">
        <Save size={18} />{draft.savedId ? 'Simpan perubahan' : 'Simpan ke akun'}
      </button>
      {message && <p role="status" className="text-sm">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <ul className="space-y-1">
        {list.map(item => <li key={item.id} className="flex items-center gap-2 border-t border-black/5 py-1">
          <button type="button" onClick={() => open(item)} disabled={busy} className="flex-1 min-w-0 min-h-11 text-left">
            <span className="block truncate font-semibold">{item.title}{draft.savedId === item.id ? ' (sedang dibuka)' : ''}</span>
            <span className="block text-xs opacity-60">{new Date(`${item.updated_at.replace(' ', 'T')}Z`).toLocaleString('id-ID')}</span>
          </button>
          <button type="button" onClick={() => remove(item)} disabled={busy} aria-label={`Hapus ${item.title}`} className="min-h-11 px-3 text-red-600"><Trash2 size={18} /></button>
        </li>)}
      </ul>
    </div>
  );
}
