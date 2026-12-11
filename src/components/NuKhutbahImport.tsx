import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, Play, RefreshCw, Search, Square, Upload, XCircle } from 'lucide-react';

interface Job { running: boolean; stopping: boolean; startedAt: string | null; finishedAt: string | null; rounds: number; fresh: number; fetched: number; failed: number; error: string | null }
interface Status { total: number; ready: number; pending: number; failed: number; backfillDone: boolean; backfillNext: number; job: Job }
interface Row { url: string; title: string; kind: string; language: string; author: string | null; publishedAt: string | null; ready: boolean; failures: number; fetchedAt: string | null }
interface Result { url: string; title?: string; status: 'added' | 'updated' | 'error'; message?: string }

const number = (value: number) => value.toLocaleString('id-ID');
const time = (value: string | null) => value ? new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'medium' }) : '';
const STATUSES: [string, string][] = [['', 'Semua'], ['ready', 'Isi lengkap'], ['pending', 'Belum diambil'], ['failed', 'Gagal']];
const RESULT_TEXT = { added: 'Ditambahkan', updated: 'Diperbarui', error: 'Gagal' };

/** Admin: import khutbah from NU Online now, by pasted links or a fast pull of every page. */
export function NuKhutbahImport({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [retryFailed, setRetryFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [links, setLinks] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');

  const api = useCallback(async (url: string, body?: unknown) => {
    const response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 401) { onLogout(); throw new Error('Sesi berakhir. Silakan login kembali.'); }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || `Permintaan gagal (${response.status}).`);
    return data;
  }, [token, onLogout]);

  const loadStatus = useCallback(async () => {
    try { setStatus(await api('/api/admin/nu-khutbah/status')); } catch (e) { setError((e as Error).message); }
  }, [api]);
  const loadRows = useCallback(async () => {
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (filter) params.set('status', filter);
      if (q) params.set('q', q);
      const data = await api(`/api/admin/nu-khutbah/list?${params}`);
      setRows(data.items || []); setTotal(data.total || 0);
      if (data.page && data.page !== page) setPage(data.page);
    } catch (e) { setError((e as Error).message); }
  }, [api, page, filter, q]);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => { void loadRows(); }, [loadRows]);
  // While the fast import runs, follow its progress.
  const running = Boolean(status?.job.running);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => { void loadStatus(); }, 2000);
    return () => { clearInterval(timer); void loadRows(); };
  }, [running, loadStatus, loadRows]);

  const act = async (name: string, work: () => Promise<void>) => {
    setBusy(name); setError('');
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
  };
  const start = () => act('start', async () => { const data = await api('/api/admin/nu-khutbah/fast/start', { retryFailed }); setStatus(current => current ? { ...current, ...data } : data); });
  const stop = () => act('stop', async () => { await api('/api/admin/nu-khutbah/fast/stop', {}); await loadStatus(); });
  const importLinks = (urls: string[]) => act('import', async () => {
    const data = await api('/api/admin/nu-khutbah/import', { urls });
    setResults(data.results || []);
    await Promise.all([loadStatus(), loadRows()]);
  });
  const pasted = links.split(/\s+/).map(link => link.trim()).filter(Boolean);
  const pages = Math.max(1, Math.ceil(total / 20));
  const job = status?.job;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold">Import Khutbah NU Online</h2>
        <p className="text-sm text-gray-600">Khutbah dari <a href="https://islam.nu.or.id/khutbah" target="_blank" rel="noopener noreferrer" className="text-[var(--app-primary)] underline">islam.nu.or.id/khutbah</a> untuk halaman <a href="#/khutbah-nu-online" target="_blank" rel="noopener" className="text-[var(--app-primary)] underline">Khutbah NU Online</a> dan referensi Buat Khutbah. Isi disimpan di <code>dev-data/nu-khutbah.db</code>, terpisah dari database kitab.</p>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([['Judul tercatat', status?.total], ['Isi lengkap', status?.ready], ['Belum diambil', status?.pending], ['Gagal 3 kali', status?.failed]] as const).map(([name, value]) => (
          <div key={name} className="rounded-xl border bg-white p-3"><p className="text-xs text-gray-500">{name}</p><p className="text-2xl font-bold">{value === undefined ? '…' : number(value)}</p></div>
        ))}
      </section>
      {status && <p className="text-sm text-gray-600">Halaman daftar NU Online: {status.backfillDone ? 'semua halaman sudah dibaca.' : `sudah sampai halaman ${status.backfillNext - 1}, berikutnya halaman ${status.backfillNext}.`} Tanpa import manual, server menarik 3 halaman daftar dan 25 isi khutbah setiap 5 menit.</p>}

      <section className="rounded-xl border bg-white p-4 space-y-3">
        <h3 className="font-bold">Tarik cepat semua khutbah</h3>
        <p className="text-sm text-gray-600">Membaca semua halaman daftar yang tersisa lalu mengambil isi setiap khutbah yang belum ada, terus-menerus dengan jeda 0,5 detik per halaman (sekitar 1–2 khutbah per detik), sampai selesai atau dihentikan. Bisa ditinggal; prosesnya berjalan di server.</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={retryFailed} disabled={running} onChange={event => setRetryFailed(event.target.checked)} />Coba lagi khutbah yang sudah gagal 3 kali</label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={start} disabled={running || busy !== ''} className="inline-flex items-center gap-2 rounded-xl bg-[var(--app-primary)] px-4 py-2 font-semibold text-white disabled:opacity-50">{busy === 'start' ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} />}Mulai tarik cepat</button>
          {running && <button type="button" onClick={stop} disabled={job?.stopping || busy !== ''} className="inline-flex items-center gap-2 rounded-xl border border-red-600 px-4 py-2 font-semibold text-red-700 disabled:opacity-50"><Square size={16} />{job?.stopping ? 'Menghentikan…' : 'Hentikan'}</button>}
          <button type="button" onClick={() => { void loadStatus(); void loadRows(); }} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 font-semibold"><RefreshCw size={16} />Muat ulang</button>
        </div>
        {job?.startedAt && <div role="status" className={`rounded-lg p-3 text-sm ${job.running ? 'bg-emerald-50' : job.error ? 'bg-amber-50' : 'bg-gray-50'}`}>
          <p className="font-semibold flex items-center gap-2">{job.running && <Loader2 size={16} className="animate-spin" />}{job.running ? (job.stopping ? 'Menghentikan setelah halaman yang sedang dibuka…' : 'Sedang menarik…') : job.error ? 'Berhenti' : 'Selesai'}</p>
          <p>Mulai {time(job.startedAt)}{job.finishedAt && !job.running ? `, selesai ${time(job.finishedAt)}` : ''}. Putaran {job.rounds}: {number(job.fresh)} judul baru, {number(job.fetched)} isi diambil, {number(job.failed)} gagal dibuka.</p>
          {job.error && <p className="text-amber-800">{job.error}</p>}
        </div>}
      </section>

      <section className="rounded-xl border bg-white p-4 space-y-3">
        <h3 className="font-bold">Import dari tautan</h3>
        <p className="text-sm text-gray-600">Tempel satu atau beberapa tautan khutbah NU Online (pisahkan dengan baris baru), paling banyak 30. Khutbah langsung diambil; yang sudah ada diperbarui.</p>
        <textarea value={links} onChange={event => setLinks(event.target.value)} rows={4} placeholder="https://islam.nu.or.id/khutbah/khutbah-jumat-…" className="w-full rounded-lg border p-2 font-mono text-sm" />
        <button type="button" onClick={() => importLinks(pasted)} disabled={!pasted.length || pasted.length > 30 || busy !== ''} className="inline-flex items-center gap-2 rounded-xl bg-[var(--app-primary)] px-4 py-2 font-semibold text-white disabled:opacity-50">{busy === 'import' ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}{busy === 'import' ? 'Mengimpor…' : `Import ${pasted.length || ''} tautan`}</button>
        {pasted.length > 30 && <p className="text-sm text-red-700">Terlalu banyak tautan ({pasted.length}); paling banyak 30 sekali import.</p>}
        {results.length > 0 && <ul className="space-y-1 text-sm">
          {results.map(result => <li key={result.url} className="flex items-start gap-2">
            {result.status === 'error' ? <XCircle size={16} className="mt-0.5 shrink-0 text-red-600" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />}
            <span><strong>{RESULT_TEXT[result.status]}</strong>: {result.title ? <a href={result.url} target="_blank" rel="noopener noreferrer" className="underline">{result.title}</a> : <span className="break-all">{result.url}</span>}{result.message ? ` — ${result.message}` : ''}</span>
          </li>)}
        </ul>}
      </section>

      <section className="rounded-xl border bg-white p-4 space-y-3">
        <h3 className="font-bold">Daftar khutbah tersimpan</h3>
        <div className="flex flex-wrap items-end gap-2">
          <form onSubmit={event => { event.preventDefault(); setPage(1); setQ(query.trim()); }} className="flex gap-2">
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari judul atau isi" className="rounded-lg border px-2 py-1.5 text-sm" />
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-semibold"><Search size={15} />Cari</button>
          </form>
          <select value={filter} onChange={event => { setPage(1); setFilter(event.target.value); }} className="rounded-lg border px-2 py-1.5 text-sm" aria-label="Status khutbah">
            {STATUSES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
          <span className="text-sm text-gray-500">{number(total)} khutbah · halaman {page} dari {pages}</span>
        </div>
        <ul className="divide-y">
          {rows.map(row => <li key={row.url} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 flex-1">
              <a href={row.url} target="_blank" rel="noopener noreferrer" className="font-semibold hover:underline inline-flex items-center gap-1">{row.title}<ExternalLink size={13} className="shrink-0" /></a>
              <p className="text-xs text-gray-500">{row.kind} · {row.language}{row.publishedAt ? ` · ${new Date(row.publishedAt).toLocaleDateString('id-ID')}` : ''}{row.author ? ` · ${row.author}` : ''}</p>
            </div>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.ready ? 'bg-emerald-100 text-emerald-800' : row.failures >= 3 ? 'bg-red-100 text-red-800' : 'bg-gray-100 text-gray-700'}`}>{row.ready ? 'Isi lengkap' : row.failures >= 3 ? 'Gagal' : row.failures ? `Belum (gagal ${row.failures}×)` : 'Belum diambil'}</span>
            <button type="button" onClick={() => importLinks([row.url])} disabled={busy !== ''} className="rounded-lg border px-2 py-1 text-xs font-semibold disabled:opacity-50">{row.ready ? 'Ambil ulang' : 'Ambil sekarang'}</button>
          </li>)}
        </ul>
        {pages > 1 && <div className="flex justify-between">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border px-3 py-1.5 text-sm font-semibold disabled:opacity-40">Sebelumnya</button>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border px-3 py-1.5 text-sm font-semibold disabled:opacity-40">Berikutnya</button>
        </div>}
      </section>
    </div>
  );
}
