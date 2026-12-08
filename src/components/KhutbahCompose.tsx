import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { userAuthHeaders } from '../lib/user-auth';
import { KHUTBAH_LENGTHS, KHUTBAH_MINUTES, composeRequest, dalilLabel, type KhutbahComposition, type KhutbahDraft, type KhutbahLength } from '../lib/khutbah';
import { GoogleLoginButton } from './GoogleLoginButton';

const field = 'w-full rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--app-primary)]';

export default function KhutbahCompose({ draft, loggedIn, onChange, onResult }: {
  draft: KhutbahDraft;
  loggedIn: boolean;
  onChange: (values: Partial<KhutbahDraft>) => void;
  onResult: (sent: KhutbahDraft, result: KhutbahComposition) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [done, setDone] = useState(false);
  const [unrelated, setUnrelated] = useState<string[]>([]);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (loggedIn) setExpired(false); }, [loggedIn]);

  const body = composeRequest(draft);

  const compose = async () => {
    if (!body) return;
    if ((draft.first.trim() || draft.second.trim()) && !window.confirm('Isi khutbah yang sudah ada akan diganti dengan susunan AI. Lanjutkan?')) return;
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 95000);
    const sent = draft;
    setLoading(true); setError(''); setDone(false); setUnrelated([]);
    try {
      const response = await fetch('/api/khutbah/compose', { method: 'POST', headers: { 'Content-Type': 'application/json', ...userAuthHeaders() }, body: JSON.stringify(body), signal: controller.signal });
      const data = await response.json();
      if (response.status === 401) setExpired(true);
      // A long request may already have sent HTTP 200 before failing, so the body decides.
      if (data.status !== 'success') setError(data.message || 'Naskah belum berhasil disusun. Silakan coba lagi.');
      else {
        onResult(sent, data); setDone(true);
        setUnrelated((data.unrelatedDalil || []).map((n: number) => dalilLabel(sent.dalil[n - 1])));
      }
    } catch { setError('Naskah belum berhasil disusun. Periksa koneksi lalu coba lagi.'); }
    clearTimeout(timer);
    setLoading(false);
  };

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Susun dengan AI (opsional)</h2>
      <p className="text-sm opacity-70">AI menulis terjemahan dan uraian berdasarkan ayat serta dalil terpilih. Tema, ayat, dan dalil dikirim ke layanan AI (Gemini). Rukun dan teks Arab tidak ditulis AI.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-sm font-semibold">Panjang teks
          <select className={`${field} mt-1 font-normal`} value={draft.length} onChange={e => onChange({ length: e.target.value as KhutbahLength })}>
            {Object.entries(KHUTBAH_LENGTHS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Perkiraan lama baca
          <select className={`${field} mt-1 font-normal`} value={draft.minutes} onChange={e => onChange({ minutes: Number(e.target.value) })}>
            {KHUTBAH_MINUTES.map(minutes => <option key={minutes} value={minutes}>{minutes} menit</option>)}
          </select>
        </label>
      </div>
      {!loggedIn || expired ? <>
        <p className="text-sm font-semibold">{expired ? 'Sesi masuk berakhir. Masuk kembali untuk menyusun.' : 'Masuk dengan akun Google untuk menyusun dengan AI.'}</p>
        <GoogleLoginButton stayOnPage onSuccess={() => { setExpired(false); setError(''); }} />
      </> : <>
        <button type="button" onClick={compose} disabled={loading || !body} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold disabled:opacity-50">
          <Sparkles size={18} />{loading ? 'Menyusun dan memeriksa… (bisa sampai satu setengah menit)' : 'Susun naskah'}
        </button>
        {!body && <p className="text-sm opacity-70">Isi tema dan pilih ayat terlebih dahulu.</p>}
        {body && !draft.dalil.length && <p className="text-sm opacity-70">Belum ada dalil terpilih; naskah hanya akan bersandar pada ayat.</p>}
      </>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {unrelated.length > 0 && <p role="alert" className="text-sm text-red-600">Menurut AI, dalil berikut tidak berkaitan dengan tema dan tidak dibahas: <span dir="ltr">{unrelated.join('; ')}</span>. Sebaiknya hapus dari daftar dalil terpilih.</p>}
      {done && <p role="status" className="rounded-lg bg-amber-100 text-amber-900 px-3 py-2 text-sm">Naskah sudah diisi di bawah. Terjemahan dan uraian buatan AI wajib Anda baca dan periksa sebelum dibacakan.</p>}
    </div>
  );
}
