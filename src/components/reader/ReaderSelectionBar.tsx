import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Copy, Highlighter, MessageSquarePlus, Share2, UserRound } from 'lucide-react';
import { NOTE_COLORS, type NoteColor } from '../../lib/reader-notes';
import { ReaderShareMenu } from './ReaderShareMenu';
import type { ShareSource } from '../../lib/reader-text';

export type Selected = { text: string; pageId: number; rect: { top: number; bottom: number; left: number; width: number } };

/**
 * Floating actions for text selected in the reader: highlight in a colour, add a note, copy, share, and the
 * narrator card (bithaqah perawi) for a short selection such as a name.
 * Buttons keep the selection (mouse down does not clear it).
 */
export function ReaderSelectionBar({ selected, source, onHighlight, onNote, onDone, onBusy, onRowa }: {
  selected: Selected; source: ShareSource;
  onHighlight: (color: NoteColor) => void; onNote: (note: string, color: NoteColor) => void; onDone: () => void;
  /** True while the note or share form is open: the selection may then collapse without closing it. */
  onBusy?: (busy: boolean) => void;
  /** Opens the narrator card for the selected name; absent when the selection is too long to be one. */
  onRowa?: () => void;
}) {
  const [mode, setMode] = useState<'bar' | 'note' | 'share'>('bar');
  const [note, setNote] = useState('');
  const [color, setColor] = useState<NoteColor>('yellow');
  const [copied, setCopied] = useState(false);
  useEffect(() => { onBusy?.(mode !== 'bar'); }, [mode, onBusy]);
  // Above the selection when there is room, otherwise below it; kept inside the window.
  const above = selected.rect.top > 220;
  // Centred on the selection, then moved in so its real width stays inside the window.
  const box = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(selected.rect.left);
  useLayoutEffect(() => {
    const width = box.current?.getBoundingClientRect().width ?? 320;
    setLeft(Math.max(8, Math.min(selected.rect.left + selected.rect.width / 2 - width / 2, window.innerWidth - width - 8)));
  }, [selected, mode]);
  const style = { position: 'fixed' as const, left: `${left}px`,
    ...(above ? { bottom: `${window.innerHeight - selected.rect.top + 8}px` } : { top: `${selected.rect.bottom + 8}px` }), zIndex: 80 };
  const keep = (e: React.MouseEvent | React.PointerEvent) => { if (mode === 'bar') e.preventDefault(); e.stopPropagation(); };

  return (
    <div ref={box} style={style} onMouseDown={keep} onPointerDown={keep} onClick={e => e.stopPropagation()} className="font-sans">
      {mode === 'bar' && <div role="toolbar" aria-label="Aksi teks terpilih" className="flex items-center gap-1 rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-1.5 text-[var(--app-text)] shadow-2xl">
        <Highlighter size={16} className="ms-1 text-[var(--reader-muted)]" aria-hidden />
        {NOTE_COLORS.map(c => <button key={c.id} type="button" onClick={() => onHighlight(c.id)} title={`Sorot ${c.label.toLowerCase()}`} aria-label={`Sorot ${c.label.toLowerCase()}`} className="h-8 w-8 rounded-full border-2 border-white shadow" style={{ background: c.css }} />)}
        <span className="mx-1 h-6 w-px bg-[var(--reader-line)]" />
        <button type="button" onClick={() => setMode('note')} title="Tambah catatan" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold hover:bg-[var(--reader-surface-alt)]"><MessageSquarePlus size={17} /><span className="hidden sm:inline">Catatan</span></button>
        <button type="button" onClick={() => { navigator.clipboard.writeText(selected.text).then(() => { setCopied(true); setTimeout(onDone, 800); }, () => {}); }} title="Salin" aria-label="Salin teks terpilih" className="inline-flex min-h-9 items-center rounded-lg px-2 hover:bg-[var(--reader-surface-alt)]">{copied ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} />}</button>
        {onRowa && <button type="button" onClick={() => { onRowa(); onDone(); }} title="Bithaqah perawi: kartu perawi untuk nama yang dipilih" className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-semibold hover:bg-[var(--reader-surface-alt)]"><UserRound size={17} /><span className="hidden sm:inline">Perawi</span></button>}
        <button type="button" onClick={() => setMode('share')} title="Bagikan kutipan" aria-label="Bagikan kutipan" className="inline-flex min-h-9 items-center rounded-lg px-2 hover:bg-[var(--reader-surface-alt)]"><Share2 size={17} /></button>
      </div>}
      {mode === 'note' && <form onSubmit={e => { e.preventDefault(); onNote(note, color); }} className="w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-3 text-[var(--app-text)] shadow-2xl space-y-2">
        <h3 className="text-sm font-bold">Catatan untuk kutipan</h3>
        <p dir="auto" className="line-clamp-3 rounded-lg bg-[var(--reader-surface-alt)] p-2 text-xs" style={{ fontFamily: 'var(--arabic-font)' }}>{selected.text}</p>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={5000} autoFocus placeholder="Tulis catatan…" className="w-full rounded-lg border border-[var(--reader-line)] bg-transparent p-2 text-sm" />
        <div className="flex items-center gap-1.5">{NOTE_COLORS.map(c => <button key={c.id} type="button" onClick={() => setColor(c.id)} aria-pressed={color === c.id} aria-label={c.label} className={`h-7 w-7 rounded-full border-2 ${color === c.id ? 'border-[var(--app-primary)]' : 'border-white'}`} style={{ background: c.css }} />)}</div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onDone} className="rounded-lg border border-[var(--reader-line)] px-3 py-1.5 text-sm font-semibold">Batal</button><button type="submit" className="rounded-lg bg-[var(--app-primary)] px-3 py-1.5 text-sm font-semibold text-white">Simpan</button></div>
      </form>}
      {mode === 'share' && <ReaderShareMenu quote={selected.text} source={source} onClose={onDone} />}
    </div>
  );
}
