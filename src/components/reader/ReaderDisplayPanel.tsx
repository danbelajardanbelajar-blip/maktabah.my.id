import { useEffect, useRef, useState } from 'react';
import { Check, CloudDownload, Loader2, Trash2, Type, X } from 'lucide-react';
import { THEMES, ARABIC_FONTS, LATIN_FONTS } from '../Settings';
import { LINE_HEIGHTS, TEXT_WIDTHS, readerDisplay, type TextWidth } from '../../lib/reader-display';
import { normalizeReaderFontSize, READER_FONT_SIZE } from '../../lib/app-settings';
import { forgetBook, offlineBook, offlineSupported, saveBookOffline, type OfflineBook } from '../../lib/offline-books';

const chip = (active: boolean) => `min-h-10 rounded-lg border px-3 py-1.5 text-sm font-semibold ${active ? 'border-[var(--app-primary)] bg-[var(--app-primary)] text-white' : 'border-[var(--reader-line)] hover:bg-[var(--reader-surface-alt)]'}`;

/** The reader's "Aa" panel: theme, fonts, size, line spacing, width, page or scroll mode, and the offline copy. */
export function ReaderDisplayPanel({ settings, onChange, book }: { settings: Record<string, unknown>; onChange: (patch: Record<string, unknown>) => void; book: any }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const display = readerDisplay(settings);
  const fontSize = normalizeReaderFontSize(settings.fontSize);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key, true); };
  }, [open]);

  return (
    <div ref={root} className="relative" onClick={e => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-haspopup="dialog" title="Tampilan pembaca: tema, huruf, jarak baris, lebar, mode baca, offline"
        className="inline-flex items-center gap-1 rounded-full p-1 md:p-2 text-[var(--reader-muted)] hover:bg-[var(--reader-surface-alt)] font-bold"><Type size={20} /><span className="text-xs">Aa</span></button>
      {open && <div role="dialog" aria-label="Tampilan pembaca" className="absolute left-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-1rem))] max-h-[75dvh] overflow-y-auto rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-4 text-[var(--app-text)] shadow-2xl font-sans space-y-4">
        <div className="flex items-center justify-between"><h3 className="font-bold">Tampilan pembaca</h3><button type="button" onClick={() => setOpen(false)} aria-label="Tutup" className="rounded-lg p-1.5 hover:bg-[var(--reader-surface-alt)]"><X size={18} /></button></div>

        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Tema</legend>
          <div className="grid grid-cols-4 gap-2">{THEMES.map(theme => <button key={theme.id} type="button" onClick={() => onChange({ theme: theme.id })} aria-pressed={settings.theme === theme.id} title={theme.name}
            className={`flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 text-[11px] font-semibold ${settings.theme === theme.id ? 'border-[var(--app-primary)]' : 'border-transparent'}`}>
            <span className="grid h-9 w-full place-items-center rounded-lg border text-base" style={{ background: theme.readerPaper, color: theme.text, borderColor: theme.line }}>{settings.theme === theme.id ? <Check size={16} /> : 'ب'}</span>{theme.name.split(' ')[0]}</button>)}</div>
        </fieldset>

        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Ukuran huruf · {fontSize}px</legend>
          <input type="range" min={READER_FONT_SIZE.min} max={READER_FONT_SIZE.max} step={READER_FONT_SIZE.settingsStep} value={fontSize} onChange={e => onChange({ fontSize: Number(e.target.value) })} className="w-full accent-[var(--app-primary)]" aria-label="Ukuran huruf" />
        </fieldset>

        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Huruf Arab</legend>
          <div className="flex flex-wrap gap-2">{ARABIC_FONTS.map(font => <button key={font.id} type="button" onClick={() => onChange({ arabicFont: font.id })} aria-pressed={settings.arabicFont === font.id} className={chip(settings.arabicFont === font.id)} style={{ fontFamily: font.id }}>العربية <span className="font-sans text-[11px] opacity-80">{font.name.split(' ')[0]}</span></button>)}</div>
        </fieldset>
        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Huruf Latin</legend>
          <div className="flex flex-wrap gap-2">{LATIN_FONTS.map(font => <button key={font.id} type="button" onClick={() => onChange({ latinFont: font.id })} aria-pressed={settings.latinFont === font.id} className={chip(settings.latinFont === font.id)} style={{ fontFamily: font.id }}>{font.name.split(' ')[0]}</button>)}</div>
        </fieldset>

        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Jarak baris</legend>
          <div className="flex flex-wrap gap-2">{LINE_HEIGHTS.map(value => <button key={value} type="button" onClick={() => onChange({ readerLineHeight: value })} aria-pressed={display.lineHeight === value} className={chip(display.lineHeight === value)}>{value.toLocaleString('id-ID')}</button>)}</div>
        </fieldset>
        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Lebar teks</legend>
          <div className="flex flex-wrap gap-2">{(Object.keys(TEXT_WIDTHS) as TextWidth[]).map(key => <button key={key} type="button" onClick={() => onChange({ readerWidth: key })} aria-pressed={display.width === key} className={chip(display.width === key)}>{TEXT_WIDTHS[key].label}</button>)}</div>
        </fieldset>
        <fieldset className="space-y-2"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Mode baca</legend>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onChange({ readerMode: 'page' })} aria-pressed={display.mode === 'page'} className={chip(display.mode === 'page')}>Per halaman</button>
            <button type="button" onClick={() => onChange({ readerMode: 'scroll' })} aria-pressed={display.mode === 'scroll'} className={chip(display.mode === 'scroll')}>Gulir bersambung</button>
          </div>
          <p className="text-xs text-[var(--reader-muted)]">{display.mode === 'page' ? 'Pindah halaman dengan tombol, geser, atau panah ← → (PageUp/PageDown, Home/End).' : 'Halaman berikutnya dimuat otomatis saat Anda menggulir.'}</p>
        </fieldset>
        <OfflineControl book={book} />
      </div>}
    </div>
  );
}

/** Saves the whole book for reading without a connection, or removes that copy. */
function OfflineControl({ book }: { book: any }) {
  const [saved, setSaved] = useState<OfflineBook | undefined>();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  useEffect(() => { void offlineBook(book.bkid).then(setSaved); return () => controller.current?.abort(); }, [book.bkid]);
  if (!offlineSupported()) return null;
  const total = Number(book.total_pages) || 0;
  const save = async () => {
    if (total > 3000 && !window.confirm(`Kitab ini ${total.toLocaleString('id-ID')} halaman. Menyimpannya butuh waktu dan ruang penyimpanan. Lanjutkan?`)) return;
    controller.current = new AbortController();
    setError(''); setProgress(0);
    try { await saveBookOffline(book.bkid, book, { onProgress: setProgress, signal: controller.current.signal }); setSaved(await offlineBook(book.bkid)); }
    catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'Kitab belum dapat disimpan.'); }
    finally { setProgress(null); }
  };
  return (
    <fieldset className="space-y-2 border-t border-[var(--reader-line)] pt-3"><legend className="text-xs font-bold uppercase tracking-wide text-[var(--reader-muted)]">Baca offline</legend>
      <p className="text-xs text-[var(--reader-muted)]">Halaman yang pernah dibuka otomatis tersimpan di perangkat ini. Simpan seluruh kitab agar bisa dibaca tanpa internet.</p>
      {progress !== null ? <div className="space-y-1" role="status">
        <div className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" />Menyimpan {progress.toLocaleString('id-ID')}{total ? ` dari ${total.toLocaleString('id-ID')}` : ''} halaman…</div>
        {total > 0 && <div className="h-1.5 rounded-full bg-[var(--reader-surface-alt)]"><div className="h-full rounded-full bg-[var(--app-primary)]" style={{ width: `${Math.min(100, progress / total * 100)}%` }} /></div>}
        <button type="button" onClick={() => controller.current?.abort()} className="text-xs font-semibold underline">Batalkan</button>
      </div> : saved?.complete ? <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><Check size={16} />Tersimpan offline ({saved.pages.toLocaleString('id-ID')} halaman)</span>
        <button type="button" onClick={save} className={chip(false)}>Perbarui</button>
        <button type="button" onClick={async () => { await forgetBook(book.bkid); setSaved(undefined); }} className={`${chip(false)} inline-flex items-center gap-1 text-red-700`}><Trash2 size={14} />Hapus salinan</button>
      </div> : <button type="button" onClick={save} className={`${chip(false)} inline-flex items-center gap-2`}><CloudDownload size={16} />Simpan kitab untuk offline{total ? ` (${total.toLocaleString('id-ID')} hal.)` : ''}</button>}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </fieldset>
  );
}
