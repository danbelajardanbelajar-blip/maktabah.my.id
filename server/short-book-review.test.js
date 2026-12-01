import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import { registerShortBookReview } from './short-book-review.js';
import { countPageCharacters } from './short-book-worker.js';
import { restoreAdminEntities } from '../src/lib/admin-loader.ts';
import { adminLocation, adminGroup, adminParent } from '../src/lib/admin-navigation.ts';

test('counts visible Unicode text across styles and entities, collapses spacing and excludes harakat', () => {
  assert.equal(countPageCharacters('<p>كِتاب&nbsp; &#x1F4D6;</p><script>ignored</script><!-- ignored -->'), 6);
  assert.equal(countPageCharacters(' \n\u200f&#99999999;&nbsp; '), 0);
});

test('admin review scans both sources, clamps pages, excludes the boundary and refreshes after writes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'short-book-review-'));
  const db = new Database(path.join(dir, 'main.db'));
  const extra = new Database(path.join(dir, 'extra.db'));
  const init = 'CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER); CREATE TABLE pages(book_id INTEGER, id INTEGER, nass TEXT, PRIMARY KEY(book_id,id))';
  db.exec(init);
  extra.exec(init);
  db.exec(`CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO categories VALUES (1, 'Fiqih');
    INSERT INTO books_meta VALUES (1, 'Pendek', 1), (2, 'Batas', 1), (3, 'Kosong', NULL), (4, 'Gabungan', 1), (5, 'Panjang', 1);
    INSERT INTO pages VALUES (1, 1, '<p>abc</p>'), (1, 2, 'de'), (2, 1, '123456'), (4, 1, 'a'), (5, 1, '1234567890');`);
  extra.exec(`INSERT INTO books_meta VALUES (4, 'Duplikat', 1), (6, 'Tambahan', 1);
    INSERT INTO pages VALUES (4, 1, 'b'), (6, 1, 'Hi');`);
  extra.close();
  db.prepare('ATTACH DATABASE ? AS tambahan').run(path.join(dir, 'extra.db'));
  let busy = false;
  const app = express();
  const invalidate = registerShortBookReview(app, { getDb: () => db, isBusy: () => busy,
    requireAdmin: (req, res, next) => req.get('authorization') === 'Bearer test' ? next() : res.sendStatus(401) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const get = (query = '', token = 'test') => fetch('http://127.0.0.1:' + server.address().port + '/api/admin/short-books' + query, {headers:{Authorization:'Bearer ' + token}});
  assert.equal((await get('', 'wrong')).status, 401);
  assert.equal((await get('?threshold=5001')).status, 400);
  assert.equal((await get('?page=0')).status, 400);
  const completed = async query => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await get(query);
      if (response.status !== 202) return response;
      assert.equal(response.headers.get('retry-after'), '2');
      await response.text();
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error('Scan did not complete');
  };
  assert.equal((await get('?threshold=6')).status, 202);
  const first = await completed('?threshold=6&page=5');
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const initial = await first.json();
  assert.equal(initial.total, 4);
  assert.equal(initial.page, 1);
  assert.deepEqual(initial.data.map(({ bkid, characters, pages, editable }) => [bkid, characters, pages, editable]), [
    [3,0,0,true],[4,2,2,false],[6,2,1,false],[1,5,2,true],
  ]);
  assert.equal(initial.data.at(-1).cat_name, 'Fiqih');
  assert.equal((await (await completed()).json()).total, 6);

  db.exec(`UPDATE pages SET nass = 'long enough' WHERE book_id=1;
    DELETE FROM books_meta WHERE bkid=3;
    INSERT INTO books_meta (bkid,bk) VALUES (7,'Baru');
    WITH RECURSIVE ids(n) AS (SELECT 100 UNION ALL SELECT n+1 FROM ids WHERE n<129)
    INSERT INTO books_meta (bkid,bk) SELECT n, 'Kitab ' || n FROM ids;`);
  invalidate();
  const refreshed = await (await completed('?threshold=6')).json();
  assert.equal(refreshed.total, 33);
  assert.equal(refreshed.data.length, 30);
  assert.equal(refreshed.data[0].bkid, 7);
  const next = await (await get('?threshold=6&page=2')).json();
  assert.deepEqual(next.data.map(row => row.bkid), [129,4,6]);
  busy = true;
  assert.equal((await get()).status, 503);
});

test('links from short-book review can open the editor even for uncategorized books', async () => {
  assert.equal(adminParent('short_books'), 'categories');
  assert.equal(adminGroup('short_books'), 'Kitab');
  const route = adminLocation('#/admin?view=pages&book=5&from=short_books');
  const resolved = await restoreAdminEntities(route, {}, {
    book: async bkid => ({data:{bkid,bk:'Tanpa kategori',cat:null}}),
    categories: async () => { throw Error('Category lookup not needed'); },
    page: async () => { throw Error('Page lookup not needed'); },
  });
  assert.equal(resolved.book.bkid, 5);
  assert.equal(resolved.category, null);
});
