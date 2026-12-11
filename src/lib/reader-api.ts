// The reader's data: from the server when online (each page is also kept for offline reading), from
// the offline copy when the network is unreachable. `offline` in a result says where it came from.
import { webAPI } from '../api';
import { offlineBook, offlinePage, offlinePages, offlineToc, rememberBook, rememberPages, rememberToc } from './offline-books';

type Result = { data?: any; offline?: boolean };
const NO_COPY = 'Tidak ada koneksi, dan halaman ini belum tersimpan untuk dibaca offline.';
// Only a failed connection falls back; an answer from the server (404, 400…) stands.
const unreachable = (error: unknown) => error instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);

async function online<T extends Result>(request: () => Promise<T>, keep: (data: any) => void, fallback: () => Promise<any>): Promise<Result> {
  try {
    const result = await request();
    if (result?.data) keep(result.data);
    return result;
  } catch (error) {
    if (!unreachable(error)) throw error;
    const data = await fallback().catch(() => null);
    if (data === null || data === undefined) throw new Error(NO_COPY);
    return { data, offline: true };
  }
}

export function readerApi(bookId: number) {
  const page = (data: any) => { if (data) void rememberPages(bookId, [data]); };
  return {
    getBookInfo: (id: number) => online(() => webAPI.getBookInfo(id), data => void rememberBook(data), async () => (await offlineBook(id))?.info),
    getPage: (id: number, pageId?: number) => online(() => webAPI.getPage(id, pageId), page, () => offlinePage(id, pageId, pageId === undefined ? 'first' : 'at')),
    getNextPage: (id: number, pageId: number) => online(() => webAPI.getNextPage(id, pageId), page, () => offlinePage(id, pageId, 'next')),
    getPrevPage: (id: number, pageId: number) => online(() => webAPI.getPrevPage(id, pageId), page, () => offlinePage(id, pageId, 'prev')),
    getFirstPage: (id: number) => online(() => webAPI.getFirstPage(id), page, () => offlinePage(id, undefined, 'first')),
    getLastPage: (id: number) => online(() => webAPI.getLastPage(id), page, () => offlinePage(id, undefined, 'last')),
    getNextJuz: (id: number, pageId: number) => online(() => webAPI.getNextJuz(id, pageId), page, async () => {
      const pages = await offlinePages(id), current = pages.find(p => p.id === pageId);
      const next = current && pages.find(p => p.id > pageId && p.part > current.part);
      return next ? { id: next.id, part: next.part, page: next.page, text: next.text } : null;
    }),
    getPrevJuz: (id: number, pageId: number) => online(() => webAPI.getPrevJuz(id, pageId), page, async () => {
      const pages = await offlinePages(id), current = pages.find(p => p.id === pageId);
      const part = current && [...pages].reverse().find(p => p.id < pageId && p.part < current.part)?.part;
      const first = part === undefined ? undefined : pages.find(p => p.part === part);
      return first ? { id: first.id, part: first.part, page: first.page, text: first.text } : null;
    }),
    getToc: () => online(async () => { const res = await fetch(`/api/toc/${bookId}`); if (!res.ok) throw new Error('Daftar isi belum dapat dimuat.'); return res.json(); },
      data => void rememberToc(bookId, data), () => offlineToc(bookId)),
    /** Place in the book; offline, counted among the stored pages (exact only for a fully saved book). */
    getPosition: (pageId: number) => online(async () => { const res = await fetch(`/api/book/${bookId}/position/${pageId}`); const body = await res.json(); if (!res.ok) throw new Error(body?.error || 'Posisi belum dapat dimuat.'); return body; },
      () => {}, async () => {
        const pages = await offlinePages(bookId), index = pages.findIndex(p => p.id === pageId);
        return index < 0 ? null : { index: index + 1, total: pages.length, part: pages[index].part, page: pages[index].page, parts: [], partial: !(await offlineBook(bookId))?.complete };
      }),
    goTo: (query: { index?: number; part?: number; page?: number }) => online(async () => {
      const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
      const res = await fetch(`/api/book/${bookId}/goto?${params}`); const body = await res.json(); if (!res.ok) throw new Error(body?.error || 'Halaman belum dapat dibuka.'); return body;
    }, page, async () => {
      const pages = await offlinePages(bookId);
      const found = query.index !== undefined ? pages[query.index - 1] : pages.find(p => (query.part === undefined || p.part === query.part) && p.page >= (query.page ?? 1));
      return found ? { id: found.id, part: found.part, page: found.page, text: found.text } : null;
    }),
  };
}
export type ReaderApi = ReturnType<typeof readerApi>;
