import test from 'node:test';
import assert from 'node:assert/strict';
import {HIGHLIGHT_MARK_CLASS,highlightPattern,highlightRanges,highlightRegex,highlightTerms} from '../src/lib/reader-highlight.ts';

const hits=(text,query)=>highlightRanges(text,highlightRegex(query)).map(([a,b])=>text.slice(a,b));

test('search syntax and harakat are removed from the words to highlight',()=>{
  assert.deepEqual(highlightTerms('"إِنَّمَا الأعمال"'),['الأعمال','إنما']);
  assert.deepEqual(highlightTerms('  (صلاة)*  +زكاة '),['صلاة','زكاة']);
  assert.deepEqual(highlightTerms('صلاة صلاة'),['صلاة']);
  assert.deepEqual(highlightTerms(''),[]);
  assert.deepEqual(highlightTerms(undefined),[]);
  assert.equal(highlightRegex('   '),null);
});

test('one-letter words are dropped unless they are the whole query',()=>{
  assert.deepEqual(highlightTerms('و الصلاة'),['الصلاة']);
  assert.deepEqual(highlightTerms('و'),['و']);
});

test('longest word wins and the term list is bounded',()=>{
  assert.deepEqual(highlightTerms('ab abc abcd'),['abcd','abc','ab']);
  assert.equal(highlightTerms(Array.from({length:30},(_,i)=>`w${i}x`).join(' ')).length,12);
  assert.equal(highlightTerms('x'.repeat(500))[0].length,64);
});

test('Arabic matching ignores harakat, tatweel and alif/ta marbuta/ya variants',()=>{
  assert.deepEqual(hits('إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ','انما الاعمال'),['إِنَّمَا','الأَعْمَالُ']);
  assert.deepEqual(hits('الصـــلاة والصلاه','الصلاة'),['الصـــلاة','الصلاه']);
  assert.deepEqual(hits('مصطفى مصطفي','مصطفى'),['مصطفى','مصطفي']);
  assert.deepEqual(hits('ٱلْحَمْدُ','الحمد'),['ٱلْحَمْدُ']);
  assert.deepEqual(hits('رؤية مسئول','روية مسيول'),['رؤية','مسئول']);
});

test('Latin matching is case-insensitive and regex characters are literal',()=>{
  assert.deepEqual(hits('Imam BUKHARI and bukhari','Bukhari'),['BUKHARI','bukhari']);
  assert.deepEqual(hits('a.b axb','a.b'),['a.b']);
  assert.doesNotThrow(()=>highlightRegex('[(\\'));
  assert.equal(highlightPattern('a+b'),'a[\\u064B-\\u065F\\u0670\\u0640]*\\+[\\u064B-\\u065F\\u0670\\u0640]*b[\\u064B-\\u065F\\u0670\\u0640]*');
});

test('ranges never overlap and the regex is reusable',()=>{
  const regex=highlightRegex('abc ab');
  assert.deepEqual(highlightRanges('abcab',regex),[[0,3],[3,5]]);
  assert.deepEqual(highlightRanges('abcab',regex),[[0,3],[3,5]]);
  assert.deepEqual(highlightRanges('',regex),[]);
  assert.deepEqual(highlightRanges('abc',null),[]);
});

test('one mark style is shared by reader and Kutub Hadis',()=>{
  assert.match(HIGHLIGHT_MARK_CLASS,/^reader-hit /);
});
