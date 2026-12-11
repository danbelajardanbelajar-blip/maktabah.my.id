// Offline copies of books in IndexedDB: every page the reader opens is kept, and a whole book can be
// saved ahead. Without a connection the reader reads from here (see reader-api.ts).

export interface OfflinePage { bookId: number; id: number; part: number; page: number; text: string }
export interface OfflineBook { bkid: number; info: any; savedAt: number; complete: boolean; pages: number }

const DB_NAME = 'maktabah-offline', VERSION = 1;
let opening: Promise<IDBDatabase> | null = null;

export const offlineSupported = () => typeof indexedDB !== 'undefined';

function open(): Promise<IDBDatabase> {
  if (!offlineSupported()) return Promise.reject(new Error('Penyimpanan offline tidak didukung browser ini.'));
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'bkid' });
      if (!db.objectStoreNames.contains('pages')) db.createObjectStore('pages', { keyPath: ['bookId', 'id'] });
      if (!db.objectStoreNames.contains('toc')) db.createObjectStore('toc', { keyPath: 'bookId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = null; reject(request.error); };
  });
  return opening;
}

const done = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
async function store(name: 'books' | 'pages' | 'toc', mode: IDBTransactionMode = 'readonly') { return (await open()).transaction(name, mode).objectStore(name); }

const toPage = (bookId: number, page: any): OfflinePage => ({ bookId, id: page.id, part: page.part, page: page.page, text: page.text ?? '' });
const fromPage = (page: OfflinePage | undefined) => page ? { id: page.id, part: page.part, page: page.page, text: page.text } : null;

/** Keeps pages the reader has shown; failures (quota, private mode) are ignored. */
export async function rememberPages(bookId: number, pages: any[]) {
  if (!pages.length) return;
  try {
    const db = await open();
    const tx = db.transaction('pages', 'readwrite');
    for (const page of pages) if (page && Number.isSafeInteger(page.id)) tx.objectStore('pages').put(toPage(bookId, page));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  } catch { /* offline copy is a convenience */ }
}
export async function rememberBook(info: any, patch: Partial<OfflineBook> = {}) {
  if (!info?.bkid) return;
  try {
    const books = await store('books', 'readwrite');
    const old = await done(books.get(info.bkid)) as OfflineBook | undefined;
    await done(books.put({ bkid: info.bkid, info, savedAt: old?.savedAt ?? Date.now(), complete: old?.complete ?? false, pages: old?.pages ?? 0, ...patch }));
  } catch { /* ignored */ }
}
export async function rememberToc(bookId: number, data: any[]) {
  try { await done((await store('toc', 'readwrite')).put({ bookId, data })); } catch { /* ignored */ }
}

export async function offlineBook(bookId: number) { try { return await done((await store('books')).get(bookId)) as OfflineBook | undefined; } catch { return undefined; } }
export async function offlineToc(bookId: number) { try { return (await done((await store('toc')).get(bookId)) as any)?.data as any[] | undefined; } catch { return undefined; } }
export async function offlineBooks(): Promise<OfflineBook[]> {
  try { return (await done((await store('books')).getAll()) as OfflineBook[]).sort((a, b) => b.savedAt - a.savedAt); } catch { return []; }
}

/** One page of a book by id, or the first/last/next/previous page among the stored ones. */
export async function offlinePage(bookId: number, pageId?: number, direction: 'at' | 'next' | 'prev' | 'first' | 'last' = 'at') {
  const pages = await store('pages');
  if (direction === 'at' && pageId !== undefined) return fromPage(await done(pages.get([bookId, pageId])) as OfflinePage | undefined);
  const from = direction === 'next' && pageId !== undefined ? pageId + 1 : -Infinity;
  const to = direction === 'prev' && pageId !== undefined ? pageId - 1 : Infinity;
  if (from > to) return null;
  const reverse = direction === 'prev' || direction === 'last';
  const cursor = await done(pages.openCursor(IDBKeyRange.bound([bookId, from], [bookId, to]), reverse ? 'prev' : 'next'));
  return fromPage(cursor?.value as OfflinePage | undefined);
}
/** All stored pages of a book in reading order. */
export async function offlinePages(bookId: number): Promise<OfflinePage[]> {
  return await done((await store('pages')).getAll(IDBKeyRange.bound([bookId, -Infinity], [bookId, Infinity]))) as OfflinePage[];
}

/**
 * Saves every page of a book ahead, 100 pages a request, reporting progress. Pages already kept are
 * fetched again, so the copy matches the library.
 */
export async function saveBookOffline(bookId: number, info: any, { onProgress, signal }: { onProgress?: (saved: number) => void; signal?: AbortSignal } = {}) {
  let after = 0, saved = 0;
  for (;;) {
    const response = await fetch(`/api/book/${bookId}/pages?after=${after}&limit=100`, { signal });
    const body = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(body?.data)) throw new Error(body?.error || 'Kitab belum dapat disimpan untuk offline.');
    await rememberPages(bookId, body.data);
    saved += body.data.length;
    onProgress?.(saved);
    if (body.done || !body.data.length) break;
    after = body.data[body.data.length - 1].id;
  }
  try { const toc = await fetch(`/api/toc/${bookId}`, { signal }).then(r => r.json()); if (Array.isArray(toc?.data)) await rememberToc(bookId, toc.data); } catch { /* toc is optional */ }
  await rememberBook(info, { complete: true, pages: saved, savedAt: Date.now() });
  return saved;
}

export async function forgetBook(bookId: number) {
  const db = await open();
  const tx = db.transaction(['books', 'pages', 'toc'], 'readwrite');
  tx.objectStore('books').delete(bookId);
  tx.objectStore('toc').delete(bookId);
  tx.objectStore('pages').delete(IDBKeyRange.bound([bookId, -Infinity], [bookId, Infinity]));
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
}
