import { Worker } from 'node:worker_threads';

const DEFAULT_THRESHOLD = 1500;
const MAX_SHORT_BOOK_CHARS = 5000;
const PAGE_SIZE = 30;
const CACHE_MS = 10 * 60_000;
const FAILURE_BACKOFF_MS = 5_000;
const SCAN_TIMEOUT_MS = 5 * 60_000;

export function registerShortBookReview(app, { getDb, requireAdmin, isBusy }) {
  let revision = 0;
  let cached;
  let pending;
  let failure;

  function startScan(db, ceiling) {
    const startedAtRevision = revision;
    const sources = db.pragma('database_list')
      .filter(source => ['main', 'tambahan'].includes(source.name) && source.file)
      .sort((a, b) => a.seq - b.seq);
    pending = new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./short-book-worker.js', import.meta.url), {
        workerData: { sources, ceiling },
      });
      const timeout = setTimeout(() => void worker.terminate(), SCAN_TIMEOUT_MS);
      worker.once('message', result => result.error ? reject(new Error(result.error)) : resolve(result.rows));
      worker.once('error', reject);
      worker.once('exit', () => {
        clearTimeout(timeout);
        reject(new Error('Pemindaian berhenti sebelum hasil tersedia.'));
      });
    }).then(rows => {
      if (revision === startedAtRevision && !isBusy()) {
        cached = { db, ceiling, rows, expiresAt: Date.now() + CACHE_MS };
      }
    }).catch(error => {
      if (revision === startedAtRevision) {
        failure = { message: error.message, expiresAt: Date.now() + FAILURE_BACKOFF_MS };
      }
    }).finally(() => { pending = undefined; });
  }

  app.get('/api/admin/short-books', requireAdmin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const threshold = req.query.threshold === undefined ? DEFAULT_THRESHOLD : Number(req.query.threshold);
    const requestedPage = req.query.page === undefined ? 1 : Number(req.query.page);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > MAX_SHORT_BOOK_CHARS ||
        !Number.isSafeInteger(requestedPage) || requestedPage < 1) {
      return res.status(400).json({ error: 'Ambang atau nomor halaman tidak valid.' });
    }
    const db = getDb();
    if (!db || isBusy()) return res.status(503).json({ error: 'Katalog belum tersedia atau sedang dalam proses transfer/penghapusan.' });
    if (cached?.db === db && cached.ceiling >= threshold && cached.expiresAt > Date.now()) {
      const matches = cached.rows.filter(book => book.characters < threshold);
      const page = Math.min(requestedPage, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)));
      return res.json({ data: matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: matches.length, page, limit: PAGE_SIZE });
    }
    if (failure?.expiresAt > Date.now()) return res.status(503).json({ error: failure.message });
    if (!pending) startScan(db, threshold);
    return res.status(202).set('Retry-After', '2').json({ status: 'scanning' });
  });

  return () => { revision++; cached = undefined; failure = undefined; };
}
