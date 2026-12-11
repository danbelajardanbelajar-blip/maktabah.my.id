import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import {BOOK_SEARCH_PAGE_SIZE,bookExcerpt,foldText,parseBookQuery,registerBookSearch,scanBook} from './book-search.js';

const schema="CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);CREATE TABLE pages(id INTEGER,part INTEGER,page INTEGER,seal TEXT,nass TEXT,book_id INTEGER,PRIMARY KEY(book_id,id));";
function library(){
  const db=new Database(':memory:');db.exec(schema);
  db.prepare('INSERT INTO books_meta VALUES(?,?)').run(1,'مسند');
  const add=db.prepare('INSERT INTO pages(id,part,page,nass,book_id) VALUES(?,?,?,?,?)');
  add.run(1,1,1,'9 - حَدَّثَنَا أَبُو أُمَيَّةَ، حَدَّثَنَا عُثْمَانُ',1);
  add.run(2,1,2,'<span class="x">قال: <b>والصلاة</b> عماد الدين</span>&amp; &#1575;&lt;',1);
  add.run(3,1,3,'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ',1);
  add.run(4,2,1,'الزكاة والصلاه ﷺ',1);
  add.run(5,2,2,'رأى مُصْطَفَى رؤية مسؤول',1);
  for(let i=6;i<=50;i++)add.run(i,3,i,`باب ${i} الصلاة`,1);
  return db;
}
async function serve(t,options){
  const app=express();const invalidate=registerBookSearch(app,options);
  const server=await new Promise(ok=>{const s=app.listen(0,'127.0.0.1',()=>ok(s));});t.after(()=>{server.closeAllConnections();server.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  return {invalidate,get:async query=>{const r=await fetch(`${base}/api/book/${query}`);return {status:r.status,body:await r.json()};}};
}

test('text folding removes harakat, tatweel, tags and unifies letter variants',()=>{
  assert.equal(foldText('حَدَّثَنَا'),' حدثنا ');
  assert.equal(foldText('<b>الصـــلاة</b>،  والزكاة!'),' الصلاه والزكاه ');
  assert.equal(foldText('أإآٱا ى ئ ؤ'),' ااااا ي ي و ');
  assert.equal(foldText('Café BUKHARI'),' cafe bukhari ');
  assert.match(foldText('ﷺ'),/صلي الله عليه وسلم/);
  assert.equal(foldText(null),'  ');
});

test('queries are validated and parsed into folded words',()=>{
  assert.deepEqual(parseBookQuery('حدثنا'),{words:['حدثنا'],matching:'all'});
  assert.deepEqual(parseBookQuery('و الصلاة الصلاة'),{words:['الصلاه'],matching:'all'});
  assert.deepEqual(parseBookQuery('"إنما الأعمال"'),{words:['انما','الاعمال'],matching:'phrase'});
  assert.deepEqual(parseBookQuery('قال و قال','phrase'),{words:['قال','و','قال'],matching:'phrase'});
  for(const bad of ['', '   ', 'و', '!!', 'x'.repeat(301), undefined, ['a']])assert.throws(()=>parseBookQuery(bad),e=>e.status===400);
  assert.throws(()=>parseBookQuery('صلاة','fuzzy'),/pencocokan/);
  assert.throws(()=>parseBookQuery(Array.from({length:13},(_,i)=>'كلمة'+i).join(' ')),/1–12 kata/);
});

test('scan finds vocalised text from an unvocalised query and words inside longer words',()=>{
  const db=library(),scan=q=>scanBook(db,{bookId:1,...parseBookQuery(q)});
  assert.deepEqual(scan('حدثنا'),[1]);
  assert.deepEqual(scan('انما الاعمال').slice(),[3]);
  assert.deepEqual(scan('الصلاة').slice(0,3),[2,4,6]);
  assert.deepEqual(scan('مصطفي رؤيه'),[5]);
  assert.deepEqual(scan('صلى الله عليه وسلم'),[4]);
  assert.deepEqual(scan('span class'),[]);
  assert.deepEqual(scan('amp'),[]);
  assert.deepEqual(scan('عماد الدين'),[2]);
  assert.deepEqual(scanBook(db,{bookId:1,...parseBookQuery('الاعمال انما','phrase')}),[]);
  assert.deepEqual(scanBook(db,{bookId:1,...parseBookQuery('انما الاعمال','phrase')}),[3]);
});

test('excerpt keeps original text, strips HTML and marks every hit',()=>{
  const a=bookExcerpt('9 - حَدَّثَنَا أَبُو أُمَيَّةَ، حَدَّثَنَا عُثْمَانُ',parseBookQuery('حدثنا'));
  assert.equal(a.hits,2);
  assert.equal(a.snippet,'9 - \uE000حَدَّثَنَا\uE001 أَبُو أُمَيَّةَ، \uE000حَدَّثَنَا\uE001 عُثْمَانُ');
  const b=bookExcerpt('<span class="x">قال: <b>والصلاة</b></span>',parseBookQuery('الصلاة'));
  assert.equal(b.snippet,'قال: و\uE000الصلاة\uE001');
  assert(!/[<>]/.test(b.snippet));
  const long='كلمة '.repeat(200)+'هدف '+'كلمة '.repeat(200),c=bookExcerpt(long,parseBookQuery('هدف'));
  assert(c.snippet.startsWith('…')&&c.snippet.endsWith('…')&&c.snippet.includes('\uE000هدف\uE001'));
  assert(c.snippet.length<360);
  assert.equal(bookExcerpt('إِنَّمَا الأَعْمَالُ',parseBookQuery('انما الاعمال','phrase')).snippet,'\uE000إِنَّمَا الأَعْمَالُ\uE001');
});

test('endpoint pages results with an exact total and validates input',async t=>{
  const db=library(),api=await serve(t,{getDb:()=>db});
  const first=await api.get('1/search?q='+encodeURIComponent('الصلاة'));
  assert.equal(first.status,200);
  assert.equal(first.body.total,47);assert.equal(first.body.pages,3);assert.equal(first.body.results.length,BOOK_SEARCH_PAGE_SIZE);
  assert.deepEqual(first.body.results[0],{pageId:2,part:1,page:2,snippet:'قال: و\uE000الصلاة\uE001 عماد الدين & ا<',hits:1});
  const last=await api.get('1/search?page=3&q='+encodeURIComponent('الصلاة'));
  assert.equal(last.body.results.length,7);assert.equal(last.body.page,3);
  assert.equal((await api.get('1/search?page=4&q='+encodeURIComponent('الصلاة'))).status,400);
  assert.equal((await api.get('1/search?page=x&q='+encodeURIComponent('الصلاة'))).status,400);
  const none=await api.get('1/search?q='+encodeURIComponent('غيرموجود'));
  assert.deepEqual([none.status,none.body.total,none.body.pages,none.body.results.length],[200,0,1,0]);
  assert.equal((await api.get('1/search?q=')).status,400);
  assert.equal((await api.get('99/search?q='+encodeURIComponent('الصلاة'))).status,404);
  assert.equal((await api.get('abc/search?q='+encodeURIComponent('الصلاة'))).status,400);
});

test('cache is cleared on library changes and requests stop while the database is updated',async t=>{
  const db=library();let busy=false;const api=await serve(t,{getDb:()=>db,isBusy:()=>busy});
  const q='1/search?q='+encodeURIComponent('عماد');
  assert.equal((await api.get(q)).body.total,1);
  db.prepare('UPDATE pages SET nass=? WHERE id=3').run('عماد جديد');
  assert.equal((await api.get(q)).body.total,1,'cached ids are reused for paging');
  api.invalidate();
  assert.equal((await api.get(q)).body.total,2);
  busy=true;assert.equal((await api.get(q)).status,409);
  const offline=await serve(t,{getDb:()=>null});assert.equal((await offline.get(q)).status,503);
});

test('file databases are scanned read-only in a worker, including the additional library',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'book-search-'));let db;t.after(()=>{db?.close();fs.rmSync(dir,{recursive:true,force:true});});
  const files=['main','extra'].map(n=>path.join(dir,n+'.db'));
  for(const [i,file] of files.entries()){const d=new Database(file);d.exec(schema);d.prepare('INSERT INTO books_meta VALUES(?,?)').run(i?2:1,'k');d.prepare('INSERT INTO pages(id,part,page,nass,book_id) VALUES(1,1,1,?,?)').run('حَدَّثَنَا',i?2:1);d.close();}
  const before=files.map(f=>fs.readFileSync(f));
  db=new Database(files[0],{readonly:true});db.prepare('ATTACH DATABASE ? AS tambahan').run(files[1]);
  const api=await serve(t,{getDb:()=>db,hasAdditional:()=>true});
  assert.equal((await api.get('2/search?q='+encodeURIComponent('حدثنا'))).body.total,1);
  assert.equal((await api.get('1/search?q='+encodeURIComponent('حدثنا'))).body.results[0].pageId,1);
  files.forEach((f,i)=>assert.deepEqual(fs.readFileSync(f),before[i]));
});
