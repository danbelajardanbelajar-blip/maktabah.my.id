import { X, Copy, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useModalFocus } from '../lib/use-modal-focus';
import { formatLogTime } from './AskLogDetail';

export type KhutbahLogRow = {
  id: number;
  action?: string;
  theme?: string | null;
  khutbah_type?: string | null;
  language?: string | null;
  provider?: string | null;
  model?: string | null;
  status?: string;
  reason?: string | null;
  meta_json?: string | null;
  user_id?: number | null;
  ip?: string | null;
  user_agent?: string | null;
  created_at?: string;
};

type KhutbahLogMeta = {
  length?: string | null;
  minutes?: number;
  dalilCount?: number;
  attempts?: number;
  elapsedMs?: number;
  unrelatedDalil?: number[];
  keywords?: string[];
  quranCount?: number;
  hadithCount?: number;
  ulamaCount?: number;
  ayah?: { surah?: number; from?: number; to?: number; text?: string; translation?: string };
  dalil?: { bkid?: number; pageId?: number; title?: string; juz?: number | string | null; page?: number | string | null; excerpt?: string; translation?: string }[];
  first?: string;
  sections?: { title: string; blocks: { kind: 'arabic' | 'latin'; text: string }[] }[];
};

const ACTION_LABELS: Record<string, string> = {
  dalil: 'Cari Dalil',
  compose: 'Susun AI',
  export_docx: 'Unduh Word',
  save: 'Simpan Akun',
  delete: 'Hapus',
};

const parseMeta = (raw?: string | null): KhutbahLogMeta | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? (v as KhutbahLogMeta) : null;
  } catch { return null; }
};

export function KhutbahLogDetail({ row, onClose }: { row: KhutbahLogRow; onClose: () => void }) {
  const ref = useModalFocus(onClose);
  const [copied, setCopied] = useState(false);
  const meta = parseMeta(row.meta_json);

  const badge = row.status === 'success'
    ? 'bg-emerald-100 text-emerald-800'
    : row.status === 'rejected'
      ? 'bg-amber-100 text-amber-800'
      : 'bg-rose-100 text-rose-800';
  const statusLabel = row.status === 'success' ? 'Sukses' : row.status === 'rejected' ? 'Ditolak Pemeriksa' : 'Gagal';

  const copyText = async () => {
    const parts = [
      row.theme ? `Tema: ${row.theme}` : '',
      meta?.ayah?.translation ? `Terjemahan Ayat (QS ${meta.ayah.surah}:${meta.ayah.from}):\n${meta.ayah.translation}` : '',
      meta?.first ? `Isi Khutbah:\n${meta.first}` : '',
      meta?.sections ? meta.sections.map(s => `${s.title}\n${s.blocks.map(b => b.text).join('\n\n')}`).join('\n\n') : '',
    ].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(parts || row.theme || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* Clipboard may be blocked. */ }
  };

  const hasContent = Boolean(meta?.first || meta?.ayah?.text || meta?.dalil?.length || meta?.sections?.length || meta?.keywords?.length);

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-end md:items-center justify-center md:p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="khutbah-log-title" tabIndex={-1} onClick={e => e.stopPropagation()}
        className="bg-white w-full md:max-w-3xl max-h-[92vh] rounded-t-2xl md:rounded-2xl shadow-xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 p-4 border-b bg-gray-50">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="khutbah-log-title" className="font-bold text-gray-800">Detail Khutbah #{row.id}</h2>
              <span className="rounded-full bg-gray-200 text-gray-800 px-2 py-0.5 text-xs font-semibold">
                {ACTION_LABELS[row.action || ''] || row.action || '-'}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge}`}>{statusLabel}</span>
            </div>
            <div className="text-xs text-gray-500 mt-0.5">
              {formatLogTime(row.created_at)} · IP {row.ip || '-'}
              {row.provider ? ` · ${row.provider}${row.model ? ` (${row.model})` : ''}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={copyText} className="p-2 rounded-lg hover:bg-gray-200 text-gray-600" title="Salin isi khutbah" aria-label="Salin isi khutbah">
              {copied ? <CheckCircle2 size={18} className="text-emerald-600" /> : <Copy size={18} />}
            </button>
            <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-gray-200 text-gray-600" aria-label="Tutup">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-4 md:p-5 space-y-5 text-sm">
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-gray-50 border">
            <div><span className="text-gray-500">Tema / Judul:</span> <strong className="text-gray-800" dir="auto">{row.theme || '-'}</strong></div>
            <div><span className="text-gray-500">Jenis &amp; Bahasa:</span> {[row.khutbah_type, row.language].filter(Boolean).join(' · ') || '-'}</div>
            {meta && (meta.length || meta.minutes) && (
              <div><span className="text-gray-500">Target:</span> {[meta.length, meta.minutes ? `${meta.minutes} menit` : ''].filter(Boolean).join(' · ')}</div>
            )}
            {meta?.elapsedMs != null && (
              <div><span className="text-gray-500">Waktu proses:</span> {(meta.elapsedMs / 1000).toFixed(1)} detik{meta.attempts ? ` (${meta.attempts}x percobaan)` : ''}</div>
            )}
          </section>

          {row.reason && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Alasan Penolakan / Error</h3>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 whitespace-pre-wrap break-words" dir="auto">{row.reason}</div>
            </section>
          )}

          {meta?.keywords?.length ? (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Kata Kunci Arab</h3>
              <div className="p-3 rounded-xl bg-gray-50 border space-y-1">
                <p dir="rtl" lang="ar" className="text-lg">{meta.keywords.join('، ')}</p>
                <p className="text-xs text-gray-500">Hasil: {meta.quranCount ?? 0} ayat, {meta.hadithCount ?? 0} hadis, {meta.ulamaCount ?? 0} kitab ulama</p>
              </div>
            </section>
          ) : null}

          {meta?.ayah?.text && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
                Ayat Utama (QS {meta.ayah.surah}:{meta.ayah.from}{meta.ayah.to && meta.ayah.to > (meta.ayah.from || 0) ? `–${meta.ayah.to}` : ''})
              </h3>
              <div className="p-3 rounded-xl border space-y-2">
                <p dir="rtl" lang="ar" className="text-xl leading-loose">{meta.ayah.text}</p>
                {meta.ayah.translation && <p className="text-gray-700 whitespace-pre-wrap break-words">{meta.ayah.translation}</p>}
              </div>
            </section>
          )}

          {meta?.dalil?.length ? (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Dalil Terpilih ({meta.dalil.length})</h3>
              <div className="space-y-2">
                {meta.dalil.map((item, i) => {
                  const unrelated = meta.unrelatedDalil?.includes(i + 1);
                  return (
                    <div key={i} className="p-3 rounded-xl border space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <span className="font-semibold text-gray-700">{i + 1}. {item.title || `Kitab #${item.bkid}`}</span>
                        {item.juz ? <span>juz {item.juz}</span> : null}
                        {item.page ? <span>hlm. {item.page}</span> : null}
                        {unrelated && <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 font-semibold">Dinilai tidak terkait tema</span>}
                      </div>
                      {item.excerpt && <p dir="rtl" lang="ar" className="text-lg leading-loose">{item.excerpt}</p>}
                      {item.translation && <p className="text-gray-700 whitespace-pre-wrap break-words">{item.translation}</p>}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {meta?.first && (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
                {row.status === 'rejected' ? 'Draf Isi Khutbah (Ditolak Pemeriksa)' : 'Isi Khutbah Hasil AI'}
              </h3>
              <div className="p-4 rounded-xl border bg-emerald-50/30 whitespace-pre-wrap break-words leading-relaxed text-gray-800" dir="auto">
                {meta.first}
              </div>
            </section>
          )}

          {meta?.sections?.length ? (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Naskah yang Diunduh (.docx)</h3>
              <div className="p-4 rounded-xl border space-y-4">
                {meta.sections.map((section, idx) => (
                  <div key={idx} className="space-y-2">
                    <h4 className="font-bold text-gray-800 border-b pb-1">{section.title}</h4>
                    {section.blocks.map((b, bi) => (
                      <p key={bi} dir={b.kind === 'arabic' ? 'rtl' : 'auto'} lang={b.kind === 'arabic' ? 'ar' : undefined}
                        className={b.kind === 'arabic' ? 'text-xl leading-loose' : 'whitespace-pre-wrap leading-relaxed text-gray-700'}>
                        {b.text}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {!hasContent && !row.reason && (
            <p className="text-xs text-gray-400 italic">Log ini tercatat sebelum penyimpanan isi khutbah diaktifkan.</p>
          )}
        </div>
      </div>
    </div>
  );
}
