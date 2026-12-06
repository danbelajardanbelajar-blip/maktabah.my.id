import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import { createBookSeoService, registerBookSeoRoutes, resolveStartPage, detectTextDirection, slugifyTitle } from './seo-books.js';
import { registerSitemapRoutes } from './seo-sitemap.js';

const LONG_ARABIC = 'الحمد لله رب العالمين '.repeat(12);
const LONG_ID = 'Dalam pandangan mazhab Syafii, kesunnahan shalat dibedakan menjadi dua macam. '.repeat(3);

function makeDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT, inf TEXT, HigriD INTEGER, AD INTEGER);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE pages (id INTEGER PRIMARY KEY, book_id INTEGER, part INTEGER, page INTEGER, nass TEXT);
    CREATE TABLE titles (id INTEGER PRIMARY KEY, book_id INTEGER, lvl INTEGER, sub INTEGER, tit TEXT);
    INSERT INTO categories VALUES (1, 'Hadis'), (308, 'Hasil Bahtsul Masail');
    -- book 1: cover page then a TOC pointing at page 3
    INSERT INTO books_meta VALUES (1, 'صحيح البخاري', 1, NULL, '', '');
    INSERT INTO pages VALUES (1, 1, 0, 0, 'غلاف'), (2, 1, 0, 0, 'مقدمة'), (3, 1, 1, 1, '${LONG_ARABIC}');
    INSERT INTO titles VALUES (3, 1, 1, 0, 'كتاب بدء الوحي');
    -- book 2: no TOC, thin first page, real content on page 2 (collection entry)
    INSERT INTO books_meta VALUES (2, 'Qonun Aceh', 308, NULL, '', '');
    INSERT INTO pages VALUES (4, 2, 1, 1, 'MATERI III'), (5, 2, 1, 2, '${LONG_ID}');
    -- book 3: collection entry too thin to be listed
    INSERT INTO books_meta VALUES (3, 'Entri kosong', 308, NULL, '', '');
    INSERT INTO pages VALUES (6, 3, 1, 1, 'x');
  `);
  return db;
}

const unions = { pagesUnion: () => 'main.pages', titlesUnion: () => 'main.titles' };

test('detectTextDirection separates Indonesian answers from Arabic text', () => {
  assert.deepEqual(detectTextDirection('Wa’alaikumsalam wa rahmatullah'), { lang: 'id', dir: 'ltr' });
  assert.deepEqual(detectTextDirection('الحمد لله رب العالمين'), { lang: 'ar', dir: 'rtl' });
});

test('resolveStartPage prefers the first TOC target, then the first page with enough text', () => {
  const db = makeDb();
  assert.equal(resolveStartPage(db, unions, 1).id, 3);
  assert.equal(resolveStartPage(db, unions, 2).id, 5);
  assert.equal(resolveStartPage(db, unions, 3).id, 6);
  assert.equal(resolveStartPage(db, unions, 99), null);
  db.close();
});

test('reader marks Indonesian paragraphs ltr/id, Arabic rtl/ar, and aliases redirect to the start page', async (t) => {
  const db = makeDb();
  const service = createBookSeoService({
    getDb: () => db, booksMeta: () => 'main.books_meta', authorsUnion: () => 'main.authors', ...unions,
  });
  const app = express();
  registerBookSeoRoutes(app, { service, siteUrl: 'https://maktab.my.id' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await new Promise((r) => server.close(r)); db.close(); });
  const get = (p) => fetch(`http://127.0.0.1:${server.address().port}${p}`, { redirect: 'manual' });

  const alias = await get('/baca/1');
  assert.equal(alias.status, 301);
  assert.equal(alias.headers.get('location'), '/baca/1/3');

  const arabic = await (await get('/baca/1/3')).text();
  assert.match(arabic, /<p dir="rtl" lang="ar"/);

  const indo = await (await get('/baca/2/5')).text();
  assert.match(indo, /<p dir="ltr" lang="id"[^>]*>Dalam pandangan/);
  assert.doesNotMatch(indo, /<p dir="rtl" lang="ar"[^>]*>Dalam/);

  const info = await (await get(`/kitab/1-${slugifyTitle('صحيح البخاري')}`)).text();
  assert.ok(info.includes('class="btn-read" href="/baca/1/3"'));
  assert.ok(info.includes('<a href="/baca/1/3"'), 'TOC entry links to its reading page');
  assert.ok(info.includes('Cuplikan Awal Teks'));
});

test('collection entries go to sitemap-bahtsul.xml as /baca URLs and leave sitemap-books.xml', async (t) => {
  const db = makeDb();
  const app = express();
  registerSitemapRoutes(app, {
    getDb: () => db,
    booksMeta: () => 'main.books_meta',
    getRowaDb: () => db,
    authorService: { authorList: () => ({ data: [] }) },
    siteUrl: 'https://maktab.my.id',
    ...unions,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => { await new Promise((r) => server.close(r)); db.close(); });
  const get = (p) => fetch(`http://127.0.0.1:${server.address().port}${p}`);

  assert.match(await (await get('/sitemap.xml')).text(), /sitemap-bahtsul\.xml/);
  const collection = await (await get('/sitemap-bahtsul.xml')).text();
  assert.match(collection, /https:\/\/maktab\.my\.id\/baca\/2\/5/);
  assert.doesNotMatch(collection, /\/baca\/3\//);
  const books = await (await get('/sitemap-books.xml')).text();
  assert.match(books, /\/kitab\/1-/);
  assert.match(books, /\/kitab\/3-/);
  assert.doesNotMatch(books, /\/kitab\/2-/);
});
