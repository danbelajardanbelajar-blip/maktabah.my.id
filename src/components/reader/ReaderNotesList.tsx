import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { NOTE_COLORS, type NoteColor, type ReaderNote } from '../../lib/reader-notes';

const swatch = (color: NoteColor) => NOTE_COLORS.find(c => c.id === color)?.css ?? NOTE_COLORS[0].css;

/** Highlights and notes, each with its quotation, editable note and colour, and delete. */
export function ReaderNotesList({ notes, onUpdate, onRemove, onOpen, showPlace = false }: {
  notes: ReaderNote[]; onUpdate: (id: string, patch: { note?: string; color?: NoteColor }) => void; onRemove: (id: string) => void;
  onOpen?: (note: ReaderNote) => void; showPlace?: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  return (
    <ul className="space-y-2">
      {notes.map(note => (
        <li key={note.localId} className="rounded-xl border border-[var(--reader-line)] bg-[var(--reader-surface)] p-3 text-sm space-y-2" onClick={e => e.stopPropagation()}>
          <button type="button" disabled={!onOpen} onClick={() => onOpen?.(note)} className="block w-full text-start disabled:cursor-default">
            {showPlace && <span className="mb-1 block text-xs font-semibold text-[var(--reader-muted)]">{note.part !== undefined ? `Jilid ${note.part} · ` : ''}Hal. {note.page ?? '–'}</span>}
            <span dir="auto" className="line-clamp-4 rounded-md px-1.5 py-0.5 leading-relaxed" style={{ background: swatch(note.color), fontFamily: 'var(--arabic-font)' }}>{note.quote}</span>
          </button>
          {editing === note.localId ? <form onSubmit={e => { e.preventDefault(); onUpdate(note.localId, { note: draft }); setEditing(null); }} className="space-y-2">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={3} maxLength={5000} autoFocus className="w-full rounded-lg border border-[var(--reader-line)] bg-transparent p-2" />
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-[var(--reader-line)] px-3 py-1 font-semibold">Batal</button><button type="submit" className="rounded-lg bg-[var(--app-primary)] px-3 py-1 font-semibold text-white">Simpan</button></div>
          </form> : note.note && <p dir="auto" className="whitespace-pre-wrap">{note.note}</p>}
          <div className="flex flex-wrap items-center gap-1.5">
            {NOTE_COLORS.map(c => <button key={c.id} type="button" onClick={() => onUpdate(note.localId, { color: c.id })} aria-pressed={note.color === c.id} aria-label={`Warna ${c.label.toLowerCase()}`} className={`h-6 w-6 rounded-full border-2 ${note.color === c.id ? 'border-[var(--app-primary)]' : 'border-transparent'}`} style={{ background: c.css }} />)}
            <span className="flex-1" />
            <button type="button" onClick={() => { setEditing(note.localId); setDraft(note.note); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold hover:bg-[var(--reader-surface-alt)]"><Pencil size={14} />{note.note ? 'Ubah catatan' : 'Tambah catatan'}</button>
            <button type="button" onClick={() => { if (window.confirm('Hapus sorotan ini beserta catatannya?')) onRemove(note.localId); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 size={14} />Hapus</button>
          </div>
        </li>
      ))}
    </ul>
  );
}
