import { Pause, Play, Square, Volume2 } from 'lucide-react';
import type { useReaderSpeech } from '../../lib/reader-speech';

type Speech = ReturnType<typeof useReaderSpeech>;
const RATES = [0.75, 1, 1.25, 1.5];

/** "Dengarkan" in the reader header: play, pause/resume, stop, speed, and continue onto the next page. */
export function ReaderSpeech({ speech, onPlay, autoNext, onAutoNext }: { speech: Speech; onPlay: () => void; autoNext: boolean; onAutoNext: (value: boolean) => void }) {
  if (!speech.supported) return null;
  const icon = 'rounded-full p-1 md:p-2 text-[var(--reader-muted)] hover:bg-[var(--reader-surface-alt)]';
  if (speech.state === 'idle') return <span className="inline-flex items-center">
    <button type="button" onClick={e => { e.stopPropagation(); onPlay(); }} className={icon} title="Dengarkan halaman ini (suara perangkat)" aria-label="Dengarkan halaman ini"><Volume2 size={20} /></button>
    {speech.failed && <span role="alert" className="max-w-[12rem] text-[11px] leading-tight text-amber-700">Perangkat ini belum dapat membacakan teks. Pasang suara bahasa Arab/Indonesia di pengaturan perangkat.</span>}
  </span>;
  return (
    <div className="flex items-center gap-1 rounded-full border border-[var(--app-primary)] bg-[var(--reader-surface)] px-1" onClick={e => e.stopPropagation()} role="group" aria-label="Kontrol suara">
      {speech.state === 'playing'
        ? <button type="button" onClick={speech.pause} className={icon} aria-label="Jeda"><Pause size={18} /></button>
        : <button type="button" onClick={speech.resume} className={icon} aria-label="Lanjutkan"><Play size={18} /></button>}
      <button type="button" onClick={speech.stop} className={icon} aria-label="Berhenti"><Square size={16} /></button>
      <select value={speech.rate} onChange={e => speech.setRate(Number(e.target.value))} aria-label="Kecepatan suara (berlaku untuk bagian berikutnya)" className="rounded bg-transparent text-xs font-semibold">
        {RATES.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
      </select>
      <label className="hidden md:flex items-center gap-1 px-1 text-[11px] font-semibold" title="Lanjut membaca halaman berikutnya"><input type="checkbox" checked={autoNext} onChange={e => onAutoNext(e.target.checked)} />lanjut</label>
      {speech.missingArabic && <span className="px-1 text-[11px] text-amber-700" title="Perangkat ini belum memiliki suara bahasa Arab; teks Arab dibaca dengan suara bawaan.">tanpa suara Arab</span>}
    </div>
  );
}
