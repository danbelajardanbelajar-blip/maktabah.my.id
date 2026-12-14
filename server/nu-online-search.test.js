import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import { searchNuOnline, registerNuOnlineSearch } from './nu-online-search.js';

function createFixture(t) {
  const db = new Database(':memory:');
  const stateDb = new Database(':memory:');
  t.after(() => { db.close(); stateDb.close(); });

  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT);
    CREATE TABLE books (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER);
    CREATE TABLE pages (id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER, part INTEGER, page INTEGER, nass TEXT);
    INSERT INTO categories (id, name) VALUES (1, 'Fikih'), (335, 'NU Online');
    INSERT INTO authors (authid, auth) VALUES (1, 'Redaksi NU Online');
    INSERT INTO books (bkid, bk, cat, authno) VALUES
      (10, 'Hukum Wudhu dengan Air Hujan', 335, 1),
      (11, 'Kajian Zakat Profesi Modern', 335, 1),
      (20, 'Kitab Fikih Klasik', 1, 1);
    INSERT INTO pages (book_id, part, page, nass) VALUES
      (10, 1, 1, 'Air hujan termasuk air suci menyucikan untuk wudhu.'),
      (11, 1, 1, 'Zakat penghasilan wajib ketika mencapai nisab dan haul serta wudhu bukan syaratnya.'),
      (20, 1, 1, 'Pembahasan wudhu dalam kitab klasik.');
  `);

  stateDb.exec(`
    CREATE TABLE nu_online_index (url TEXT PRIMARY KEY, title TEXT, imported_bkid INTEGER, published_at TEXT);
    INSERT INTO nu_online_index (url, title, imported_bkid, published_at) VALUES
      ('https://islam.nu.or.id/bahtsul-masail/hukum-wudhu', 'Hukum Wudhu dengan Air Hujan', 10, '2026-01-10');
    CREATE TABLE nu_khutbah (
      book_id INTEGER PRIMARY KEY, url TEXT, title TEXT, author TEXT, published_at TEXT, body TEXT
    );
    INSERT INTO nu_khutbah (book_id, url, title, author, published_at, body) VALUES
      (1800000001, 'https://islam.nu.or.id/khutbah/khutbah-sabar', 'Khutbah Jumat: Menjaga Wudhu dan Sabar', 'Khatib NU', '2026-02-01', 'Menjaga wudhu dan sabar merupakan akhlak mulia.');
  `);

  return {
    db,
    stateDb,
    deps: {
      getDb: () => db,
      getStateDb: () => stateDb,
      hasAdditional: () => false,
      booksMeta: () => 'books',
      authorsUnion: () => 'authors',
      categoryCatalogueSql: () => 'categories',
    },
  };
}

test('searchNuOnline finds NU Online articles (title + content) and Khutbah NU Online, ignoring non-NU books', (t) => {
  const { db, stateDb } = createFixture(t);
  const res = searchNuOnline({
    db,
    stateDb,
    booksMeta: () => 'books',
    authorsUnion: () => 'authors',
    categoryCatalogueSql: () => 'categories',
    query: 'wudhu',
    page: 1,
    limit: 50,
  });

  assert.equal(res.total, 3);
  assert.equal(res.data.some((r) => r.bkid === 20), false);
  const article = res.data.find((r) => r.bkid === 10);
  assert.equal(article.kind, 'article');
  assert.equal(article.url, 'https://islam.nu.or.id/bahtsul-masail/hukum-wudhu');
  const khutbah = res.data.find((r) => r.bkid === 1800000001);
  assert.equal(khutbah.kind, 'khutbah');
  assert.match(khutbah.snippet, /wudhu/i);
});

test('GET /api/search_nu_online supports pagination and empty query', async (t) => {
  const { deps } = createFixture(t);
  const app = express();
  registerNuOnlineSearch(app, deps);
  const server = app.listen(0);
  t.after(() => server.close());
  const { port } = server.address();

  const empty = await (await fetch(`http://127.0.0.1:${port}/api/search_nu_online?q=`)).json();
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.data, []);

  const paged = await (await fetch(`http://127.0.0.1:${port}/api/search_nu_online?q=wudhu&page=2&limit=2`)).json();
  assert.equal(paged.total, 3);
  assert.equal(paged.totalPages, 2);
  assert.equal(paged.data.length, 1);
});
