import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findQaPairs, isQuestionLine, isAnswerLine, pageLines } from './qa-detect.js';
import { ensureQaSchema, startQaScan, forgetQaBook, listQaBooks, qaBookQuestions, invalidateQaList, saveQaResult, registerQaIndex } from './qa-index.js';

test('question and answer lines must start with the keyword as a whole word', () => {
  for (const line of ['Pertanyaan:', 'PERTANYAAN', '1. Pertanyaan: bolehkah?', '**Pertanyaan**', '- pertanyaan saya']) assert.ok(isQuestionLine(line), line);
  for (const line of ['Ada pertanyaan dari jamaah', 'Pertanyaannya adalah', 'السؤال']) assert.equal(isQuestionLine(line), false, line);
  for (const line of ['Jawaban:', 'JAWABAN', 'b. Jawaban: boleh']) assert.ok(isAnswerLine(line), line);
  for (const line of ['Jawab: boleh', 'Inilah jawaban kami', 'Jawabannya']) assert.equal(isAnswerLine(line), false, line);
});

test('page text is split into clean lines, including <br> and paragraph tags', () => {
  assert.deepEqual(pageLines('<p>Pertanyaan:&nbsp;a</p><p>Jawaban: b</p>x<br>  y  '), ['Pertanyaan: a', 'Jawaban: b', 'x', 'y']);
});

test('pairs need a jawaban after the pertanyaan, also across pages', () => {
  const result = findQaPairs([
    { id: 1, nass: 'Pengantar\nJawaban: tanpa pertanyaan sebelumnya tidak dihitung' },
    { id: 2, nass: 'Pertanyaan: Bagaimana hukum shalat jamak bagi musafir?\nJawaban: Boleh.' },
    { id: 3, nass: 'Pertanyaan:\nBagaimana hukum zakat profesi' },
    { id: 4, nass: 'menurut mazhab Syafi\'i?' },
    { id: 5, nass: 'Jawaban:\nTerdapat perbedaan pendapat.' },
    { id: 6, nass: 'Pertanyaan: yang tidak dijawab' },
  ]);
  assert.equal(result.pairs, 2);
  assert.deepEqual(result.items, [
    { pageId: 2, question: 'Bagaimana hukum shalat jamak bagi musafir?' },
    { pageId: 3, question: 'Bagaimana hukum zakat profesi menurut mazhab Syafi\'i?' },
  ]);
  assert.deepEqual(findQaPairs([{ id: 1, nass: 'نص عربي فقط' }]), { pairs: 0, items: [] });
});

function libraryFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-index-'));
  const schema = `CREATE TABLE books_meta (bkid INTEGER PRIMARY KEY, bk TEXT, cat INTEGER, authno INTEGER);
    CREATE TABLE pages (id INTEGER, book_id INTEGER, part INTEGER, page INTEGER, nass TEXT, PRIMARY KEY (book_id, id));`;
  const extra = new Database(path.join(dir, 'tambahan.db')); extra.exec(schema); extra.close();
  const db = new Database(path.join(dir, 'library.db')), stateDb = new Database(':memory:');
  db.exec(schema); db.exec(`ATTACH DATABASE '${path.join(dir, 'tambahan.db').replace(/'/g, "''")}' AS tambahan`);
  t.after(() => { db.close(); stateDb.close(); invalidateQaList(); fs.rmSync(dir, { recursive: true, force: true }); });
  const book = (schemaName, id, title) => db.prepare(`INSERT INTO ${schemaName}.books_meta VALUES (?, ?, 1, NULL)`).run(id, title);
  const page = (schemaName, bookId, pageId, text) => db.prepare(`INSERT INTO ${schemaName}.pages VALUES (?, ?, 1, ?, ?)`).run(pageId, bookId, pageId, text);
  ensureQaSchema(stateDb);
  const lookupBooks = ids => new Map(ids.map(id => {
    const row = db.prepare('SELECT bk FROM main.books_meta WHERE bkid = ? UNION ALL SELECT bk FROM tambahan.books_meta WHERE bkid = ?').get(id, id);
    return [id, { title: row?.bk, category: 'Bahtsul Masail', author: null }];
  }));
  return { db, stateDb, book, page, lookupBooks };
}

test('scan indexes books in both databases, and later scans only re-check changed books', async t => {
  const { db, stateDb, book, page, lookupBooks } = libraryFixture(t);
  book('main', 1, 'Keputusan Bahtsul Masail'); page('main', 1, 1, 'Pertanyaan: Hukum rokok?\nJawaban: Makruh.'); page('main', 1, 2, 'Pertanyaan: Hukum vape?\nJawaban: Sama.');
  book('main', 2, 'كتاب عربي'); for (let i = 1; i <= 50; i++) page('main', 2, i, 'نص عربي');
  book('main', 3, 'Kumpulan soal'); page('main', 3, 1, 'Pertanyaan: tanpa jawaban');
  book('tambahan', 4, 'Tanya Jawab Fiqih'); page('tambahan', 4, 1, 'PERTANYAAN\nApakah wudhu batal?'); page('tambahan', 4, 2, 'JAWABAN\nTidak.');

  const first = await startQaScan(db, stateDb, { hasTambahan: true, pauseRatio: 0 });
  assert.deepEqual([first.books, first.pending, first.scanned, first.found], [4, 4, 4, 2]);

  const list = listQaBooks(stateDb, lookupBooks);
  assert.deepEqual(list.items.map(b => [b.bookId, b.pairs, b.firstPage]), [[1, 2, 1], [4, 1, 1]]);
  assert.deepEqual([list.total, list.totalBooks, list.totalPairs], [2, 2, 3]);
  assert.deepEqual(list.items[0].questions, [{ pageId: 1, question: 'Hukum rokok?' }, { pageId: 2, question: 'Hukum vape?' }]);

  const search = listQaBooks(stateDb, lookupBooks, { q: 'VAPE' });
  assert.deepEqual(search.items.map(b => [b.bookId, b.questions.map(q => q.question)]), [[1, ['Hukum vape?']]]);
  assert.deepEqual(listQaBooks(stateDb, lookupBooks, { q: 'fiqih' }).items.map(b => b.bookId), [4], 'title match');
  assert.deepEqual(listQaBooks(stateDb, lookupBooks, { excluded: new Set([1]) }).items.map(b => b.bookId), [4], 'search policy');
  assert.deepEqual(qaBookQuestions(stateDb, 4).questions, [{ pageId: 1, question: 'Apakah wudhu batal?' }]);
  assert.equal(qaBookQuestions(stateDb, 2), null);

  assert.equal((await startQaScan(db, stateDb, { hasTambahan: true, pauseRatio: 0 })).pending, 0, 'nothing changed');
  page('main', 3, 2, 'Jawaban: sudah dijawab');                                                   // import adds a page
  db.prepare("UPDATE main.pages SET nass = 'Isi diganti' WHERE book_id = 1 AND id = 2").run(); forgetQaBook(stateDb, 1); // admin edit
  db.prepare('DELETE FROM tambahan.books_meta WHERE bkid = 4').run(); db.prepare('DELETE FROM tambahan.pages WHERE book_id = 4').run();
  const second = await startQaScan(db, stateDb, { hasTambahan: true, pauseRatio: 0 });
  assert.equal(second.pending, 2);
  invalidateQaList();
  assert.deepEqual(listQaBooks(stateDb, lookupBooks).items.map(b => [b.bookId, b.pairs]), [[1, 1], [3, 1]], 'deleted book pruned');
});

test('books the FTS index finds are scanned first, and the rest are still scanned', async t => {
  const { db, stateDb, book, page, lookupBooks } = libraryFixture(t);
  for (let id = 1; id <= 4; id++) { book('main', id, `Kitab ${id}`); page('main', id, 1, 'نص'); }
  book('main', 9, 'Bahtsul'); page('main', 9, 1, 'Pertanyaan: a?\nJawaban: b.');
  book('main', 5, 'Belum terindeks FTS'); page('main', 5, 1, 'Pertanyaan: c?\nJawaban: d.');
  db.exec("CREATE VIRTUAL TABLE pages_fts USING fts5(nass, content='pages'); INSERT INTO pages_fts(rowid, nass) SELECT rowid, nass FROM pages WHERE book_id <> 5");
  stateDb.exec('CREATE TABLE seen (n INTEGER PRIMARY KEY AUTOINCREMENT, bkid INTEGER); CREATE TRIGGER qa_seen AFTER INSERT ON qa_books BEGIN INSERT INTO seen (bkid) VALUES (NEW.bkid); END;');
  const result = await startQaScan(db, stateDb, { pauseRatio: 0, batchSize: 1 });
  const order = stateDb.prepare('SELECT bkid FROM seen ORDER BY n').all().map(r => r.bkid);
  assert.deepEqual(order, [9, 1, 2, 3, 4, 5], 'FTS candidate first, then every other book');
  assert.deepEqual([result.scanned, result.found], [6, 2]);
  assert.deepEqual(listQaBooks(stateDb, lookupBooks).items.map(b => b.bookId).sort(), [5, 9]);
});

test('the list endpoint answers with pages and the book endpoint with its questions', async t => {
  const stateDb = new Database(':memory:');
  t.after(() => { stateDb.close(); invalidateQaList(); });
  ensureQaSchema(stateDb);
  for (let id = 1; id <= 25; id++) saveQaResult(stateDb, id, { pairs: id, items: [{ pageId: id * 10, question: `Soal ${id}` }] }, 'f');
  const app = express();
  registerQaIndex(app, { getStateDb: () => stateDb, lookupBooks: ids => new Map(ids.map(id => [id, { title: `Kitab ${id}` }])), getExcluded: () => new Set([25]) });
  const server = app.listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const page2 = await (await fetch(`${base}/api/tanya-jawab?page=2`)).json();
  assert.equal(page2.status, 'success');
  assert.deepEqual([page2.total, page2.page, page2.items.length, page2.items[0].bookId], [24, 2, 4, 4]);
  const one = await (await fetch(`${base}/api/tanya-jawab/3`)).json();
  assert.deepEqual(one.questions, [{ pageId: 30, question: 'Soal 3' }]);
  assert.equal((await fetch(`${base}/api/tanya-jawab/25`)).status, 404, 'excluded book');
  assert.equal((await fetch(`${base}/api/tanya-jawab/abc`)).status, 404);
});
