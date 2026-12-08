import { useEffect, useState } from 'react';
import { Copy, Check, RotateCcw } from 'lucide-react';
import { webAPI } from '../api';
import surahMetadata from '../data/quran-surahs.json';
import KhutbahDalilPicker from './KhutbahDalilPicker';
import KhutbahCompose from './KhutbahCompose';
import KhutbahOutput from './KhutbahOutput';
import KhutbahSaved from './KhutbahSaved';
import {
  KHUTBAH_MAX_VERSES, KHUTBAH_TYPES, NIKAH_VERSES, khutbahName, applyComposition, ayahLabel, ayahText, buildKhutbah, emptyKhutbah, khutbahText,
  loadKhutbah, missingParts, pickVerses, saveKhutbah, wordEstimate, type KhutbahDraft, type KhutbahType,
} from '../lib/khutbah';

const field = 'w-full rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--app-primary)]';
const card = 'rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 sm:p-5 shadow-sm space-y-3';

// localStorage access itself can throw when site data is blocked.
const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
};

export default function Khutbah({ readBook, loggedIn }: { readBook: (bookId: number, pageId: number) => void; loggedIn: boolean }) {
  const [draft, setDraft] = useState<KhutbahDraft>(() => loadKhutbah(storage));
  const [saved, setSaved] = useState(true);
  const [surah, setSurah] = useState(draft.ayah?.surah ?? 3);
  const [from, setFrom] = useState(String(draft.ayah?.from ?? 102));
  const [to, setTo] = useState(String(draft.ayah ? draft.ayah.from + draft.ayah.verses.length - 1 : 102));
  const [loading, setLoading] = useState(false);
  const [ayahError, setAyahError] = useState('');
  const [copyStatus, setCopyStatus] = useState<'' | 'copied' | 'failed'>('');

  useEffect(() => { setSaved(saveKhutbah(storage, draft)); setCopyStatus(''); }, [draft]);
  const update = (values: Partial<KhutbahDraft>) => setDraft(current => ({ ...current, ...values }));

  const nikah = draft.type === 'nikah';
  const needsFixed = nikah && draft.fixed.length < NIKAH_VERSES.length;
  const [fixedError, setFixedError] = useState(false);
  const [fixedAttempt, setFixedAttempt] = useState(0);
  useEffect(() => {
    if (!needsFixed) return;
    let active = true;
    setFixedError(false);
    Promise.all(NIKAH_VERSES.map(async ([surah, from, to]) => {
      const response = await webAPI.getQuranAyahs(surah);
      const verses = pickVerses(response.data || [], from, to);
      if (!verses) throw new Error('verses');
      return { surah, surahName: surahMetadata[surah - 1].latin, from, verses };
    })).then(fixed => { if (active) setDraft(current => ({ ...current, fixed })); }).catch(() => { if (active) setFixedError(true); });
    return () => { active = false; };
  }, [needsFixed, fixedAttempt]);

  const addAyah = async () => {
    setLoading(true); setAyahError('');
    try {
      const response = await webAPI.getQuranAyahs(surah);
      const verses = pickVerses(response.data || [], Number(from), Number(to));
      if (!verses) setAyahError(`Nomor ayat tidak sesuai. Pilih 1–${KHUTBAH_MAX_VERSES} ayat berurutan yang ada dalam surah ini.`);
      // A translation belongs to the verses it was written for.
      else update({ ayah: { surah, surahName: surahMetadata[surah - 1].latin, from: Number(from), verses }, translation: '' });
    } catch { setAyahError('Ayat belum dapat dimuat. Periksa koneksi lalu coba lagi.'); }
    setLoading(false);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(khutbahText(draft)); setCopyStatus('copied'); }
    catch { setCopyStatus('failed'); }
  };
  const reset = () => {
    if (!window.confirm('Hapus draf khutbah ini dan mulai dari awal?')) return;
    setDraft(emptyKhutbah()); setAyahError('');
  };

  const estimate = wordEstimate(draft);
  const missing = missingParts(draft);

  return (
    <section aria-labelledby="khutbah-heading" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
      <header>
        <h1 id="khutbah-heading" className="text-2xl md:text-3xl font-bold">Buat {khutbahName(draft)}</h1>
        <p className="mt-1 text-sm opacity-75">{nikah ? 'Pembukaan dan ayat yang lazim dibaca pada khutbah nikah sudah tersedia.' : 'Rukun khutbah (mazhab Syafi’i) sudah tersedia.'} Pilih ayat dan dalil, lalu tulis isi khutbah Anda. Periksa seluruh naskah sebelum dibacakan.</p>
      </header>

      <div className={card}>
        <label className="block text-sm font-semibold">Jenis khutbah
          <select className={`${field} mt-1 font-normal`} value={draft.type} onChange={e => update({ type: e.target.value as KhutbahType })}>
            {Object.entries(KHUTBAH_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">Tema
          <input className={`${field} mt-1 font-normal`} value={draft.theme} maxLength={150} onChange={e => update({ theme: e.target.value })} placeholder="Contoh: Menjaga amanah" />
        </label>
      </div>

      <div className={card}>
        <KhutbahDalilPicker
          theme={draft.theme}
          chosen={draft.dalil}
          currentAyah={draft.ayah}
          onChange={dalil => update({ dalil })}
          onSelectAyah={ayah => {
            const same = draft.ayah?.surah === ayah.surah && draft.ayah?.from === ayah.from && draft.ayah?.verses.length === ayah.verses.length;
            update({ ayah, ...(same ? {} : { translation: '' }) });
            setSurah(ayah.surah); setFrom(String(ayah.from)); setTo(String(ayah.from + ayah.verses.length - 1)); setAyahError('');
          }}
          readBook={readBook}
        />
      </div>

      <div className={card}>
        <h2 className="text-lg font-bold">Ayat Al-Qur’an{nikah ? ' tambahan (opsional)' : ''}</h2>
        {nikah && <p className="text-sm opacity-70">QS 3:102, 4:1, dan 33:70–71 otomatis masuk naskah. Pilih ayat tambahan bila perlu, misalnya QS Ar-Rum: 21; ayat ini wajib dipilih bila ingin menyusun dengan AI.</p>}
        {fixedError && needsFixed && <p role="alert" className="text-sm text-red-600">Ayat khutbah nikah belum dapat dimuat. <button type="button" className="font-semibold underline" onClick={() => setFixedAttempt(n => n + 1)}>Coba lagi</button></p>}
        <div className="grid grid-cols-2 sm:grid-cols-[1fr_7rem_7rem] gap-3">
          <label className="col-span-2 sm:col-span-1 text-sm font-semibold">Surah
            <select className={`${field} mt-1 font-normal`} value={surah} onChange={e => { setSurah(Number(e.target.value)); setFrom('1'); setTo('1'); setAyahError(''); }}>
              {surahMetadata.map(item => <option key={item.id} value={item.id}>{item.id}. {item.latin}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Dari ayat
            <input type="number" inputMode="numeric" min={1} className={`${field} mt-1 font-normal`} value={from} onChange={e => { setFrom(e.target.value); setTo(e.target.value); }} />
          </label>
          <label className="text-sm font-semibold">Sampai ayat
            <input type="number" inputMode="numeric" min={1} className={`${field} mt-1 font-normal`} value={to} onChange={e => setTo(e.target.value)} />
          </label>
        </div>
        <button type="button" onClick={addAyah} disabled={loading} className="rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold disabled:opacity-50">
          {loading ? 'Memuat ayat…' : draft.ayah ? 'Ganti ayat' : 'Pakai ayat ini'}
        </button>
        {ayahError && <p role="alert" className="text-sm text-red-600">{ayahError}</p>}
        {draft.ayah && <>
          <p dir="rtl" lang="ar" className="text-2xl leading-loose" style={{ fontFamily: 'var(--arabic-font)' }}>{ayahText(draft.ayah)}</p>
          <p className="text-sm opacity-70">{ayahLabel(draft.ayah)}</p>
          <label className="block text-sm font-semibold">Terjemahan (opsional, salin dari terjemahan yang Anda percayai)
            <textarea className={`${field} mt-1 font-normal`} rows={3} maxLength={30000} value={draft.translation} onChange={e => update({ translation: e.target.value })} />
          </label>
        </>}
      </div>

      <div className={card}>
        <KhutbahCompose draft={draft} loggedIn={loggedIn} onChange={update} onResult={(sent, result) => setDraft(current => applyComposition(current, sent, result))} />
      </div>

      <div className={card}>
        <label className="block text-sm font-semibold">{nikah ? 'Isi khutbah nikah' : 'Isi khutbah pertama'}
          <textarea className={`${field} mt-1 font-normal`} rows={10} maxLength={30000} value={draft.first} onChange={e => update({ first: e.target.value })} />
        </label>
        {!nikah && <label className="block text-sm font-semibold">Isi khutbah kedua (opsional)
          <textarea className={`${field} mt-1 font-normal`} rows={4} maxLength={30000} value={draft.second} onChange={e => update({ second: e.target.value })} />
        </label>}
        <p className="text-sm opacity-70">{estimate.words} kata, sekitar {estimate.minutes} menit. Target {draft.minutes} menit: ±{estimate.target} kata.</p>
        {!saved && <p role="alert" className="text-sm text-red-600">Draf tidak dapat disimpan di browser ini. Salin naskah sebelum menutup halaman.</p>}
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold flex-1">Pratinjau naskah</h2>
          <button type="button" onClick={copy} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-4 py-2.5 font-semibold">
            {copyStatus === 'copied' ? <Check size={18} /> : <Copy size={18} />}{copyStatus === 'copied' ? 'Tersalin' : 'Salin naskah'}
          </button>
          <button type="button" onClick={reset} className="flex items-center gap-2 rounded-xl border px-4 py-2.5 font-semibold"><RotateCcw size={18} />Mulai baru</button>
        </div>
        <KhutbahOutput draft={draft} />
        {copyStatus === 'failed' && <p role="alert" className="text-sm text-red-600">Browser menolak menyalin. Blok teks pratinjau lalu salin secara manual.</p>}
        {missing.length > 0 && <p className="rounded-lg bg-amber-100 text-amber-900 px-3 py-2 text-sm">Belum lengkap: {missing.join(', ')}.</p>}
        <article className="space-y-6">
          {draft.theme.trim() && <h3 className="text-center text-xl font-bold">{draft.theme.trim()}</h3>}
          {buildKhutbah(draft).map(section => <section key={section.title} className="space-y-3">
            <h3 className="font-bold border-b border-black/10 pb-1">{section.title}</h3>
            {section.blocks.map((block, index) => <div key={index}>
              {block.rukun && <span className="inline-block text-xs font-semibold rounded-full bg-[var(--app-primary)]/10 px-2 py-0.5">Rukun: {block.rukun}</span>}
              {block.kind === 'arabic'
                ? <p dir="rtl" lang="ar" className="text-2xl leading-loose" style={{ fontFamily: 'var(--arabic-font)' }}>{block.text}</p>
                : <p dir="auto" className={`whitespace-pre-wrap leading-relaxed ${block.placeholder ? 'italic opacity-50' : ''}`}>{block.text}</p>}
            </div>)}
          </section>)}
        </article>
      </div>

      <div className={card}>
        <KhutbahSaved draft={draft} loggedIn={loggedIn} onSaved={savedId => update({ savedId })}
          onLoad={loaded => {
            setDraft(loaded); setAyahError('');
            if (loaded.ayah) { setSurah(loaded.ayah.surah); setFrom(String(loaded.ayah.from)); setTo(String(loaded.ayah.from + loaded.ayah.verses.length - 1)); }
          }} />
      </div>
    </section>
  );
}
