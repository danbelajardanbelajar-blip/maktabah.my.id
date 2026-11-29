import {Worker} from 'node:worker_threads';
import {matchesQuestionTopic,topicSearchConstraint} from './ai-relevance.js';
import {sourceText} from './ai-source.js';
import {AI_PEOPLE as PEOPLE,AI_BOOK_ALIASES as BOOK_ALIASES} from './ai-lexicon.js';

// Ranking only rowids first keeps page work to the top candidates; computing snippets for every
// match of a common word (hundreds of thousands of pages) blocked the server for more than a minute.
export const AI_CANDIDATE_LIMIT = 60;
export const AI_RETRIEVAL_TIMEOUT = 20000;
export const AI_PASSAGE_LENGTH = 1400;
const clean = text => String(text ?? '').replace(/<[^>]*>/g, '').replace(/[ً-ٰٟ]/g, '').trim();
const ignored = new Set('apa apakah siapa bagaimana kapan mengapa kenapa dimana berapa jelaskan tolong tentang menurut referensi kitab tersedia dalam dari untuk yang dan dengan hukum saya ini itu ada what how the is of in من ما هل عن في على إلى هو هي هذا هذه حكم'.split(' '));
export const searchTerms = text => [...new Set(clean(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1 && !ignored.has(w)))].slice(0, 8);
const fault = (message, code, status) => Object.assign(new Error(message), { code, status });
export const searchTimeout = () => fault('Pencarian rujukan untuk pertanyaan ini terlalu luas sehingga memerlukan waktu lebih lama. Tambahkan kata kunci yang lebih spesifik, misalnya judul kitab, bab, atau mazhab, lalu coba lagi.', 'AI_SEARCH_TIMEOUT', 504);
const searchUnavailable = () => fault('Pencarian rujukan kitab belum dapat diselesaikan. Silakan coba lagi.', 'AI_SEARCH_UNAVAILABLE', 503);

// Aspect words steer ranking toward pages that answer the asked aspect (ruling, biography, merit…).
// They only order candidates: a pass without them always follows, so no topic is lost.
const ASPECTS = [
  { test: /حكم|يجوز|يحرم|\bhukum|\bbolehkah|\bhalal\b|\bharam\b|\bwajib/iu, words: ['حكم', 'يجب', 'واجب', 'فرض', 'سنة', 'مستحب', 'يجوز', 'يحرم', 'مكروه'] },
  { test: /(?:^|\s)من\s+(?:هو|هي|كان)(?:\s|$)|ترجم|سيرة|شيوخ|تلاميذ|\bsiapa\b|biografi|riwayat hidup|\bguru\b|\bmurid\b|\blahir\b|\bwafat\b/iu, words: ['ولد', 'توفي', 'ترجمة', 'اسمه', 'نسبه', 'مولده', 'وفاته', 'شيوخه', 'تلاميذه'] },
  { test: /شيوخ|أساتذ|\bguru\b|berguru/iu, words: ['شيوخه', 'تفقه', 'أخذ عن', 'سمع من'] },
  { test: /فضل|فضائل|ثواب|keutamaan|fadh?ilah|pahala/iu, words: ['فضل', 'فضائل', 'ثواب', 'أجر'] },
  { test: /شروط|شرط|\bsyarat/iu, words: ['شروط', 'شرط', 'يشترط'] },
  { test: /كيفية|صفة|\bcara\b/iu, words: ['كيفية', 'صفة'] },
];
export const namedPeople = (...texts) => PEOPLE.filter(p => texts.some(t => p.test.test(String(t || ''))));
const BIOGRAPHY = ASPECTS[1];
export const aspectWords = (...texts) => [...new Set(ASPECTS.filter(a => texts.some(t => a.test.test(String(t || '')))).flatMap(a => a.words))];

/** Table-of-contents, index and broken-encoding pages rank well on bm25 but rarely answer anything. */
export function pageQuality(text) {
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (letters < 10) return { usable: false, reason: 'empty' };
  // Arabic text uses ؟; many ASCII "?" or U+FFFD mark characters lost in OCR/encoding conversion.
  const broken = (text.match(/[?�]/g) || []).length;
  if (broken > 15) return { usable: false, reason: 'encoding' };
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const leaders = (text.match(/(?:\.\s*){3,}|…/g) || []).length;
  const numbered = lines.filter(l => l.length < 90 && (/^[([]?[\d٠-٩]+\s*[-.)\]]/u.test(l) || /[\d٠-٩]+\s*$/u.test(l))).length;
  const toc = leaders >= 4 || (lines.length >= 6 && numbered / lines.length >= 0.4);
  // Short pages (one hadith, a heading) stay usable but rank below fuller discussions.
  return { usable: true, toc, factor: (toc ? 0.25 : 1) * (letters < 200 ? 0.7 : 1) };
}

const positions = (plain, words) => {
  const hits = [];
  for (const word of words) for (let i = plain.indexOf(word); i >= 0 && hits.length < 400; i = plain.indexOf(word, i + word.length)) hits.push(i);
  return hits.sort((a, b) => a - b);
};
/**
 * Densest ~1.4k-character window of the page around the query words, cut at line/word boundaries.
 * With anchors (a named person's full name), the window starts at an anchor so a page with several
 * biographies shows the asked person, not a neighbour's entry.
 */
export function pagePassage(text, words, size = AI_PASSAGE_LENGTH, anchors = []) {
  const plain = clean(text);
  if (plain.length <= size) return plain;
  const hits = positions(plain, words), starts = positions(plain, anchors);
  const count = from => { let n = 0; for (const h of hits) if (h >= from && h < from + size - 200) n++; return n; };
  let best = 0, bestCount = -1;
  for (const start of starts.length ? starts : hits) { const n = count(start); if (n > bestCount) { bestCount = n; best = start; } }
  let start = Math.max(0, best - (starts.length ? 120 : 200));
  const lineStart = plain.lastIndexOf('\n', start + 150);
  if (lineStart >= 0 && lineStart >= start - 200) start = lineStart + 1;
  else if (start > 0) {
    const window = plain.slice(start, Math.min(plain.length, Math.max(start + 1, best)));
    const sentenceBreak = window.match(/[.!?؟]\s+/);
    if (sentenceBreak && sentenceBreak.index !== undefined) start += sentenceBreak.index + sentenceBreak[0].length;
    else {
      const space = plain.indexOf(' ', start);
      if (space >= 0 && space < start + 40) start = space + 1;
    }
  }
  let end = Math.min(plain.length, start + size);
  if (end < plain.length) { const space = Math.max(plain.lastIndexOf(' ', end), plain.lastIndexOf('\n', end)); if (space > start + size / 2) end = space; }
  return plain.slice(start, end).trim();
}

/** True when Arabic letters outnumber Latin ones, so an Indonesian question that names an Arabic book stays Indonesian. */
export const mostlyArabic = text => {
  // A named Arabic title ("apa isi kitab إحياء علوم الدين") does not make the question Arabic.
  let value = clean(text);
  const title = bookPhrases(value)[0];
  if (title && /\p{L}/u.test(value.replace(title, ''))) value = value.replace(title, ' ');
  return (value.match(/[؀-ۿ]/gu) || []).length > (value.match(/[a-z]/giu) || []).length;
};

// كتاب must be its own word (كتاب، الكتاب، في كتاب), not part of a longer word.
const BOOK_CUE = /\b(?:kitab|buku|karya|kitabnya)\b|(?:^|\s)[وفبل]?(?:ال)?كتاب(?=\s|$)/iu;
/** Arabic title candidates after a book cue or known Latin book aliases: "menurut fathul muin" → "فتح المعين". */
export function bookPhrases(text) {
  const value = String(text || '');
  const phrases = [];
  if (BOOK_CUE.test(value)) {
    for (const run of value.match(/[؀-ۿ]+(?:\s+[؀-ۿ]+)*/gu) || []) {
      let words = clean(run).split(/\s+/).filter(Boolean);
      const cue = words.lastIndexOf('كتاب');
      if (cue >= 0) words = words.slice(cue + 1);
      for (let n = Math.min(words.length, 6); n >= 1; n--) phrases.push(words.slice(0, n).join(' '));
    }
  }
  for (const alias of BOOK_ALIASES) {
    if (alias.test.test(value)) phrases.push(alias.title);
  }
  return [...new Set(phrases.filter(p => p.replace(/\s/g, '').length >= 4))];
}

/** Books whose title is, or starts with, a phrase named in the question (at most 10 per library). */
function mentionedBooks(db, schemas, catId, ...texts) {
  for (const phrase of [...new Set(texts.flatMap(bookPhrases))].sort((a, b) => b.length - a.length)) {
    const books = Object.fromEntries(schemas.map(schema => [
      schema,
      (catId
        ? db.prepare(`SELECT bkid FROM ${schema}.books_meta WHERE (bk=? OR bk LIKE ?) AND cat=? LIMIT 10`).all(phrase, phrase + ' %', catId)
        : db.prepare(`SELECT bkid FROM ${schema}.books_meta WHERE bk=? OR bk LIKE ? LIMIT 10`).all(phrase, phrase + ' %')
      ).map(r => Number(r.bkid)).filter(Number.isSafeInteger),
    ]));
    if (Object.values(books).some(ids => ids.length)) return { phrase, books };
  }
  return null;
}

/** Candidate pool for one question: ranked pages (and catalogue books), without policy exclusions applied. */
export function retrieveAiCandidates(db, question, additional = false, catalogue = false, focusQuestion = question, categoryId = null) {
  let terms = searchTerms(question);
  if (!terms.length) return [];
  const catId = Number.isSafeInteger(categoryId) && categoryId >= 1 ? categoryId : null;
  const constraint = catalogue ? '' : topicSearchConstraint(focusQuestion);
  const aspects = catalogue ? [] : aspectWords(question, focusQuestion);
  const quoted = words => words.map(t => `"${t}"`);
  let schemas = (additional ? ['main', 'tambahan'] : ['main']).filter(schema => db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE name='pages_fts' AND type='table'`).get());
  // "menurut kitab تعليم المتعلم …": search inside the named book only, without its title words as search terms.
  const focus = catalogue ? null : mentionedBooks(db, schemas, catId, question, focusQuestion);
  // Nothing in the named book matches, or only its title was asked ("apa isi kitab …"): its opening pages,
  // where the author usually describes the book and its parts, answer questions about its contents.
  const opening = () => {
    const schema = schemas.find(name => focus.books[name]?.length);
    if (!schema) return [];
    return db.prepare(`SELECT b.bkid,b.bk AS title,p.id AS pageId,p.part AS juz,p.page,p.nass FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE p.book_id=? ORDER BY p.id LIMIT 8`).all(focus.books[schema][0])
      .map(row => { const text = sourceText(row.nass); if (!pageQuality(text).usable) return null; const { nass: _nass, ...page } = row; return { ...page, excerpt: pagePassage(text, [], AI_PASSAGE_LENGTH) }; })
      .filter(Boolean).slice(0, 4);
  };
  if (focus) {
    schemas = schemas.filter(schema => focus.books[schema]?.length);
    const titleWords = new Set(focus.phrase.split(' ').concat('كتاب'));
    for (const alias of BOOK_ALIASES) {
      const m = `${question} ${focusQuestion}`.match(alias.test);
      if (m) for (const w of searchTerms(m[0])) titleWords.add(w);
    }
    terms = terms.filter(term => !titleWords.has(term));
    if (!terms.length) return opening();

    // Direct book_id scan avoids FTS5 scanning millions of global postings before filtering rowid IN (...).
    const aspects = catalogue ? [] : aspectWords(question, focusQuestion);
    const biography = !catalogue && [question, focusQuestion].some(t => BIOGRAPHY.test.test(String(t || '')));
    const people = biography ? namedPeople(question, focusQuestion) : [];
    const densityWords = [...terms, ...aspects, ...people.flatMap(p => p.words)];
    const anchors = people.map(p => p.words[0]);
    const scored = [];
    for (const schema of schemas) {
      const ids = focus.books[schema];
      if (!ids?.length) continue;
      const rows = db.prepare(`SELECT b.bkid,b.bk AS title,p.id AS pageId,p.part AS juz,p.page,p.nass FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE p.book_id IN (${ids.join(',')})`).all();
      for (const row of rows) {
        const text = sourceText(row.nass), quality = pageQuality(text);
        if (!quality.usable) continue;
        const plain = clean(text);
        const termHits = terms.filter(t => plain.includes(t)).length;
        if (!termHits) continue;
        const aspectHits = aspects.filter(a => plain.includes(a)).length;
        const excerpt = pagePassage(text, densityWords, AI_PASSAGE_LENGTH, anchors);
        if (!matchesQuestionTopic(excerpt, focusQuestion)) continue;
        const { nass: _nass, ...page } = row;
        const allTermsBonus = termHits === terms.length ? 100 : 0;
        scored.push({ ...page, excerpt, score: -(allTermsBonus + termHits * 10 + aspectHits * 3) * quality.factor });
      }
    }
    scored.sort((a, b) => a.score - b.score);
    const ranked = scored.slice(0, AI_CANDIDATE_LIMIT).map(({ score: _score, ...r }) => r);
    return ranked.length ? ranked : opening();
  }
  const within = schema => {
    if (focus && catId) return ` AND rowid IN (SELECT p.rowid FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE p.book_id IN (${focus.books[schema].join(',')}) AND b.cat=${catId})`;
    if (focus) return ` AND rowid IN (SELECT rowid FROM ${schema}.pages WHERE book_id IN (${focus.books[schema].join(',')}))`;
    if (catId) return ` AND rowid IN (SELECT p.rowid FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE b.cat=${catId})`;
    return '';
  };
  const statements = Object.fromEntries(schemas.map(schema => [schema, {
    rank: db.prepare(`SELECT rowid,bm25(pages_fts) AS score FROM ${schema}.pages_fts WHERE pages_fts MATCH ?${within(schema)} ORDER BY bm25(pages_fts) LIMIT ${AI_CANDIDATE_LIMIT}`),
    rankFast: db.prepare(`SELECT rowid,0 AS score FROM ${schema}.pages_fts WHERE pages_fts MATCH ?${within(schema)} LIMIT ${AI_CANDIDATE_LIMIT}`),
    detail: db.prepare(`SELECT b.bkid,b.bk AS title,p.id AS pageId,p.part AS juz,p.page,p.nass FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE p.rowid=?`),
    next: db.prepare(`SELECT b.bkid,b.bk AS title,p.id AS pageId,p.part AS juz,p.page,p.nass FROM ${schema}.pages p JOIN ${schema}.books_meta b ON b.bkid=p.book_id WHERE p.book_id=? AND p.id>? ORDER BY p.id LIMIT 1`),
  }]));
  const biography = !catalogue && [question, focusQuestion].some(t => BIOGRAPHY.test.test(String(t || '')));
  const people = biography ? namedPeople(question, focusQuestion) : [];
  const densityWords = [...terms, ...aspects, ...people.flatMap(p => p.words)];
  const anchors = people.map(p => p.words[0]);
  const anchorSource = anchors.map(a => a.replace(/[أإآا]/g, '[أإآا]')).join('|');
  const anchorPattern = anchors.length ? new RegExp(anchorSource, 'u') : null;
  // His own entry introduces him ("هو محمد بن إدريس…", "نسبه: هو أبو عبد الله محمد بن إدريس"); a page that only
  // mentions him inside another scholar's biography (al-Tirmidhi's teachers) ranks below it.
  const entryPattern = anchors.length ? new RegExp(`(?:هو|ترجمة|اسمه|نسبه)\\s*:?\\s*(?:\\S+\\s+){0,4}?(?:${anchorSource})`, 'u') : null;
  // Excerpts are passages of the stored page text (no FTS snippet), so verifiedReferences can match them exactly.
  const search = (match, { requireAnchor = false, fast = false } = {}) => {
    const found = [];
    for (const schema of schemas) {
      const { rank, rankFast, detail, next } = statements[schema];
      for (const { rowid, score } of (fast ? rankFast : rank).all(match)) {
        const row = detail.get(rowid);
        if (!row) continue;
        const text = sourceText(row.nass), quality = pageQuality(text);
        if (!quality.usable) continue;
        // About a named imam, a page without his full name is usually a namesake's or another imam's entry.
        if (requireAnchor && !anchorPattern.test(clean(text))) continue;
        const excerpt = pagePassage(text, densityWords, AI_PASSAGE_LENGTH, anchors);
        if (!matchesQuestionTopic(excerpt, focusQuestion)) continue;
        const { nass: _nass, ...page } = row;
        const entry = entryPattern ? (entryPattern.test(clean(text)) ? 2 : 0.5) : 1;
        const ranked = score * quality.factor * entry;
        found.push({ ...page, excerpt, score: ranked });
        // A section heading at the very end of a page ("شيوخه:") continues on the next page: add its start right after.
        const plain = clean(text), last = Math.max(-1, ...aspects.map(word => plain.lastIndexOf(word)));
        if (last < 0 || plain.length - last > 40) continue;
        const following = next.get(row.bkid, row.pageId);
        if (!following) continue;
        const followingText = sourceText(following.nass);
        if (!pageQuality(followingText).usable) continue;
        const start = pagePassage(followingText, [], AI_PASSAGE_LENGTH);
        if (!matchesQuestionTopic(start, focusQuestion)) continue;
        const { nass: _next, ...followingPage } = following;
        found.push({ ...followingPage, excerpt: start, score: ranked, continuation: true });
      }
    }
    // Stable sort keeps a continuation page directly after the page it continues.
    return found.sort((a, b) => a.score - b.score);
  };
  const base = join => '(' + quoted(terms).join(join) + ')' + (constraint ? ' AND ' + constraint : '');
  const passes = [];
  // Biography of a named imam: full name + nisba near a biography word, ahead of the generic passes.
  if (people.length) passes.push(search('(' + people.map(p => p.match).join(' OR ') + ') AND (' + quoted(aspects).join(' OR ') + ')' + (constraint ? ' AND ' + constraint : '')));
  // Once the imam's own entries are found, generic passes keep only pages that name him in full.
  const requireAnchor = passes.length > 0 && passes[0].length > 0;
  // NEAR keeps the aspect word next to the topic (حكم صلاة الجماعة), not anywhere on a long page.
  if (aspects.length) passes.push(search('(' + aspects.map(word => `NEAR(${quoted([...terms, word]).join(' ')}, 10)`).join(' OR ') + ')' + (constraint ? ' AND ' + constraint : ''), { requireAnchor }));
  let pages = search(base(' AND '), { requireAnchor });
  // Only run unranked fast OR when there are Arabic terms or a topic constraint (skips slow Indonesian-only OR scans).
  if (!pages.length && terms.length > 1 && (constraint || terms.some(t => /[\u0600-\u06ff]/.test(t)))) {
    pages = search(base(' OR '), { requireAnchor, fast: true });
  }
  passes.push(pages);
  const seen = new Set();
  const ranked = passes.flat().filter(r => { const id = `${r.bkid}:${r.pageId}`; if (seen.has(id)) return false; seen.add(id); return true; });
  if (focus && !ranked.length) return opening();
  const books = [];
  if (catalogue) {
    for (const schema of additional ? ['main', 'tambahan'] : ['main']) {
      const where = `(${terms.map(() => 'bk LIKE ?').join(' OR ')})` + (catId ? ' AND cat=?' : '');
      const params = [...terms.map(t => `%${t}%`), ...(catId ? [catId] : [])];
      const rows = db.prepare(`SELECT bkid,bk AS title FROM ${schema}.books_meta WHERE ${where} LIMIT 20`).all(...params);
      books.push(...rows.map(r => ({ ...r, pageId: null, juz: null, page: null, excerpt: `Informasi katalog: kitab berjudul "${clean(r.title)}" tersedia di perpustakaan. Metadata ini hanya memastikan keberadaan kitab, bukan kutipan isi atau dasar hukum.` })));
    }
  }
  return [...books, ...ranked.map(({ score: _score, ...r }) => r)];
}

/** Picks at most 8 references from a candidate pool, skipping excluded books and keeping ≤3 pages per book. */
export function selectAiReferences(candidates, catalogue = false, excludedBooks = []) {
  const excluded = new Set(excludedBooks);
  const seen = new Set(), perBook = new Map();
  const pages = candidates.filter(r => r.pageId != null && !excluded.has(r.bkid)).filter(r => {
    const id = `${r.bkid}:${r.pageId}`;
    if (seen.has(id) || (perBook.get(r.bkid) || 0) >= 3) return false;
    seen.add(id); perBook.set(r.bkid, (perBook.get(r.bkid) || 0) + 1); return true;
  }).slice(0, 8);
  if (!catalogue) return pages;
  const books = candidates.filter(r => r.pageId == null && !excluded.has(r.bkid)).slice(0, 5);
  return [...books, ...pages].filter((r, i, all) => all.findIndex(x => x.bkid === r.bkid && x.pageId === r.pageId) === i).slice(0, 8);
}

export function retrieveAiReferences(db, question, additional = false, catalogue = false, focusQuestion = question, excludedBooks = [], categoryId = null) {
  return selectAiReferences(retrieveAiCandidates(db, question, additional, catalogue, focusQuestion, categoryId), catalogue, excludedBooks);
}

/**
 * Runs retrieval for file-backed libraries in a read-only worker so the HTTP server keeps streaming
 * progress and serving other visitors. In-memory databases (tests) are searched in-process.
 */
export function retrieveAiCandidatesOffThread(db, [question, additional = false, catalogue = false, focusQuestion = question, categoryId = null], { signal, timeout = AI_RETRIEVAL_TIMEOUT } = {}) {
  const list = db.pragma('database_list');
  const main = list.find(row => row.name === 'main')?.file;
  const tambahan = additional ? list.find(row => row.name === 'tambahan')?.file : null;
  if (!main || (additional && !tambahan)) return Promise.resolve(retrieveAiCandidates(db, question, additional, catalogue, focusQuestion, categoryId));
  return new Promise((resolve, reject) => {
    let worker, timer, settled = false;
    const cancel = () => finish(fault('Permintaan dibatalkan.', 'CANCELLED', 499));
    const finish = (error, value) => {
      if (settled) return; settled = true;
      clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      if (worker) void worker.terminate();
      if (error) reject(error); else resolve(value);
    };
    try {
      if (signal?.aborted) return cancel();
      if (timeout <= 0) return finish(searchTimeout());
      worker = new Worker(new URL('./ai-retrieval-worker.js', import.meta.url), { workerData: { main, tambahan, args: [question, additional, catalogue, focusQuestion, categoryId] } });
      worker.once('message', message => finish(message.error ? searchUnavailable() : null, message.candidates));
      worker.once('error', () => finish(searchUnavailable()));
      worker.once('exit', () => finish(searchUnavailable()));
      timer = setTimeout(() => finish(searchTimeout()), timeout);
      signal?.addEventListener('abort', cancel, { once: true });
    } catch { finish(searchUnavailable()); }
  });
}
