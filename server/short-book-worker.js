import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { decodeHtmlEntities } from './nu-online.js';

export function countPageCharacters(value) {
  const text = String(value ?? '')
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/&#(x[\da-f]+|\d+);/gi, (entity, code) =>
      (code[0].toLowerCase() === 'x' ? Number.parseInt(code.slice(1), 16) : Number(code)) <= 0x10ffff ? entity : '');
  const visible = decodeHtmlEntities(text).normalize('NFC').replace(/[\p{Cf}\p{M}]/gu, '').replace(/\s+/gu, ' ').trim();
  let count = 0;
  for (const _character of visible) count++;
  return count;
}

export function scanShortBooks(sources, ceiling) {
  const byId = new Map();
  let categories = new Map();

  for (const source of sources) {
    const db = new Database(source.file, { readonly: true, fileMustExist: true, timeout: 3000 });
    try {
      db.transaction(() => {
        if (source.name === 'main') {
          categories = new Map(db.prepare('SELECT id, name FROM categories').all().map(row => [row.id, row.name]));
        }
        const pages = db.prepare('SELECT nass FROM pages WHERE book_id = ?');
        const books = db.prepare('SELECT bkid, bk, cat FROM books_meta WHERE bkid > 0 ORDER BY bkid').all();
        for (const item of books) {
          let book = byId.get(item.bkid);
          if (!book) {
            book = { ...item, cat_name: categories.get(item.cat) || '', characters: 0, pages: 0, editable: true };
            byId.set(book.bkid, book);
          }
          if (source.name !== 'main') book.editable = false;
          if (book.characters >= ceiling) continue;

          for (const page of pages.iterate(book.bkid)) {
            book.characters += countPageCharacters(page.nass);
            book.pages++;
            if (book.characters >= ceiling) break;
          }
        }
      })();
    } finally {
      db.close();
    }
  }
  return [...byId.values()].filter(book => book.characters < ceiling)
    .sort((a, b) => a.characters - b.characters || a.bkid - b.bkid);
}

if (parentPort) {
  try {
    parentPort.postMessage({ rows: scanShortBooks(workerData.sources, workerData.ceiling) });
  } catch (error) {
    console.error('Short book review:', error);
    parentPort.postMessage({ error: 'Gagal memindai isi kitab. Coba lagi nanti.' });
  }
}
