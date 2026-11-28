import {
  DEFAULT_SITE_URL,
  normalizeSiteUrl,
  slugifyTitle,
  escapeHtml,
  cleanText,
  renderUnavailableHtml,
  renderSeoPage,
} from './seo-utils.js';

export function registerSearchSeoRoutes(app, {
  getDb,
  getStateDb,
  hasAdditional,
  buildFtsMatch,
  searchPagesOffThread,
  getExcludedBookIds = () => [],
  isMaintenance = () => false,
  siteUrl,
  rateLimitPerMin = 24,
}) {
  const canonicalBase = normalizeSiteUrl(siteUrl || process.env.SITE_URL);
  const hits = new Map();

  const checkRate = (ip) => {
    const now = Date.now();
    const key = String(ip || 'unknown');
    const prev = hits.get(key);
    if (!prev || now - prev.start > 60_000) {
      hits.set(key, { start: now, count: 1 });
      if (hits.size > 5000) {
        for (const [k, v] of hits.entries()) {
          if (now - v.start > 60_000) hits.delete(k);
        }
      }
      return true;
    }
    if (prev.count >= rateLimitPerMin) return false;
    prev.count++;
    return true;
  };

  app.get('/cari', async (req, res) => {
    if (isMaintenance()) {
      return res.status(503).type('html').set('Cache-Control', 'no-store')
        .send(renderUnavailableHtml('Perpustakaan sedang dalam pemeliharaan atau transfer data.'));
    }
    const db = getDb();
    if (!db) {
      return res.status(503).type('html').set('Cache-Control', 'no-store')
        .send(renderUnavailableHtml('Database perpustakaan sementara tidak tersedia.'));
    }

    const q = String(req.query.q || '').trim().slice(0, 200);
    const page = Math.max(1, Math.min(20, parseInt(String(req.query.page || '1'), 10) || 1));
    const catIds = req.query.cat_id
      ? String(req.query.cat_id).split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0)
      : [];
    const rawBookId = parseInt(String(req.query.book_id || ''), 10);
    const bookId = Number.isSafeInteger(rawBookId) && rawBookId > 0 ? rawBookId : null;

    let results = [];
    let total = 0;
    let errorMessage = '';

    if (q) {
      if (!checkRate(req.ip)) {
        return res.status(429).type('html').set('Cache-Control', 'no-store')
          .send(renderSeoPage({
            title: 'Batas Pencarian Tercapai',
            description: 'Terlalu banyak permintaan pencarian dalam satu menit.',
            canonicalUrl: `${canonicalBase}/cari`,
            robots: 'noindex,follow',
            siteUrl: canonicalBase,
            bodyHtml: `<section class="card"><h1>Terlalu Banyak Permintaan</h1><p>Silakan tunggu sebentar sebelum melakukan pencarian berikutnya.</p><p><a href="/cari">Kembali ke Pencarian</a></p></section>`,
          }));
      }
      try {
        const { exactPhrase, andMatch } = buildFtsMatch(q);
        if (exactPhrase) {
          const stateDb = getStateDb ? getStateDb() : null;
          const excludedBookIds = stateDb ? getExcludedBookIds(stateDb) : [];
          const found = await searchPagesOffThread(db, {
            exactPhrase,
            andMatch,
            page,
            limit: 15,
            catIds,
            bookId,
            bookIds: [],
            additional: Boolean(hasAdditional?.()),
            excludedBookIds,
          });
          results = found?.results || [];
          total = Number(found?.total) || 0;
        }
      } catch (e) {
        errorMessage = e?.message || 'Pencarian gagal dijalankan.';
      }
    }

    const formHtml = `
      <section class="card">
        <h1>Pencarian Teks Kitab</h1>
        <form action="/cari" method="get" style="display:flex;gap:10px;flex-wrap:wrap">
          <input type="search" name="q" value="${escapeHtml(q)}" placeholder="Ketik kata kunci Arab atau Indonesia..." dir="auto" style="flex:1;min-width:220px;padding:10px 14px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px" />
          <button type="submit" class="btn-read" style="border:0;cursor:pointer">Cari Kitab</button>
          <a class="btn-secondary" href="/#/cari${q ? `?q=${encodeURIComponent(q)}` : ''}">Mode Interaktif</a>
        </form>
      </section>`;

    let listHtml = '';
    if (errorMessage) {
      listHtml = `<section class="card"><p>${escapeHtml(errorMessage)}</p></section>`;
    } else if (q && !results.length) {
      listHtml = `<section class="card"><p>Tidak ditemukan hasil untuk <strong dir="auto">${escapeHtml(q)}</strong>. Coba kata kunci lain atau jelajahi <a href="/katalog">Katalog Kitab</a>.</p></section>`;
    } else if (results.length) {
      const itemsHtml = results.map((r) => {
        const bId = r.book_id ?? r.bkid;
        const pId = r.id ?? r.page_id;
        const bTitle = cleanText(r.book_title || r.bk || `Kitab #${bId}`);
        const snippet = cleanText(r.snippet || r.nass || '', 320);
        const slug = slugifyTitle(bTitle);
        return `
          <article class="card" style="padding:18px 20px">
            <h2 style="margin-bottom:6px"><a href="/baca/${escapeHtml(bId)}/${escapeHtml(pId)}" style="color:#065f46;text-decoration:none" dir="auto">${escapeHtml(bTitle)}</a></h2>
            <p style="margin:0 0 10px;font-size:13px;color:#64748b">Juz ${escapeHtml(r.part ?? 1)} · Halaman ${escapeHtml(r.page ?? pId)} · <a href="/kitab/${escapeHtml(bId)}-${escapeHtml(slug)}" style="color:#047857">Info Kitab</a></p>
            <p dir="rtl" lang="ar" style="margin:0;font-size:18px;line-height:1.9">${escapeHtml(snippet)}</p>
          </article>`;
      }).join('\n');

      const totalPages = Math.max(1, Math.ceil(total / 15));
      const pagerHtml = totalPages > 1 ? `
        <div class="card actions" style="justify-content:space-between">
          ${page > 1 ? `<a class="btn-secondary" href="/cari?q=${encodeURIComponent(q)}&page=${page - 1}">← Halaman Sebelumnya</a>` : '<span></span>'}
          <span>Halaman ${page} dari ${totalPages}</span>
          ${page < totalPages ? `<a class="btn-read" href="/cari?q=${encodeURIComponent(q)}&page=${page + 1}">Halaman Berikutnya →</a>` : '<span></span>'}
        </div>` : '';

      listHtml = `<p style="margin:0 0 12px;color:#475569;font-size:14px">Menampilkan ${results.length} dari ${total.toLocaleString('id-ID')} hasil untuk <strong dir="auto">${escapeHtml(q)}</strong></p>${itemsHtml}${pagerHtml}`;
    }

    const html = renderSeoPage({
      title: q ? `Hasil Pencarian: ${q}` : 'Pencarian Teks Kitab',
      description: q ? `Hasil pencarian teks kitab untuk "${q}" di al Maktabah as Sunniyyah.` : 'Cari isi teks ribuan kitab Islam klasik berbahasa Arab.',
      canonicalUrl: `${canonicalBase}/cari`,
      robots: 'noindex,follow',
      siteUrl: canonicalBase,
      bodyHtml: `
        <nav class="breadcrumb" aria-label="Breadcrumb"><a href="/">Beranda</a><span>/</span><span>Pencarian</span></nav>
        ${formHtml}
        ${listHtml}
      `,
    });
    res.set('Cache-Control', 'no-store').type('html').send(html);
  });
}
