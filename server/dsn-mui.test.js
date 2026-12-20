import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import Database from 'better-sqlite3';
import {
  parseDsnMuiFatwaPageHtml,
  syncDsnMuiFatwas,
  searchDsnMuiFatwas,
  registerDsnMui,
} from './dsn-mui.js';

const SAMPLE_PAGE_1 = `
<html><body>
  <table>
    <tr>
      <th>Nomor Fatwa</th>
      <th>Tentang</th>
      <th>Baca / Unduh</th>
    </tr>
    <tr>
      <td valign="top">169/DSN-MUI/IX/2026</td>
      <td valign="top">Efek Beragun Aset Syariah</td>
      <td><a href="https://drive.google.com/file/d/abc169/view?usp=sharing">PDF</a></td>
    </tr>
    <tr>
      <td valign="top">04/DSN-MUI/IV/2000</td>
      <td valign="top">Murabahah <i>dan</i> Pembiayaan&#8217;nya</td>
      <td><a href="https://drive.google.com/file/d/abc004/view?usp=sharing">PDF</a></td>
    </tr>
  </table>
  <a href="https://dsnmui.or.id/kategori/fatwa/page/2/">2</a>
</body></html>
`;

const SAMPLE_PAGE_2 = `
<html><body>
  <table>
    <tr>
      <th>Nomor Fatwa</th>
      <th>Tentang</th>
      <th>Baca / Unduh</th>
    </tr>
    <tr>
      <td valign="top">01/DSN-MUI/IV/2000</td>
      <td valign="top">Giro</td>
      <td><a href="https://drive.google.com/file/d/abc001/view?usp=sharing">PDF</a></td>
    </tr>
  </table>
</body></html>
`;

function createSampleContentDb() {
  const contentDb = new Database(':memory:');
  contentDb.exec(`
    CREATE VIRTUAL TABLE dsn_mui_pages_fts USING fts5(
      number_text UNINDEXED,
      page_num UNINDEXED,
      content,
      tokenize='unicode61 remove_diacritics 2'
    );
  `);
  const insert = contentDb.prepare(
    'INSERT INTO dsn_mui_pages_fts (number_text, page_num, content) VALUES (?, ?, ?)'
  );
  insert.run('01/DSN-MUI/IV/2000', 2, 'Giro yang dibenarkan secara syariah yaitu giro yang dijalankan berdasarkan prinsip mudharabah dan wadiah.');
  insert.run('04/DSN-MUI/IV/2000', 3, 'Bank membeli barang yang diperlukan nasabah atas nama bank sendiri dengan akad jual beli murabahah.');
  return contentDb;
}

test('parseDsnMuiFatwaPageHtml extracts number, title, pdfUrl, year, and maxPage', () => {
  const parsed = parseDsnMuiFatwaPageHtml(SAMPLE_PAGE_1, 1);
  assert.equal(parsed.maxPage, 2);
  assert.equal(parsed.items.length, 2);
  assert.deepEqual(parsed.items[0], {
    numberText: '169/DSN-MUI/IX/2026',
    numberNum: 169,
    year: 2026,
    title: 'Efek Beragun Aset Syariah',
    pdfUrl: 'https://drive.google.com/file/d/abc169/view?usp=sharing',
    sourcePage: 1,
  });
  assert.equal(parsed.items[1].title, 'Murabahah dan Pembiayaan’nya');
  assert.equal(parsed.items[1].numberNum, 4);
  assert.equal(parsed.items[1].year, 2000);
});

test('syncDsnMuiFatwas syncs all pages and searchDsnMuiFatwas searches metadata and FTS5 PDF content', async () => {
  const stateDb = new Database(':memory:');
  const contentDb = createSampleContentDb();
  try {
    const fakeFetch = async url => {
      if (url.endsWith('/page/2/')) {
        return new Response(SAMPLE_PAGE_2, { status: 200 });
      }
      return new Response(SAMPLE_PAGE_1, { status: 200 });
    };

    const synced = await syncDsnMuiFatwas(stateDb, { fetchImpl: fakeFetch });
    assert.equal(synced.count, 3);

    const byTitle = searchDsnMuiFatwas(stateDb, { query: 'murabahah', contentDb });
    assert.equal(byTitle.total, 1);
    assert.equal(byTitle.data[0].number_text, '04/DSN-MUI/IV/2000');
    assert.equal(byTitle.data[0].match_page, 3);
    assert.ok(byTitle.data[0].match_snippet.includes('[[murabahah]]'));

    const byBodyOnly = searchDsnMuiFatwas(stateDb, { query: 'wadiah', contentDb });
    assert.equal(byBodyOnly.total, 1);
    assert.equal(byBodyOnly.data[0].number_text, '01/DSN-MUI/IV/2000');
    assert.equal(byBodyOnly.data[0].match_page, 2);
    assert.ok(byBodyOnly.data[0].match_snippet.includes('[[wadiah]]'));

    const byNumber = searchDsnMuiFatwas(stateDb, { query: '169', contentDb });
    assert.equal(byNumber.total, 1);
    assert.equal(byNumber.data[0].number_num, 169);
  } finally {
    contentDb.close();
    stateDb.close();
  }
});

test('GET /api/search_dsn_mui auto-syncs on empty DB and returns matching fatwas with snippets', async () => {
  const stateDb = new Database(':memory:');
  const contentDb = createSampleContentDb();
  const app = express();
  const fakeFetch = async url => {
    if (url.endsWith('/page/2/')) {
      return new Response(SAMPLE_PAGE_2, { status: 200 });
    }
    return new Response(SAMPLE_PAGE_1, { status: 200 });
  };

  registerDsnMui(app, { getStateDb: () => stateDb, getContentDb: () => contentDb, fetchImpl: fakeFetch });

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/search_dsn_mui?q=mudharabah`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 1);
    assert.equal(body.fullTextIndexed, true);
    assert.equal(body.data[0].number_text, '01/DSN-MUI/IV/2000');
    assert.equal(body.data[0].match_page, 2);
    assert.ok(body.data[0].match_snippet.includes('[[mudharabah]]'));
  } finally {
    await new Promise(resolve => server.close(resolve));
    contentDb.close();
    stateDb.close();
  }
});
