import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';

const CLAUDE_MODELS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (Hemat & cepat)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (Seimbang)' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (Maksimal)' },
  { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
];

export function AiSettings({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [configured, setConfigured] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('gemini-flash-latest');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [khutbahProvider, setKhutbahProvider] = useState<'gemini' | 'claude'>('gemini');
  const [claudeConfigured, setClaudeConfigured] = useState(false);
  const [claudeApiKey, setClaudeApiKey] = useState('');
  const [claudeHelperModel, setClaudeHelperModel] = useState('claude-haiku-5-5');
  const [claudeModel, setClaudeModel] = useState('claude-sonnet-5-5');
  const [khutbahBusy, setKhutbahBusy] = useState(false);
  const [khutbahMessage, setKhutbahMessage] = useState('');
  const [khutbahError, setKhutbahError] = useState('');

  useEffect(() => {
    let current = true;
    fetch('/api/admin/ai-settings', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }).then(async r => {
      if (r.status === 401) { onLogout(); return; }
      if (!r.ok) throw new Error('Pengaturan AI belum dapat dimuat.');
      const data = await r.json();
      if (current) {
        setConfigured(data.configured);
        setModel(data.model);
        if (data.khutbahProvider === 'claude' || data.khutbahProvider === 'gemini') setKhutbahProvider(data.khutbahProvider);
        setClaudeConfigured(Boolean(data.claudeConfigured));
        if (data.claudeHelperModel) setClaudeHelperModel(data.claudeHelperModel);
        if (data.claudeModel) setClaudeModel(data.claudeModel);
      }
    }).catch(e => { if (current) setError(e.message); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [token, onLogout]);

  const submit = async (save: boolean) => {
    setBusy(true); setError(''); setMessage('');
    try {
      const r = await fetch(`/api/admin/ai-settings${save ? '' : '/test'}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: apiKey.trim(), model }) });
      if (r.status === 401) onLogout();
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || 'Koneksi Gemini belum berhasil.');
      setMessage(data.message);
      if (save) { setConfigured(true); setApiKey(''); setModel(data.model); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Pengaturan belum dapat diproses.'); }
    finally { setBusy(false); }
  };

  const saveKhutbahAi = async () => {
    setKhutbahBusy(true); setKhutbahError(''); setKhutbahMessage('');
    try {
      const r = await fetch('/api/admin/khutbah-ai-settings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ khutbahProvider, claudeApiKey: claudeApiKey.trim(), claudeHelperModel, claudeModel }),
      });
      if (r.status === 401) { onLogout(); return; }
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || 'Pengaturan AI khutbah belum dapat disimpan.');
      setKhutbahMessage(data.message);
      setClaudeConfigured(Boolean(data.claudeConfigured));
      setClaudeApiKey('');
    } catch (e) { setKhutbahError(e instanceof Error ? e.message : 'Pengaturan AI khutbah belum dapat diproses.'); }
    finally { setKhutbahBusy(false); }
  };

  return <div className="space-y-6 max-w-2xl mx-auto">
    <section className="bg-white rounded-2xl border shadow-sm p-6 space-y-5">
      <h2 className="font-bold text-xl text-gray-800 flex gap-2 items-center"><Bot />Pengaturan Tanya AI</h2>
      <p className="text-sm text-gray-600">Hubungkan Gemini agar Tanya AI dapat menyusun jawaban dari rujukan kitab. Koneksi diuji sebelum pengaturan disimpan.</p>
      <p className={`text-sm font-semibold ${configured ? 'text-emerald-700' : 'text-amber-800'}`}>{loading ? 'Memuat pengaturan…' : configured ? 'API key sudah dikonfigurasi. Gunakan Uji koneksi untuk memeriksanya.' : 'Belum aktif: API key Gemini belum diatur.'}</p>
      <p className="text-sm text-gray-600">Belum punya kunci? <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer" className="text-emerald-700 underline">Buat API key di Google AI Studio</a>, lalu masukkan di bawah.</p>
      {message && <p role="status" className="text-emerald-800 bg-emerald-50 rounded-lg p-3 text-sm flex gap-2"><CheckCircle2 size={18} className="shrink-0" />{message}</p>}
      {error && <p role="alert" className="text-red-700 bg-red-50 rounded-lg p-3 text-sm flex gap-2"><AlertTriangle size={18} className="shrink-0" />{error}</p>}
      <form onSubmit={e => { e.preventDefault(); void submit(true); }} className="space-y-4">
        <label className="block text-sm font-semibold text-gray-700">API key Gemini
          <input type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} disabled={busy || loading} maxLength={150} placeholder={configured ? 'Kosongkan untuk memakai kunci tersimpan' : 'Masukkan API key dari Google AI Studio'} className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal" />
        </label>
        <p className="text-xs text-gray-500">Kunci hanya disimpan di konfigurasi privat VPS. Kunci tersimpan tidak ditampilkan kembali dan tidak masuk GitHub.</p>
        <label className="block text-sm font-semibold text-gray-700">Model Gemini
          <input value={model} onChange={e => setModel(e.target.value)} disabled={busy || loading} maxLength={80} required className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal" />
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || loading || (!configured && !apiKey.trim())} className="bg-emerald-700 text-white rounded-lg px-4 py-2 font-semibold text-sm disabled:opacity-50 flex gap-2 items-center">{busy && <Loader2 size={16} className="animate-spin" />}Simpan &amp; uji koneksi</button>
          <button type="button" onClick={() => submit(false)} disabled={busy || loading || (!configured && !apiKey.trim())} className="border rounded-lg px-4 py-2 font-semibold text-sm disabled:opacity-50">Uji koneksi</button>
        </div>
      </form>
    </section>

    <section className="bg-white rounded-2xl border shadow-sm p-6 space-y-5">
      <h2 className="font-bold text-xl text-gray-800 flex gap-2 items-center"><Bot />Pengaturan AI Buat Khutbah</h2>
      <p className="text-sm text-gray-600">Pilih penyedia AI khusus untuk fitur Buat Khutbah (pencarian dalil dan penyusunan naskah).</p>
      {khutbahMessage && <p role="status" className="text-emerald-800 bg-emerald-50 rounded-lg p-3 text-sm flex gap-2"><CheckCircle2 size={18} className="shrink-0" />{khutbahMessage}</p>}
      {khutbahError && <p role="alert" className="text-red-700 bg-red-50 rounded-lg p-3 text-sm flex gap-2"><AlertTriangle size={18} className="shrink-0" />{khutbahError}</p>}
      <form onSubmit={e => { e.preventDefault(); void saveKhutbahAi(); }} className="space-y-4">
        <label className="block text-sm font-semibold text-gray-700">Penyedia AI Buat Khutbah
          <select value={khutbahProvider} onChange={e => setKhutbahProvider(e.target.value as 'gemini' | 'claude')} disabled={khutbahBusy || loading} className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal bg-white">
            <option value="gemini">Gemini</option>
            <option value="claude">Claude (Anthropic)</option>
          </select>
        </label>

        {khutbahProvider === 'claude' && <>
          <label className="block text-sm font-semibold text-gray-700">API key Claude
            <input type="password" autoComplete="off" value={claudeApiKey} onChange={e => setClaudeApiKey(e.target.value)} disabled={khutbahBusy || loading} maxLength={200} placeholder={claudeConfigured ? 'Kosongkan untuk memakai kunci tersimpan' : 'Masukkan API key Claude (sk-ant-...)'} className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal" />
          </label>
          <label className="block text-sm font-semibold text-gray-700">Model Pencarian (Dalil &amp; Tema)
            <select value={claudeHelperModel} onChange={e => setClaudeHelperModel(e.target.value)} disabled={khutbahBusy || loading} className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal bg-white">
              {CLAUDE_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-semibold text-gray-700">Model Penyusunan (Naskah &amp; Pemeriksaan)
            <select value={claudeModel} onChange={e => setClaudeModel(e.target.value)} disabled={khutbahBusy || loading} className="block w-full border rounded-lg px-3 py-2 mt-2 font-normal bg-white">
              {CLAUDE_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
        </>}

        <button type="submit" disabled={khutbahBusy || loading || (khutbahProvider === 'claude' && !claudeConfigured && !claudeApiKey.trim())} className="bg-emerald-700 text-white rounded-lg px-4 py-2 font-semibold text-sm disabled:opacity-50 flex gap-2 items-center">
          {khutbahBusy && <Loader2 size={16} className="animate-spin" />}Simpan pengaturan Khutbah
        </button>
      </form>
    </section>
  </div>;
}
