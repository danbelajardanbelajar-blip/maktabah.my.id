// Search inside one book ("Cari dalam kitab" in the reader).
//
// The library FTS index keeps harakat in its tokens, so an unvocalised query (حدثنا) never found vocalised text
// (حَدَّثَنَا). This search instead folds the book's own pages: harakat/tatweel removed, alif/hamza, ya/alif maqshura,
// ta marbuta/ha and waw/ya hamza unified, Latin case/accents ignored. Words match inside longer words, so
// الصلاة also finds والصلاة. The book is scanned in a worker; the matching page ids are cached so paging is instant.
import {Worker} from 'node:worker_threads';

export const BOOK_SEARCH_PAGE_SIZE = 20;
export const BOOK_SEARCH_TIMEOUT = 20000;
const MAX_WORKERS = 2, CACHE_ENTRIES = 100, CACHE_TTL = 30 * 60 * 1000, MAX_WORDS = 12, MAX_WORD_LENGTH = 64;
const fail = (message, status = 400, code) => { throw Object.assign(new Error(message), {status, code}); };

const TAGS = /<[^>]*>/g;
const MARKS = /[\p{M}ـ]/gu;
const LETTERS = {'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه'};
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
/** Book text with tags removed and the common HTML entities decoded, as a reader sees it. */
export const visibleText = raw => String(raw ?? '').replace(TAGS, ' ').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
  const code = name[0] === '#' ? (name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : null;
  if (code !== null) return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : entity;
  return ENTITIES[name.toLowerCase()] ?? entity;
});
const foldPiece = text => text.normalize('NFKD').replace(MARKS, '').replace(/[ٱىة]/g, c => LETTERS[c]).toLowerCase();

/** Folded text with single spaces between words and a space at both ends, e.g. " قال حدثنا ". */
export function foldText(text) {
  return ` ${foldPiece(visibleText(text)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
}

/** Validated search words; quotes or matching=phrase ask for the words in this order. */
export function parseBookQuery(q, matching) {
  if (typeof q !== 'string' || !q.trim()) fail('Tulis kata yang ingin dicari.');
  if (q.length > 300) fail('Teks pencarian maksimal 300 karakter.');
  if (matching !== undefined && matching !== '' && !['all', 'phrase'].includes(matching)) fail('Jenis pencocokan tidak valid.');
  const phrase = matching === 'phrase' || (!matching && /["“”«»]/.test(q));
  let words = foldText(q).trim().split(' ').filter(Boolean);
  // Outside a phrase a one-letter word (و, ب) would match nearly every page; it only counts when it is all there is.
  if (!phrase) { const meaningful = [...new Set(words.filter(word => [...word].length > 1))]; words = meaningful.length ? meaningful : [...new Set(words)]; }
  if (!words.length || [...words.join(' ')].length < 2) fail('Tulis kata minimal 2 huruf.');
  if (words.length > MAX_WORDS || words.some(word => word.length > MAX_WORD_LENGTH)) fail(`Gunakan 1–${MAX_WORDS} kata, maksimal ${MAX_WORD_LENGTH} huruf per kata.`);
  return {words, matching: phrase ? 'phrase' : 'all'};
}

const matcher = ({words, matching}) => {
  const phrase = words.join(' ');
  return matching === 'phrase' ? text => text.includes(phrase) : text => words.every(word => text.includes(word));
};

export const bookSources = (db, additional) => additional
  ? `(SELECT id, book_id, part, page, nass FROM main.pages UNION ALL SELECT id, book_id, part, page, nass FROM tambahan.pages)`
  : `main.pages`;

/** Page ids (reading order) of every page of the book that matches. */
export function scanBook(db, {bookId, words, matching, additional = false}) {
  const test = matcher({words, matching}), ids = [];
  for (const row of db.prepare(`SELECT id, nass FROM ${bookSources(db, additional)} WHERE book_id = ? ORDER BY id`).iterate(bookId)) {
    if (test(foldText(row.nass))) ids.push(row.id);
  }
  return ids;
}

/**
 * Snippet of the original page text (tags removed) around the first hit, hits wrapped in \uE000…\uE001.
 * The client escapes the text and turns the markers into <mark>, so book HTML is never rendered from here.
 */
export function bookExcerpt(raw, {words, matching}, width = 320) {
  const text = visibleText(raw).replace(/[\uE000\uE001]/g, '');
  const folded = [], map = [];
  let previousSpace = true;
  for (let i = 0; i < text.length;) {
    const char = String.fromCodePoint(text.codePointAt(i));
    const piece = foldPiece(char).replace(/[^\p{L}\p{N}]+/gu, ' ');
    for (const c of piece) {
      if (c === ' ' && previousSpace) continue;
      folded.push(c); map.push(i); previousSpace = c === ' ';
    }
    i += char.length;
  }
  const normalized = folded.join(''), spans = [];
  for (const needle of matching === 'phrase' ? [words.join(' ')] : words) {
    for (let at = normalized.indexOf(needle); at >= 0 && spans.length < 500; at = normalized.indexOf(needle, at + needle.length)) {
      const last = map[at + needle.length - 1];
      let end = last + String.fromCodePoint(text.codePointAt(last)).length;
      while (end < text.length && foldPiece(text[end]) === '') end++; // keep trailing harakat inside the hit
      spans.push([map[at], end]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const span of spans) { const last = merged.at(-1); if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]); else merged.push([...span]); }
  const first = merged[0]?.[0] ?? 0;
  let start = Math.max(0, first - Math.floor(width / 3)), end = Math.min(text.length, start + width);
  if (start > 0) { const space = text.indexOf(' ', start); if (space >= 0 && space < first) start = space + 1; }
  if (end < text.length) { const space = text.lastIndexOf(' ', end); if (space > Math.max(start, merged[0]?.[1] ?? start)) end = space; }
  let snippet = start > 0 ? '…' : '', cursor = start;
  for (const [a, b] of merged) {
    if (b <= start || a >= end) continue;
    const from = Math.max(a, start), to = Math.min(b, end);
    snippet += text.slice(cursor, from) + '\uE000' + text.slice(from, to) + '\uE001';
    cursor = to;
  }
  snippet += text.slice(cursor, end) + (end < text.length ? '…' : '');
  return {snippet: snippet.replace(/\s+/g, ' ').trim(), hits: merged.length};
}

export function bookResultsPage(db, {bookId, additional, ids, page, query}) {
  const pages = Math.max(1, Math.ceil(ids.length / BOOK_SEARCH_PAGE_SIZE));
  if (!Number.isSafeInteger(page) || page < 1 || page > pages) fail(`Halaman hasil harus antara 1–${pages}.`);
  const read = db.prepare(`SELECT id, part, page, nass FROM ${bookSources(db, additional)} WHERE book_id = ? AND id = ?`);
  const results = ids.slice((page - 1) * BOOK_SEARCH_PAGE_SIZE, page * BOOK_SEARCH_PAGE_SIZE).flatMap(id => {
    const row = read.get(bookId, id);
    return row ? [{pageId: row.id, part: row.part, page: row.page, ...bookExcerpt(row.nass, query)}] : [];
  });
  return {total: ids.length, page, pages, pageSize: BOOK_SEARCH_PAGE_SIZE, words: query.words, matching: query.matching, results};
}

const bookExists = (db, bookId, additional) => Boolean(db.prepare('SELECT 1 FROM main.books_meta WHERE bkid = ?').get(bookId)
  || (additional && db.prepare('SELECT 1 FROM tambahan.books_meta WHERE bkid = ?').get(bookId)));

/** Runs scanBook in a read-only worker for file databases (in-process for in-memory test databases). */
function scanOffThread(db, options, {timeout, onStart, onEnd}) {
  const list = db.pragma('database_list');
  const main = list.find(row => row.name === 'main')?.file;
  const tambahan = options.additional ? list.find(row => row.name === 'tambahan')?.file : null;
  if (!main || (options.additional && !tambahan)) return Promise.resolve(scanBook(db, options));
  onStart();
  return new Promise((resolve, reject) => {
    let settled = false;
    const worker = new Worker(new URL('./book-search-worker.js', import.meta.url), {workerData: {main, tambahan, options}});
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); void worker.terminate(); if (error) reject(error); else resolve(value); };
    const unavailable = () => Object.assign(new Error('Pencarian belum dapat diselesaikan. Silakan coba lagi.'), {status: 503});
    const timer = setTimeout(() => finish(Object.assign(new Error('Kitab ini sangat besar sehingga pencarian memerlukan waktu terlalu lama. Gunakan kata yang lebih khusus lalu coba lagi.'), {status: 504})), timeout);
    worker.once('message', message => finish(message.error ? unavailable() : null, message.ids));
    worker.once('error', () => finish(unavailable()));
    worker.once('exit', () => { onEnd(); finish(unavailable()); });
  });
}

export function registerBookSearch(app, {getDb, hasAdditional = () => false, isBusy = () => false, timeout = BOOK_SEARCH_TIMEOUT}) {
  const cache = new Map();
  let active = 0;
  const remember = (key, ids) => {
    cache.delete(key); cache.set(key, {ids, at: Date.now()});
    while (cache.size > CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  };
  const cached = key => {
    const entry = cache.get(key);
    if (!entry || Date.now() - entry.at > CACHE_TTL) { cache.delete(key); return null; }
    cache.delete(key); cache.set(key, entry); return entry.ids;
  };
  app.get('/api/book/:id/search', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const db = getDb();
      if (!db) return res.status(503).json({error: 'Database kitab belum tersedia.'});
      if (isBusy()) return res.status(409).json({error: 'Pencarian sementara tidak tersedia selama pembaruan database. Silakan coba lagi setelah selesai.'});
      const bookId = Number(req.params.id), page = req.query.page === undefined ? 1 : Number(req.query.page);
      if (!Number.isSafeInteger(bookId) || bookId < 1) fail('Kitab tidak valid.');
      const query = parseBookQuery(req.query.q, req.query.matching), additional = Boolean(hasAdditional());
      if (!bookExists(db, bookId, additional)) fail('Kitab tidak ditemukan.', 404);
      const key = `${bookId}\u0000${query.matching}\u0000${query.words.join(' ')}`;
      let ids = cached(key);
      if (!ids) {
        if (active >= MAX_WORKERS) return res.status(429).json({error: 'Server sedang mencari di kitab lain. Tunggu sebentar lalu coba lagi.'});
        ids = await scanOffThread(db, {bookId, additional, ...query}, {timeout, onStart: () => { active++; }, onEnd: () => { active--; }});
        if (isBusy()) return res.status(409).json({error: 'Database sedang diperbarui. Silakan coba lagi setelah selesai.'});
        remember(key, ids);
      }
      res.json(bookResultsPage(db, {bookId, additional, ids, page, query}));
    } catch (error) {
      res.status(error.status || 500).json({error: error.status ? error.message : 'Pencarian belum dapat diselesaikan. Silakan coba lagi.'});
    }
  });
  // Imports, deletions and catalogue changes go through invalidateLibraryCache, which calls this.
  return () => cache.clear();
}
