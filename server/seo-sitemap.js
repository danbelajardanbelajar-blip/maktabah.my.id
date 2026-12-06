import { buildSitemapXml } from './seo-foundation.js';
import { resolveStartPage } from './seo-books.js';
import { cleanText, DEFAULT_SITE_URL, normalizeSiteUrl, slugifyTitle } from './seo-utils.js';

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build a Sitemap Index XML document listing sub-sitemaps.
 * @param {string} siteUrl
 * @param {string[]} paths
 * @returns {string}
 */
export function buildSitemapIndexXml(siteUrl = DEFAULT_SITE_URL, paths = []) {
  const base = normalizeSiteUrl(siteUrl);
  const body = paths
    .map((p) => `  <sitemap>\n    <loc>${escapeXml(`${base}${p}`)}</loc>\n  </sitemap>`)
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    body,
    '</sitemapindex>',
    '',
  ].join('\n');
}

const BOOKS_PER_SITEMAP = 40_000;
const BOOK_CACHE_MS = 5 * 60 * 1000;
const FIRST_BOOK_SITEMAP = '/sitemap-books.xml';
const COLLECTION_SITEMAP = '/sitemap-bahtsul.xml';
const MIN_COLLECTION_TEXT = 150;
// Bahtsul Masail, LBM decisions, ibarat, NU Online articles and muktamar results.
const DEFAULT_COLLECTION_CATEGORY_IDS = [308, 321, 330, 335, 336];

function parseCategoryIds(raw) {
  const ids = String(raw ?? '').split(',').map((v) => Number(v.trim())).filter((v) => Number.isSafeInteger(v) && v > 0);
  return ids.length ? ids : DEFAULT_COLLECTION_CATEGORY_IDS;
}

export function registerSitemapRoutes(app, {
  getDb,
  booksMeta,
  getRowaDb,
  authorService,
  isMaintenance,
  siteUrl,
  pagesUnion,
  titlesUnion,
  collectionCategoryIds = parseCategoryIds(process.env.COLLECTION_CATEGORY_IDS),
}) {
  const base = normalizeSiteUrl(siteUrl || process.env.SITE_URL);
  const cache = new Map();
  let bookCache;

  function assertReady(db) {
    if (isMaintenance?.()) {
      const err = new Error('Maintenance');
      err.status = 503;
      throw err;
    }
    if (!db) {
      const err = new Error('Database unavailable');
      err.status = 503;
      throw err;
    }
  }

  function respondXml(res, builder, cacheControl = 'public, max-age=3600') {
    try {
      const xml = builder();
      if (xml === undefined) return res.sendStatus(404);
      return res.status(200)
        .set('Cache-Control', cacheControl)
        .type('application/xml; charset=utf-8')
        .send(xml);
    } catch (error) {
      return res.status(error.status || 503)
        .set('Retry-After', '60')
        .set('Cache-Control', 'no-store')
        .type('text/plain; charset=utf-8')
        .send('Sitemap sementara tidak tersedia');
    }
  }

  function sendXml(res, key, builder) {
    return respondXml(res, () => {
      if (!cache.has(key)) cache.set(key, builder());
      return cache.get(key);
    });
  }

  function getBookSitemaps(db) {
    assertReady(db);
    const now = Date.now();
    if (bookCache?.db === db && now < bookCache.expiresAt) return bookCache.files;

    const books = db.prepare(`SELECT bkid, bk, cat FROM ${booksMeta()}`).all();
    const collectionCats = new Set(collectionCategoryIds);
    const canResolve = typeof pagesUnion === 'function' && typeof titlesUnion === 'function';
    const seen = new Set();
    const urls = [];
    const collectionUrls = [];
    for (const { bkid, bk, cat } of books) {
      if (!Number.isSafeInteger(bkid) || bkid < 1 || seen.has(bkid)) continue;
      // The catalogue union lists the main database before additional editions with the same ID.
      seen.add(bkid);
      if (!cleanText(bk)) continue;
      if (canResolve && collectionCats.has(cat)) {
        // Collection entries are the content itself: list the reading URL as the single canonical URL.
        const start = resolveStartPage(db, { pagesUnion, titlesUnion }, bkid);
        if (start && start.textLength >= MIN_COLLECTION_TEXT) {
          collectionUrls.push({ bkid, loc: `${base}/baca/${bkid}/${start.id}` });
          continue;
        }
      }
      urls.push({ bkid, loc: `${base}/kitab/${bkid}-${slugifyTitle(bk)}` });
    }
    urls.sort((a, b) => a.bkid - b.bkid);
    collectionUrls.sort((a, b) => a.bkid - b.bkid);

    const files = new Map();
    const total = Math.max(1, Math.ceil(urls.length / BOOKS_PER_SITEMAP));
    for (let page = 0; page < total; page++) {
      const path = page === 0 ? FIRST_BOOK_SITEMAP : `/sitemap-books-${page + 1}.xml`;
      const start = page * BOOKS_PER_SITEMAP;
      files.set(path, buildSitemapXml(base, urls.slice(start, start + BOOKS_PER_SITEMAP)));
    }
    if (collectionUrls.length) files.set(COLLECTION_SITEMAP, buildSitemapXml(base, collectionUrls));
    bookCache = { db, expiresAt: now + BOOK_CACHE_MS, files };
    return files;
  }

  app.get('/sitemap.xml', (_req, res) => respondXml(res, () => {
    const db = getDb();
    const bookFiles = db && !isMaintenance?.() ? getBookSitemaps(db) : bookCache?.files;
    return buildSitemapIndexXml(base, [
      '/sitemap-static.xml',
      ...(bookFiles?.keys() ?? [FIRST_BOOK_SITEMAP]),
      '/sitemap-authors.xml',
      '/sitemap-rowa.xml',
      '/sitemap-categories.xml',
    ]);
  }, 'public, no-cache'));

  app.get('/sitemap-static.xml', (_req, res) => {
    return sendXml(res, 'static', () =>
      buildSitemapXml(base, [
        { loc: `${base}/`, changefreq: 'daily', priority: '1.0' },
        { loc: `${base}/katalog`, changefreq: 'daily', priority: '0.9' },
        { loc: `${base}/kutub-hadis`, changefreq: 'weekly', priority: '0.9' },
        { loc: `${base}/penulis`, changefreq: 'weekly', priority: '0.8' },
        { loc: `${base}/perawi`, changefreq: 'weekly', priority: '0.8' },
        { loc: `${base}/privacy-policy`, changefreq: 'monthly', priority: '0.3' },
      ])
    );
  });

  app.get(/^\/sitemap-(?:books(?:-[1-9]\d*)?|bahtsul)\.xml$/, (req, res) =>
    respondXml(res, () => getBookSitemaps(getDb()).get(req.path), 'public, no-cache')
  );

  app.get('/sitemap-authors.xml', (_req, res) => {
    return sendXml(res, 'authors', () => {
      assertReady(getDb());
      const resAuthors = authorService.authorList({ sort: 'name', limit: '50', page: '1' });
      const curated = (resAuthors.data || [])
        .filter((a) => a.workCount > 0 && a.hasBiography)
        .slice(0, 15);
      const list = curated.length >= 5 ? curated : (resAuthors.data || []).filter((a) => a.workCount > 0).slice(0, 15);
      const urls = list.map((a) => ({
        loc: `${base}/penulis/${a.id}-${slugifyTitle(a.name, 'penulis')}`,
        changefreq: 'monthly',
        priority: '0.7',
      }));
      return buildSitemapXml(base, urls);
    });
  });

  app.get('/sitemap-rowa.xml', (_req, res) => {
    return sendXml(res, 'rowa', () => {
      const rowaDb = getRowaDb();
      assertReady(rowaDb);
      const rows = rowaDb.prepare(`
        SELECT id, Name, A_esm, IsoName
        FROM rowa
        WHERE length(trim(coalesce(AQUAL, ''))) > 80
        ORDER BY id ASC
        LIMIT 15
      `).all();
      const fallback = rows.length
        ? rows
        : rowaDb.prepare('SELECT id, Name, A_esm, IsoName FROM rowa ORDER BY id ASC LIMIT 15').all();
      const urls = fallback.map((r) => {
        const name = cleanText(r.A_esm || r.Name || r.IsoName) || `Perawi ${r.id}`;
        return {
          loc: `${base}/perawi/${r.id}-${slugifyTitle(name, 'perawi')}`,
          changefreq: 'monthly',
          priority: '0.6',
        };
      });
      return buildSitemapXml(base, urls);
    });
  });

  app.get('/sitemap-categories.xml', (_req, res) => {
    return sendXml(res, 'categories', () => {
      const db = getDb();
      assertReady(db);
      const cats = db.prepare(`
        SELECT c.id, c.name, COUNT(b.bkid) as book_count
        FROM main.categories c
        JOIN ${booksMeta()} b ON b.cat = c.id
        GROUP BY c.id, c.name
        HAVING book_count > 0
        ORDER BY book_count DESC, c.id ASC
        LIMIT 8
      `).all();
      const known = new Set(cats.map((c) => c.id));
      const wanted = collectionCategoryIds.filter((id) => !known.has(id));
      if (wanted.length) {
        const extra = db.prepare(`
          SELECT c.id, c.name, COUNT(b.bkid) as book_count
          FROM main.categories c
          JOIN ${booksMeta()} b ON b.cat = c.id
          WHERE c.id IN (${wanted.map(() => '?').join(',')})
          GROUP BY c.id, c.name
          HAVING book_count > 0
          ORDER BY c.id ASC
        `).all(...wanted);
        cats.push(...extra);
      }
      const urls = cats.map((c) => ({
        loc: `${base}/kategori/${c.id}-${slugifyTitle(c.name, 'kategori')}`,
        changefreq: 'weekly',
        priority: '0.7',
      }));
      return buildSitemapXml(base, urls);
    });
  });

  return { invalidate: () => {
    cache.clear();
    bookCache = undefined;
  } };
}
