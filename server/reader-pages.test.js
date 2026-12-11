import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {pagePosition,findPage,pagesAfter,registerReaderPages} from './reader-pages.js';

function library() {
  const db=new Database(':memory:');
  db.exec('CREATE TABLE pages(id INTEGER,book_id INTEGER,part INTEGER,page INTEGER,nass TEXT)');
  const insert=db.prepare('INSERT INTO pages VALUES(?,?,?,?,?)');
  // Book 7: volume 1 pages 1–3, volume 2 pages 1–2 and 5 (3 and 4 missing). Book 8 is another book.
  [[10,1,1],[11,1,2],[12,1,3],[20,2,1],[21,2,2],[22,2,5]].forEach(([id,part,page])=>insert.run(id,7,part,page,`نص ${id}`));
  insert.run(30,8,1,1,'كتاب آخر');
  return db;
}

test('a page knows its place in the book and the volumes it is spread over',()=>{
  const db=library();
  assert.deepEqual(pagePosition(db,'pages',7,20),{index:4,total:6,part:2,page:1,parts:[{part:1,count:3,first:1,last:3},{part:2,count:3,first:1,last:5}]});
  assert.equal(pagePosition(db,'pages',7,30),null,'a page of another book');
});

test('jumping goes to the n-th page or to a printed page, the next one when it is missing',()=>{
  const db=library();
  assert.equal(findPage(db,'pages',7,{index:'5'}).id,21);
  assert.equal(findPage(db,'pages',7,{index:'9'}),null);
  assert.equal(findPage(db,'pages',7,{part:'2',page:'2'}).id,21);
  assert.equal(findPage(db,'pages',7,{part:'2',page:'3'}).id,22,'page 3 of volume 2 is missing: page 5 follows');
  assert.equal(findPage(db,'pages',7,{page:'2'}).id,11,'without a volume, the first page printed 2');
  assert.equal(findPage(db,'pages',7,{part:'1',page:'9'}),null);
  assert.throws(()=>findPage(db,'pages',7,{page:'0'}),{status:400});
  assert.throws(()=>findPage(db,'pages',7,{index:'x'}),{status:400});
});

test('pages come in bulk in reading order, saying when the book ends',()=>{
  const db=library();
  assert.deepEqual(pagesAfter(db,'pages',7,0,4).data.map(page=>page.id),[10,11,12,20]);
  assert.equal(pagesAfter(db,'pages',7,0,4).done,false);
  const rest=pagesAfter(db,'pages',7,20,4);
  assert.deepEqual([rest.data.map(page=>page.id),rest.done],[[21,22],true]);
  assert.equal(pagesAfter(db,'pages',7,0,1000).data.length,6,'capped at 100 a request');
});

test('the routes answer with data and reject a bad book id',async t=>{
  const db=library();
  const app=express();registerReaderPages(app,{getDb:()=>db,pagesUnion:()=>'pages'});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const get=async path=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`);return [response.status,await response.json()];};
  assert.deepEqual((await get('/api/book/7/position/12'))[1].data.index,3);
  assert.equal((await get('/api/book/7/goto?part=2&page=5'))[1].data.text,'نص 22');
  assert.deepEqual((await get('/api/book/7/pages?after=12&limit=2'))[1].data.map(page=>page.id),[20,21]);
  assert.equal((await get('/api/book/abc/pages'))[0],400);
});
