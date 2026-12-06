import {
  DEFAULT_SITE_URL,
  normalizeSiteUrl,
  slugifyTitle,
  escapeHtml,
  cleanText,
  renderUnavailableHtml,
  renderSeoPage,
} from './seo-utils.js';

export { slugifyTitle };

const MIN_START_TEXT = 150;
const MIN_TOC_START_TEXT = 60;
const ARABIC_LETTER_RE = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/g;
const LATIN_LETTER_RE = /[A-Za-z]/g;

/**
 * Choose the script/direction attributes of a text run from its dominant letters.
 * @param {string} text
 * @returns {{ lang: string, dir: 'rtl' | 'ltr' }}
 */
export function detectTextDirection(text) {
  const value = String(text ?? '');
  const arabic = (value.match(ARABIC_LETTER_RE) || []).length;
  const latin = (value.match(LATIN_LETTER_RE) || []).length;
  return arabic >= latin && arabic > 0 ? { lang: 'ar', dir: 'rtl' } : { lang: 'id', dir: 'ltr' };
}

/**
 * Find the first page worth reading: the first table-of-contents target, else the
 * first of the opening pages with enough text, else the very first page.
 * Shared by the book page, the reader redirect, and the sitemaps so every URL agrees.
 * @returns {{ id: number, excerpt: string, textLength: number } | null}
 */
export function resolveStartPage(db, { pagesUnion, titlesUnion }, bookId) {
  const readPage = (pageId) => {
    const row = db.prepare(`SELECT p.id, substr(p.nass, 1, 3000) AS nass FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id = ? LIMIT 1`).get(bookId, pageId);
    if (!row) return null;
    const text = cleanText(row.nass);
    return { id: row.id, excerpt: cleanText(text, 400), textLength: text.length };
  };
  try {
    const tocRow = db.prepare(`SELECT t.id FROM ${titlesUnion()} t WHERE t.book_id = ? AND t.id > 0 ORDER BY t.id ASC LIMIT 1`).get(bookId);
    if (tocRow) {
      const page = readPage(tocRow.id);
      if (page && page.textLength >= MIN_TOC_START_TEXT) return page;
    }
    const opening = db.prepare(`SELECT p.id, substr(p.nass, 1, 3000) AS nass FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id ASC LIMIT 6`).all(bookId);
    if (!opening.length) return null;
    const pages = opening.map((row) => {
      const text = cleanText(row.nass);
      return { id: row.id, excerpt: cleanText(text, 400), textLength: text.length };
    });
    return pages.find((page) => page.textLength >= MIN_START_TEXT) || pages[0];
  } catch {
    return null;
  }
}

/**
 * Create a side-effect-free, cacheable service for reading public book SEO metadata.
 */
export function createBookSeoService({
  getDb,
  booksMeta,
  authorsUnion,
  pagesUnion,
  titlesUnion,
  getAuthorProfiles,
  isMaintenance,
  maxCacheEntries = 500,
}) {
  const cache = new Map();

  function invalidate() {
    cache.clear();
  }

  function getBookDetail(rawId) {
    const bookId = Number(rawId);
    if (!Number.isSafeInteger(bookId) || bookId <= 0) return null;

    if (isMaintenance?.()) {
      const err = new Error('Perpustakaan sedang dalam pemeliharaan atau transfer data.');
      err.status = 503;
      throw err;
    }

    const db = getDb();
    if (!db) {
      const err = new Error('Database perpustakaan sementara tidak tersedia.');
      err.status = 503;
      throw err;
    }

    if (cache.has(bookId)) {
      return cache.get(bookId);
    }

    let row;
    try {
      row = db.prepare(`
        SELECT b.bkid, b.bk, b.cat, b.inf as book_inf, b.betaka,
               c.name as category, a.auth, a.HigriD, a.AD
        FROM ${booksMeta()} b
        LEFT JOIN main.categories c ON b.cat = c.id
        LEFT JOIN ${authorsUnion()} a ON b.authno = a.authid
        WHERE b.bkid = ?
        LIMIT 1
      `).get(bookId);
    } catch (error) {
      const err = new Error(error.message || 'Gagal membaca database kitab.');
      err.status = 503;
      throw err;
    }

    if (!row) return null;

    let totalPages = 0;
    try {
      const countRow = db.prepare(`SELECT COUNT(*) as total_pages FROM ${pagesUnion()} p WHERE p.book_id = ?`).get(bookId);
      totalPages = countRow ? Number(countRow.total_pages) || 0 : 0;
    } catch {
      totalPages = 0;
    }

    let toc = [];
    let tocTotal = 0;
    try {
      toc = db.prepare(`SELECT id, lvl, sub, tit FROM ${titlesUnion()} t WHERE t.book_id = ? ORDER BY t.id ASC LIMIT 40`).all(bookId);
      const tocCountRow = db.prepare(`SELECT COUNT(*) as total FROM ${titlesUnion()} t WHERE t.book_id = ?`).get(bookId);
      tocTotal = tocCountRow ? Number(tocCountRow.total) || toc.length : toc.length;
    } catch {
      toc = [];
      tocTotal = 0;
    }

    let authorProfiles = [];
    try {
      authorProfiles = getAuthorProfiles ? (getAuthorProfiles(bookId, row.bk) || []) : [];
    } catch {
      authorProfiles = [];
    }

    const slug = slugifyTitle(row.bk);
    const startPage = resolveStartPage(db, { pagesUnion, titlesUnion }, bookId);
    const detail = {
      bkid: row.bkid,
      title: cleanText(row.bk) || `Kitab #${row.bkid}`,
      category: cleanText(row.category),
      categoryId: row.cat ?? null,
      author: cleanText(row.auth),
      authorDeathHijri: row.HigriD || null,
      authorDeathAd: row.AD || null,
      authorProfiles,
      summary: cleanText(row.betaka || row.book_inf, 1200),
      totalPages,
      toc: toc.map((item) => ({
        id: item.id,
        lvl: Number(item.lvl) || 1,
        title: cleanText(item.tit, 180),
      })).filter((item) => item.title),
      tocTotal,
      slug,
      canonicalPath: `/kitab/${row.bkid}-${slug}`,
      startPageId: startPage?.id ?? null,
      startExcerpt: startPage?.excerpt || '',
      readPath: startPage ? `/baca/${row.bkid}/${startPage.id}` : `/baca/${row.bkid}`,
      language: detectTextDirection(cleanText(row.bk)).lang,
    };

    if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(bookId, detail);
    return detail;
  }

  function getBookPage(rawBookId, rawPageId) {
    const book = getBookDetail(rawBookId);
    if (!book) return null;

    const db = getDb();
    let current = null;
    try {
      if (rawPageId !== undefined && rawPageId !== null) {
        const pageId = Number(rawPageId);
        if (!Number.isSafeInteger(pageId) || pageId <= 0) return { book, current: null, prev: null, next: null };
        current = db.prepare(`SELECT id, part, page, nass FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id = ? LIMIT 1`).get(book.bkid, pageId) || null;
      } else {
        current = db.prepare(`SELECT id, part, page, nass FROM ${pagesUnion()} p WHERE p.book_id = ? ORDER BY p.id ASC LIMIT 1`).get(book.bkid) || null;
      }
      if (!current) return { book, current: null, prev: null, next: null };

      const prev = db.prepare(`SELECT id, part, page FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id < ? ORDER BY p.id DESC LIMIT 1`).get(book.bkid, current.id) || null;
      const next = db.prepare(`SELECT id, part, page FROM ${pagesUnion()} p WHERE p.book_id = ? AND p.id > ? ORDER BY p.id ASC LIMIT 1`).get(book.bkid, current.id) || null;
      return { book, current, prev, next };
    } catch (error) {
      const err = new Error(error.message || 'Gagal membaca halaman kitab.');
      err.status = 503;
      throw err;
    }
  }

  return { getBookDetail, getBookPage, invalidate };
}

/**
 * Render standalone, crawler-friendly HTML for a public book detail page.
 */
export function renderBookHtml(book, { siteUrl = DEFAULT_SITE_URL } = {}) {
  const base = normalizeSiteUrl(siteUrl);
  const canonicalUrl = `${base}${book.canonicalPath}`;
  const linkedAuthor = book.authorProfiles?.[0];
  const authorLabel = book.author || (linkedAuthor?.name ? cleanText(linkedAuthor.name) : '');
  const authorHref = linkedAuthor?.id ? `/penulis/${linkedAuthor.id}-${slugifyTitle(linkedAuthor.name, 'penulis')}` : '';
  const categoryHref = book.category && book.categoryId != null
    ? `/kategori/${book.categoryId}-${slugifyTitle(book.category, 'kategori')}`
    : '';

  const descriptionParts = [
    `Baca kitab ${book.title}`,
    authorLabel ? `karya ${authorLabel}` : '',
    book.category ? `kategori ${book.category}` : '',
    book.totalPages ? `(${book.totalPages.toLocaleString('id-ID')} halaman)` : '',
    'secara gratis di al Maktabah as Sunniyyah.',
  ].filter(Boolean);
  const description = cleanText(descriptionParts.join(' '), 160);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Book',
        name: book.title,
        url: canonicalUrl,
        inLanguage: book.language || 'ar',
        ...(authorLabel ? { author: { '@type': 'Person', name: authorLabel, ...(authorHref ? { url: `${base}${authorHref}` } : {}) } } : {}),
        ...(book.category ? { genre: book.category } : {}),
        ...(book.totalPages > 0 ? { numberOfPages: book.totalPages } : {}),
        isPartOf: {
          '@type': 'WebSite',
          name: 'al Maktabah as Sunniyyah',
          url: `${base}/`,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Beranda', item: `${base}/` },
          { '@type': 'ListItem', position: 2, name: 'Katalog Kitab', item: `${base}/katalog` },
          ...(categoryHref ? [{ '@type': 'ListItem', position: 3, name: book.category, item: `${base}${categoryHref}` }] : []),
          { '@type': 'ListItem', position: categoryHref ? 4 : 3, name: book.title, item: canonicalUrl },
        ],
      },
    ],
  };

  const tocHtml = book.toc.length
    ? `<section class="card" aria-labelledby="toc-heading">
        <h2 id="toc-heading">Daftar Isi${book.tocTotal > book.toc.length ? ` (menampilkan ${book.toc.length} dari ${book.tocTotal} bab)` : ''}</h2>
        <ol class="toc-list">
          ${book.toc.map((item) => `<li class="toc-lvl-${Math.min(4, Math.max(1, item.lvl))}" dir="auto">${item.id > 0 ? `<a href="/baca/${escapeHtml(book.bkid)}/${escapeHtml(item.id)}" style="color:#047857;text-decoration:none">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</li>`).join('\n          ')}
        </ol>
      </section>`
    : '';

  const excerptHtml = book.startExcerpt
    ? `<section class="card" aria-labelledby="excerpt-heading">
        <h2 id="excerpt-heading">Cuplikan Awal Teks</h2>
        <p class="summary" dir="auto" lang="${escapeHtml(detectTextDirection(book.startExcerpt).lang)}">${escapeHtml(book.startExcerpt)}</p>
        <p style="margin:12px 0 0"><a href="${escapeHtml(book.readPath)}">Lanjutkan membaca →</a></p>
      </section>`
    : '';

  const summaryHtml = book.summary
    ? `<section class="card" aria-labelledby="info-heading">
        <h2 id="info-heading">Keterangan Kitab</h2>
        <p class="summary" dir="auto">${escapeHtml(book.summary)}</p>
      </section>`
    : '';

  const authorCell = authorHref
    ? `<a href="${escapeHtml(authorHref)}" dir="auto">${escapeHtml(authorLabel)}</a>`
    : `<span dir="auto">${escapeHtml(authorLabel || 'Belum tercatat')}</span>`;

  const categoryCell = categoryHref
    ? `<a href="${escapeHtml(categoryHref)}" dir="auto">${escapeHtml(book.category)}</a>`
    : `<span dir="auto">${escapeHtml(book.category || 'Umum')}</span>`;

  const bodyHtml = `
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="/">Beranda</a><span>/</span>
        <a href="/katalog">Katalog Kitab</a><span>/</span>
        ${categoryHref ? `<a href="${escapeHtml(categoryHref)}" dir="auto">${escapeHtml(book.category)}</a><span>/</span>` : ''}
        <span dir="auto">${escapeHtml(book.title)}</span>
      </nav>
      <article class="card">
        <h1 dir="auto">${escapeHtml(book.title)}</h1>
        <div class="meta">
          <div class="meta-item"><strong>Penulis</strong>${authorCell}</div>
          <div class="meta-item"><strong>Kategori</strong>${categoryCell}</div>
          <div class="meta-item"><strong>Jumlah Halaman</strong><span>${book.totalPages > 0 ? escapeHtml(book.totalPages.toLocaleString('id-ID')) : 'Belum tersedia'}</span></div>
          <div class="meta-item"><strong>ID Kitab</strong><span>#${escapeHtml(book.bkid)}</span></div>
        </div>
        <div class="actions">
          <a class="btn-read" href="${escapeHtml(book.readPath || `/baca/${book.bkid}`)}">Baca Kitab</a>
          <a class="btn-secondary" href="/#/read/${escapeHtml(book.bkid)}">Pembaca Interaktif</a>
          <a class="btn-secondary" href="/katalog">Jelajahi Katalog</a>
        </div>
      </article>
      ${summaryHtml}
      ${excerptHtml}
      ${tocHtml}`;

  return renderSeoPage({
    title: book.title,
    description,
    canonicalUrl,
    ogType: 'book',
    siteUrl: base,
    jsonLd,
    bodyHtml,
  });
}

function formatPageParagraphs(nass) {
  const normalized = String(nass ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r\n?/g, '\n');
  const lines = normalized
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!lines.length) return '<p dir="auto">Halaman ini tidak memiliki teks.</p>';
  return lines.map((line) => {
    const { lang, dir } = detectTextDirection(line);
    const style = lang === 'ar' ? 'font-size:20px;line-height:2;margin:0 0 14px' : 'font-size:17px;line-height:1.8;margin:0 0 14px';
    return `<p dir="${dir}" lang="${lang}" style="${style}">${escapeHtml(line)}</p>`;
  }).join('\n        ');
}

export function renderBookReadHtml({ book, current, prev, next }, siteUrl = DEFAULT_SITE_URL) {
  const base = normalizeSiteUrl(siteUrl);
  const canonicalUrl = `${base}/baca/${book.bkid}/${current.id}`;
  const bookUrl = `${base}/kitab/${book.bkid}-${book.slug}`;
  const categoryHref = book.categoryId && book.category ? `/kategori/${book.categoryId}-${slugifyTitle(book.category)}` : null;
  const part = Number(current.part) || 0;
  const pageNo = Number(current.page) || 0;
  const pageLabel = part > 0 && pageNo > 0
    ? `Juz ${part}, Halaman ${pageNo}`
    : pageNo > 0 ? `Halaman ${pageNo}` : `Bagian ${current.id}`;
  const snippetDesc = cleanText(current.nass, 160) || `${book.title} — ${pageLabel}`;

  const navButtons = `
        <div class="actions" style="justify-content:space-between;align-items:center">
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            ${prev ? `<a class="btn-secondary" href="/baca/${escapeHtml(book.bkid)}/${escapeHtml(prev.id)}">← Halaman Sebelumnya</a>` : '<span class="btn-secondary" style="opacity:.45">← Awal Kitab</span>'}
            ${next ? `<a class="btn-read" href="/baca/${escapeHtml(book.bkid)}/${escapeHtml(next.id)}">Halaman Berikutnya →</a>` : '<span class="btn-secondary" style="opacity:.45">Akhir Kitab</span>'}
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn-secondary" href="/#/read/${escapeHtml(book.bkid)}/${escapeHtml(current.id)}">Pembaca Interaktif</a>
            <a class="btn-secondary" href="/kitab/${escapeHtml(book.bkid)}-${escapeHtml(book.slug)}">Info Kitab</a>
          </div>
        </div>`;

  const tocHtml = book.toc.length
    ? `<section class="card" aria-labelledby="toc-heading">
        <h2 id="toc-heading">Daftar Isi (${escapeHtml(book.tocTotal.toLocaleString('id-ID'))} bab)</h2>
        <ol class="toc-list">
          ${book.toc.map((item) => `<li class="toc-lvl-${Math.min(4, Math.max(1, item.lvl))}" dir="auto">${item.id > 0 ? `<a href="/baca/${escapeHtml(book.bkid)}/${escapeHtml(item.id)}" style="color:#047857;text-decoration:none">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</li>`).join('\n          ')}
        </ol>
      </section>`
    : '';

  const bodyHtml = `
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="/">Beranda</a><span>/</span>
        <a href="/katalog">Katalog Kitab</a><span>/</span>
        ${categoryHref ? `<a href="${escapeHtml(categoryHref)}" dir="auto">${escapeHtml(book.category)}</a><span>/</span>` : ''}
        <a href="${escapeHtml(bookUrl)}" dir="auto">${escapeHtml(book.title)}</a><span>/</span>
        <span>${escapeHtml(pageLabel)}</span>
      </nav>
      <article class="card">
        <h1 dir="auto">${escapeHtml(book.title)}</h1>
        <p style="margin:0 0 12px;color:#475569;font-size:14px">${book.author ? `Penulis: <strong dir="auto">${escapeHtml(book.author)}</strong> · ` : ''}${escapeHtml(pageLabel)}</p>
        ${navButtons}
      </article>
      <section class="card" aria-label="Isi halaman kitab">
        ${formatPageParagraphs(current.nass)}
      </section>
      <div class="card">${navButtons}</div>
      ${tocHtml}`;

  return renderSeoPage({
    title: `${book.title} (${pageLabel})`,
    description: snippetDesc,
    canonicalUrl,
    ogType: 'article',
    siteUrl: base,
    bodyHtml,
  });
}

/**
 * Register public /kitab/:idSlug and /baca/:bookId(/:pageId) SEO routes with strict 301/404/503 semantics.
 */
export function registerBookSeoRoutes(app, { service, siteUrl } = {}) {
  const canonicalBase = normalizeSiteUrl(siteUrl || process.env.SITE_URL);

  const handleRead = (req, res, next) => {
    if (!/^[1-9]\d*$/.test(req.params.bookId || '')) return next();
    if (req.params.pageId !== undefined && !/^[1-9]\d*$/.test(req.params.pageId)) return next();

    if (req.params.pageId === undefined) {
      // /baca/:bookId is an alias of the first useful page: consolidate it with a 301.
      let book;
      try {
        book = service.getBookDetail(req.params.bookId);
      } catch (error) {
        return res.status(error.status || 503)
          .type('html')
          .set('Cache-Control', 'no-store')
          .send(renderUnavailableHtml(error.message));
      }
      if (!book) return next();
      if (book.startPageId) return res.redirect(301, book.readPath);
    }

    let result;
    try {
      result = service.getBookPage(req.params.bookId, req.params.pageId);
    } catch (error) {
      return res.status(error.status || 503)
        .type('html')
        .set('Cache-Control', 'no-store')
        .send(renderUnavailableHtml(error.message));
    }
    if (!result || !result.book || !result.current) return next();

    res.set('Cache-Control', 'public, max-age=300');
    res.type('html').send(renderBookReadHtml(result, canonicalBase));
  };

  app.get('/baca/:bookId', handleRead);
  app.get('/baca/:bookId/:pageId', handleRead);

  app.get('/kitab/:idSlug', (req, res, next) => {
    const match = /^([1-9]\d*)(?:-(.*))?$/.exec(req.params.idSlug || '');
    if (!match) return next();

    const bookId = Number(match[1]);
    let book;
    try {
      book = service.getBookDetail(bookId);
    } catch (error) {
      return res.status(error.status || 503)
        .set('Retry-After', '60')
        .set('Cache-Control', 'no-store')
        .type('text/html; charset=utf-8')
        .send(renderUnavailableHtml(error.message));
    }

    if (!book) return next();

    const expectedParam = `${book.bkid}-${book.slug}`;
    if (req.params.idSlug !== expectedParam) {
      return res.redirect(301, book.canonicalPath);
    }

    return res.status(200)
      .set('Cache-Control', 'public, max-age=300')
      .type('text/html; charset=utf-8')
      .send(renderBookHtml(book, { siteUrl: canonicalBase }));
  });
}
