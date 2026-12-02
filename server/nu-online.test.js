import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {
  validateNuOnlineUrl,
  parseNuOnlineListHtml,
  parseNuOnlineArticleHtml,
  splitArticleIntoPages,
  registerNuOnline,
} from './nu-online.js';

const SAMPLE_LIST_HTML = `
<div>
  <a href="/bahtsul-masail/hukum-shalat-jumat-tanah-nonwakaf-abc12">
    <img alt="Hukum Shalat Jumat di Tanah Nonwakaf" src="x.jpg" />
  </a>
  <a href="https://islam.nu.or.id/bahtsul-masail/zakat-profesi-menurut-fikih-xyz99">
    <h2>Zakat Profesi Menurut Fikih Klasik</h2>
  </a>
  <a href="/bahtsul-masail">Home</a>
</div>
`;

const SAMPLE_ARTICLE_HTML = `
<html>
<head>
  <script type="application/ld+json">
  {"@type":"NewsArticle","headline":"Hukum Shalat Jumat di Tanah Nonwakaf","datePublished":"2026-11-21T16:41:19+07:00","author":{"name":"Muhammad Zainul Mujahid"}}
  </script>
</head>
<body>
  <h1>Hukum Shalat Jumat di Tanah Nonwakaf</h1>
  <div class="w-full detail-style" id="detail-content">
    <p><strong>Pertanyaan</strong></p>
    <p>Bagaimana hukum shalat Jumat di atas tanah desa?</p>
    <div class="font-roboto"><div><p>Baca Juga</p></div></div><a href="/lain"><h2>Artikel Lain</h2></a>
    <p><strong>Jawaban</strong></p>
    <p>Dalam kitab <em>I'anatut Thalibin</em> disebutkan: يُشْتَرَطُ أَنْ يَكُونَ الْبِنَاءُ مَمْلُوكًا.</p>
    <p>Editor: Zainuddin Lubis</p>
  </div>
  <nav class="mx-auto mt-7">
    <p>Tags</p>
    <p>Terpopuler</p>
    <p>Khutbah Jumat Lainnya</p>
  </nav>
</body>
</html>
`;

test('validateNuOnlineUrl only allows HTTPS nu.or.id hosts', () => {
  assert.equal(validateNuOnlineUrl('https://islam.nu.or.id/bahtsul-masail/test#frag'), 'https://islam.nu.or.id/bahtsul-masail/test');
  assert.throws(() => validateNuOnlineUrl('http://islam.nu.or.id/bahtsul-masail/test'), (e) => e.status === 400);
  assert.throws(() => validateNuOnlineUrl('https://evil.example.com/bahtsul-masail/test'), (e) => e.status === 400);
});

test('parseNuOnlineListHtml and parseNuOnlineArticleHtml extract clean metadata and body', () => {
  const posts = parseNuOnlineListHtml(SAMPLE_LIST_HTML);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].url, 'https://islam.nu.or.id/bahtsul-masail/hukum-shalat-jumat-tanah-nonwakaf-abc12');
  assert.equal(posts[0].title, 'Hukum Shalat Jumat di Tanah Nonwakaf');
  assert.equal(posts[1].title, 'Zakat Profesi Menurut Fikih Klasik');

  const article = parseNuOnlineArticleHtml(SAMPLE_ARTICLE_HTML, posts[0].url);
  assert.equal(article.title, 'Hukum Shalat Jumat di Tanah Nonwakaf');
  assert.equal(article.author, 'Muhammad Zainul Mujahid');
  assert.equal(article.containsBahtsulMasail, true);
  assert.ok(article.fullText.includes('يُشْتَرَطُ أَنْ يَكُونَ الْبِنَاءُ مَمْلُوكًا'));
  assert.ok(article.fullText.includes('Editor: Zainuddin Lubis'));
  assert.ok(!article.fullText.includes('Baca Juga'));
  assert.ok(!article.fullText.includes('Tags'));
  assert.ok(!article.fullText.includes('Terpopuler'));
  assert.ok(!article.fullText.includes('Khutbah Jumat Lainnya'));
});

test('parseNuOnlineListHtml supports www.nu.or.id links and ignores numeric pagination links', () => {
  const html = `
    <a href="https://www.nu.or.id/bahtsul-masail/5">Halaman Selanjutnya 5</a>
    <a href="/bahtsul-masail/12">Halaman Berikutnya 12</a>
    <a href="https://www.nu.or.id/bahtsul-masail/hukum-qurban-online-xyz99">Hukum Qurban Online</a>
  `;
  const posts = parseNuOnlineListHtml(html);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://www.nu.or.id/bahtsul-masail/hukum-qurban-online-xyz99');
  assert.equal(posts[0].slug, 'hukum-qurban-online-xyz99');
});

test('splitArticleIntoPages splits long text cleanly at paragraph boundaries', () => {
  const longText = Array.from({ length: 10 }, (_, i) => `Paragraf ${i + 1}: ` + 'ا'.repeat(600)).join('\n\n');
  const pages = splitArticleIntoPages(longText, 1500);
  assert.ok(pages.length >= 4);
  assert.ok(pages.every((p) => p.length <= 1500));
});

test('registerNuOnline indexes, previews, and imports article as 1 new book', async (t) => {
  const db = new Database(':memory:');
  const stateDb = new Database(':memory:');
  t.after(() => {
    db.close();
    stateDb.close();
  });

  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT, catord INTEGER, lvl INTEGER);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT, inf TEXT, HigriD TEXT, AD TEXT);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE pages (id INTEGER, book_id INTEGER, part INTEGER, page INTEGER, seal TEXT, nass TEXT, PRIMARY KEY(book_id, id));
    INSERT INTO categories VALUES (1, 'Hasil Bahtsul Masail', 1, 0);
  `);

  const mockFetch = async (url) => {
    if (String(url).includes('?page=')) {
      return new Response(SAMPLE_LIST_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    return new Response(SAMPLE_ARTICLE_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
  };

  const app = express();
  app.use(express.json());
  let invalidated = 0;
  registerNuOnline(app, {
    getDb: () => db,
    getStateDb: () => stateDb,
    requireAdmin: (req, res, next) => (req.headers.authorization === 'Bearer ok' ? next() : res.status(401).json({ error: '401' })),
    hasAdditional: () => false,
    invalidateCache: () => { invalidated++; },
    fetchImpl: mockFetch,
  });

  const server = app.listen(0);
  t.after(() => server.close());
  const port = server.address().port;
  const auth = { Authorization: 'Bearer ok', 'Content-Type': 'application/json' };

  // 1. Index
  const idxRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/index`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ startPage: 1, pageCount: 1, keyword: 'bahtsul masail' }),
  });
  assert.equal(idxRes.status, 200);
  const idxJson = await idxRes.json();
  assert.equal(idxJson.matched, 2);
  assert.equal(idxJson.newCount, 2);

  // 2. List posts
  const listRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/posts`, { headers: auth });
  const listJson = await listRes.json();
  assert.equal(listJson.total, 2);
  assert.equal(listJson.stats.imported, 0);

  // 3. Preview article
  const targetUrl = idxJson.posts[0].url;
  const prevRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/preview?url=${encodeURIComponent(targetUrl)}`, { headers: auth });
  assert.equal(prevRes.status, 200);
  const prevJson = await prevRes.json();
  assert.equal(prevJson.article.title, 'Hukum Shalat Jumat di Tanah Nonwakaf');

  // 4. Import article as 1 new book
  const impRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/import`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      url: targetUrl,
      title: prevJson.article.title,
      author: prevJson.article.author,
      catId: 1,
      content: prevJson.article.fullText,
      publishedAt: prevJson.article.publishedAt,
    }),
  });
  assert.equal(impRes.status, 201);
  const impJson = await impRes.json();
  assert.equal(impJson.book.bkid, 1);
  assert.equal(invalidated, 1);

  const books = db.prepare('SELECT * FROM books_meta').all();
  assert.equal(books.length, 1);
  assert.ok(books[0].inf.includes(targetUrl));

  // Index reflects imported_bkid
  const listAfter = await (await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/posts`, { headers: auth })).json();
  assert.equal(listAfter.stats.imported, 1);

  // 5. Batch import skips already-imported article and imports remaining selected ones
  const secondUrl = idxJson.posts[1].url;
  const batchRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/import-batch`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ urls: [targetUrl, secondUrl], catId: 1 }),
  });
  assert.equal(batchRes.status, 201);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.importedCount, 1);
  assert.equal(batchJson.skippedCount, 1);
  assert.equal(batchJson.failedCount, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM books_meta').get().c, 2);
});

test('parseNuOnlineArticleHtml extracts legacy div-wrapped and br-separated articles without external credit block', () => {
  const divArticleHtml = `
    <html><body>
      <h1>Hukum Menandai Makam</h1>
      <div class="w-full detail-style" id="detail-content">
        <div><span style="font-style: italic;">Assalamu alaikum wr. wb.</span><br></div>
        <div>Redaksi Bahtsul Masail NU Online, bagaimana hukum menandai makam dengan batu nisan?</div>
        <div><br></div>
        <div><span style="font-weight: bold;">Jawaban</span></div>
        <div>Peletakan papan atau batu nisan di atas makam tidak bertentangan dengan syariat Islam.</div>
        <div>(<span style="font-weight: bold;">Alhafiz Kurniawan</span>)</div></p>
      </div>
      <div class="mt-3 pt-3 border-t border-gray-200">
        <a href="https://nu.or.id/author/alhafiz-kurniawan"><p>: <strong>Alhafiz Kurniawan</strong></p></a>
        <a href="https://nu.or.id/author/alhafiz-kurniawan"><p>Editor: <strong>Alhafiz Kurniawan</strong></p></a>
      </div>
    </body></html>
  `;
  const divParsed = parseNuOnlineArticleHtml(divArticleHtml, 'https://islam.nu.or.id/bahtsul-masail/test-div');
  assert.ok(divParsed.fullText.includes('bagaimana hukum menandai makam'));
  assert.ok(divParsed.fullText.includes('tidak bertentangan dengan syariat Islam'));
  assert.ok(!divParsed.fullText.includes(': Alhafiz Kurniawan'));
  assert.ok(!divParsed.fullText.includes('Editor: Alhafiz Kurniawan'));

  const brArticleHtml = `
    <html><body>
      <h1>Hukum Melihat Foto</h1>
      <div class="w-full detail-style" id="detail-content">
        Assalamu 'alaikum wr. wb.<br>Redaksi bahtsul masail NU Online, saya mau bertanya soal melihat foto.<br><br>
        <span style="font-weight: bold;">Jawaban</span><br>
        Penanya dan pembaca yang budiman, ulama menjelaskan hukum memandang lawan jenis secara rinci.<br><br>
        <div class="arabic" style="text-align: right;">اتَّفَقَ الْفُقَهَاءُ عَلَى أَنَّهُ يَحْرُمُ نَظَرُ الرَّجُلِ</div>
      </div>
      <div class="mt-3 pt-3 border-t border-gray-200">
        <a href="https://nu.or.id/author/alhafiz-kurniawan"><p>: <strong>Alhafiz Kurniawan</strong></p></a>
      </div>
    </body></html>
  `;
  const brParsed = parseNuOnlineArticleHtml(brArticleHtml, 'https://islam.nu.or.id/bahtsul-masail/test-br');
  assert.ok(brParsed.fullText.includes('saya mau bertanya soal melihat foto'));
  assert.ok(brParsed.fullText.includes('اتَّفَقَ الْفُقَهَاءُ'));
  assert.ok(!brParsed.fullText.includes(': Alhafiz Kurniawan'));
});

test('registerNuOnline rejects credit-only articles and repairs previously imported incomplete books', async (t) => {
  const db = new Database(':memory:');
  const stateDb = new Database(':memory:');
  t.after(() => {
    db.close();
    stateDb.close();
  });

  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT, catord INTEGER, lvl INTEGER);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT, inf TEXT, HigriD TEXT, AD TEXT);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE pages (id INTEGER, book_id INTEGER, part INTEGER, page INTEGER, seal TEXT, nass TEXT, PRIMARY KEY(book_id, id));
    INSERT INTO categories VALUES (335, 'NU Online', 1, 0);
    INSERT INTO books_meta VALUES (
      109402,
      'Hukum Menandai Makam',
      335,
      NULL,
      'Sumber: NU Online (https://islam.nu.or.id/bahtsul-masail/makam-ccs4X) | Tanggal: 2018-10-04',
      NULL
    );
    INSERT INTO pages VALUES (1, 109402, 1, 1, NULL, ': Alhafiz Kurniawan\n\nEditor: Alhafiz Kurniawan');
  `);

  const mockFetch = async (url) => {
    if (String(url).includes('empty-only')) {
      return new Response(`
        <html><body>
          <h1>Judul Kosong</h1>
          <div id="detail-content"></div>
          <div class="mt-3 pt-3 border-t border-gray-200">
            <p>: <strong>Alhafiz Kurniawan</strong></p>
            <p>Editor: <strong>Alhafiz Kurniawan</strong></p>
          </div>
        </body></html>
      `, { status: 200 });
    }
    return new Response(`
      <html><body>
        <h1>Hukum Menandai Makam</h1>
        <div id="detail-content">
          <div>Redaksi Bahtsul Masail NU Online, kubur-kubur lazimnya dibuatkan patok kuburan dengan nisan kayu atau batu.</div>
          <div>Jawaban: Peletakan papan atau batu nisan di atas makam tidak bertentangan dengan syariat Islam.</div>
        </div>
        <div class="mt-3 pt-3 border-t border-gray-200">
          <p>: <strong>Alhafiz Kurniawan</strong></p>
        </div>
      </body></html>
    `, { status: 200 });
  };

  const app = express();
  app.use(express.json());
  let invalidated = 0;
  registerNuOnline(app, {
    getDb: () => db,
    getStateDb: () => stateDb,
    requireAdmin: (req, res, next) => next(),
    hasAdditional: () => false,
    invalidateCache: () => { invalidated++; },
    fetchImpl: mockFetch,
  });

  const server = app.listen(0);
  t.after(() => server.close());
  const port = server.address().port;

  // Rejects empty/credit-only preview
  const emptyPrev = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/preview?url=${encodeURIComponent('https://islam.nu.or.id/bahtsul-masail/empty-only')}`);
  assert.equal(emptyPrev.status, 422);

  // Detects incomplete book
  const incRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/incomplete`);
  assert.equal(incRes.status, 200);
  const incJson = await incRes.json();
  assert.equal(incJson.total, 1);
  assert.equal(incJson.items[0].bkid, 109402);

  // Repairs incomplete book
  const repRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/repair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit: 10 }),
  });
  assert.equal(repRes.status, 200);
  const repJson = await repRes.json();
  assert.equal(repJson.repairedCount, 1);
  assert.equal(repJson.failedCount, 0);
  assert.equal(invalidated, 1);

  const repairedPage = db.prepare('SELECT nass FROM pages WHERE book_id = 109402 AND id = 1').get();
  assert.ok(repairedPage.nass.includes('kubur-kubur lazimnya dibuatkan patok'));
  assert.ok(!repairedPage.nass.includes(': Alhafiz Kurniawan'));
});

test('syncNuOnlineImportedStatus clears deleted books and single import blocks active duplicates', async (t) => {
  const db = new Database(':memory:');
  const stateDb = new Database(':memory:');
  t.after(() => {
    db.close();
    stateDb.close();
  });

  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT, catord INTEGER, lvl INTEGER);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT, inf TEXT, HigriD TEXT, AD TEXT);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE pages (id INTEGER, book_id INTEGER, part INTEGER, page INTEGER, seal TEXT, nass TEXT, PRIMARY KEY(book_id, id));
    INSERT INTO categories VALUES (1, 'Hasil Bahtsul Masail', 1, 0);
  `);

  const url = 'https://islam.nu.or.id/bahtsul-masail/hukum-shalat-jumat-tanah-nonwakaf-abc12';
  const mockFetch = async () => new Response(SAMPLE_ARTICLE_HTML, { status: 200, headers: { 'Content-Type': 'text/html' } });
  const app = express();
  app.use(express.json());
  registerNuOnline(app, {
    getDb: () => db,
    getStateDb: () => stateDb,
    requireAdmin: (req, res, next) => next(),
    hasAdditional: () => false,
    invalidateCache: () => {},
    fetchImpl: mockFetch,
  });

  const server = app.listen(0);
  t.after(() => server.close());
  const port = server.address().port;

  // Initial import succeeds
  const firstImport = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      title: 'Hukum Shalat Jumat',
      author: 'Penulis',
      catId: 1,
      content: 'Dalam kitab disebutkan hukum shalat Jumat di atas tanah desa yang bukan wakaf secara rinci dan jelas.',
    }),
  });
  assert.equal(firstImport.status, 201);
  const firstBook = (await firstImport.json()).book;

  // Duplicate single import while book still exists is blocked (409)
  const dupImport = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      title: 'Hukum Shalat Jumat',
      author: 'Penulis',
      catId: 1,
      content: 'Dalam kitab disebutkan hukum shalat Jumat di atas tanah desa yang bukan wakaf secara rinci dan jelas.',
    }),
  });
  assert.equal(dupImport.status, 409);

  // Delete the book from books_meta without touching nu_online_index
  db.prepare('DELETE FROM books_meta WHERE bkid = ?').run(firstBook.bkid);
  db.prepare('DELETE FROM pages WHERE book_id = ?').run(firstBook.bkid);

  // GET /posts syncs stale imported_bkid back to NULL
  const postsRes = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/posts`);
  assert.equal(postsRes.status, 200);
  const postsJson = await postsRes.json();
  assert.equal(postsJson.stats.total, 1);
  assert.equal(postsJson.stats.imported, 0);
  assert.equal(postsJson.data[0].imported_bkid, null);

  // Re-import now succeeds after deletion
  const reImport = await fetch(`http://127.0.0.1:${port}/api/admin/nu-online/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      title: 'Hukum Shalat Jumat',
      author: 'Penulis',
      catId: 1,
      content: 'Dalam kitab disebutkan hukum shalat Jumat di atas tanah desa yang bukan wakaf secara rinci dan jelas.',
    }),
  });
  assert.equal(reImport.status, 201);
});
