import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Pencil, Plus, RotateCcw, Save, Shuffle, Trash2 } from 'lucide-react';
import { webAPI } from '../api';
import surahMetadata from '../data/quran-surahs.json';
import { userAuthHeaders } from '../lib/user-auth';
import KhutbahDalilPicker from './KhutbahDalilPicker';
import KhutbahCompose from './KhutbahCompose';
import KhutbahThemeInput from './KhutbahThemeInput';
import KhutbahNuReference from './KhutbahNuReference';
import KhutbahOutput from './KhutbahOutput';
import {
  FIRST_OPENINGS, SECOND_OPENINGS, KHUTBAH_LANGUAGES, KHUTBAH_LENGTHS, KHUTBAH_MINUTES, KHUTBAH_TYPES, NIKAH_VERSES, applyComposition, buildKhutbah, composeKey, dalilLabel, removeDalil, requestRecompose, scriptOutdated, undiscussedDalil, deleteLocalKhutbahRecord, emptyKhutbah,
  khutbahName, khutbahRecordTitle, khutbahText, loadKhutbah, loadLocalKhutbahRecords, missingParts, pickVerses, saveKhutbah,
  saveLocalKhutbahRecords, sanitizeKhutbahDraft, upsertLocalKhutbahRecord,
  type KhutbahComposition, type KhutbahDraft, type KhutbahLanguage, type KhutbahLength, type KhutbahType, type LocalKhutbahRecord,
} from '../lib/khutbah';

const field = 'w-full rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-[var(--app-primary)]';
const card = 'rounded-2xl border border-black/10 bg-[var(--reader-bg)] p-4 sm:p-5 shadow-sm space-y-3';
const RESUME_KEY = 'maktabah-khutbah-resume';
const STEP_KEY = 'maktabah-khutbah-step';
const STEPS = ['Tema & Jenis', 'Pembukaan', 'Ayat & Dalil', 'Panjang & Waktu', 'Naskah AI', 'Pratinjau'];

// localStorage access itself can throw when site data is blocked.
const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
};

interface AccountSaved { id: number; title: string; updated_at: string }

async function savedApi(path: string, init: RequestInit = {}) {
  const response = await fetch(`/api/khutbah/saved${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...userAuthHeaders() }, signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 401 ? 'Sesi masuk berakhir. Masuk kembali lalu coba lagi.' : data.error || 'Penyimpanan khutbah belum berhasil.');
  return data;
}

const hasContent = (draft: KhutbahDraft) => Boolean(draft.theme.trim() || draft.first.trim() || draft.ayah || draft.dalil.length);

export default function Khutbah({ readBook, loggedIn }: { readBook: (bookId: number, pageId: number) => void; loggedIn: boolean }) {
  const [initialResume] = useState(() => {
    try {
      const resume = sessionStorage.getItem(RESUME_KEY) === '1';
      const savedStep = Number(sessionStorage.getItem(STEP_KEY));
      sessionStorage.removeItem(RESUME_KEY);
      sessionStorage.removeItem(STEP_KEY);
      return { resume, step: Number.isInteger(savedStep) && savedStep >= 0 && savedStep < STEPS.length ? savedStep : 0 };
    } catch { return { resume: false, step: 0 }; }
  });
  const [view, setView] = useState<'list' | 'editor'>(initialResume.resume ? 'editor' : 'list');
  const [step, setStep] = useState<number>(initialResume.step);
  const [draft, setDraft] = useState<KhutbahDraft>(() => loadKhutbah(storage));
  const [activeLocalId, setActiveLocalId] = useState<string | undefined>(undefined);
  const [localRecords, setLocalRecords] = useState<LocalKhutbahRecord[]>(() => loadLocalKhutbahRecords(storage));
  const localRecordsRef = useRef(localRecords);
  localRecordsRef.current = localRecords;
  const [accountRecords, setAccountRecords] = useState<AccountSaved[]>([]);
  const [busy, setBusy] = useState(false);
  const [recordError, setRecordError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saved, setSaved] = useState(true);
  const [copyStatus, setCopyStatus] = useState<'' | 'copied' | 'failed'>('');

  const refreshAccount = useCallback(async () => {
    setBusy(true); setRecordError('');
    try { setAccountRecords((await savedApi('')).data || []); }
    catch (e) { setRecordError(e instanceof Error && e.name === 'Error' ? e.message : 'Periksa koneksi lalu coba lagi.'); }
    setBusy(false);
  }, []);

  useEffect(() => {
    if (loggedIn) void refreshAccount();
    else {
      setAccountRecords([]);
      setLocalRecords(loadLocalKhutbahRecords(storage));
    }
  }, [loggedIn, refreshAccount]);

  useEffect(() => {
    setSaved(saveKhutbah(storage, draft));
    setCopyStatus('');
  }, [draft]);

  // Auto-save to local records when editing while not logged in and the draft has content.
  useEffect(() => {
    if (view !== 'editor' || loggedIn || !hasContent(draft)) return;
    const { id, records } = upsertLocalKhutbahRecord(localRecordsRef.current, activeLocalId, draft);
    if (id !== activeLocalId) setActiveLocalId(id);
    saveLocalKhutbahRecords(storage, records);
    setLocalRecords(records);
  }, [view, loggedIn, draft, activeLocalId]);

  const update = (values: Partial<KhutbahDraft>) => {
    setSaveMessage('');
    setDraft(current => ({ ...current, ...values }));
  };
  const [themeTouched, setThemeTouched] = useState(false);
  const themeInvalid = draft.theme.trim().length < 3;
  const goStep = (next: number) => {
    if (step === 0 && next > 0 && themeInvalid) {
      setThemeTouched(true);
      document.getElementById('khutbah-theme')?.focus();
      return;
    }
    // The preview never shows a script written before the verse or dalil changed: Naskah AI composes it again.
    if (next === STEPS.length - 1 && scriptOutdated(draft)) next = STEPS.length - 2;
    setStep(Math.max(0, Math.min(STEPS.length - 1, next)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const nikah = draft.type === 'nikah';
  const needsFixed = nikah && draft.fixed.length < NIKAH_VERSES.length;
  const [fixedError, setFixedError] = useState(false);
  const [fixedAttempt, setFixedAttempt] = useState(0);
  useEffect(() => {
    if (view !== 'editor' || !needsFixed) return;
    let active = true;
    setFixedError(false);
    Promise.all(NIKAH_VERSES.map(async ([surah, from, to]) => {
      const response = await webAPI.getQuranAyahs(surah);
      const verses = pickVerses(response.data || [], from, to);
      if (!verses) throw new Error('verses');
      return { surah, surahName: surahMetadata[surah - 1].latin, from, verses };
    })).then(fixed => { if (active) setDraft(current => ({ ...current, fixed })); }).catch(() => { if (active) setFixedError(true); });
    return () => { active = false; };
  }, [view, needsFixed, fixedAttempt]);

  const startNew = () => {
    setDraft(emptyKhutbah());
    setActiveLocalId(undefined);
    setRecordError('');
    setSaveMessage('');
    setStep(0);
    setView('editor');
  };

  const editAccountRecord = async (item: AccountSaved) => {
    setBusy(true); setRecordError('');
    try {
      const { draft: json } = await savedApi(`/${item.id}`);
      const parsed = sanitizeKhutbahDraft(JSON.parse(json));
      setDraft({ ...parsed, savedId: item.id });
      setActiveLocalId(undefined);
      setSaveMessage('');
      setStep(0);
      setView('editor');
    } catch (e) { setRecordError(e instanceof Error && e.name === 'Error' ? e.message : 'Gagal memuat khutbah.'); }
    setBusy(false);
  };

  const deleteAccountRecord = async (item: AccountSaved) => {
    if (!window.confirm(`Hapus "${item.title}" dari akun? Tindakan ini tidak dapat dibatalkan.`)) return;
    setBusy(true); setRecordError('');
    try {
      await savedApi(`/${item.id}`, { method: 'DELETE' });
      if (draft.savedId === item.id) update({ savedId: undefined });
      await refreshAccount();
    } catch (e) { setRecordError(e instanceof Error && e.name === 'Error' ? e.message : 'Gagal menghapus khutbah.'); }
    setBusy(false);
  };

  const editLocalRecord = (item: LocalKhutbahRecord) => {
    setDraft(item.draft);
    setActiveLocalId(item.id);
    setRecordError('');
    setSaveMessage('');
    setStep(0);
    setView('editor');
  };

  const deleteLocalRecord = (item: LocalKhutbahRecord) => {
    if (!window.confirm(`Hapus "${item.title}" dari perangkat ini? Tindakan ini tidak dapat dibatalkan.`)) return;
    const next = deleteLocalKhutbahRecord(localRecords, item.id);
    setLocalRecords(next);
    saveLocalKhutbahRecords(storage, next);
    if (activeLocalId === item.id) setActiveLocalId(undefined);
  };

  const saveRecord = async () => {
    setRecordError(''); setSaveMessage('');
    if (loggedIn) {
      setBusy(true);
      try {
        const { id } = await savedApi('', { method: 'POST', body: JSON.stringify({ id: draft.savedId, title: khutbahRecordTitle(draft), draft }) });
        setDraft(current => ({ ...current, savedId: id }));
        await refreshAccount();
        setSaveMessage('Tersimpan di akun Anda.');
      } catch (e) { setRecordError(e instanceof Error && e.name === 'Error' ? e.message : 'Gagal menyimpan khutbah.'); }
      setBusy(false);
    } else {
      const { id, records } = upsertLocalKhutbahRecord(localRecords, activeLocalId, draft);
      setActiveLocalId(id);
      setLocalRecords(records);
      if (saveLocalKhutbahRecords(storage, records)) setSaveMessage('Tersimpan di perangkat ini.');
      else setRecordError('Browser menolak penyimpanan lokal.');
    }
  };

  const backToList = () => {
    setView('list');
    setSaveMessage('');
    setRecordError('');
    if (loggedIn) void refreshAccount();
  };

  const openSource = (bookId: number, pageId: number) => {
    try {
      sessionStorage.setItem(RESUME_KEY, '1');
      sessionStorage.setItem(STEP_KEY, String(step));
    } catch {}
    readBook(bookId, pageId);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(khutbahText(draft)); setCopyStatus('copied'); }
    catch { setCopyStatus('failed'); }
  };
  // The script answers the request it was composed from; if the khatib changed verse or dalil meanwhile, the keys differ and it composes again.
  const applyResult = (sent: KhutbahDraft, result: KhutbahComposition) => {
    setSaveMessage('');
    setDraft(current => ({ ...applyComposition(current, sent, result), composedKey: composeKey(sent) }));
  };
  const reset = () => {
    if (!window.confirm('Kosongkan isi draf khutbah ini dan mulai dari awal?')) return;
    setDraft(current => ({ ...emptyKhutbah(), ...(current.savedId ? { savedId: current.savedId } : {}) }));
    goStep(0);
  };

  if (view === 'list') {
    const emptyList = loggedIn ? accountRecords.length === 0 : localRecords.length === 0;
    return (
      <section aria-labelledby="khutbah-heading" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 id="khutbah-heading" className="text-2xl md:text-3xl font-bold">Buat Khutbah</h1>
            <p className="mt-1 text-sm opacity-75">
              {loggedIn
                ? 'Naskah khutbah Anda tersimpan di akun Google.'
                : 'Naskah khutbah tersimpan di perangkat ini (lokal).'}
            </p>
          </div>
          <button type="button" onClick={startNew} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold">
            <Plus size={18} />Tambah khutbah
          </button>
        </header>

        <div className={card}>
          <h2 className="text-lg font-bold">Daftar khutbah tersimpan</h2>
          {recordError && <p role="alert" className="text-sm text-red-600">{recordError}</p>}
          {busy && emptyList && <p className="text-sm opacity-70">Memuat daftar khutbah…</p>}
          {!busy && emptyList && <p className="text-sm opacity-70">Belum ada khutbah tersimpan. Klik <strong>Tambah khutbah</strong> untuk mulai membuat.</p>}

          {loggedIn && accountRecords.length > 0 && <ul className="divide-y divide-black/5">
            {accountRecords.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="truncate font-semibold">{item.title}</p>
                <p className="text-xs opacity-60">{new Date(`${item.updated_at.replace(' ', 'T')}Z`).toLocaleString('id-ID')}</p>
              </div>
              <button type="button" onClick={() => void editAccountRecord(item)} disabled={busy} className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold min-h-11">
                <Pencil size={15} />Edit
              </button>
              <button type="button" onClick={() => void deleteAccountRecord(item)} disabled={busy} aria-label={`Hapus ${item.title}`} className="flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 min-h-11">
                <Trash2 size={15} />Hapus
              </button>
            </li>)}
          </ul>}

          {!loggedIn && localRecords.length > 0 && <ul className="divide-y divide-black/5">
            {localRecords.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="truncate font-semibold">{item.title}</p>
                <p className="text-xs opacity-60">{new Date(item.updatedAt).toLocaleString('id-ID')}</p>
              </div>
              <button type="button" onClick={() => editLocalRecord(item)} className="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold min-h-11">
                <Pencil size={15} />Edit
              </button>
              <button type="button" onClick={() => deleteLocalRecord(item)} aria-label={`Hapus ${item.title}`} className="flex items-center gap-1.5 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 min-h-11">
                <Trash2 size={15} />Hapus
              </button>
            </li>)}
          </ul>}
        </div>
      </section>
    );
  }

  const missing = missingParts(draft);
  const undiscussed = undiscussedDalil(draft);

  return (
    <section aria-labelledby="khutbah-heading" className="max-w-4xl mx-auto space-y-4 text-[var(--app-text)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={backToList} className="flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold">
          <ArrowLeft size={16} />Daftar khutbah
        </button>
        <button type="button" onClick={() => void saveRecord()} disabled={busy} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-4 py-2 text-sm font-semibold disabled:opacity-50">
          <Save size={16} />{busy ? 'Menyimpan…' : loggedIn ? (draft.savedId ? 'Simpan perubahan' : 'Simpan ke akun') : 'Simpan di perangkat'}
        </button>
      </div>
      {saveMessage && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800"><Check size={16} />{saveMessage}</p>}
      {recordError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700">{recordError}</p>}

      <header>
        <h1 id="khutbah-heading" className="text-2xl md:text-3xl font-bold">Buat {khutbahName(draft)}</h1>
        <p className="mt-1 text-xs opacity-70">Langkah {step + 1} dari {STEPS.length}: {STEPS[step]}</p>
      </header>

      <nav aria-label="Langkah pembuatan khutbah" className="flex flex-wrap gap-1.5">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => goStep(idx)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${idx === step ? 'bg-[var(--app-primary)] text-white' : 'border border-black/15 hover:bg-black/5'}`}
          >
            {idx + 1}. {label}
          </button>
        ))}
      </nav>

      {step === 0 && (
        <div className={card}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm font-semibold">Jenis khutbah
              <select className={`${field} mt-1 font-normal`} value={draft.type} onChange={e => update({ type: e.target.value as KhutbahType })}>
                {Object.entries(KHUTBAH_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold">Bahasa khutbah
              <select className={`${field} mt-1 font-normal`} value={draft.language} onChange={e => update({ language: e.target.value as KhutbahLanguage })}>
                {Object.entries(KHUTBAH_LANGUAGES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm font-semibold">Tema <span className="text-red-600" aria-hidden="true">*</span>
            <div className="mt-1"><KhutbahThemeInput className={`${field} font-normal`} value={draft.theme} onChange={theme => update({ theme })} onBlur={() => setThemeTouched(true)}
              type={draft.type} language={draft.language} invalid={themeTouched && themeInvalid} /></div>
            {themeTouched && themeInvalid && <span role="alert" className="mt-1 block text-xs font-semibold text-red-600">Tema wajib diisi (minimal 3 karakter).</span>}
          </label>
        </div>
      )}

      {step === 1 && (
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Pembukaan khutbah (Arab)</h2>
              <p className="text-xs opacity-70">Pilihan {draft.openingIndex + 1} dari {FIRST_OPENINGS.length} — tahmid, syahadat, shalawat, dan wasiat takwa untuk Khutbah Pertama{nikah ? '' : ' & Kedua'}.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Pilih pembukaan" className="rounded-xl border border-black/15 bg-white text-gray-900 px-3 py-2 text-sm" value={draft.openingIndex} onChange={e => update({ openingIndex: Number(e.target.value) })}>
                {FIRST_OPENINGS.map((_, idx) => <option key={idx} value={idx}>Pembukaan {idx + 1}</option>)}
              </select>
              <button type="button" onClick={() => update({ openingIndex: (draft.openingIndex + 1) % FIRST_OPENINGS.length })} className="flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold hover:bg-black/5">
                <Shuffle size={16} />Acak
              </button>
            </div>
          </div>
          <div className="space-y-3 rounded-xl bg-[var(--app-primary)]/5 p-3">
            <div className="space-y-1">
              {!nikah && <p className="text-xs font-semibold opacity-70">Khutbah Pertama</p>}
              {(FIRST_OPENINGS[draft.openingIndex] ?? FIRST_OPENINGS[0]).map((block, i) => (
                <p key={i} dir="rtl" lang="ar" className="text-xl leading-loose" style={{ fontFamily: 'var(--arabic-font)' }}>{block.text}</p>
              ))}
            </div>
            {!nikah && <div className="space-y-1 border-t border-black/10 pt-2">
              <p className="text-xs font-semibold opacity-70">Khutbah Kedua</p>
              {(SECOND_OPENINGS[draft.openingIndex] ?? SECOND_OPENINGS[0]).map((block, i) => (
                <p key={i} dir="rtl" lang="ar" className="text-xl leading-loose" style={{ fontFamily: 'var(--arabic-font)' }}>{block.text}</p>
              ))}
            </div>}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className={card}>
          {nikah && <p className="text-sm opacity-70">QS 3:102, 4:1, dan 33:70–71 otomatis masuk naskah khutbah nikah. Gunakan pencarian di bawah untuk mencari ayat tambahan serta dalil dari kitab.</p>}
          {fixedError && needsFixed && <p role="alert" className="text-sm text-red-600">Ayat khutbah nikah belum dapat dimuat. <button type="button" className="font-semibold underline" onClick={() => setFixedAttempt(n => n + 1)}>Coba lagi</button></p>}
          <KhutbahDalilPicker
            theme={draft.theme}
            chosen={draft.dalil}
            currentAyah={draft.ayah}
            translation={draft.translation}
            onChange={dalil => update({ dalil })}
            onSelectAyah={ayah => {
              if (!ayah) { update({ ayah: null, translation: '' }); return; }
              const same = draft.ayah?.surah === ayah.surah && draft.ayah?.from === ayah.from && draft.ayah?.verses.length === ayah.verses.length;
              update({ ayah, ...(same ? {} : { translation: '' }) });
            }}
            onTranslationChange={translation => update({ translation })}
            readBook={openSource}
          />
        </div>
      )}
      {step === 2 && (
        <div className={card}>
          <KhutbahNuReference theme={draft.theme} type={draft.type} language={draft.language} chosen={draft.reference} onChange={reference => update({ reference })} readBook={openSource} />
        </div>
      )}

      {step === 3 && (
        <div className={card}>
          <h2 className="text-lg font-bold">Panjang &amp; waktu khutbah</h2>
          <p className="text-sm opacity-70">Setelah menekan <strong>Susun dengan AI</strong>, AI langsung menyusun naskah dari ayat dan dalil terpilih.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-sm font-semibold">Panjang teks
              <select className={`${field} mt-1 font-normal`} value={draft.length} onChange={e => update({ length: e.target.value as KhutbahLength })}>
                {Object.entries(KHUTBAH_LENGTHS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold">Perkiraan lama baca
              <select className={`${field} mt-1 font-normal`} value={draft.minutes} onChange={e => update({ minutes: Number(e.target.value) })}>
                {KHUTBAH_MINUTES.map(minutes => <option key={minutes} value={minutes}>{minutes} menit</option>)}
              </select>
            </label>
          </div>
          {(!draft.ayah || !draft.dalil.length) && <p className="text-sm opacity-70">{draft.reference
            ? `${!draft.ayah ? 'Ayat' : 'Hadis'}${!draft.ayah && !draft.dalil.length ? ' dan hadis' : ''} yang belum dipilih akan diambil dari khutbah NU Online “${draft.reference.title}” (teks Arab dimuat dari database).`
            : !draft.ayah ? 'Ayat belum dipilih: ayat dan hadis akan diambil dari khutbah NU Online yang paling cocok dengan tema (teks Arab dimuat dari database).'
            : 'Belum ada dalil terpilih; naskah hanya akan bersandar pada ayat.'}</p>}
          {!saved && <p role="alert" className="text-sm text-red-600">Draf tidak dapat disimpan di browser ini. Salin naskah sebelum menutup halaman.</p>}
        </div>
      )}

      {step === 4 && (
        <div className={card}>
          <KhutbahCompose draft={draft} onResult={applyResult} onDraftChange={next => { setSaveMessage(''); setDraft(next); }} goBack={() => goStep(2)} />
        </div>
      )}

      {step === 5 && (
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
          {undiscussed.length > 0 && <div role="alert" className="space-y-2 rounded-lg bg-amber-100 text-amber-900 px-3 py-2 text-sm">
            <p>Dalil berikut belum dijelaskan dalam uraian, sehingga hanya tercantum di akhir khutbah pertama: <span dir="ltr">{undiscussed.map(n => dalilLabel(draft.dalil[n - 1])).join('; ')}</span>. Ini terjadi bila dalil dipilih setelah naskah disusun, atau AI menilainya tidak berkaitan dengan tema.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { setDraft(current => requestRecompose(current)); goStep(STEPS.length - 2); }} className="rounded-lg bg-[var(--app-primary)] text-white px-3 py-1.5 font-semibold">Susun ulang dengan AI</button>
              <button type="button" onClick={() => { if (window.confirm('Hapus dalil yang belum dijelaskan dari naskah?')) setDraft(current => removeDalil(current, undiscussedDalil(current))); }} className="rounded-lg border border-amber-700/40 px-3 py-1.5 font-semibold">Hapus dalil ini</button>
            </div>
          </div>}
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
      )}

      {step === 5 && saveMessage && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800"><Check size={16} />{saveMessage}</p>}
      {step === 5 && recordError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700">{recordError}</p>}

      <div className="flex items-center justify-between gap-3 pt-2">
        <button type="button" onClick={() => goStep(step - 1)} disabled={step === 0} className="flex items-center gap-2 rounded-xl border px-5 py-2.5 font-semibold disabled:opacity-40">
          <ArrowLeft size={18} />Sebelumnya
        </button>
        {step < STEPS.length - 1 ? (
          <button type="button" onClick={() => goStep(step + 1)} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold">
            {step === 3 ? 'Susun dengan AI' : 'Berikutnya'}<ArrowRight size={18} />
          </button>
        ) : (
          <button type="button" onClick={() => void saveRecord()} disabled={busy} className="flex items-center gap-2 rounded-xl bg-[var(--app-primary)] text-white px-5 py-2.5 font-semibold disabled:opacity-50">
            <Save size={18} />{busy ? 'Menyimpan…' : loggedIn ? (draft.savedId ? 'Simpan perubahan' : 'Simpan ke akun') : 'Simpan di perangkat'}
          </button>
        )}
      </div>
    </section>
  );
}
