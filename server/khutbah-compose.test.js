import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import {registerAskAi} from './ask-ai.js';
import {readComposition} from './khutbah-compose.js';
import {nuKhutbahDb} from './nu-khutbah.js';

const AYAH='يا أيها الذين آمنوا اتقوا الله حق تقاته';
const DALIL='أد الأمانة إلى من ائتمنك ولا تخن من خانك.';
const BLOCKED='قال ابن باز إن الأمانة واجبة على كل أحد من الناس.';
const good={ayahTranslation:'Bertakwalah.',dalilTranslations:['Tunaikan amanah.'],first:'Jamaah Jumat rahimakumullah, jagalah amanah sebagaimana tuntunan Nabi ﷺ.',second:'Marilah menjaga amanah.'};
const reply=data=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(data)}]}}]}),{status:200});
const request_=()=>({theme:'Menjaga amanah',minutes:10,ayah:{surah:3,from:102,to:102},dalil:[{bkid:1,pageId:1,text:DALIL}]});

async function setup(t,{writes=[good],verdicts=[{faithful:true,grounded:true,safe:true,reason:''}],user=7}={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maktabah-compose-'));
  const configPath=path.join(dir,'ai-config.local.json');
  fs.writeFileSync(configPath,JSON.stringify({apiKey:'AIza'+'a'.repeat(35)}));
  const db=new Database(':memory:');
  db.exec('CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);CREATE TABLE pages(id INTEGER,book_id INTEGER,part INTEGER,page INTEGER,nass TEXT);CREATE TABLE quran_ayah(surah_id INTEGER,ayah_no INTEGER,text TEXT)');
  for(const [id,text] of [[1,DALIL],[2,BLOCKED]]){db.prepare('INSERT INTO books_meta VALUES(?,?)').run(id,'كتاب '+id);db.prepare('INSERT INTO pages VALUES(1,?,1,5,?)').run(id,text);}
  db.prepare('INSERT INTO quran_ayah VALUES(3,102,?)').run(AYAH);
  const prompts=[];
  const fetchImpl=async(_url,options)=>{
    const body=JSON.parse(options.body),review=Boolean(body.generationConfig.responseSchema?.properties?.grounded);
    prompts.push({review,text:body.contents[0].parts[0].text});
    const list=review?verdicts:writes;
    return reply(list[Math.min(list.length-1,prompts.filter(p=>p.review===review).length-1)]);
  };
  const app=express();app.use(express.json());app.use((req,_res,next)=>{req.authUserId=user;next();});
  registerAskAi(app,{getDb:()=>db,getStateDb:()=>db,hasAdditional:()=>false,cache:new Map(),configPath,env:{},fetchImpl,requireAdmin:(_req,res)=>res.sendStatus(401)});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});});
  const send=async body=>{
    const r=await fetch(`http://127.0.0.1:${server.address().port}/api/khutbah/compose`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  };
  return {send,prompts,db};
}

test('a reviewed script is returned and the model only sees database text',async t=>{
  const {send,prompts}=await setup(t);
  const {status,data}=await send({...request_(),ayah:{surah:3,from:102,to:102,text:'teks palsu dari browser'}});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.equal(data.first,good.first);assert.deepEqual(data.dalilTranslations,good.dalilTranslations);
  assert.ok(prompts[0].text.includes(AYAH)&&prompts[0].text.includes(DALIL)&&!prompts[0].text.includes('teks palsu'));
  assert.deepEqual(prompts.map(p=>p.review),[false,true]);
});
test('anonymous users can compose while invented or excluded dalil never reach the model',async t=>{
  const anonymous=await setup(t,{user:null});
  assert.equal((await anonymous.send(request_())).status,200);
  const {send,prompts}=await setup(t);
  for(const [change,status] of [[{dalil:[{bkid:1,pageId:1,text:'حديث مختلق لا وجود له'}]},400],[{ayah:{surah:3,from:999,to:999}},400],[{minutes:60},400]])
    assert.equal((await send({...request_(),...change})).status,status,JSON.stringify(change));
  const blocked=await send({...request_(),dalil:[{bkid:2,pageId:1,text:BLOCKED}]});
  assert.equal(blocked.data.code,'AI_SOURCE_EXCLUDED');
  assert.equal(prompts.length,0);
});
test('Arabic written by the model is rewritten, and a rejected script is never shown',async t=>{
  const retried=await setup(t,{writes:[{...good,first:'Allah berfirman: إن الله مع الصابرين'},good]});
  assert.equal((await retried.send(request_())).data.status,'success');
  assert.ok(retried.prompts[1].text.includes('NASKAH SEBELUMNYA DITOLAK'));
  const refused=await setup(t,{verdicts:[{faithful:true,grounded:false,safe:true,reason:'Menambah hadis lain.'}]});
  const {data}=await refused.send(request_());
  assert.equal(data.code,'UNVERIFIED_SCRIPT');assert.equal(data.first,undefined);
  assert.equal(refused.prompts.length,4);
});
test('a wedding khutbah needs no second part and tells the model its kind',async t=>{
  const {send,prompts}=await setup(t,{writes:[{...good,second:''}]});
  const {data}=await send({...request_(),type:'nikah'});
  assert.equal(data.status,'success',data.message);assert.equal(data.second,'');
  assert.ok(prompts[0].text.startsWith('JENIS: Khutbah nikah'));
  assert.equal((await send({...request_(),type:'lain'})).status,400);
});
test('each account has a bounded number of compositions',async t=>{
  const {send}=await setup(t);
  for(let i=0;i<4;i++)assert.equal((await send(request_())).status,200);
  assert.equal((await send(request_())).status,429);
});
test('composition parsing rejects incomplete output',()=>{
  assert.ok(readComposition('{',0).error);
  assert.ok(readComposition(JSON.stringify(good),2).error);
  assert.equal(readComposition(JSON.stringify({...good,second:''}),1).result.second,'');
  assert.equal(readComposition(JSON.stringify(good),1).result.second,'');
  assert.deepEqual(readComposition(JSON.stringify({...good,unrelatedDalil:[1,1,2,0,'x']}),1).result.unrelatedDalil,[1]);
});
test('text length and reading duration are validated and forwarded to the prompt',async t=>{
  const {send,prompts}=await setup(t);
  const {status,data}=await send({...request_(),length:'ringkas',minutes:5});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.ok(prompts[0].text.includes('PANJANG first: sekitar 500 kata.'));
  assert.ok(prompts[0].text.includes('PERKIRAAN LAMA BACA: sekitar 5 menit.'));
  assert.equal((await send({...request_(),length:'super'})).status,400);
});
test('language option accepts jawa and forwards it to the prompt',async t=>{
  const {send,prompts}=await setup(t);
  const {status,data}=await send({...request_(),language:'jawa'});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.ok(prompts[0].text.includes('BAHASA: Bahasa Jawa'));
  assert.equal((await send({...request_(),language:'sunda'})).status,400);
});
test('claudeApiKey routes khutbah compose to Anthropic Messages API',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maktabah-claude-'));
  const configPath=path.join(dir,'ai-config.local.json');
  fs.writeFileSync(configPath,JSON.stringify({claudeApiKey:'sk-ant-test-'+'a'.repeat(30),claudeModel:'claude-sonnet-4-5'}));
  const db=new Database(':memory:');
  db.exec('CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);CREATE TABLE pages(id INTEGER,book_id INTEGER,part INTEGER,page INTEGER,nass TEXT);CREATE TABLE quran_ayah(surah_id INTEGER,ayah_no INTEGER,text TEXT)');
  db.prepare('INSERT INTO books_meta VALUES(1,?)').run('كتاب');db.prepare('INSERT INTO pages VALUES(1,1,1,5,?)').run(DALIL);
  db.prepare('INSERT INTO quran_ayah VALUES(3,102,?)').run(AYAH);
  const urls=[];
  const fetchImpl=async(url,options)=>{
    urls.push({url,key:options.headers['x-api-key'],body:JSON.parse(options.body)});
    const payload=urls.length===1?{...good,unrelatedDalil:[]}:{faithful:true,grounded:true,safe:true,reason:''};
    return new Response(JSON.stringify({content:[{type:'text',text:JSON.stringify(payload)}]}),{status:200});
  };
  const app=express();app.use(express.json());app.use((req,_res,next)=>{req.authUserId=9;next();});
  registerAskAi(app,{getDb:()=>db,getStateDb:()=>db,hasAdditional:()=>false,cache:new Map(),configPath,env:{},fetchImpl,requireAdmin:(_req,res)=>res.sendStatus(401)});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();fs.rmSync(dir,{recursive:true,force:true});});
  const r=await fetch(`http://127.0.0.1:${server.address().port}/api/khutbah/compose`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(request_())});
  const data=await r.json();
  assert.equal(r.status,200);assert.equal(data.status,'success',data.message);
  assert.equal(urls.length,2);
  assert.ok(urls.every(u=>u.url==='https://api.anthropic.com/v1/messages'&&u.key.startsWith('sk-ant-test-')));
  const log=db.prepare('SELECT action,status,meta_json FROM khutbah_logs ORDER BY id DESC LIMIT 1').get();
  const meta=JSON.parse(log.meta_json);
  assert.equal(log.action,'compose');assert.equal(log.status,'success');
  assert.equal(meta.first,good.first);assert.equal(meta.ayah.translation,good.ayahTranslation);
});
test('a stored NU Online khutbah is sent as ideas only and cited back',async t=>{
  const {send,prompts}=await setup(t);
  // NU Online khutbah live in their own database file, never in the library.
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maktabah-nu-'));
  process.env.NU_KHUTBAH_DB_PATH=path.join(dir,'nu-khutbah.db');
  t.after(()=>{delete process.env.NU_KHUTBAH_DB_PATH;});
  const url='https://islam.nu.or.id/khutbah/khutbah-jumat-menjaga-amanah-abc12';
  // Not stored yet, or not an NU Online address: refused before any model call.
  for(const reference of [{url},{url:'https://example.com/khutbah/x'}])
    assert.equal((await send({...request_(),reference})).status,400);
  assert.equal(prompts.length,0);
  nuKhutbahDb().prepare('INSERT INTO nu_khutbah(url,slug,title,body,fetched_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)').run(url,'x','Khutbah Jumat: Menjaga Amanah','Amanah adalah titipan yang harus dijaga dalam keluarga dan pekerjaan.');
  const {status,data}=await send({...request_(),reference:{url}});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.deepEqual(data.reference,{url,title:'Khutbah Jumat: Menjaga Amanah'});
  assert.ok(prompts[0].text.includes('REFERENSI KHUTBAH NU ONLINE')&&prompts[0].text.includes('titipan yang harus dijaga'));
  assert.ok(prompts[1].text.includes('"referensi"'),'the reviewer sees the reference too');
  const plain=await send(request_());
  assert.equal(plain.data.reference,null);
  assert.ok(!prompts.at(-2).text.includes('REFERENSI'));
});
