import { useEffect, useRef, useState } from 'react';
import type { ReaderApi } from '../../lib/reader-api';

type Position = { index: number; total: number; part: number; page: number; parts: { part: number; count: number; first: number; last: number }[]; partial?: boolean };

/**
 * The position in the bottom bar ("Hal 12 · 3% "), opening a small form to jump to a printed page
 * (and volume) or to a point on the book's slider.
 */
export function ReaderJump({ api, pageId, part, page, disabled, onOpen }: { api: ReaderApi; pageId: number; part: number; page: number; disabled: boolean; onOpen: (page: any) => void }) {
  const [position, setPosition] = useState<Position | null>(null);
  const [open, setOpen] = useState(false);
  const [volume, setVolume] = useState(String(part));
  const [number, setNumber] = useState(String(page));
  const [index, setIndex] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    api.getPosition(pageId).then(result => { if (live) setPosition(result.data ?? null); }).catch(() => { if (live) setPosition(null); });
    return () => { live = false; };
  }, [api, pageId]);
  useEffect(() => { setVolume(String(part)); setNumber(String(page)); setIndex(position?.index ?? 1); setError(''); }, [part, page, position?.index, open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key, true); };
  }, [open]);

  const go = async (query: { index?: number; part?: number; page?: number }) => {
    setBusy(true); setError('');
    try {
      const result = await api.goTo(query);
      if (!result.data) { setError('Halaman itu tidak ada di kitab ini.'); return; }
      onOpen(result.data); setOpen(false);
    } catch (e) { setError((e as Error).message || 'Halaman belum dapat dibuka.'); }
    finally { setBusy(false); }
  };
  const percent = position && position.total ? Math.round(position.index / position.total * 100) : null;
  const parts = position?.parts ?? [];

  return (
    <div ref={root} className="relative flex flex-col items-center flex-1 px-2 md:px-6" onClick={e => e.stopPropagation()}>
      <button type="button" onClick={() => setOpen(v => !v)} disabled={disabled} aria-expanded={open} title="Lompat ke halaman"
        className="flex flex-col items-center rounded-xl px-2 py-0.5 font-bold text-[var(--reader-accent)] hover:bg-[var(--reader-surface-alt)] disabled:opacity-60">
        <span className="text-[10px] md:text-xs text-[var(--reader-muted)] uppercase tracking-widest">{parts.length > 1 ? `Jilid ${part}` : 'Posisi'}</span>
        <span className="text-sm md:text-base whitespace-nowrap">Hal {page ?? '-'}{percent !== null && <span className="ms-1 text-xs font-semibold text-[var(--reader-muted)]">· {percent}%</span>}</span>
      </button>
      {position && position.total > 1 && <div className="mt-0.5 h-1 w-full max-w-[9rem] rounded-full bg-[var(--reader-surface-alt)]" aria-hidden><div className="h-full rounded-full bg-[var(--app-primary)]" style={{ width: `${percent}%` }} /></div>}
      {open && <form role="dialog" aria-label="Lompat ke halaman" onSubmit={e => { e.preventDefault(); const n = Number(number); if (!Number.isSafeInteger(n) || n < 1) { setError('Isi nomor halaman.'); return; } void go({ page: n, ...(parts.length > 1 ? { part: Number(volume) } : {}) }); }}
        className="absolute bottom-full mb-3 w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-4 text-[var(--app-text)] shadow-2xl space-y-3 text-sm">
        <h3 className="font-bold">Lompat ke halaman</h3>
        <div className="flex items-end gap-2">
          {parts.length > 1 && <label className="flex flex-col gap-1 text-xs font-semibold">Jilid
            <select value={volume} onChange={e => setVolume(e.target.value)} className="min-h-10 rounded-lg border border-[var(--reader-line)] bg-transparent px-2">{parts.map(p => <option key={p.part} value={p.part}>{p.part} (hal. {p.first}–{p.last})</option>)}</select>
          </label>}
          <label className="flex flex-1 flex-col gap-1 text-xs font-semibold">Nomor halaman
            <input type="number" inputMode="numeric" min={1} value={number} onChange={e => setNumber(e.target.value)} autoFocus className="min-h-10 rounded-lg border border-[var(--reader-line)] bg-transparent px-2" />
          </label>
          <button type="submit" disabled={busy} className="min-h-10 rounded-lg bg-[var(--app-primary)] px-3 font-semibold text-white disabled:opacity-50">Buka</button>
        </div>
        {position && position.total > 1 && <label className="block space-y-1 text-xs font-semibold">
          <span>Urutan dalam kitab: {index.toLocaleString('id-ID')} dari {position.total.toLocaleString('id-ID')}{position.partial ? ' halaman tersimpan' : ''}</span>
          <input type="range" min={1} max={position.total} value={index} onChange={e => setIndex(Number(e.target.value))} onPointerUp={() => void go({ index })} onKeyUp={e => { if (e.key === 'Enter') void go({ index }); }} className="w-full accent-[var(--app-primary)]" aria-label="Geser untuk memilih urutan halaman" />
          <button type="button" onClick={() => void go({ index })} disabled={busy} className="rounded-lg border border-[var(--reader-line)] px-3 py-1.5 font-semibold">Buka urutan ini</button>
        </label>}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </form>}
    </div>
  );
}
