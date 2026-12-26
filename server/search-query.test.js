import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { buildFtsMatch, generateWordVariations, MAX_QUERY_VARIATIONS, MAX_WORD_VARIATIONS } from './search-query.js';

test('ordinary words keep every alef, final ya and final ha variant', () => {
  assert.deepEqual(generateWordVariations('هدى'), ['هدي', 'هدى']);
  assert.equal(generateWordVariations('الاسلام').length, 64);
  assert.equal(generateWordVariations('الاستاذات').length, 256);
  assert.deepEqual(generateWordVariations(''), ['']);
});

test('words and queries full of alefs stay bounded and remain valid FTS5', t => {
  assert.ok(generateWordVariations('ا'.repeat(5000)).length <= MAX_WORD_VARIATIONS);
  const db = new Database(':memory:'); t.after(() => db.close());
  db.exec("CREATE VIRTUAL TABLE f USING fts5(nass); INSERT INTO f VALUES('قال الإمام الأستاذ'),('الاستاذات')");
  for (const q of ['ا'.repeat(40), Array(60).fill('ا'.repeat(12)).join(' '), 'الاستاذات والاساتذة', '"الامام الاستاذ"', 'الإمام الاستاذ']) {
    const { exactPhrase, andMatch } = buildFtsMatch(q);
    assert.ok((exactPhrase + andMatch).split(' OR ').length <= MAX_QUERY_VARIATIONS + 200);
    for (const match of [exactPhrase, andMatch]) if (match) db.prepare('SELECT count(*) n FROM f WHERE f MATCH ?').get(match);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM f WHERE f MATCH ?').get(buildFtsMatch('الامام').exactPhrase).n, 1);
});
