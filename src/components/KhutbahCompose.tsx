import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { userAuthHeaders } from '../lib/user-auth';
import { composeKey, composeRequest, dalilLabel, filledMark, fillFromReference, khutbahSegments, referenceToFill, removeDalilSegment, wordEstimate, type KhutbahComposition, type KhutbahDraft, type KhutbahReference } from '../lib/khutbah';

const arabic = { fontFamily: 'var(--arabic-font)' };
const SEGMENT_TITLES = { intro: 'Pembuka uraian', ayah: 'Ayat Al-Qur’an & penjelasan', closing: 'Penutup uraian' } as const;

/**
 * Step "Naskah AI": composes as soon as it opens (and again when verse, dalil, reference or length changed),
 * then lists the script part by part so a dalil with its explanation can be dropped.
 */
export default function KhutbahCompose({ draft, onResult, onDraftChange, goBack }: {
  draft: KhutbahDraft;
  onResult: (sent: KhutbahDraft, result: KhutbahComposition) => void;
  onDraftChange: (draft: KhutbahDraft) => void;
  goBack: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unrelated, setUnrelated] = useState<string[]>([]);
  const request = useRef<AbortController | null>(null);
  // One automatic attempt per request: an error waits for the khatib instead of spending the rate limit.
  const attempted = useRef('');
  const [filling, setFilling] = useState(false);
  const [fillError, setFillError] = useState('');
  const [fillNote, setFillNote] = useState('');
  const fillRequest = useRef<AbortController | null>(null);
  const fillAttempted = useRef('');
  // Leaving the step cancels the requests; coming back starts them again.
  useEffect(() => () => {
    attempted.current = ''; fillAttempted.current = '';
    request.current?.abort(); request.current = null;
    fillRequest.current?.abort(); fillRequest.current = null;
  }, []);

  // Nothing chosen: verse and hadith come from the chosen NU Online khutbah, or the best match for the theme.
  const fillTarget = referenceToFill(draft)?.url ?? (!draft.reference && !draft.ayah && !draft.autoFilledFrom && draft.theme.trim().length >= 3 ? `pick:${draft.theme.trim()}` : '');
  const fill = useCallback(async () => {
    const start = draft;
    let reference: KhutbahReference | null = referenceToFill(start);
    fillAttempted.current = fillTarget;
    fillRequest.current?.abort();
    const controller = new AbortController();
    fillRequest.current = controller;
    setFilling(true); setFillError(''); setFillNote('');
    try {
      let current = start;
      if (!reference) {
        const query = new URLSearchParams({ theme: start.theme.trim(), type: start.type, language: start.language });
        const found = await (await fetch(`/api/khutbah/nu-online?${query}`, { signal: controller.signal })).json();
        const top = found.status === 'success' ? found.results?.[0] : null;
        if (!top) { setFillError('Ayat belum dipilih dan belum ada khutbah NU Online yang cocok dengan tema ini. Pilih ayat di langkah Ayat & Dalil.'); return; }
        reference = { url: top.url, title: top.title };
        current = { ...start, reference };
      }
      const data = await (await fetch(`/api/khutbah/nu-online/dalil?url=${encodeURIComponent(reference.url)}`, { signal: controller.signal })).json();
      if (fillRequest.current !== controller) return;
      if (data.status !== 'success') {
        if (current !== start) onDraftChange(current);
        setFillError(data.message || 'Ayat dan hadis dari NU Online belum dapat diambil. Coba lagi.');
        return;
      }
      const next = fillFromReference(current, reference.url, data);
      onDraftChange(next);
      const took = [!start.ayah && next.ayah ? 'ayat' : '', !start.dalil.length && next.dalil.length ? `${next.dalil.length} dalil (hadis atau perkataan ulama)` : ''].filter(Boolean);
      const noHadith = !start.dalil.length && !next.dalil.length ? ' Kutipan hadis atau perkataan ulama dalam khutbah itu tidak ditemukan di database kitab, jadi naskah bersandar pada ayat.' : '';
      if (took.length) setFillNote(`${took.join(' dan ')} diambil dari khutbah NU Online “${reference.title}”. Teks Arabnya dimuat dari database Al-Qur’an dan kitab, bukan disalin dari situs.${noHadith}`);
      else if (noHadith && next.ayah) setFillNote(noHadith.trim());
      if (!next.ayah) setFillError(`Ayat dalam khutbah NU Online “${reference.title}” tidak ditemukan di database Al-Qur’an. Pilih ayat di langkah Ayat & Dalil.`);
    } catch {
      if (fillRequest.current === controller && !controller.signal.aborted) setFillError('Ayat dan hadis dari NU Online belum dapat diambil. Periksa koneksi lalu coba lagi.');
    } finally {
      if (fillRequest.current === controller) { setFilling(false); fillRequest.current = null; }
    }
  }, [draft, fillTarget, onDraftChange]);
  useEffect(() => {
    if (fillTarget && !filling && fillAttempted.current !== fillTarget) void fill();
  }, [fillTarget, filling, fill]);

  const body = composeRequest(draft);
  const key = composeKey(draft);

  const compose = useCallback(async () => {
    const sent = draft;
    const payload = composeRequest(sent);
    if (!payload) return;
    attempted.current = composeKey(sent);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 95000);
    setLoading(true); setError(''); setUnrelated([]);
    try {
      const response = await fetch('/api/khutbah/compose', { method: 'POST', headers: { 'Content-Type': 'application/json', ...userAuthHeaders() }, body: JSON.stringify(payload), signal: controller.signal });
      const data = await response.json();
      if (request.current !== controller) return;
      // A long request may already have sent HTTP 200 before failing, so the body decides.
      if (data.status !== 'success') setError(data.message || 'Naskah belum berhasil disusun. Silakan coba lagi.');
      else {
        onResult(sent, data);
        setUnrelated((data.unrelatedDalil || []).map((n: number) => dalilLabel(sent.dalil[n - 1])));
      }
    } catch {
      if (request.current === controller && (!controller.signal.aborted || timedOut)) setError(timedOut ? 'Penyusunan terlalu lama. Silakan coba lagi.' : 'Naskah belum berhasil disusun. Periksa koneksi lalu coba lagi.');
    } finally {
      clearTimeout(timer);
      if (request.current === controller) setLoading(false);
    }
  }, [draft, onResult]);

  // Text written before this step existed (no composedKey) is kept until the khatib asks for a new one.
  const stale = Boolean(key) && (draft.composedKey ? draft.composedKey !== key : !draft.first.trim());
  useEffect(() => {
    if (stale && !loading && !filling && !fillTarget && attempted.current !== key) void compose();
  }, [stale, loading, filling, fillTarget, key, compose]);

  const recompose = () => {
    if (draft.first.trim() && !window.confirm('Naskah saat ini akan diganti dengan susunan AI yang baru. Lanjutkan?')) return;
    void compose();
  };

  const fillStatus = filling && <div role="status" className="flex items-center gap-2.5 rounded-xl border border-[var(--app-primary)]/20 bg-[var(--app-primary)]/5 px-4 py-3 text-sm font-medium">
    <Loader2 size={18} className="animate-spin shrink-0 text-[var(--app-primary)]" />
    <span>Mengambil ayat dan hadis dari khutbah NU Online, lalu mencocokkannya dengan database…</span>
  </div>;
  // The reference was already read and held no verse found in the database.
  const triedReference = Boolean(draft.reference && !draft.ayah && draft.autoFilledFrom === filledMark(draft.reference.url));
  const retryFill = () => { fillAttempted.current = ''; setFillError(''); if (fillTarget) void fill(); };

  if (!body) return (
    <div className="space-y-2">
      <h2 className="text-lg font-bold">Naskah AI</h2>
      {fillStatus}
      {!filling && fillError && <p role="alert" className="text-sm text-red-600">{fillError}</p>}
      {!filling && !fillError && <p className={triedReference ? 'text-sm text-amber-700' : 'text-sm opacity-70'}>{draft.theme.trim().length < 3 ? 'Isi tema terlebih dahulu.'
        : triedReference ? `Ayat dalam khutbah NU Online “${draft.reference!.title}” tidak dapat dipastikan di database Al-Qur’an (misalnya kutipannya terlalu pendek atau terpotong). Pilih ayat di langkah Ayat & Dalil, atau pilih referensi lain.`
        : 'Pilih ayat Al-Qur’an atau referensi khutbah NU Online di langkah Ayat & Dalil.'}</p>}
      {!filling && <div className="flex flex-wrap gap-2">
        {((fillError && fillTarget) || triedReference) && <button type="button" onClick={triedReference ? () => { fillAttempted.current = ''; onDraftChange({ ...draft, autoFilledFrom: undefined }); } : retryFill} className="rounded-xl border px-4 py-2 text-sm font-semibold">Coba ambil lagi</button>}
        <button type="button" onClick={goBack} className="rounded-xl border px-4 py-2 text-sm font-semibold">Kembali ke Ayat &amp; Dalil</button>
      </div>}
    </div>
  );

  const segments = draft.first.trim() ? khutbahSegments(draft) : [];
  const estimate = wordEstimate(draft);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold flex-1">Naskah AI</h2>
        <button type="button" onClick={recompose} disabled={loading} className="flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-semibold disabled:opacity-50">
          <RefreshCw size={16} />Susun ulang
        </button>
      </div>
      <p className="text-sm opacity-70">AI menulis terjemahan dan uraian dari ayat serta dalil terpilih{draft.reference ? ', dengan gagasan dari referensi NU Online' : ''}. Tema, ayat, dan dalil dikirim ke layanan AI; rukun dan teks Arab tidak ditulis AI. Hapus bagian dalil yang tidak ingin dibacakan.</p>

      {fillStatus}
      {fillNote && <p role="status" className="rounded-lg bg-[var(--app-primary)]/5 px-3 py-2 text-sm">{fillNote}</p>}
      {fillError && !filling && <p role="alert" className="text-sm text-amber-700">{fillError}</p>}
      {loading && <div role="status" className="flex items-center gap-2.5 rounded-xl border border-[var(--app-primary)]/20 bg-[var(--app-primary)]/5 px-4 py-3 text-sm font-medium">
        <Loader2 size={18} className="animate-spin shrink-0 text-[var(--app-primary)]" />
        <span>AI sedang menyusun dan memeriksa naskah… (bisa sampai satu setengah menit)</span>
      </div>}
      {error && !loading && <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <p>{error}</p>
        <button type="button" onClick={() => void compose()} className="rounded-lg border border-red-300 px-3 py-1.5 font-semibold">Coba lagi</button>
      </div>}
      {unrelated.length > 0 && <p role="alert" className="text-sm text-amber-700">Menurut AI, dalil berikut tidak berkaitan dengan tema dan tidak dibahas: <span dir="ltr">{unrelated.join('; ')}</span>. Sebaiknya hapus bagiannya di bawah.</p>}
      {stale && !loading && draft.first.trim() && !error && <p className="text-sm text-amber-700">Ayat, dalil, atau pengaturan sudah berubah sejak naskah ini disusun.</p>}

      {!loading && segments.length > 0 && <>
        <p role="status" className="rounded-lg bg-amber-100 text-amber-900 px-3 py-2 text-sm">Terjemahan dan uraian buatan AI wajib Anda baca dan periksa sebelum dibacakan.</p>
        <div className="space-y-3">
          {segments.map((segment, index) => <section key={`${segment.kind}-${segment.dalil ?? index}`} className="rounded-xl border border-black/10 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold opacity-80">{segment.kind === 'dalil' ? `Dalil ${segment.dalil} & penjelasan` : SEGMENT_TITLES[segment.kind]}</h3>
              {segment.kind === 'dalil' && <button type="button" onClick={() => {
                if (window.confirm(`Hapus dalil ${segment.dalil} beserta penjelasannya dari naskah?`)) onDraftChange(removeDalilSegment(draft, segment.dalil!));
              }} className="flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm font-semibold text-red-600 min-h-11">
                <Trash2 size={15} />Hapus bagian
              </button>}
            </div>
            {segment.blocks.map((block, i) => block.kind === 'arabic'
              ? <p key={i} dir="rtl" lang="ar" className="text-xl leading-loose" style={arabic}>{block.text}</p>
              : <p key={i} dir="auto" className="whitespace-pre-wrap leading-relaxed">{block.text}</p>)}
          </section>)}
        </div>
        <p className="text-sm opacity-70">{estimate.words} kata, sekitar {estimate.minutes} menit. Target {draft.minutes} menit: ±{estimate.target} kata.</p>
      </>}
    </div>
  );
}
