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

test('syncDsnMuiFatwas syncs all pages and searchDsnMuiFatwas searches by number or title', async () => {
  const stateDb = new Database(':memory:');
  try {
    const fakeFetch = async url => {
      if (url.endsWith('/page/2/')) {
        return new Response(SAMPLE_PAGE_2, { status: 200 });
      }
      return new Response(SAMPLE_PAGE_1, { status: 200 });
    };

    const synced = await syncDsnMuiFatwas(stateDb, { fetchImpl: fakeFetch });
    assert.equal(synced.count, 3);

    const byTitle = searchDsnMuiFatwas(stateDb, { query: 'murabahah' });
    assert.equal(byTitle.total, 1);
    assert.equal(byTitle.data[0].number_text, '04/DSN-MUI/IV/2000');

    const byNumber = searchDsnMuiFatwas(stateDb, { query: '169' });
    assert.equal(byNumber.total, 1);
    assert.equal(byNumber.data[0].number_num, 169);

    const bySingleDigit = searchDsnMuiFatwas(stateDb, { query: '01' });
    assert.equal(bySingleDigit.total, 1);
    assert.equal(bySingleDigit.data[0].title, 'Giro');
  } finally {
    stateDb.close();
  }
});

test('GET /api/search_dsn_mui auto-syncs on empty DB and returns matching fatwas', async () => {
  const stateDb = new Database(':memory:');
  const app = express();
  const fakeFetch = async url => {
    if (url.endsWith('/page/2/')) {
      return new Response(SAMPLE_PAGE_2, { status: 200 });
    }
    return new Response(SAMPLE_PAGE_1, { status: 200 });
  };

  registerDsnMui(app, { getStateDb: () => stateDb, fetchImpl: fakeFetch });

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const { port } = server.address();
    const res = await fetch(`http://127.0.0.1:${port}/api/search_dsn_mui?q=giro`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 1);
    assert.equal(body.data[0].number_text, '01/DSN-MUI/IV/2000');
    assert.equal(body.data[0].pdf_url, 'https://drive.google.com/file/d/abc001/view?usp=sharing');
  } finally {
    await new Promise(resolve => server.close(resolve));
    stateDb.close();
  }
});
