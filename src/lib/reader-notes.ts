// Highlights and notes in the reader. Kept in this browser for everyone; for a signed-in reader they are
// also stored in the account, so they follow the reader to other devices. Notes made before signing in
// are uploaded on the next sync.
import { useCallback, useEffect, useState } from 'react';
import { getUserToken, userAuthHeaders } from './user-auth';

export type NoteColor = 'yellow' | 'green' | 'blue' | 'pink';
export const NOTE_COLORS: { id: NoteColor; label: string; css: string }[] = [
  { id: 'yellow', label: 'Kuning', css: 'rgba(250,204,21,0.45)' },
  { id: 'green', label: 'Hijau', css: 'rgba(74,222,128,0.4)' },
  { id: 'blue', label: 'Biru', css: 'rgba(96,165,250,0.4)' },
  { id: 'pink', label: 'Merah muda', css: 'rgba(244,114,182,0.4)' },
];
export interface ReaderNote {
  localId: string; serverId?: number; bookId: number; pageId: number; part?: number; page?: number; bookTitle: string;
  quote: string; note: string; color: NoteColor; createdAt: string; updatedAt: string;
  /** Removed here, not yet on the server. */ deleted?: boolean;
  /** Edited here, not yet on the server. */ dirty?: boolean;
}

const KEY = 'maktabah-reader-notes', EVENT = 'readerNotesUpdated';
const load = (): ReaderNote[] => { try { const list = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };
const save = (list: ReaderNote[]) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* full: kept for this visit */ } window.dispatchEvent(new Event(EVENT)); };
const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const now = () => new Date().toISOString();

async function api(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(path, { method, headers: { ...userAuthHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error(data?.error || 'Catatan belum dapat disimpan.'), { status: response.status });
  return data;
}
const payload = (note: ReaderNote) => ({ bookId: note.bookId, pageId: note.pageId, part: note.part ?? null, page: note.page ?? null, bookTitle: note.bookTitle, quote: note.quote, note: note.note, color: note.color });
const fromServer = (row: any): ReaderNote => ({ localId: `s${row.serverId}`, serverId: row.serverId, bookId: row.bookId, pageId: row.pageId, part: row.part ?? undefined, page: row.page ?? undefined,
  bookTitle: row.bookTitle || '', quote: row.quote, note: row.note || '', color: row.color, createdAt: row.createdAt, updatedAt: row.updatedAt });

let syncing: Promise<void> | null = null;
/** Brings this browser and the account together: pending changes go up, then the account's list comes down. */
export function syncReaderNotes() {
  if (!getUserToken()) return Promise.resolve();
  syncing ??= (async () => {
    try {
      for (const note of load()) {
        try {
          if (note.deleted) { if (note.serverId) await api(`/api/user/reader-notes/${note.serverId}`, 'DELETE').catch(e => { if (e.status !== 404) throw e; }); }
          else if (!note.serverId) { const { data } = await api('/api/user/reader-notes', 'POST', payload(note)); save(load().map(n => n.localId === note.localId ? { ...n, serverId: data.serverId, dirty: false } : n)); }
          else if (note.dirty) { await api(`/api/user/reader-notes/${note.serverId}`, 'PUT', { note: note.note, color: note.color }); save(load().map(n => n.localId === note.localId ? { ...n, dirty: false } : n)); }
        } catch (error) { if ((error as { status?: number }).status === 401) return; }
      }
      const { data } = await api('/api/user/reader-notes');
      // Changes that could not be sent yet are kept and sent next time.
      const local = load();
      const merged = (data as any[]).map(fromServer).map(server => local.find(n => n.serverId === server.serverId && (n.dirty || n.deleted)) ?? server);
      save([...local.filter(n => !n.serverId), ...merged]);
    } catch { /* offline or signed out: local list stays */ }
    finally { syncing = null; }
  })();
  return syncing;
}

/** All notes (or one book's), with add, edit and remove that update this browser at once and the account behind it. */
export function useReaderNotes(bookId?: number) {
  const [notes, setNotes] = useState<ReaderNote[]>(() => load().filter(n => !n.deleted));
  useEffect(() => {
    const update = () => setNotes(load().filter(n => !n.deleted));
    window.addEventListener(EVENT, update); window.addEventListener('storage', update);
    const auth = () => void syncReaderNotes();
    window.addEventListener('userAuthUpdated', auth);
    void syncReaderNotes();
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', update); window.removeEventListener('userAuthUpdated', auth); };
  }, []);
  const add = useCallback(async (input: Omit<ReaderNote, 'localId' | 'createdAt' | 'updatedAt'>) => {
    const note: ReaderNote = { ...input, localId: newId(), createdAt: now(), updatedAt: now() };
    save([note, ...load()]);
    if (getUserToken()) {
      try { const { data } = await api('/api/user/reader-notes', 'POST', payload(note)); save(load().map(n => n.localId === note.localId ? { ...n, serverId: data.serverId } : n)); }
      catch { /* sent on the next sync */ }
    }
    return note;
  }, []);
  const update = useCallback(async (localId: string, patch: Partial<Pick<ReaderNote, 'note' | 'color'>>) => {
    const target = load().find(n => n.localId === localId);
    if (!target) return;
    save(load().map(n => n.localId === localId ? { ...n, ...patch, updatedAt: now(), dirty: Boolean(n.serverId) } : n));
    if (getUserToken() && target.serverId) {
      try { await api(`/api/user/reader-notes/${target.serverId}`, 'PUT', patch); save(load().map(n => n.localId === localId ? { ...n, dirty: false } : n)); }
      catch { /* sent on the next sync */ }
    }
  }, []);
  const remove = useCallback(async (localId: string) => {
    const target = load().find(n => n.localId === localId);
    if (!target) return;
    // An account copy is marked first and dropped once the server has deleted it.
    save(target.serverId ? load().map(n => n.localId === localId ? { ...n, deleted: true } : n) : load().filter(n => n.localId !== localId));
    if (getUserToken() && target.serverId) {
      try { await api(`/api/user/reader-notes/${target.serverId}`, 'DELETE'); save(load().filter(n => n.localId !== localId)); }
      catch (error) { if ((error as { status?: number }).status === 404) save(load().filter(n => n.localId !== localId)); }
    }
  }, []);
  return { notes: bookId === undefined ? notes : notes.filter(n => n.bookId === bookId), add, update, remove };
}
