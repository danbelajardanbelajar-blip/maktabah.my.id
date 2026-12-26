import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Database from 'better-sqlite3';
import { registerAndroidCompatApi } from './android-compat-api.js';
import { categoryCatalogueSql } from './book-transfer.js';
import { searchPagesOffThread } from './text-search.js';
import { addSearchResultCategories } from './search-result-categories.js';

function createFixture() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT);
    CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER, inf TEXT, betaka TEXT);
    CREATE TABLE pages (id INTEGER PRIMARY KEY, book_id INTEGER, part INTEGER, page INTEGER, seal INTEGER, nass TEXT);
    CREATE VIRTUAL TABLE pages_fts USING fts5(nass, content='pages', content_rowid='id');
    CREATE TRIGGER pages_ai AFTER INSERT ON pages BEGIN INSERT INTO pages_fts(rowid, nass) VALUES (new.id, new.nass); END;
    INSERT INTO categories (id, name) VALUES (1, 'Fiqih'), (2, 'Hadis');
    INSERT INTO authors (authid, auth) VALUES (10, 'Imam Nawawi');
    INSERT INTO books_meta (bkid, bk, cat, authno, inf, betaka) VALUES
      (100, 'Al-Majmu Syarh Muhadzdzab', 1, 10, '', ''),
      (101, 'Riyadhus Shalihin', 2, 10, '', '');
    INSERT INTO pages (id, book_id, part, page, seal, nass) VALUES
      (1, 100, 1, 1, 0, 'Bismillah bab thaharah dan niat wudhu'),
      (2, 100, 1, 2, 0, 'Halaman kedua tentang air suci'),
      (4, 100, 2, 351, 0, 'Jilid dua muqaddimah'),
      (5, 100, 2, 352, 0, 'Jilid dua bab istinja'),
      (3, 101, 1, 1, 0, 'Innallaha ya muru bil adli wa niat ikhlas');
  `);
  return db;
}

const buildLikeMatch = (q) => String(q || '').replace(/[\u064B-\u065F]/g, '').trim();
const buildFtsMatch = (q) => {
  const clean = String(q || '').trim();
  return { exactPhrase: clean ? `"${clean}"` : '', andMatch: '' };
};

test('registerAndroidCompatApi serves categories, books, latest, search_books, content, and /api_android/search.php', async (t) => {
  let db = createFixture();
  const app = express();
  registerAndroidCompatApi(app, {
    getDb: () => db,
    hasAdditional: () => false,
    booksMeta: () => 'main.books_meta',
    authorsUnion: () => 'main.authors',
    pagesUnion: () => 'main.pages',
    categoryCatalogueSql,
    buildFtsMatch,
    buildLikeMatch,
    searchPagesOffThread,
    addSearchResultCategories,
  });

  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); db?.close(); });
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const catsRes = await fetch(`${base}/api.php?action=categories`);
  assert.equal(catsRes.status, 200);
  const cats = await catsRes.json();
  assert.equal(cats.data.length, 2);
  assert.equal(cats.data[0].name, 'Fiqih');

  const booksRes = await fetch(`${base}/api.php?action=books&cat=1`);
  assert.equal(booksRes.status, 200);
  const books = await booksRes.json();
  assert.equal(books.total, 1);
  assert.equal(books.data[0].bkid, '100');

  const searchBooksRes = await fetch(`${base}/api.php?action=search_books&q=Majmu`);
  assert.equal(searchBooksRes.status, 200);
  const searchBooks = await searchBooksRes.json();
  assert.equal(searchBooks.data.length, 1);
  assert.equal(searchBooks.data[0].title, 'Al-Majmu Syarh Muhadzdzab');

  const contentRes = await fetch(`${base}/api.php?action=content&bkid=100&juz=1&page=2`);
  assert.equal(contentRes.status, 200);
  const content = await contentRes.json();
  assert.equal(content.total_pages, 2);
  assert.equal(content.content, 'Halaman kedua tentang air suci');

  const androidSearchRes = await fetch(`${base}/api_android/search.php?q=thaharah`);
  assert.equal(androidSearchRes.status, 200);
  const androidSearch = await androidSearchRes.json();
  assert.equal(androidSearch.content.data.length, 1);
  assert.equal(androidSearch.content.data[0].bkid, '100');
  assert.equal(androidSearch.content.data[0].category_name, 'Fiqih');

  // A hit opens the page it was found on, even when the printed number differs from the position in the volume
  const hit = (await (await fetch(`${base}/api_android/search.php?q=istinja`)).json()).content.data[0];
  assert.deepEqual([hit.match_juz, hit.match_page], [2, 2]);
  const opened = await (await fetch(`${base}/api.php?action=content&bkid=${hit.bkid}&juz=${hit.match_juz}&page=${hit.match_page}`)).json();
  assert.equal(opened.content, 'Jilid dua bab istinja');
  assert.equal(opened.page_number, 352);

  const unknownRes = await fetch(`${base}/api.php?action=unknown_action`);
  assert.equal(unknownRes.status, 400);

  db.close();
  db = null;
  const noDbRes = await fetch(`${base}/api.php?action=categories`);
  assert.equal(noDbRes.status, 503);
  const noDbSearch = await fetch(`${base}/api_android/search.php?q=thaharah`);
  assert.equal(noDbSearch.status, 503);
});
