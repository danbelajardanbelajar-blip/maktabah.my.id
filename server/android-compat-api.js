/**
 * Registers legacy Android Maktabah compatibility endpoints (/api.php and /api_android/search.php)
 * so Mafatihul Akhyar clients can browse categories, books, search, and read pages.
 */
export function registerAndroidCompatApi(app, deps) {
  const {
    getDb,
    hasAdditional,
    booksMeta,
    authorsUnion,
    pagesUnion,
    categoryCatalogueSql,
    buildFtsMatch,
    buildLikeMatch,
    searchPagesOffThread,
    addSearchResultCategories,
  } = deps;

  app.get('/api.php', (req, res) => {
    const db = getDb();
    if (!db) {
      return res.status(503).json({ error: 'Database belum tersedia.' });
    }

    const action = String(req.query.action || '').trim();
    const additional = hasAdditional();

    try {
      if (action === 'categories') {
        const rows = db.prepare(`
          SELECT c.id, c.name, COUNT(b.bkid) AS book_count
          FROM ${categoryCatalogueSql(additional)} c
          LEFT JOIN ${booksMeta()} b ON b.cat = c.id
          GROUP BY c.id, c.name
          ORDER BY c.name ASC
        `).all();
        return res.json({
          data: rows.map((r) => ({
            id: String(r.id),
            name: r.name,
            book_count: Number(r.book_count || 0),
          })),
        });
      }

      if (action === 'books') {
        const catId = parseInt(req.query.cat, 10);
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 24));
        const offset = (page - 1) * limit;

        const where = Number.isFinite(catId) ? 'WHERE b.cat = ?' : '';
        const params = Number.isFinite(catId) ? [catId] : [];

        const totalRow = db.prepare(`SELECT COUNT(*) AS total FROM ${booksMeta()} b ${where}`).get(...params);
        const total = Number(totalRow?.total || 0);
        const rows = db.prepare(`
          SELECT b.bkid, b.bk AS title, a.auth AS author, c.name AS category_name
          FROM ${booksMeta()} b
          LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
          LEFT JOIN ${categoryCatalogueSql(additional)} c ON b.cat = c.id
          ${where}
          ORDER BY b.bk ASC
          LIMIT ? OFFSET ?
        `).all(...params, limit, offset);

        return res.json({
          data: rows.map((r) => ({
            bkid: String(r.bkid),
            title: r.title || '',
            author: r.author || null,
            category_name: r.category_name || null,
          })),
          total,
          page,
          limit,
          total_pages: Math.max(1, Math.ceil(total / limit)),
        });
      }

      if (action === 'latest') {
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 12));
        const rows = db.prepare(`
          SELECT b.bkid, b.bk AS title, a.auth AS author, c.name AS category_name
          FROM ${booksMeta()} b
          LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
          LEFT JOIN ${categoryCatalogueSql(additional)} c ON b.cat = c.id
          WHERE b.bk IS NOT NULL AND TRIM(b.bk) <> ''
          ORDER BY b.bkid DESC
          LIMIT ?
        `).all(limit);

        return res.json({
          data: rows.map((r) => ({
            bkid: String(r.bkid),
            title: r.title || '',
            author: r.author || null,
            category_name: r.category_name || null,
          })),
        });
      }

      if (action === 'search_books') {
        const rawQ = String(req.query.q || '').trim();
        if (!rawQ) {
          return res.json({ data: [], total: 0, page: 1, limit: 24, total_pages: 1 });
        }
        const likeQuery = buildLikeMatch(rawQ);
        const rows = db.prepare(`
          SELECT b.bkid, b.bk AS title, a.auth AS author, c.name AS category_name
          FROM ${booksMeta()} b
          LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
          LEFT JOIN ${categoryCatalogueSql(additional)} c ON b.cat = c.id
          WHERE b.bk LIKE ?
          ORDER BY b.bk ASC
          LIMIT 50
        `).all(`%${likeQuery}%`);

        return res.json({
          data: rows.map((r) => ({
            bkid: String(r.bkid),
            title: r.title || '',
            author: r.author || null,
            category_name: r.category_name || null,
          })),
          total: rows.length,
          page: 1,
          limit: 50,
          total_pages: 1,
        });
      }

      if (action === 'content') {
        const bookId = parseInt(req.query.bkid, 10);
        if (!Number.isFinite(bookId)) {
          return res.status(400).json({ error: 'Parameter bkid tidak valid.' });
        }

        const requestedJuz = Math.max(1, parseInt(req.query.juz, 10) || 1);
        const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
        const pTable = pagesUnion();

        const juzList = db.prepare(`
          SELECT DISTINCT COALESCE(part, 1) AS part
          FROM ${pTable}
          WHERE book_id = ?
          ORDER BY part ASC
        `).all(bookId);

        const totalJuz = Math.max(1, juzList.length);
        const targetJuz = juzList.some((j) => Number(j.part) === requestedJuz)
          ? requestedJuz
          : Number(juzList[0]?.part || 1);

        const countRow = db.prepare(`
          SELECT COUNT(*) AS cnt
          FROM ${pTable}
          WHERE book_id = ? AND COALESCE(part, 1) = ?
        `).get(bookId, targetJuz);
        const totalPages = Math.max(1, Number(countRow?.cnt || 1));
        const safePage = Math.min(requestedPage, totalPages);

        const row = db.prepare(`
          SELECT id, COALESCE(part, 1) AS part, page, nass
          FROM ${pTable}
          WHERE book_id = ? AND COALESCE(part, 1) = ?
          ORDER BY id ASC
          LIMIT 1 OFFSET ?
        `).get(bookId, targetJuz, safePage - 1);

        return res.json({
          bkid: String(bookId),
          juz: targetJuz,
          total_juz: totalJuz,
          page: safePage,
          total_pages: totalPages,
          page_number: row?.page ?? safePage,
          content: row?.nass ?? '',
        });
      }

      return res.status(400).json({ error: 'Unknown action' });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });

  app.get('/api_android/search.php', async (req, res) => {
    const db = getDb();
    if (!db) {
      return res.status(503).json({ error: 'Database belum tersedia.' });
    }

    const rawQ = String(req.query.q || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 15;
    const additional = hasAdditional();

    if (!rawQ) {
      return res.json({
        query: '',
        books: { data: [] },
        content: { data: [], next_page: null },
      });
    }

    try {
      let bookMatches = [];
      if (page === 1) {
        const likeQuery = buildLikeMatch(rawQ);
        bookMatches = db.prepare(`
          SELECT b.bkid, b.bk AS title, a.auth AS author, c.name AS category_name
          FROM ${booksMeta()} b
          LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
          LEFT JOIN ${categoryCatalogueSql(additional)} c ON b.cat = c.id
          WHERE b.bk LIKE ?
          ORDER BY b.bk ASC
          LIMIT 10
        `).all(`%${likeQuery}%`).map((r) => ({
          bkid: String(r.bkid),
          title: r.title || '',
          author: r.author || null,
          category_name: r.category_name || null,
        }));
      }

      const { exactPhrase, andMatch } = buildFtsMatch(rawQ);
      let contentMatches = [];
      let nextPage = null;

      if (exactPhrase) {
        const found = await searchPagesOffThread(db, {
          exactPhrase,
          andMatch,
          page,
          limit,
          catIds: [],
          bookId: null,
          bookIds: [],
          additional,
          excludedBookIds: [],
          scope: null,
        });
        const enriched = addSearchResultCategories(db, found.results || [], additional);
        // The app opens a hit through action=content, whose page is the position inside the volume, not the printed number.
        const position = db.prepare(`SELECT COUNT(*) AS n FROM ${pagesUnion()} WHERE book_id = ? AND COALESCE(part, 1) = ? AND id <= ?`);
        contentMatches = enriched.map((item) => ({
          bkid: String(item.book_id),
          match_juz: Number(item.part || 1),
          match_page: Math.max(1, position.get(item.book_id, item.part ?? 1, item.page_id).n),
          title: item.book_name || '',
          author: null,
          category_name: item.category_name || null,
          snippet: item.snippet || '',
        }));
        if (page * limit < Number(found.total || 0)) {
          nextPage = page + 1;
        }
      }

      return res.json({
        query: rawQ,
        books: { data: bookMatches },
        content: { data: contentMatches, next_page: nextPage },
      });
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  });
}
