import { khutbahKind, khutbahLanguage } from './nu-khutbah.js';

const escapeLike = (text) => String(text || '').replace(/[\\%_]/g, '\\$&');
const stripHtml = (text) => String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function makeSnippet(text, terms, maxLen = 220) {
  const clean = stripHtml(text);
  if (!clean) return '';
  const lower = clean.toLowerCase();
  let pos = -1;
  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (pos === -1 || idx < pos)) pos = idx;
  }
  if (pos === -1) return clean.slice(0, maxLen) + (clean.length > maxLen ? '…' : '');
  const start = Math.max(0, pos - 60);
  const end = Math.min(clean.length, start + maxLen);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

function tableExists(db, name) {
  if (!db) return false;
  try {
    return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  } catch {
    return false;
  }
}

export function searchNuOnline({
  db,
  stateDb,
  hasAdditional = false,
  booksMeta,
  authorsUnion,
  pagesUnion,
  categoryCatalogueSql,
  query = '',
  page = 1,
  limit = 50,
}) {
  const cleanQuery = String(query || '').trim();
  const safePage = Math.max(1, Number.isSafeInteger(Number(page)) ? Number(page) : 1);
  const safeLimit = Math.min(100, Math.max(1, Number.isSafeInteger(Number(limit)) ? Number(limit) : 50));
  if (!cleanQuery) {
    return { data: [], total: 0, page: safePage, limit: safeLimit, totalPages: 0 };
  }

  const terms = [...new Set(cleanQuery.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 6);
  const results = [];

  // 1. Search imported NU Online articles / Bahtsul Masail in main library DB
  if (db) {
    const catSql = typeof categoryCatalogueSql === 'function' ? categoryCatalogueSql(hasAdditional) : 'categories';
    const booksSql = typeof booksMeta === 'function' ? booksMeta() : 'books';
    const authorsSql = typeof authorsUnion === 'function' ? authorsUnion() : 'authors';

    const nuCatRows = db.prepare(`SELECT id, name FROM ${catSql} WHERE LOWER(TRIM(name)) = 'nu online' OR LOWER(name) LIKE '%nu online%'`).all();
    const nuCatIds = nuCatRows.map((r) => r.id).filter((id) => Number.isSafeInteger(id));

    const urlByBkid = new Map();
    const importedBkids = [];
    if (tableExists(stateDb, 'nu_online_index')) {
      try {
        for (const row of stateDb.prepare('SELECT imported_bkid, url, published_at FROM nu_online_index WHERE imported_bkid IS NOT NULL').all()) {
          const bkid = Number(row.imported_bkid);
          if (Number.isSafeInteger(bkid) && bkid > 0) {
            importedBkids.push(bkid);
            urlByBkid.set(bkid, { url: row.url || null, publishedAt: row.published_at || null });
          }
        }
      } catch { /* Optional index */ }
    }

    const scopeClauses = [];
    const scopeParams = [];
    if (nuCatIds.length) {
      scopeClauses.push(`b.cat IN (${nuCatIds.map(() => '?').join(',')})`);
      scopeParams.push(...nuCatIds);
    }
    if (importedBkids.length) {
      scopeClauses.push(`b.bkid IN (${importedBkids.map(() => '?').join(',')})`);
      scopeParams.push(...importedBkids);
    }

    if (scopeClauses.length) {
      const nuBooks = db.prepare(`
        SELECT b.bkid, b.bk, b.cat, a.auth AS author_name, c.name AS category_name
        FROM ${booksSql} b
        LEFT JOIN ${authorsSql} a ON b.authno = a.authid
        LEFT JOIN ${catSql} c ON b.cat = c.id
        WHERE ${scopeClauses.join(' OR ')}
      `).all(...scopeParams);

      if (nuBooks.length) {
        const bookMap = new Map(nuBooks.map((b) => [b.bkid, b]));
        const allBkids = [...bookMap.keys()];
        const matched = new Map();

        // Title matches
        for (const book of nuBooks) {
          const titleLower = String(book.bk || '').toLowerCase();
          if (terms.every((t) => titleLower.includes(t))) {
            const extra = urlByBkid.get(book.bkid);
            matched.set(book.bkid, {
              kind: 'article',
              bkid: book.bkid,
              page_id: null,
              part: null,
              page: null,
              title: book.bk,
              author_name: book.author_name || 'Redaksi NU Online',
              category_name: book.category_name || 'NU Online',
              snippet: '',
              url: extra?.url || null,
              publishedAt: extra?.publishedAt || null,
              _titleMatch: 1,
            });
          }
        }

        // Content matches across NU Online books (fast: bounded to NU Online book_ids)
        const pagesSql = typeof pagesUnion === 'function' ? pagesUnion() : (tableExists(db, 'pages') ? 'pages' : null);
        if (pagesSql) {
          const textCol = tableExists(db, 'pages') && db.prepare('PRAGMA table_info(pages)').all().some((c) => c.name === 'nass') ? 'nass' : 'text';
          const likeConds = terms.map(() => `LOWER(COALESCE(${textCol}, '')) LIKE ? ESCAPE '\\'`).join(' AND ');
          const likeParams = terms.map((t) => `%${escapeLike(t)}%`);
          for (let i = 0; i < allBkids.length; i += 400) {
            const chunk = allBkids.slice(i, i + 400);
            const rows = db.prepare(`
              SELECT book_id, id AS page_id, part, page, ${textCol} AS content
              FROM ${pagesSql}
              WHERE book_id IN (${chunk.map(() => '?').join(',')}) AND ${likeConds}
            `).all(...chunk, ...likeParams);

            for (const row of rows) {
              if (matched.has(row.book_id)) {
                const existing = matched.get(row.book_id);
                if (!existing.snippet) {
                  existing.page_id = row.page_id;
                  existing.part = row.part;
                  existing.page = row.page;
                  existing.snippet = makeSnippet(row.content, terms);
                }
                continue;
              }
              const book = bookMap.get(row.book_id);
              if (!book) continue;
              const extra = urlByBkid.get(book.bkid);
              matched.set(row.book_id, {
                kind: 'article',
                bkid: book.bkid,
                page_id: row.page_id,
                part: row.part,
                page: row.page,
                title: book.bk,
                author_name: book.author_name || 'Redaksi NU Online',
                category_name: book.category_name || 'NU Online',
                snippet: makeSnippet(row.content, terms),
                url: extra?.url || null,
                publishedAt: extra?.publishedAt || null,
                _titleMatch: 0,
              });
            }
          }
        }

        for (const item of matched.values()) {
          results.push(item);
        }
      }
    }
  }

  // 2. Search indexed Khutbah NU Online in stateDb
  if (tableExists(stateDb, 'nu_khutbah')) {
    try {
      const conds = terms.map(() => "(LOWER(COALESCE(title,'')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(body,'')) LIKE ? ESCAPE '\\')").join(' AND ');
      const params = terms.flatMap((t) => {
        const pat = `%${escapeLike(t)}%`;
        return [pat, pat];
      });
      const rows = stateDb.prepare(`
        SELECT book_id, url, title, author, published_at, body
        FROM nu_khutbah
        WHERE body IS NOT NULL AND body <> '' AND ${conds}
        ORDER BY published_at DESC, book_id ASC
      `).all(...params);

      const kindLabels = { jumat: 'Khutbah Jumat', fitri: 'Khutbah Idul Fitri', adha: 'Khutbah Idul Adha', nikah: 'Khutbah Nikah' };
      for (const row of rows) {
        const titleLower = String(row.title || '').toLowerCase();
        const titleMatch = terms.every((t) => titleLower.includes(t)) ? 1 : 0;
        const kind = khutbahKind(row.title);
        results.push({
          kind: 'khutbah',
          bkid: row.book_id,
          page_id: null,
          part: null,
          page: null,
          title: row.title,
          author_name: row.author || 'NU Online',
          category_name: kindLabels[kind] || 'Khutbah NU Online',
          language: khutbahLanguage(row.title),
          snippet: makeSnippet(row.body, terms),
          url: row.url || null,
          publishedAt: row.published_at || null,
          _titleMatch: titleMatch,
        });
      }
    } catch { /* Optional khutbah index */ }
  }

  results.sort((a, b) => {
    if (b._titleMatch !== a._titleMatch) return b._titleMatch - a._titleMatch;
    if (a.publishedAt && b.publishedAt && a.publishedAt !== b.publishedAt) return b.publishedAt.localeCompare(a.publishedAt);
    return String(a.title || '').localeCompare(String(b.title || ''), 'id');
  });

  const total = results.length;
  const totalPages = total > 0 ? Math.ceil(total / safeLimit) : 0;
  const offset = (safePage - 1) * safeLimit;
  const data = results.slice(offset, offset + safeLimit).map(({ _titleMatch, ...rest }) => rest);

  return { data, total, page: safePage, limit: safeLimit, totalPages };
}

export function registerNuOnlineSearch(app, deps) {
  app.get('/api/search_nu_online', (req, res) => {
    const db = deps.getDb?.();
    const stateDb = deps.getStateDb?.();
    if (!db && !stateDb) return res.status(503).json({ error: 'Database belum tersedia.' });
    try {
      const q = String(req.query.q || '').trim();
      const page = parseInt(req.query.page, 10) || 1;
      const limit = parseInt(req.query.limit, 10) || 50;
      const result = searchNuOnline({
        db,
        stateDb,
        hasAdditional: Boolean(deps.hasAdditional?.()),
        booksMeta: deps.booksMeta,
        authorsUnion: deps.authorsUnion,
        pagesUnion: deps.pagesUnion,
        categoryCatalogueSql: deps.categoryCatalogueSql,
        query: q,
        page,
        limit,
      });
      res.json({ ...result, error: null });
    } catch (error) {
      res.status(error.status || 500).json({ error: error.message });
    }
  });
}
