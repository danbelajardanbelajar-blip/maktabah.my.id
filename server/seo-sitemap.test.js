import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import { registerSitemapRoutes } from './seo-sitemap.js';

function createSitemapFixture(t, { maintenance = false } = {}) {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE extra_books AS SELECT * FROM books_meta WHERE 0;
    INSERT INTO categories VALUES (1, 'Fiqih Syafii'), (2, 'Hadis');
    INSERT INTO books_meta VALUES (10, 'فتح المعين', 1, 1, 'Kitab fiqih klasik', 'Syarah Qurratul Ain'), (11, 'صحيح البخاري', 2, 1, '', ''), (999, 'سفينة النجاة', 1, 1, '', '');
  `);

  const rowaDb = new Database(':memory:');
  rowaDb.exec(`
    CREATE TABLE rowa (id INTEGER PRIMARY KEY, Name TEXT, A_esm TEXT, IsoName TEXT, WHO TEXT, AQUAL TEXT);
    INSERT INTO rowa VALUES (5, 'أبو هريرة', 'أبو هريرة', '', 'ع', '${'أ'.repeat(120)}');
  `);

  const authorService = {
    authorList: () => ({
      data: [{ id: 7, name: 'الإمام النووي', workCount: 2, hasBiography: true }],
    }),
  };

  let isMaint = maintenance;
  const app = express();
  const ctrl = registerSitemapRoutes(app, {
    getDb: () => db,
    booksMeta: () => '(SELECT * FROM books_meta UNION ALL SELECT * FROM extra_books)',
    getRowaDb: () => rowaDb,
    authorService,
    isMaintenance: () => isMaint,
    siteUrl: 'https://maktab.my.id',
  });

  return {
    db,
    ctrl,
    setMaintenance: (v) => { isMaint = v; },
    async start() {
      const server = app.listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        db.close();
        rowaDb.close();
      });
      const base = `http://127.0.0.1:${server.address().port}`;
      return (p) => fetch(`${base}${p}`);
    },
  };
}

test('sitemap index and all five linked sub-sitemaps return valid XML and invalidate cleanly', async (t) => {
  const fixture = createSitemapFixture(t);
  const get = await fixture.start();

  const indexRes = await get('/sitemap.xml');
  assert.equal(indexRes.status, 200);
  assert.match(indexRes.headers.get('content-type') || '', /^application\/xml/);
  const indexXml = await indexRes.text();
  assert.match(indexXml, /<sitemapindex/);
  for (const sub of ['/sitemap-static.xml', '/sitemap-books.xml', '/sitemap-authors.xml', '/sitemap-rowa.xml', '/sitemap-categories.xml']) {
    assert.match(indexXml, new RegExp(sub));
    const subRes = await get(sub);
    assert.equal(subRes.status, 200);
    assert.match(await subRes.text(), /<urlset/);
  }

  const initialBooks = await (await get('/sitemap-books.xml')).text();
  assert.match(initialBooks, /999-sfynh-alnja/);

  fixture.db.prepare('UPDATE books_meta SET bk = ? WHERE bkid = 10').run('فتح المعين الجديد');
  fixture.ctrl.invalidate();
  const updatedBooks = await (await get('/sitemap-books.xml')).text();
  assert.match(updatedBooks, /10-fth-almayn-aljdy/);
});

test('book sitemap refreshes catalogue mutations without a restart and keeps canonical editions', async (t) => {
  const fixture = createSitemapFixture(t);
  const clock = t.mock.method(Date, 'now', () => 1000000);
  const get = await fixture.start();
  const readBooks = async () => {
    const response = await get('/sitemap-books.xml');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'public, no-cache');
    return response.text();
  };
  await readBooks();

  fixture.db.exec(`
    DELETE FROM books_meta WHERE bkid = 11;
    UPDATE books_meta SET bk = 'Judul Baru' WHERE bkid = 10;
    INSERT INTO books_meta (bkid, bk) VALUES (12, 'Kitab Tambahan'), (13, '<b> </b>'), (0, 'ID Tidak Sah'), (15, '   ');
    INSERT INTO extra_books (bkid, bk) VALUES (10, 'Edisi Duplikat'), (14, 'Kitab Basis Tambahan'), (15, 'Judul Duplikat');
  `);
  fixture.ctrl.invalidate();
  const updated = await readBooks();
  assert.match(updated, /\/kitab\/10-judul-baru</);
  assert.match(updated, /\/kitab\/12-kitab-tambahan</);
  assert.match(updated, /\/kitab\/14-kitab-basis-tambahan</);
  assert.doesNotMatch(updated, /\/kitab\/(?:0|11|13|15)-|edisi-duplikat/);

  fixture.db.prepare('INSERT INTO books_meta (bkid, bk) VALUES (?, ?)').run(16, 'Perubahan di luar aplikasi');
  assert.doesNotMatch(await readBooks(), /\/kitab\/16-/);
  clock.mock.mockImplementation(() => 1000000 + 5 * 60 * 1000);
  assert.match(await readBooks(), /\/kitab\/16-perubahan-di-luar-aplikasi</);
});

test('the sitemap index discovers additional files when the catalogue grows beyond 40,000 titles', async (t) => {
  const fixture = createSitemapFixture(t);
  const get = await fixture.start();
  assert.doesNotMatch(await (await get('/sitemap.xml')).text(), /sitemap-books-2\.xml/);
  assert.equal((await get('/sitemap-books-2.xml')).status, 404);

  fixture.db.exec(`
    WITH RECURSIVE ids(n) AS (SELECT 1000 UNION ALL SELECT n + 1 FROM ids WHERE n < 40998)
    INSERT INTO books_meta (bkid, bk) SELECT n, 'Kitab ' || n FROM ids;
  `);
  fixture.ctrl.invalidate();
  const index = await (await get('/sitemap.xml')).text();
  assert.match(index, /sitemap-books-2\.xml/);
  assert.doesNotMatch(index, /sitemap-books-3\.xml/);

  const first = await (await get('/sitemap-books.xml')).text();
  const second = await (await get('/sitemap-books-2.xml')).text();
  assert.equal((first.match(/<loc>/g) || []).length, 40000);
  assert.equal((second.match(/<loc>/g) || []).length, 2);
  assert.doesNotMatch(first, /\/kitab\/40998-/);
  assert.match(second, /\/kitab\/40998-kitab-40998</);
});

test('book sitemap returns 503 during maintenance even with a warm cache', async (t) => {
  const fixture = createSitemapFixture(t);
  const get = await fixture.start();
  assert.equal((await get('/sitemap-books.xml')).status, 200);
  fixture.setMaintenance(true);
  const booksRes = await get('/sitemap-books.xml');
  assert.equal(booksRes.status, 503);
  assert.equal(booksRes.headers.get('retry-after'), '60');
  assert.equal((await get('/sitemap.xml')).status, 200);
});
