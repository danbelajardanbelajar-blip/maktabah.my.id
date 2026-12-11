type ReaderApi = {
  getBookInfo: (id: number) => Promise<{ data?: any }>;
  getPage: (id: number, pageId?: number) => Promise<{ data?: any }>;
};

export async function loadReaderData(api: ReaderApi, bookId: number, pageId?: number, cachedBook?: any) {
  if (!Number.isSafeInteger(bookId) || bookId < 1 || (pageId !== undefined && (!Number.isSafeInteger(pageId) || pageId < 0))) {
    throw new Error('Tautan kitab atau halaman tidak valid.');
  }
  const bookResult = cachedBook?.bkid === bookId ? { data: cachedBook } : await api.getBookInfo(bookId);
  const book = bookResult.data;
  if (!book) throw new Error('Kitab tidak ditemukan atau sudah dihapus.');
  const pageResult = await api.getPage(bookId, pageId);
  const page = pageResult.data;
  if (!page) throw new Error(pageId === undefined ? 'Kitab ini belum memiliki halaman yang dapat dibaca.' : 'Halaman yang dituju tidak ditemukan.');
  // offline: either came from the copy kept on this device (see reader-api.ts).
  return { book, page, offline: Boolean((bookResult as { offline?: boolean }).offline || (pageResult as { offline?: boolean }).offline) };
}
