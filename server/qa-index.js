// Tanya Jawab: index of books that contain question/answer pairs (rule in qa-detect.js).
// A background worker (qa-index-worker.js) checks every book that is new, changed or decided under an older
// QA_INDEX_VERSION and stores the result in stateDb; the public page reads only that index.
import { Worker } from 'node:worker_threads';
import { QA_INDEX_VERSION } from './qa-detect.js';
import { policySources } from './ai-book-policy.js';

const PAGE_SIZE = 20;
const SAMPLE_QUESTIONS = 3;
const LIST_CACHE_MS = 5 * 60 * 1000;

export function ensureQaSchema(stateDb) {
  stateDb.exec(`
    CREATE TABLE IF NOT EXISTS qa_books (
      bkid INTEGER PRIMARY KEY,
      pairs INTEGER NOT NULL,
      first_page INTEGER,
      fingerprint TEXT,
      version TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_qa_books_pairs ON qa_books(pairs);
    CREATE TABLE IF NOT EXISTS qa_items (
      bkid INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      page_id INTEGER NOT NULL,
      question TEXT NOT NULL,
      PRIMARY KEY (bkid, seq)
    );
  `);
}

let activeScan = null, rescanRequested = false, lastScan = null, listCache = null;

export function invalidateQaList() { listCache = null; }

/** Writes one book's result: the summary row plus its questions (replacing earlier ones). */
export function saveQaResult(stateDb, bkid, { pairs, items }, fingerprint, now = Date.now()) {
  stateDb.prepare('INSERT OR REPLACE INTO qa_books (bkid, pairs, first_page, fingerprint, version, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(bkid, pairs, items[0]?.pageId ?? null, fingerprint, QA_INDEX_VERSION, now);
  stateDb.prepare('DELETE FROM qa_items WHERE bkid = ?').run(bkid);
  const insert = stateDb.prepare('INSERT INTO qa_items (bkid, seq, page_id, question) VALUES (?, ?, ?, ?)');
  items.forEach((item, seq) => insert.run(bkid, seq, item.pageId, item.question));
}

/** Removes index rows of books that no longer exist in the library. */
export function pruneQaBooks(stateDb, existingIds) {
  const keep = new Set(existingIds);
  const stale = stateDb.prepare('SELECT bkid FROM qa_books').all().map(r => r.bkid).filter(id => !keep.has(id));
  if (!stale.length) return 0;
  stateDb.transaction(() => {
    for (const id of stale) {
      stateDb.prepare('DELETE FROM qa_books WHERE bkid = ?').run(id);
      stateDb.prepare('DELETE FROM qa_items WHERE bkid = ?').run(id);
    }
  })();
  return stale.length;
}

/**
 * Scans the library in a worker; resolves to a summary. A call while a scan runs queues one more scan afterwards.
 */
export function startQaScan(db, stateDb, { hasTambahan = false, pauseRatio = 1, batchSize = 50 } = {}) {
  if (activeScan) { rescanRequested = true; return activeScan.promise; }
  ensureQaSchema(stateDb);
  const sources = policySources(db, hasTambahan);
  if (sources.some(source => !source.file)) return Promise.reject(new Error('Pemindaian Tanya Jawab memerlukan database berbasis file.'));
  const known = stateDb.prepare('SELECT bkid, fingerprint FROM qa_books WHERE version = ? AND fingerprint IS NOT NULL')
    .all(QA_INDEX_VERSION).map(r => [r.bkid, r.fingerprint]);
  const progress = { version: QA_INDEX_VERSION, running: true, startedAt: new Date().toISOString(), finishedAt: null, books: null, pending: null, scanned: 0, found: 0, error: null };
  const worker = new Worker(new URL('./qa-index-worker.js', import.meta.url), { workerData: { sources, known, pauseRatio, batchSize } });
  const promise = new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return; settled = true;
      progress.running = false; progress.finishedAt = new Date().toISOString(); progress.error = error?.message || null;
      void worker.terminate();
      listCache = null;
      if (error) reject(error); else resolve({ ...progress });
    };
    worker.on('message', message => {
      if (message.type === 'start') {
        progress.books = message.books; progress.pending = message.pending;
        try { pruneQaBooks(stateDb, message.ids); } catch (error) { return finish(error); }
      } else if (message.type === 'batch') {
        try {
          const now = Date.now();
          stateDb.transaction(() => { for (const [id, pairs, items, fingerprint] of message.results) saveQaResult(stateDb, id, { pairs, items }, fingerprint, now); })();
        } catch (error) { return finish(error); }
        progress.scanned += message.results.length;
        progress.found += message.results.filter(r => r[1] > 0).length;
        listCache = null;
      } else if (message.type === 'done') finish(null);
      else if (message.type === 'error') finish(new Error(message.message));
    });
    worker.once('error', finish);
    worker.once('exit', () => finish(new Error('Worker Tanya Jawab berhenti sebelum selesai.')));
  });
  activeScan = { worker, promise, progress };
  lastScan = progress;
  const next = () => {
    activeScan = null;
    if (rescanRequested) { rescanRequested = false; startQaScan(db, stateDb, { hasTambahan, pauseRatio, batchSize }).catch(() => {}); }
  };
  promise.then(next, next);
  return promise;
}

export function stopQaScan() { rescanRequested = false; void activeScan?.worker.terminate(); }
export function qaScanStatus() { return lastScan ? { ...lastScan } : { version: QA_INDEX_VERSION, running: false }; }

/** A page of this book was edited in place: check it again on the next scan. */
export function forgetQaBook(stateDb, bookId) {
  try { stateDb.prepare('UPDATE qa_books SET fingerprint = NULL WHERE bkid = ?').run(bookId); } catch {}
}

const normalize = value => String(value || '').toLocaleLowerCase('id-ID').replace(/\s+/g, ' ').trim();
const likePattern = value => `%${value.replace(/[\\%_]/g, char => `\\${char}`)}%`;

/** Every indexed book with at least one pair, with title/category/author from lookupBooks(ids). Cached briefly. */
function indexedBooks(stateDb, lookupBooks, excluded) {
  const now = Date.now();
  if (listCache && now < listCache.expiresAt && listCache.excluded === excluded) return listCache.books;
  const rows = stateDb.prepare('SELECT bkid, pairs, first_page FROM qa_books WHERE pairs > 0').all()
    .filter(r => !excluded?.has(r.bkid));
  const meta = lookupBooks(rows.map(r => r.bkid));
  const books = rows.filter(r => meta.has(r.bkid)).map(r => {
    const m = meta.get(r.bkid);
    return { bookId: r.bkid, title: m.title || `Kitab ${r.bkid}`, category: m.category || null, author: m.author || null, pairs: r.pairs, firstPage: r.first_page, key: normalize(m.title) };
  });
  listCache = { books, excluded, expiresAt: now + LIST_CACHE_MS };
  return books;
}

/** One page of the Tanya Jawab list. q matches the book title or any stored question. */
export function listQaBooks(stateDb, lookupBooks, { q = '', sort = 'pairs', page = 1, excluded = null } = {}) {
  ensureQaSchema(stateDb);
  const query = normalize(q).slice(0, 150);
  let books = indexedBooks(stateDb, lookupBooks, excluded);
  let questionHits = null;
  if (query) {
    const pattern = likePattern(query);
    questionHits = new Set(stateDb.prepare("SELECT DISTINCT bkid FROM qa_items WHERE question LIKE ? ESCAPE '\\'").all(pattern).map(r => r.bkid));
    books = books.filter(b => b.key.includes(query) || questionHits.has(b.bookId));
  }
  books = [...books].sort(sort === 'title'
    ? (a, b) => a.title.localeCompare(b.title, 'id') || a.bookId - b.bookId
    : (a, b) => b.pairs - a.pairs || a.title.localeCompare(b.title, 'id') || a.bookId - b.bookId);
  const pages = Math.max(1, Math.ceil(books.length / PAGE_SIZE));
  const current = Math.min(pages, Math.max(1, Number.parseInt(page, 10) || 1));
  const slice = books.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const sampleAll = stateDb.prepare('SELECT page_id, question FROM qa_items WHERE bkid = ? ORDER BY seq LIMIT ?');
  const sampleMatching = stateDb.prepare("SELECT page_id, question FROM qa_items WHERE bkid = ? AND question LIKE ? ESCAPE '\\' ORDER BY seq LIMIT ?");
  const items = slice.map(({ key: _key, ...book }) => {
    const rows = query && questionHits?.has(book.bookId)
      ? sampleMatching.all(book.bookId, likePattern(query), SAMPLE_QUESTIONS)
      : sampleAll.all(book.bookId, SAMPLE_QUESTIONS);
    return { ...book, questions: rows.map(r => ({ pageId: r.page_id, question: r.question })) };
  });
  const totalPairs = indexedBooks(stateDb, lookupBooks, excluded).reduce((sum, b) => sum + b.pairs, 0);
  return { items, total: books.length, page: current, pageSize: PAGE_SIZE, totalBooks: listCache?.books.length ?? 0, totalPairs };
}

/** All stored questions of one book (for the expanded view). */
export function qaBookQuestions(stateDb, bookId) {
  ensureQaSchema(stateDb);
  const book = stateDb.prepare('SELECT pairs FROM qa_books WHERE bkid = ? AND pairs > 0').get(bookId);
  if (!book) return null;
  const questions = stateDb.prepare('SELECT page_id, question FROM qa_items WHERE bkid = ? ORDER BY seq').all(bookId)
    .map(r => ({ pageId: r.page_id, question: r.question }));
  return { bookId, pairs: book.pairs, questions };
}

export function registerQaIndex(app, { getStateDb, lookupBooks, getExcluded = () => null }) {
  app.get('/api/tanya-jawab', (req, res) => {
    const stateDb = getStateDb();
    if (!stateDb) return res.status(503).json({ status: 'error', message: 'Database belum tersedia.' });
    try {
      const result = listQaBooks(stateDb, lookupBooks, {
        q: String(req.query.q || ''), sort: req.query.sort === 'title' ? 'title' : 'pairs', page: req.query.page, excluded: getExcluded(),
      });
      const scan = qaScanStatus();
      res.set('Cache-Control', 'no-cache').json({ status: 'success', ...result, scan: { running: scan.running, scanned: scan.scanned ?? 0, pending: scan.pending ?? null } });
    } catch (error) {
      console.error('Gagal memuat Tanya Jawab:', error.message);
      res.status(500).json({ status: 'error', message: 'Daftar Tanya Jawab belum dapat dimuat.' });
    }
  });
  app.get('/api/tanya-jawab/:id', (req, res) => {
    const stateDb = getStateDb();
    const bookId = Number(req.params.id);
    if (!stateDb) return res.status(503).json({ status: 'error', message: 'Database belum tersedia.' });
    if (!Number.isSafeInteger(bookId) || bookId < 1 || getExcluded()?.has(bookId)) return res.status(404).json({ status: 'error', message: 'Kitab tidak ditemukan.' });
    try {
      const result = qaBookQuestions(stateDb, bookId);
      if (!result) return res.status(404).json({ status: 'error', message: 'Kitab ini tidak memuat tanya jawab.' });
      res.set('Cache-Control', 'no-cache').json({ status: 'success', ...result });
    } catch {
      res.status(500).json({ status: 'error', message: 'Daftar pertanyaan belum dapat dimuat.' });
    }
  });
}
