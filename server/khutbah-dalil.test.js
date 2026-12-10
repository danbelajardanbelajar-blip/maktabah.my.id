import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import {registerAskAi} from './ask-ai.js';
import {hadithPassage} from './khutbah-dalil.js';
import {createIsolatedAskHandler} from './ai-isolation.js';
import {buildHadithIndex} from './hadith-search-core.js';
import {hadithCatalogue} from './hadith-books.js';

const title=key=>hadithCatalogue.books.find(book=>book.key===key).titles[0];
const HADITH='قال رسول الله صلى الله عليه وسلم: أد الأمانة إلى من ائتمنك ولا تخن من خانك.';
const ULAMA='واعلم أن حفظ الأمانة من أعظم خصال المؤمنين، وقد أمر الله تعالى بأدائها إلى أهلها.';
const BLOCKED='قال ابن باز في هذا الموضع إن الأمانة واجبة على كل أحد من الناس.';
const reply=text=>new Response(JSON.stringify({candidates:[{content:{parts:[{text}]}}]}),{status:200});

function library(t,{index=true,stop=async()=>{}}={}) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'maktabah-khutbah-'));
  const file=path.join(dir,'maktabah.db'),configPath=path.join(dir,'ai-config.local.json');
  fs.writeFileSync(configPath,JSON.stringify({apiKey:'AIza'+'a'.repeat(35)}));
  const db=new Database(file);
  db.exec(`CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT,cat INTEGER);CREATE TABLE pages(id INTEGER,book_id INTEGER,part INTEGER,page INTEGER,nass TEXT);
    CREATE TABLE quran_ayah(surah_id INTEGER,ayah_no INTEGER,text TEXT);
    CREATE VIRTUAL TABLE pages_fts USING fts5(nass,content='pages');
    CREATE TRIGGER pages_ai AFTER INSERT ON pages BEGIN INSERT INTO pages_fts(rowid,nass) VALUES(new.rowid,new.nass);END;`);
  const add=(id,name,text)=>{db.prepare('INSERT INTO books_meta VALUES(?,?,1)').run(id,name);db.prepare('INSERT INTO pages VALUES(1,?,1,5,?)').run(id,text);};
  add(1,title('bukhari'),HADITH);add(2,'كتاب الأخلاق',ULAMA);add(3,'كتاب الفتاوى',BLOCKED);
  db.prepare('INSERT INTO quran_ayah VALUES(4,58,?)').run('إِنَّ اللَّهَ يَأْمُرُكُمْ أَنْ تُؤَدُّوا الْأَمَانَاتِ إِلَىٰ أَهْلِهَا');
  db.prepare('INSERT INTO quran_ayah VALUES(2,283,?)').run('فَإِنْ أَمِنَ بَعْضُكُمْ بَعْضًا فَلْيُؤَدِّ الَّذِي اؤْتُمِنَ أَمَانَتَهُ وَلْيَتَّقِ اللَّهَ رَبَّهُ');
  if(index)buildHadithIndex({paths:[db.pragma('database_list')[0].file],directory:path.join(dir,'hadith-search')});
  // The AI process must be gone before Windows lets the folder be removed.
  t.after(async()=>{await stop();db.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});});
  return {db,file,configPath};
}
async function serve(t,register) {
  const app=express();app.use(express.json());register(app);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
  return async body=>{
    const r=await fetch(`http://127.0.0.1:${server.address().port}/api/khutbah/dalil`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    return {status:r.status,data:await r.json()};
  };
}
const registration=(f,extras={})=>app=>registerAskAi(app,{getDb:()=>f.db,getStateDb:()=>f.db,hasAdditional:()=>false,cache:new Map(),configPath:f.configPath,env:{},requireAdmin:(_req,res)=>res.sendStatus(401),...extras});

test('a hadith passage stays next to the theme word and ignores footnotes',()=>{
  const other=n=>`حدثنا فلان عن فلان في الباب رقم ${n} حديثا طويلا لا يتعلق بالموضوع المطلوب أبدا.`;
  const page=[other(1),other(2),other(3),HADITH,other(4),other(5)].join(' ');
  const passage=hadithPassage(page,'الأمانة');
  assert.ok(passage.includes('أد الأمانة')&&!passage.includes('رقم 1')&&!passage.includes('رقم 5'),passage);
  assert.equal(hadithPassage('ومن الأمانة العلمية أن أذكر هنا الكتاب الذي سهل لي هذا العمل.','الأمانة'),null);
  assert.equal(hadithPassage(`${other(1)}
__________
(1) في الأصل الأمانة`,'الأمانة'),null);
});
test('an Indonesian theme returns literal quran, hadith and scholar sentences matching theme without excluded books',async t=>{
  const f=library(t);let calls=0;
  const request=await serve(t,registration(f,{fetchImpl:async(_url,options)=>{
    calls++;
    const body=JSON.parse(options.body);
    if(body.generationConfig?.responseSchema?.properties?.quran)return reply('{"quran":[2],"hadith":[1],"ulama":[1]}');
    return reply('{"direct":"الأمانة","turats":"باب صفات بر"}');
  }}));
  const {status,data}=await request({theme:'Menjaga amanah'});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);assert.equal(calls,2);
  assert.deepEqual(data.notes,[]);
  assert.deepEqual(data.quran.map(q=>[q.surah,q.from]),[[4,58]]);
  assert.deepEqual(data.hadith.map(s=>[s.bkid,s.pageId,s.juz,s.page]),[[1,1,1,5]]);
  assert.deepEqual(data.ulama.map(s=>s.bkid),[2]);
  assert.deepEqual(data.keywords,['الأمانة']);
  assert.deepEqual(data.hadith[0].hits,[0]);
  for(const [source,text] of [[data.hadith[0],HADITH],[data.ulama[0],ULAMA]])for(const unit of source.units)assert.ok(text.includes(unit),unit);
});
test('an Arabic theme needs no AI call and a missing hadith index is reported, not invented',async t=>{
  const f=library(t,{index:false});
  const request=await serve(t,registration(f,{fetchImpl:async()=>{throw new Error('AI must not be called');}}));
  const {data}=await request({theme:'الأمانة'});
  assert.equal(data.status,'success',data.message);
  assert.deepEqual(data.hadith,[]);assert.equal(data.notes.length,1);assert.equal(data.hadithPending,true);
  assert.ok(data.ulama.every(s=>s.bkid!==3));assert.ok(data.ulama.length);
});
test('bad themes, maintenance and unusable keywords end with a clear error',async t=>{
  const f=library(t);let maintenance=false;
  const request=await serve(t,registration(f,{isMaintenance:()=>maintenance,fetchImpl:async()=>reply('{"direct":"amanah","turats":""}')}));
  assert.equal((await request({theme:'a'})).status,400);
  assert.equal((await request({theme:'Menjaga amanah'})).data.code,'NO_KEYWORDS');
  maintenance=true;
  assert.equal((await request({theme:'الأمانة'})).data.code,'DATABASE_BUSY');
});
test('the search also runs inside the isolated AI process',async t=>{
  let handler;
  const f=library(t,{stop:()=>handler?.shutdown()});
  handler=createIsolatedAskHandler({databasePaths:()=>({mainPath:f.file,statePath:f.file}),configPath:f.configPath,isMaintenance:()=>false});
  const request=await serve(t,app=>app.post('/api/khutbah/dalil',handler));
  const {status,data}=await request({theme:'الأمانة'});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.deepEqual(data.hadith.map(s=>s.bkid),[1]);
});
test('Riyadus Shalihin appears ahead of Bukhari and Muslim in hadith results',async t=>{
  const f=library(t);
  const RIYADH='عن عمر قال رسول الله صلى الله عليه وسلم: أد الأمانة ولا تخن من خانك يا أخي.';
  f.db.prepare('INSERT INTO books_meta VALUES(?,?,1)').run(4,'رياض الصالحين');
  f.db.prepare('INSERT INTO pages VALUES(1,?,1,12,?)').run(4,RIYADH);
  const request=await serve(t,registration(f,{fetchImpl:async()=>reply('{"quran":[],"hadith":[1,2],"ulama":[]}')}));
  const {status,data}=await request({theme:'الأمانة'});
  assert.equal(status,200);assert.equal(data.status,'success',data.message);
  assert.deepEqual(data.hadith.map(s=>s.bkid),[4,1]);
});
