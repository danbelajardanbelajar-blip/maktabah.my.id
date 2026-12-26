// Runs the real server/index.js on throwaway databases: main plus an additional library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const SCHEMA = `
  CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT, catord INTEGER, lvl INTEGER);
  CREATE TABLE authors (authid INTEGER PRIMARY KEY, auth TEXT, inf TEXT, HigriD INTEGER, AD INTEGER);
  CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, inf TEXT, authno INTEGER, betaka TEXT);
  CREATE TABLE pages (id INTEGER, part INTEGER, page INTEGER, seal TEXT, nass TEXT, book_id INTEGER, PRIMARY KEY (book_id, id));
  CREATE TABLE titles (id INTEGER, book_id INTEGER, lvl INTEGER, sub INTEGER, tit TEXT);`;
const PASSWORD = 'contoh-sandi-uji';
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

test('server routes: volumes, additional library, categories, admin login and visitor address', { timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maktabah-routes-'));
  const main = new Database(path.join(dir, 'main.db'));
  // Pages of different books share IDs; book 1 sorts first, so a lookup without the book finds volume 9.
  main.exec(`${SCHEMA}
    INSERT INTO categories VALUES (1,'Fikih',1,0),(2,'Hadis',2,0);
    INSERT INTO authors VALUES (10,'Penulis Utama',NULL,NULL,NULL);
    INSERT INTO books_meta VALUES (1,'Kitab satu',1,NULL,10,NULL),(2,'Kitab dua jilid',1,NULL,10,NULL);
    INSERT INTO pages VALUES (1,9,1,NULL,'x',1),(2,9,2,NULL,'x',1),(3,9,3,NULL,'x',1),(4,9,4,NULL,'x',1);
    INSERT INTO pages VALUES (1,1,5,NULL,'a',2),(2,1,6,NULL,'b',2),(3,2,5,NULL,'c',2),(4,2,6,NULL,'d',2);`);
  main.close();
  const extra = new Database(path.join(dir, 'extra.db'));
  extra.exec(`${SCHEMA}
    INSERT INTO authors VALUES (10,'Penulis lain dengan ID sama',NULL,NULL,NULL),(20,'Penulis Tambahan',NULL,NULL,NULL);
    INSERT INTO books_meta VALUES (50,'Kitab tambahan',1,NULL,20,NULL);
    INSERT INTO pages VALUES (1,1,1,NULL,'isi tambahan',50);`);
  extra.close();

  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', LOCAL_EXPORT_MODE: '', ADMIN_USERNAME: '', ADMIN_PASSWORD: PASSWORD,
      DB_PATH: path.join(dir, 'main.db'), TAMBAHAN_DB_PATH: path.join(dir, 'extra.db'), TAFSIR_DB_PATH: path.join(dir, 'none.db'),
      ROWA_DATABASE_DIR: path.join(dir, 'rowa'), AUTHOR_DATABASE_DIR: path.join(dir, 'authors') },
  });
  const exited = new Promise(resolve => child.once('exit', resolve));
  t.after(async () => { child.kill(); await exited; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

  const call = async (url, { method = 'GET', body, headers = {} } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  for (let i = 0; ; i++) {
    try { await call('/api/categories'); break; } catch (error) { if (i > 150) throw error; await new Promise(resolve => setTimeout(resolve, 100)); }
  }

  assert.equal((await call('/api/book/2/next_juz/1')).body.data.id, 3);
  assert.equal((await call('/api/book/2/prev_juz/4')).body.data.id, 1);
  assert.equal((await call('/api/book/2/next_juz/3')).body.data, null);

  const latest = (await call('/api/latest-books')).body.data;
  assert.deepEqual(latest.map(b => [b.bkid, b.author_name]), [[50, 'Penulis Tambahan'], [2, 'Penulis Utama'], [1, 'Penulis Utama']]);

  assert.equal((await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: '123' } })).status, 401);
  const login = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
  assert.equal(login.status, 200);
  const headers = { Authorization: `Bearer ${login.body.token}` };

  const move = (bookIds, newCategoryId) => call('/api/admin/books/bulk-move', { method: 'PUT', headers, body: { bookIds, newCategoryId } });
  assert.deepEqual((await move([1, 50], 2)).body, { success: true, moved: 2 });
  assert.equal((await call('/api/book/50')).body.data.cat, 2);
  assert.equal((await call('/api/book/1')).body.data.cat, 2);
  assert.equal((await move([2, 999], 2)).status, 404);
  assert.equal((await call('/api/book/2')).body.data.cat, 1);
  assert.equal((await move([2], 77)).status, 404);

  assert.equal((await call('/api/admin/book/50/pages', { headers })).body.total, 1);
  assert.equal((await call('/api/admin/page/50/1', { headers })).body.data.nass, 'isi tambahan');
  assert.equal((await call('/api/admin/page/50/1', { method: 'PUT', headers, body: { nass: 'y', part: 1, page: 1 } })).status, 409);
  assert.equal((await call('/api/admin/page/50/9', { method: 'DELETE', headers })).status, 404);

  const rename = name => call('/api/admin/category/1', { method: 'PUT', headers, body: { name } });
  for (const bad of [undefined, null, '   ']) assert.equal((await rename(bad)).status, 400);
  assert.equal((await rename('Hadis')).status, 409);
  assert.equal((await rename('Fikih Baru')).status, 200);
  assert.equal((await call('/api/categories')).body.data.find(c => c.id === 1).name, 'Fikih Baru');

  // nginx on this machine reports the visitor as the last address; anything the visitor prepends is ignored.
  const submit = async i => (await call('/api/book-submit', { method: 'POST', body: { book_title: 'x' }, headers: { 'X-Forwarded-For': `10.0.0.${i}, 203.0.113.9` } })).status;
  const statuses = []; for (let i = 0; i < 6; i++) statuses.push(await submit(i));
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);

  const started = performance.now();
  assert.equal((await call(`/api/search?q=${encodeURIComponent('ا'.repeat(400))}`)).status, 200);
  assert.ok(performance.now() - started < 5000);
});
