import { Worker } from 'node:worker_threads';

const DEFAULT_THRESHOLD = 1500;
export const MAX_SHORT_BOOK_CHARS = 5000;
const PAGE_SIZE = 30;
const CACHE_MS = 120_000;

export function registerShortBookReview(app, { getDb, requireAdmin, isBusy }) {
  let revision = 0;
  let cached;
  let pending;

  function scan(db) {
    if (cached?.db === db && cached.expiresAt > Date.now()) return cached.rows;
    if (pending) return pending;
    const startedAtRevision = revision;
    const sources = db.pragma('database_list')
      .filter(source => ['main', 'tambahan'].includes(source.name) && source.file)
      .sort((a, b) => a.seq - b.seq);
    pending = new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./short-book-worker.js', import.meta.url), {
        workerData: { sources, ceiling: MAX_SHORT_BOOK_CHARS },
      });
      const timeout = setTimeout(() => void worker.terminate(), 60_000);
      worker.once('message', result => result.error ? reject(new Error(result.error)) : resolve(result.rows));
      worker.once('error', reject);
      worker.once('exit', () => {
        clearTimeout(timeout);
        reject(new Error('Pemindaian berhenti sebelum hasil tersedia.'));
      });
    }).then(rows => {
      if (revision !== startedAtRevision || isBusy()) {
        throw new Error('Katalog berubah saat dipindai. Coba muat ulang daftar.');
      }
      cached = { db, rows, expiresAt: Date.now() + CACHE_MS };
      return rows;
    }).finally(() => { pending = undefined; });
    return pending;
  }

  app.get('/api/admin/short-books', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const threshold = req.query.threshold === undefined ? DEFAULT_THRESHOLD : Number(req.query.threshold);
    const requestedPage = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > MAX_SHORT_BOOK_CHARS ||
        !Number.isSafeInteger(requestedPage) || requestedPage < 1) {
      return res.status(400).json({ error: 'Ambang atau nomor halaman tidak valid.' });
    }
    const db = getDb();
    if (!db || isBusy()) return res.status(503).json({ error: 'Katalog belum tersedia atau sedang dalam proses transfer/penghapusan.' });
    try {
      const matches = (await scan(db)).filter(book => book.characters < threshold);
      const page = Math.min(requestedPage, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)));
      return res.json({ data: matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: matches.length, page, limit: PAGE_SIZE });
    } catch (error) {
      return res.status(503).json({ error: error.message || 'Pemindaian kitab belum berhasil.' });
    }
  });

  return () => { revision++; cached = undefined; };
}
