// Matn ↔ sharh page links for the reader's side panel.
//
// matn_sharh_pages has an index only on (matn, matn_id); the reverse lookup (a sharh page → its matn) scanned all
// ~134k rows on every page turn of every book. The table is small, so it is loaded once into memory maps
// (both directions, duplicates removed) and rebuilt after imports/deletions via invalidateLibraryCache.
//
// A page often links to several sharh books, and to several pages of each; all of them are returned, grouped per
// book. A page with no link of its own gets the nearest earlier linked page of that book pair (marked exact:false),
// so the panel does not vanish on the pages between two links.

//
// The link tables came from the original Shamela collection, whose book ids differ from this library's. A pair is
// only used when its links point at pages that really exist in both books (MIN_VALID_RATIO); otherwise the pair
// would show an unrelated book as "sharh". In the 2026-12 library none of the 17 pairs passes, so the panel stays
// hidden until correct link data is imported.

export const MAX_PAGES_PER_GROUP = 300;
export const MIN_VALID_RATIO = 0.98;

const tableSources = db => ['main', 'tambahan'].filter(schema => {
  try { return Boolean(db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type='table' AND name='matn_sharh_pages'`).get()); }
  catch { return false; } // schema not attached
});

/**
 * In-memory link index: book key (bookId*2, +1 for the matn direction) → partner book → {anchors, pages}.
 * anchors: ascending page ids of the book that have links; pages: anchor page id → ascending linked page ids.
 */
export function buildLinkIndex(db, {minValidRatio = MIN_VALID_RATIO, onRejected = () => {}} = {}) {
  const books = new Map(), rows = [];
  const add = (key, partner, fromPage, toPage) => {
    let partners = books.get(key);
    if (!partners) books.set(key, partners = new Map());
    let pair = partners.get(partner);
    if (!pair) partners.set(partner, pair = new Map());
    let pages = pair.get(fromPage);
    if (!pages) pair.set(fromPage, pages = new Set());
    pages.add(toPage);
  };
  for (const schema of tableSources(db)) {
    for (const row of db.prepare(`SELECT matn, matn_id, sharh, sharh_id FROM ${schema}.matn_sharh_pages`).raw().iterate()) {
      if (row.every(Number.isSafeInteger)) rows.push(row);
    }
  }
  const valid = validPairs(db, rows, minValidRatio, onRejected);
  for (const [matn, matnId, sharh, sharhId] of rows) {
    if (!valid.has(`${matn}:${sharh}`)) continue;
    add(matn * 2, sharh, matnId, sharhId);      // this matn page is explained by sharh pages
    add(sharh * 2 + 1, matn, sharhId, matnId);  // this sharh page explains matn pages
  }
  const ascending = values => Int32Array.from(values).sort();
  for (const partners of books.values()) {
    for (const [partner, pair] of partners) {
      const pages = new Map([...pair].map(([anchor, set]) => [anchor, ascending(set)]));
      partners.set(partner, {anchors: ascending(pair.keys()), pages});
    }
  }
  return books;
}

/** Pairs "matn:sharh" whose referenced pages exist in both books for at least `minRatio` of the distinct ids. */
export function validPairs(db, rows, minRatio = MIN_VALID_RATIO, onRejected = () => {}) {
  const pairs = new Map();
  for (const [matn, matnId, sharh, sharhId] of rows) {
    const key = `${matn}:${sharh}`;
    if (!pairs.has(key)) pairs.set(key, {matn, sharh, matnIds: new Set(), sharhIds: new Set()});
    const pair = pairs.get(key); pair.matnIds.add(matnId); pair.sharhIds.add(sharhId);
  }
  const schemas = ['main', 'tambahan'].filter(schema => { try { return Boolean(db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE type='table' AND name='pages'`).get()); } catch { return false; } });
  const pageIds = new Map();
  const pagesOf = bookId => {
    if (!pageIds.has(bookId)) pageIds.set(bookId, new Set(schemas.flatMap(schema => db.prepare(`SELECT id FROM ${schema}.pages WHERE book_id = ?`).raw().all(bookId).map(([id]) => id))));
    return pageIds.get(bookId);
  };
  const ratio = (ids, bookId) => { const pages = pagesOf(bookId); let found = 0; for (const id of ids) if (pages.has(id)) found++; return ids.size ? found / ids.size : 0; };
  const valid = new Set();
  for (const [key, pair] of pairs) {
    const matnRatio = ratio(pair.matnIds, pair.matn), sharhRatio = ratio(pair.sharhIds, pair.sharh);
    if (matnRatio >= minRatio && sharhRatio >= minRatio) valid.add(key);
    else onRejected({matn: pair.matn, sharh: pair.sharh, matnRatio, sharhRatio});
  }
  return valid;
}

/** Largest value ≤ target in an ascending Int32Array, or null. */
export function floorValue(values, target) {
  let low = 0, high = values.length - 1, found = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (values[middle] <= target) { found = values[middle]; low = middle + 1; } else high = middle - 1;
  }
  return found;
}

/** Linked pages of one reader page: [{bookId, role, exact, anchorPageId, pageIds}] (ids only). */
export function linksForPage(index, bookId, pageId) {
  const groups = [];
  for (const [role, key] of [['sharh', bookId * 2], ['matn', bookId * 2 + 1]]) {
    for (const [partner, pair] of index.get(key) || []) {
      const anchorPageId = floorValue(pair.anchors, pageId);
      if (anchorPageId === null) continue;
      groups.push({bookId: partner, role, exact: anchorPageId === pageId, anchorPageId, pageIds: [...pair.pages.get(anchorPageId)]});
    }
  }
  // Exact links first, then sharh before matn, then by book id for a stable order.
  return groups.sort((a, b) => Number(b.exact) - Number(a.exact) || (a.role === b.role ? 0 : a.role === 'sharh' ? -1 : 1) || a.bookId - b.bookId);
}

export function registerMatnSharh(app, {getDb, hasAdditional = () => false, isBusy = () => false, minValidRatio = MIN_VALID_RATIO, log = console}) {
  let cache = null;
  const build = db => {
    const rejected = [];
    const index = buildLinkIndex(db, {minValidRatio, onRejected: pair => rejected.push(pair)});
    if (rejected.length) log.warn?.(`matn_sharh: ${rejected.length} pasangan kitab tidak ditampilkan karena halaman yang dirujuk tidak cocok dengan perpustakaan ini.`);
    return index;
  };
  const index = db => (cache?.db === db && cache.additional === hasAdditional() ? cache.index : (cache = {db, additional: hasAdditional(), index: build(db)}).index);
  app.get('/api/matn_sharh/:bookId/:pageId', (req, res) => {
    const db = getDb();
    if (!db) return res.status(503).json({data: [], groups: [], error: 'Database kitab belum tersedia.'});
    const bookId = Number(req.params.bookId), pageId = Number(req.params.pageId);
    if (!Number.isSafeInteger(bookId) || bookId < 1 || !Number.isSafeInteger(pageId) || pageId < 0) return res.status(400).json({data: [], groups: [], error: 'Kitab atau halaman tidak valid.'});
    if (isBusy()) return res.json({data: [], groups: [], error: null}); // the tables may be mid-import; the panel simply stays empty
    try {
      const additional = hasAdditional();
      const title = db.prepare(additional ? 'SELECT COALESCE((SELECT bk FROM main.books_meta WHERE bkid=?),(SELECT bk FROM tambahan.books_meta WHERE bkid=?)) bk' : 'SELECT (SELECT bk FROM main.books_meta WHERE bkid=?) bk');
      const pages = additional ? '(SELECT id, book_id, part, page FROM main.pages UNION ALL SELECT id, book_id, part, page FROM tambahan.pages)' : 'main.pages';
      const page = db.prepare(`SELECT id, part, page FROM ${pages} WHERE book_id = ? AND id = ?`);
      const groups = linksForPage(index(db), bookId, pageId).flatMap(group => {
        const bk = (additional ? title.get(group.bookId, group.bookId) : title.get(group.bookId))?.bk;
        if (!bk) return []; // linked book is not in this library
        const found = group.pageIds.slice(0, MAX_PAGES_PER_GROUP).flatMap(id => { const row = page.get(group.bookId, id); return row ? [{pageId: row.id, part: row.part, page: row.page}] : []; });
        return found.length ? [{bookId: group.bookId, title: bk, role: group.role, exact: group.exact, anchorPageId: group.anchorPageId, pages: found, more: group.pageIds.length > MAX_PAGES_PER_GROUP}] : [];
      });
      // `data` keeps the previous response shape (exact links only) for older clients.
      const data = groups.filter(g => g.exact).flatMap(g => g.pages.map(p => ({linked_book_id: g.bookId, linked_page_id: p.pageId, type: g.role})));
      res.json({data, groups, error: null});
    } catch {
      res.status(500).json({data: [], groups: [], error: 'Kitab terkait belum dapat dimuat.'});
    }
  });
  return () => { cache = null; };
}
