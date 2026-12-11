import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {readNote,registerReaderNotes} from './reader-notes.js';

test('a note is checked field by field',()=>{
  assert.deepEqual(readNote({bookId:7,pageId:12,part:1,page:3,bookTitle:'كتاب',quote:' قال ',color:'green'}),{bookId:7,pageId:12,part:1,page:3,bookTitle:'كتاب',quote:'قال',note:'',color:'green'});
  assert.throws(()=>readNote({bookId:7,pageId:12,quote:''}),{status:400});
  assert.throws(()=>readNote({bookId:'7',pageId:12,quote:'x'}),{status:400});
  assert.throws(()=>readNote({bookId:7,pageId:12,quote:'x',color:'red'}),{status:400});
  assert.throws(()=>readNote({bookId:7,pageId:12,quote:'x'.repeat(2001)}),/terlalu panjang/);
});

test('each account sees, edits and deletes only its own notes',async t=>{
  const db=new Database(':memory:');
  const app=express();app.use(express.json());
  const requireUser=(req,res,next)=>{const id=Number(req.headers['x-user']);if(!id)return res.sendStatus(401);req.user={id};next();};
  registerReaderNotes(app,{getStateDb:()=>db,requireUser});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const call=async(method,path,user,body)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}${path}`,{method,headers:{'Content-Type':'application/json',...(user?{'x-user':String(user)}:{})},...(body?{body:JSON.stringify(body)}:{})});return [response.status,await response.json().catch(()=>null)];};
  assert.equal((await call('GET','/api/user/reader-notes'))[0],401);
  const [, created]=await call('POST','/api/user/reader-notes',1,{bookId:7,pageId:12,part:1,page:3,bookTitle:'كتاب',quote:'قال الله',note:'penting'});
  assert.deepEqual([created.data.quote,created.data.color,created.data.note],['قال الله','yellow','penting']);
  await call('POST','/api/user/reader-notes',1,{bookId:8,pageId:1,quote:'نص آخر'});
  assert.equal((await call('GET','/api/user/reader-notes',1))[1].data.length,2);
  assert.equal((await call('GET','/api/user/reader-notes?bookId=7',1))[1].data.length,1);
  assert.equal((await call('GET','/api/user/reader-notes',2))[1].data.length,0);
  const id=created.data.serverId;
  assert.equal((await call('PUT',`/api/user/reader-notes/${id}`,2,{note:'bukan milik'}))[0],404);
  const [, edited]=await call('PUT',`/api/user/reader-notes/${id}`,1,{note:'diubah',color:'blue'});
  assert.deepEqual([edited.data.note,edited.data.color,edited.data.quote],['diubah','blue','قال الله']);
  assert.equal((await call('DELETE',`/api/user/reader-notes/${id}`,2))[0],404);
  assert.equal((await call('DELETE',`/api/user/reader-notes/${id}`,1))[0],200);
  assert.equal((await call('GET','/api/user/reader-notes?bookId=7',1))[1].data.length,0);
});
