import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {buildLinkIndex,floorValue,linksForPage,registerMatnSharh,validPairs} from './matn-sharh.js';

function library({extra=false}={}){
  const db=new Database(':memory:');
  db.exec(`CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);
    CREATE TABLE pages(id INTEGER,part INTEGER,page INTEGER,seal TEXT,nass TEXT,book_id INTEGER,PRIMARY KEY(book_id,id));
    CREATE TABLE matn_sharh_pages(matn INTEGER,matn_id INTEGER,sharh INTEGER,sharh_id INTEGER);`);
  const book=db.prepare('INSERT INTO books_meta VALUES(?,?)'),page=db.prepare('INSERT INTO pages(id,part,page,nass,book_id) VALUES(?,?,?,?,?)'),link=db.prepare('INSERT INTO matn_sharh_pages VALUES(?,?,?,?)');
  book.run(1,'المتن');book.run(2,'الشرح الأول');book.run(3,'الشرح الثاني');
  for(let i=1;i<=10;i++)page.run(i,1,i,'متن '+i,1);
  for(let i=1;i<=30;i++){page.run(i,2,100+i,'شرح أ '+i,2);page.run(i,1,200+i,'شرح ب '+i,3);}
  link.run(1,2,2,5);link.run(1,2,2,6);link.run(1,2,2,5);   // two pages of the first sharh, one duplicate row
  link.run(1,2,3,7);                                       // a second sharh book for the same matn page
  link.run(1,6,2,20);
  link.run(1,6,9,1);                                       // linked book that is not in this library
  link.run(1,8,2,25);
  return db;
}
async function serve(t,db,options={}){
  const app=express();const invalidate=registerMatnSharh(app,{getDb:()=>db,...options});
  const server=await new Promise(ok=>{const s=app.listen(0,'127.0.0.1',()=>ok(s));});t.after(()=>{server.closeAllConnections();server.close();});
  return {invalidate,get:async path=>{const r=await fetch(`http://127.0.0.1:${server.address().port}/api/matn_sharh/${path}`);return {status:r.status,body:await r.json()};}};
}

test('floorValue finds the nearest earlier anchor',()=>{
  const values=Int32Array.from([2,6,8]);
  assert.equal(floorValue(values,1),null);
  assert.equal(floorValue(values,2),2);
  assert.equal(floorValue(values,5),2);
  assert.equal(floorValue(values,8),8);
  assert.equal(floorValue(values,100),8);
  assert.equal(floorValue(new Int32Array(),5),null);
});

test('index links both directions, removes duplicates and returns every linked book',()=>{
  const index=buildLinkIndex(library());
  assert.deepEqual(linksForPage(index,1,2),[
    {bookId:2,role:'sharh',exact:true,anchorPageId:2,pageIds:[5,6]},
    {bookId:3,role:'sharh',exact:true,anchorPageId:2,pageIds:[7]},
  ]);
  assert.deepEqual(linksForPage(index,2,6),[{bookId:1,role:'matn',exact:true,anchorPageId:6,pageIds:[2]}]);
  assert.deepEqual(linksForPage(index,3,7),[{bookId:1,role:'matn',exact:true,anchorPageId:7,pageIds:[2]}]);
  assert.deepEqual(linksForPage(index,1,1),[]);
});

test('pages between links use the nearest earlier link, marked as not exact',()=>{
  const index=buildLinkIndex(library());
  const groups=linksForPage(index,1,4);
  assert.deepEqual(groups.map(g=>[g.bookId,g.exact,g.anchorPageId,g.pageIds]),[[2,false,2,[5,6]],[3,false,2,[7]]]);
  assert.deepEqual(linksForPage(index,2,10).map(g=>[g.bookId,g.exact,g.anchorPageId]),[[1,false,6]]);
  const later=linksForPage(index,1,7);
  assert.deepEqual(later.map(g=>[g.bookId,g.exact,g.anchorPageId]),[[2,false,6],[3,false,2]],'book 9 is not in the library');
});

test('endpoint returns titled groups, skips missing books/pages and keeps the old data shape',async t=>{
  const warnings=[];const api=await serve(t,library(),{log:{warn:m=>warnings.push(m)}});
  const {status,body}=await api.get('1/2');
  assert.equal(status,200);
  assert.deepEqual(body.groups,[
    {bookId:2,title:'الشرح الأول',role:'sharh',exact:true,anchorPageId:2,pages:[{pageId:5,part:2,page:105},{pageId:6,part:2,page:106}],more:false},
    {bookId:3,title:'الشرح الثاني',role:'sharh',exact:true,anchorPageId:2,pages:[{pageId:7,part:1,page:207}],more:false},
  ]);
  assert.deepEqual(body.data,[{linked_book_id:2,linked_page_id:5,type:'sharh'},{linked_book_id:2,linked_page_id:6,type:'sharh'},{linked_book_id:3,linked_page_id:7,type:'sharh'}]);
  const missing=(await api.get('1/6')).body.groups;
  assert.deepEqual(missing.map(g=>[g.bookId,g.exact]),[[2,true],[3,false]],'book 9 is not in the library');
  assert.deepEqual((await api.get('1/8')).body.groups[0].pages.map(p=>p.pageId),[25]);
  assert.deepEqual(warnings,['matn_sharh: 1 pasangan kitab tidak ditampilkan karena halaman yang dirujuk tidak cocok dengan perpustakaan ini.'],'pair 1→9 points at a missing book');
  const between=(await api.get('1/4')).body;
  assert.equal(between.data.length,0,'old clients only get exact links');
  assert.equal(between.groups.every(g=>!g.exact),true);
  assert.equal((await api.get('x/1')).status,400);
  assert.equal((await api.get('1/-1')).status,400);
  assert.deepEqual((await api.get('77/1')).body,{data:[],groups:[],error:null});
});

test('index is rebuilt after library changes and is empty while the database is updated',async t=>{
  const db=library();let busy=false;
  const api=await serve(t,db,{isBusy:()=>busy,log:{}});
  assert.equal((await api.get('1/1')).body.groups.length,0);
  db.prepare('INSERT INTO matn_sharh_pages VALUES(1,1,2,1)').run();
  assert.equal((await api.get('1/1')).body.groups.length,0,'cached index');
  api.invalidate();
  assert.equal((await api.get('1/1')).body.groups[0].pages[0].pageId,1);
  busy=true;assert.deepEqual((await api.get('1/1')).body,{data:[],groups:[],error:null});
  const offline=await serve(t,null);assert.equal((await offline.get('1/1')).status,503);
});

test('a library without the link table simply has no links',async t=>{
  const db=new Database(':memory:');db.exec('CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);CREATE TABLE pages(id INTEGER,part INTEGER,page INTEGER,nass TEXT,book_id INTEGER);');
  const api=await serve(t,db);
  assert.deepEqual((await api.get('1/1')).body,{data:[],groups:[],error:null});
});

test('pairs whose links point at missing pages are not shown (ids from another collection)',async t=>{
  const db=library();
  // A pair copied from another library: most referenced pages do not exist here.
  const link=db.prepare('INSERT INTO matn_sharh_pages VALUES(?,?,?,?)');
  for(let i=1;i<=50;i++)link.run(3,i,2,i*40);
  const rejected=[];buildLinkIndex(db,{onRejected:r=>rejected.push(r)});
  assert.deepEqual(rejected.map(r=>[r.matn,r.sharh]),[[1,9],[3,2]]);
  assert(rejected[1].matnRatio<0.7&&rejected[1].sharhRatio===0);
  const api=await serve(t,db,{log:{}});
  assert.deepEqual((await api.get('3/1')).body.groups,[],'book 2 is not shown as the sharh of book 3');
  assert.equal((await api.get('1/2')).body.groups.length,2,'valid pairs are unaffected');
  // 30 of 31 referenced sharh pages exist (96.8%): below the default 98%, accepted with a lower threshold.
  db.prepare('DELETE FROM matn_sharh_pages WHERE matn=3').run();
  for(let i=1;i<=30;i++)link.run(3,i,2,i);link.run(3,10,2,99);
  const rows=db.prepare('SELECT * FROM matn_sharh_pages WHERE matn=3').raw().all();
  assert(!validPairs(db,rows).has('3:2'));
  assert(validPairs(db,rows,0.95).has('3:2'));
});
