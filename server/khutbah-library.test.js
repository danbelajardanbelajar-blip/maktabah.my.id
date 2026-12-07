import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {registerKhutbahLibrary,readScript} from './khutbah-library.js';

async function serve(t) {
  const db=new Database(':memory:'),app=express();app.use(express.json({limit:'2mb'}));
  const requireUser=(req,res,next)=>{const id=Number(req.headers['x-user']);if(!id)return res.sendStatus(401);req.user={id};next();};
  registerKhutbahLibrary(app,{getStateDb:()=>db,requireUser});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  return (method,route,{user,body}={})=>fetch(`http://127.0.0.1:${server.address().port}/api/khutbah${route}`,{method,headers:{'content-type':'application/json',...(user?{'x-user':String(user)}:{})},body:body?JSON.stringify(body):undefined});
}
const script={title:'Khutbah Jumat: Amanah',sections:[{title:'Khutbah Pertama',blocks:[{kind:'arabic',text:'الحمد لله'},{kind:'latin',text:'Isi\n\nparagraf\u0001'}]}]};

test('anyone can download a Word file and malformed scripts are refused',async t=>{
  const request=await serve(t);
  const ok=await request('POST','/export/docx',{body:script});
  assert.equal(ok.status,200);assert.match(ok.headers.get('content-type'),/wordprocessingml/);
  assert.equal(Buffer.from(await ok.arrayBuffer()).subarray(0,2).toString(),'PK');
  for(const body of [{},{title:'x',sections:[]},{title:'x',sections:[{title:'a',blocks:[{kind:'html',text:'a'}]}]},{title:'x',sections:[{title:'a',blocks:[{kind:'latin',text:'a'.repeat(200001)}]}]}])
    assert.equal((await request('POST','/export/docx',{body})).status,400);
  assert.equal(readScript(script).sections[0].blocks[1].text,'Isi\n\nparagraf');
});
test('saved khutbah belong to one account only',async t=>{
  const request=await serve(t),draft={theme:'Amanah'};
  assert.equal((await request('GET','/saved')).status,401);
  const {id}=await (await request('POST','/saved',{user:1,body:{title:'Satu',draft}})).json();
  assert.deepEqual(await (await request('POST','/saved',{user:1,body:{id,title:'Satu baru',draft}})).json(),{id});
  const list=await (await request('GET','/saved',{user:1})).json();
  assert.deepEqual(list.data.map(row=>[row.id,row.title]),[[id,'Satu baru']]);
  assert.equal((await (await request('GET',`/saved/${id}`,{user:1})).json()).draft,JSON.stringify(draft));
  assert.deepEqual((await (await request('GET','/saved',{user:2})).json()).data,[]);
  assert.equal((await request('GET',`/saved/${id}`,{user:2})).status,404);
  assert.equal((await request('DELETE',`/saved/${id}`,{user:2})).status,404);
  // Saving with a foreign id creates a copy and leaves the owner's script untouched.
  const foreign=await (await request('POST','/saved',{user:2,body:{id,title:'Lain',draft}})).json();
  assert.notEqual(foreign.id,id);
  assert.equal((await request('DELETE',`/saved/${id}`,{user:1})).status,200);
});
test('each account keeps at most fifty scripts',async t=>{
  const request=await serve(t);
  for(let i=0;i<50;i++)assert.equal((await request('POST','/saved',{user:3,body:{title:'a',draft:{}}})).status,200);
  assert.equal((await request('POST','/saved',{user:3,body:{title:'a',draft:{}}})).status,400);
});
