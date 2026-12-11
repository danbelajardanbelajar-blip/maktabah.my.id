import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {buildSuggestIndex, suggestThemes, titleTheme, canon, distance, registerKhutbahSuggest} from './khutbah-suggest.js';
import {ensureNuKhutbahSchema, NU_BOOK_BASE} from './nu-khutbah.js';

const rows = [
  ['Khutbah Jumat: Sabar atas Musibah', 'jumat', '2022-03-01', 'Kesabaran adalah separuh iman.'],
  ['Khutbah Jumat: Keutamaan Sabar ketika Sakit', 'jumat', '2023-05-01', ''],
  ['Khutbah Jumat: Menjaga Amanah dan Istiqamah dalam Kehidupan', 'jumat', '2025-01-10', ''],
  ['Khutbah Jumat: Pentingnya Menjaga Amanah Ilmu', 'jumat', '2021-01-10', ''],
  ['Khutbah Idul Adha 1446 H: Menanamkan Nilai Takwa dalam Ibadah Kurban', 'adha', '2025-06-01', ''],
  ['Khutbah Jumat: Perintah dan Manfaat Solat Berjamaah', 'jumat', '2009-01-01', ''],
  ['Khutbah Jumat: Istiqamah Pasca-Ramadhan', 'jumat', '2026-04-01', ''],
  ['Khutbah Jumat: Sabar atas Musibah', 'jumat', '2010-03-01', ''],
  ['Khutbah Jumat: Menjaga Lingkungan', 'jumat', '2024-03-01', 'Bumi adalah amanah dari Allah.'],
].map(([title, kind, published_at, excerpt], i) => ({url: `https://islam.nu.or.id/khutbah/k${i}`, title, kind, language: 'indonesia', published_at, excerpt, book_no: i + 1}));
const index = buildSuggestIndex(rows);
const themes = (q, options) => suggestThemes(index, q, options).map(r => r.theme);

test('the theme is the title without its "Khutbah …:" prefix', () => {
  assert.equal(titleTheme('Khutbah Idul Fitri 1446 H: Menjaga Amanah'), 'Menjaga Amanah');
  assert.equal(titleTheme('Khutbah Jumat Bahasa Jawa: Mapag Wulan Ramadhan'), 'Mapag Wulan Ramadhan');
  assert.equal(titleTheme("Khutbah Jum'at: Hikmah Hijrah"), 'Hikmah Hijrah');
  assert.equal(titleTheme('Apa yang Sudah Kita Persiapkan untuk Ramadhan?'), 'Apa yang Sudah Kita Persiapkan untuk Ramadhan?');
});

test('spelling variants and typos still match', () => {
  assert.equal(canon('ramadhan'), canon('ramadan'));
  assert.equal(canon('sholat'), canon('shalat'));
  assert.equal(canon('qurban'), canon('kurban'));
  assert.equal(distance('amanat', 'amanah', 1), 1);
  assert.equal(distance('sabar', 'zakat', 1), 2);
  assert.deepEqual(themes('ramadan'), ['Istiqamah Pasca-Ramadhan']);
  assert.ok(themes('shalat berjamaah').includes('Perintah dan Manfaat Solat Berjamaah'));
  assert.ok(themes('qurban').includes('Menanamkan Nilai Takwa dalam Ibadah Kurban'));
  assert.ok(themes('amanat ').includes('Menjaga Amanah dan Istiqamah dalam Kehidupan'));
});

test('the word being typed matches as a prefix; title matches rank above excerpt matches', () => {
  assert.deepEqual(themes('sab'), ['Sabar atas Musibah', 'Keutamaan Sabar ketika Sakit']);
  const amanah = themes('menjaga ama');
  assert.equal(amanah[0], 'Menjaga Amanah dan Istiqamah dalam Kehidupan');
  assert.ok(amanah.indexOf('Menjaga Lingkungan') > amanah.indexOf('Pentingnya Menjaga Amanah Ilmu'));
  assert.deepEqual(themes('kesabaran').slice(0, 2).sort(), ['Keutamaan Sabar ketika Sakit', 'Sabar atas Musibah']);
});

test('one entry per theme, the chosen type first, and unrelated words give nothing', () => {
  assert.equal(suggestThemes(index, 'sabar musibah ').length, 1);
  const sabar = suggestThemes(index, 'sabar musibah');
  assert.equal(new Set(sabar.map(r => r.theme)).size, sabar.length);
  assert.equal(sabar[0].theme, 'Sabar atas Musibah');
  assert.equal(sabar[0].year, 2022);
  assert.equal(sabar[0].bookId, NU_BOOK_BASE + 1);
  assert.equal(themes('nilai', {type: 'adha'})[0], 'Menanamkan Nilai Takwa dalam Ibadah Kurban');
  assert.deepEqual(themes('birrul walidain'), []);
  assert.deepEqual(themes('dan yang '), []);
  assert.deepEqual(themes(''), []);
});

test('GET /api/khutbah/nu-online/suggest answers from the collection', async () => {
  const db = new Database(':memory:');
  ensureNuKhutbahSchema(db);
  const insert = db.prepare('INSERT INTO nu_khutbah (url,slug,title,kind,language,published_at,excerpt) VALUES (?,?,?,?,?,?,?)');
  for (const row of rows) insert.run(row.url, row.url.split('/').pop(), row.title, row.kind, row.language, row.published_at, row.excerpt);
  const app = express();
  registerKhutbahSuggest(app, {getStateDb: () => db});
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/khutbah/nu-online/suggest`;
    const body = await (await fetch(`${base}?q=${encodeURIComponent('menjaga ama')}&type=jumat&language=indonesia`)).json();
    assert.equal(body.status, 'success');
    assert.equal(body.results[0].theme, 'Menjaga Amanah dan Istiqamah dalam Kehidupan');
    assert.equal(body.results[0].kindLabel, 'Khutbah Jumat');
    assert.match(body.results[0].url, /^https:\/\/islam\.nu\.or\.id\/khutbah\//);
    assert.deepEqual((await (await fetch(`${base}?q=a`)).json()).results, []);
  } finally {
    server.close();
    db.close();
  }
});

test('typed word beginnings are marked in a suggestion', async () => {
  const {highlightParts} = await import('../src/lib/khutbah-suggest.ts');
  assert.deepEqual(highlightParts('Menjaga Amanah Ilmu', 'menjaga ama'),
    [{text: 'Menjaga', hit: true}, {text: ' ', hit: false}, {text: 'Ama', hit: true}, {text: 'nah', hit: false}, {text: ' ', hit: false}, {text: 'Ilmu', hit: false}]);
  assert.deepEqual(highlightParts('Sabar', 'x'), [{text: 'Sabar', hit: false}]);
});
