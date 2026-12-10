import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Loader2, Search, Trash2 } from 'lucide-react';
import { KHUTBAH_MAX_DALIL, ayahLabel, ayahText, dalilKey, dalilLabel, toggleDalil, type KhutbahAyah, type KhutbahDalil } from '../lib/khutbah';

interface Source { bkid: number; pageId: number; title: string; juz: number | null; page: number | null; units: string[]; hits: number[] }
interface Result { theme: string; keywords: string[]; quran?: KhutbahAyah[]; hadith: Source[]; ulama: Source[]; notes: string[] }

// Opening a source replaces this page with the reader; keep the last result for the way back.
let lastResult: Result | null = null;
const arabic = { fontFamily: 'var(--arabic-font)' };

export default function KhutbahDalilPicker({ theme, chosen, currentAyah, translation, onChange, onSelectAyah, onTranslationChange, readBook }: {
  theme: string;
  chosen: KhutbahDalil[];
  currentAyah: KhutbahAyah | null;
  translation: string;
  onChange: (dalil: KhutbahDalil[]) => void;
  onSelectAyah: (ayah: KhutbahAyah | null) => void;
  onTranslationChange: (translation: string) => void;
  readBook: (bookId: number, pageId: number) => void;
}) {
  const trimmedTheme = theme.trim();
  const cachedForTheme = lastResult?.theme === trimmedTheme ? lastResult : null;
  const [result, setResult] = useState<Result | null>(cachedForTheme);
  const [loading, setLoading] = useState(() => trimmedTheme.length >= 3 && !cachedForTheme);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);

  const search = useCallback(async () => {
    if (trimmedTheme.length < 3) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 90000);
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/khutbah/dalil', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: trimmedTheme }), signal: controller.signal });
      const data = await response.json();
      if (request.current !== controller) return;
      // A long search may already have sent HTTP 200 before failing, so the body decides.
      if (data.status !== 'success') setError(data.message || 'Pencarian dalil belum berhasil. Silakan coba lagi.');
      else {
        setResult(lastResult = { ...data, theme: trimmedTheme });
        // The Kutub Hadis page owns the index; one request there starts rebuilding a missing or outdated one.
        if (data.hadithPending) void fetch(`/api/hadith-books/search?q=${encodeURIComponent(data.keywords[0])}`).catch(() => {});
      }
    } catch {
      if (request.current === controller && (!controller.signal.aborted || timedOut)) {
        setError('Pencarian dalil belum berhasil. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      clearTimeout(timer);
      if (request.current === controller) setLoading(false);
    }
  }, [trimmedTheme]);

  useEffect(() => {
    if (trimmedTheme.length >= 3 && lastResult?.theme !== trimmedTheme) {
      void search();
    }
    return () => { request.current?.abort(); };
  }, [trimmedTheme, search]);

  const selected = new Set(chosen.map(dalilKey));
  const full = chosen.length >= KHUTBAH_MAX_DALIL;
  const open = (bkid: number, pageId: number) => (
    <button type="button" onClick={() => readBook(bkid, pageId)} className="flex items-center gap-1.5 text-sm font-semibold text-[var(--app-primary)] min-h-11">
      <BookOpen size={16} />Buka sumber
    </button>
  );
  const group = (title: string, sources: Source[]) => (
    <div className="space-y-2">
      <h3 className="font-bold">{title}</h3>
      {!sources.length && <p className="text-sm opacity-70">Belum ditemukan teks yang layak dari kelompok ini.</p>}
      {sources.map(source => <details key={`${source.bkid}:${source.pageId}`} className="rounded-xl border border-black/10 p-3">
        <summary className="cursor-pointer">
          <span dir="ltr" className="font-semibold">{dalilLabel({ ...source, text: '' })}</span>
          <span dir="rtl" lang="ar" className="block truncate text-lg opacity-70" style={arabic}>{source.units[source.hits[0] ?? 0]}</span>
        </summary>
        <p className="mt-2 text-sm opacity-70">Centang kalimat yang ingin dibacakan. Kalimat yang memuat kata kunci diberi latar kuning.</p>
        {source.units.map((unit, index) => {
          const item = { bkid: source.bkid, pageId: source.pageId, title: source.title, juz: source.juz, page: source.page, text: unit };
          const checked = selected.has(dalilKey(item));
          return <label key={index} dir="rtl" className="flex items-start gap-3 border-t border-black/5 py-2">
            <input type="checkbox" className="mt-3 size-5 shrink-0" checked={checked} disabled={full && !checked} onChange={() => onChange(toggleDalil(chosen, item))} />
            <span lang="ar" className={`text-xl leading-loose ${source.hits.includes(index) ? 'bg-amber-100 text-gray-900' : ''}`} style={arabic}>{unit}</span>
          </label>;
        })}
        {open(source.bkid, source.pageId)}
      </details>)}
    </div>
  );

  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">Cari ayat Al-Qur’an &amp; dalil</h2>
      <p className="text-sm opacity-70">Pencarian otomatis ayat Al-Qur’an, hadis, dan kitab ulama sesuai tema di atas. Tema berbahasa Indonesia dikirim ke layanan AI untuk kata kunci dan penyaringan tema; teks diambil apa adanya dari database dan kitab.</p>
      <button type="button" onClick={search} disabled={loading || trimmedTheme.length < 3} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold disabled:opacity-50">
        {loading ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />}
        {loading ? 'Mencari ayat & dalil… (bisa sampai satu menit)' : result ? 'Cari ulang ayat & dalil' : 'Cari ayat & dalil'}
      </button>
      {loading && (
        <div role="status" className="flex items-center gap-2.5 rounded-xl border border-[var(--app-primary)]/20 bg-[var(--app-primary)]/5 px-4 py-3 text-sm font-medium">
          <Loader2 size={18} className="animate-spin shrink-0 text-[var(--app-primary)]" />
          <span>Sedang mencari ayat Al-Qur’an, hadis, dan dalil kitab sesuai tema…</span>
        </div>
      )}
      {trimmedTheme.length < 3 && <p className="text-sm opacity-70">Isi tema terlebih dahulu.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {currentAyah && <div className="space-y-2">
        <h3 className="font-bold">Ayat Al-Qur’an terpilih</h3>
        <div className="rounded-xl bg-[var(--app-primary)]/5 p-3 space-y-2">
          <p dir="rtl" lang="ar" className="text-2xl leading-loose" style={arabic}>{ayahText(currentAyah)}</p>
          <p className="text-sm opacity-70">{ayahLabel(currentAyah)}</p>
          <label className="block text-sm font-semibold">Terjemahan (opsional)
            <textarea className="mt-1 w-full rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2 text-base font-normal" rows={3} maxLength={30000} value={translation}
              onChange={e => onTranslationChange(e.target.value)} />
          </label>
          <button type="button" onClick={() => onSelectAyah(null)} className="flex items-center gap-1.5 text-sm font-semibold text-red-600 min-h-11"><Trash2 size={16} />Hapus</button>
        </div>
      </div>}

      {chosen.length > 0 && <div className="space-y-2">
        <h3 className="font-bold">Dalil terpilih ({chosen.length}/{KHUTBAH_MAX_DALIL})</h3>
        {chosen.map(item => <div key={dalilKey(item)} className="rounded-xl bg-[var(--app-primary)]/5 p-3">
          <p dir="rtl" lang="ar" className="text-xl leading-loose" style={arabic}>{item.text}</p>
          <p dir="ltr" className="text-sm opacity-70">{dalilLabel(item)}</p>
          {item.translation !== undefined && <label className="block text-sm font-semibold">Terjemahan
            <textarea className="mt-1 w-full rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2 text-base font-normal" rows={3} maxLength={30000} value={item.translation}
              onChange={e => onChange(chosen.map(other => dalilKey(other) === dalilKey(item) ? { ...other, translation: e.target.value } : other))} />
          </label>}
          <div className="flex gap-4">
            {open(item.bkid, item.pageId)}
            <button type="button" onClick={() => onChange(toggleDalil(chosen, item))} className="flex items-center gap-1.5 text-sm font-semibold text-red-600 min-h-11"><Trash2 size={16} />Hapus</button>
          </div>
        </div>)}
      </div>}

      {result && <div className="space-y-3">
        <p className="text-sm opacity-70">Hasil untuk “{result.theme}” · kata kunci: <span dir="rtl" lang="ar">{result.keywords.join('، ')}</span></p>
        <p className="rounded-lg bg-amber-100 text-amber-900 px-3 py-2 text-sm">Hasil ini dicocokkan berdasarkan kata, belum tentu tepat maknanya. Derajat hadis tidak diperiksa dan potongan kalimat bisa memuat sanad saja. Buka sumbernya sebelum dipakai.</p>
        {result.notes.map(note => <p key={note} className="text-sm text-amber-700">{note}</p>)}
        <div className="space-y-2">
          <h3 className="font-bold">Dari Al-Qur’an</h3>
          {!result.quran?.length && <p className="text-sm opacity-70">Belum ditemukan ayat yang sesuai tema ini. Coba ubah atau perjelas tema di atas.</p>}
          {result.quran?.map(item => {
            const active = currentAyah?.surah === item.surah && currentAyah?.from === item.from;
            return <div key={`${item.surah}:${item.from}`} className="rounded-xl border border-black/10 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-sm">{ayahLabel(item)}</span>
                <button type="button" onClick={() => onSelectAyah(item)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${active ? 'bg-[var(--app-primary)]/15 text-[var(--app-primary)]' : 'bg-[var(--app-primary)] text-white'}`}>
                  {active && <Check size={15} />}{active ? 'Sedang dipakai' : 'Pakai ayat ini'}
                </button>
              </div>
              <p dir="rtl" lang="ar" className="text-xl leading-loose" style={arabic}>{ayahText(item)}</p>
            </div>;
          })}
        </div>
        {group('Dari Kutub Hadis', result.hadith)}
        {group('Dari kitab lain', result.ulama)}
      </div>}
    </div>
  );
}
