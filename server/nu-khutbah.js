// Buat Khutbah: khutbah dari NU Online (islam.nu.or.id/khutbah) sebagai referensi gagasan.
// NU Online tidak menyediakan pencarian sisi server, jadi daftar dan isi khutbah disalin bertahap
// ke database state. Isi hanya dipakai sebagai bahan gagasan AI dan cuplikan pendek; pembaca diarahkan
// ke tautan aslinya. Ayat dan hadis tetap hanya dari database (lihat khutbah-compose.js).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {parseNuOnlineArticleHtml,validateNuOnlineUrl,decodeHtmlEntities} from './nu-online.js';

const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const LIST_BASE='https://islam.nu.or.id/khutbah';
const USER_AGENT='MaktabahIndexer/1.0 (+https://maktab.my.id)';
const MAX_REFERENCE=8000;
const ARABIC=/[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/gu;

/** Links to /khutbah/<slug> on a list page; numeric slugs are pagination. */
export function parseNuKhutbahListHtml(html) {
  const seen=new Set(),posts=[];
  const anchor=/<a[^>]+href="((?:https:\/\/(?:(?:islam|www)\.)?nu\.or\.id)?\/khutbah\/[^"?#]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for(const match of String(html||'').matchAll(anchor)) {
    const href=match[1].replace(/\/+$/,'');
    const slug=href.split('/khutbah/')[1]||'';
    if(!slug||/^\d+$/.test(slug)||slug.includes('/'))continue;
    const url=`https://islam.nu.or.id/khutbah/${slug}`;
    if(seen.has(url))continue;
    const inner=match[2]||'';
    const heading=inner.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i)?.[1];
    const alt=inner.match(/\balt="([^"]{8,300})"/i)?.[1];
    const title=decodeHtmlEntities(String(heading||alt||inner).replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
    if(title.length<8)continue;
    seen.add(url);posts.push({url,slug,title});
  }
  return posts;
}

/** Kind of khutbah from its title; anything not Id or nikah is read as Jumat. */
export function khutbahKind(title) {
  const t=String(title||'').toLowerCase();
  if(/id(?:ul|il)?\s*-?\s*fitri|lebaran/.test(t))return 'fitri';
  if(/id(?:ul|il)?\s*-?\s*adh?ha|qurban\s+id/.test(t))return 'adha';
  if(/khutbah\s+nikah/.test(t))return 'nikah';
  return 'jumat';
}
export function khutbahLanguage(title) {
  const t=String(title||'').toLowerCase();
  if(/bahasa\s+jawa|basa\s+jawa/.test(t))return 'jawa';
  if(/bahasa\s+sunda|basa\s+sunda/.test(t))return 'sunda';
  if(/bahasa\s+madura/.test(t))return 'madura';
  if(/bahasa\s+(?:bugis|banjar|aceh|minang|sasak|melayu)/.test(t))return 'daerah';
  return 'indonesia';
}

const arabicShare=text=>{const letters=String(text).replace(/[\s\d\p{P}]/gu,'');return letters?(String(text).match(ARABIC)||[]).length/letters.length:0;};
/**
 * The Indonesian (or regional) body of the first khutbah: Arabic passages, the editor's
 * printing note, and the author's credit are dropped, so the model receives ideas, not dalil.
 */
export function khutbahReferenceText(paragraphs) {
  const list=(paragraphs||[]).map(p=>String(p).trim()).filter(Boolean);
  const start=list.findIndex(p=>/^khutbah\s+(?:i|pertama|1)\b\.?$/i.test(p));
  const end=list.findIndex((p,i)=>i>start&&/^khutbah\s+(?:ii|kedua|2)\b\.?$/i.test(p));
  const body=list.slice(start>=0?start+1:0,end>start?end:list.length);
  const kept=[];
  for(const p of body) {
    if(/^-{3,}$/.test(p))break;
    if(arabicShare(p)>0.3)continue;
    if(/^naskah khutbah .{0,80}berikut ini|untuk mencetak naskah/i.test(p))continue;
    const clean=p.replace(ARABIC,'').replace(/\(\s*\)|\s{2,}/g,' ').trim();
    if(clean.length<20)continue;
    kept.push(clean);
  }
  let text='';
  for(const p of kept){if(text.length+p.length+2>MAX_REFERENCE)break;text=text?`${text}\n\n${p}`:p;}
  return text;
}

export function ensureNuKhutbahSchema(stateDb) {
  stateDb.exec(`
    CREATE TABLE IF NOT EXISTS nu_khutbah (
      url TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'jumat',
      language TEXT NOT NULL DEFAULT 'indonesia',
      author TEXT,
      published_at TEXT,
      excerpt TEXT,
      body TEXT,
      fetch_failures INTEGER NOT NULL DEFAULT 0,
      listed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      fetched_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS nu_khutbah_pending ON nu_khutbah(fetched_at, fetch_failures);
    CREATE TABLE IF NOT EXISTS nu_khutbah_meta (key TEXT PRIMARY KEY, value TEXT);
  `);
}

/**
 * Its own SQLite file: on the server the state database is the library itself, and every write there
 * makes the AI source-policy check report "isi kitab berubah" for Tanya AI and Buat Khutbah.
 */
export const nuKhutbahFile=(env=process.env)=>env.NU_KHUTBAH_DB_PATH||path.join(path.dirname(fileURLToPath(import.meta.url)),'..','dev-data','nu-khutbah.db');
const connections=new Map();
export function nuKhutbahDb({readonly=false,env=process.env}={}) {
  const file=nuKhutbahFile(env),key=`${readonly}:${file}`;
  if(connections.has(key))return connections.get(key);
  if(readonly&&!fs.existsSync(file))return null;
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const db=new Database(file,{readonly,fileMustExist:readonly,timeout:2000});
  if(!readonly){db.pragma('journal_mode = WAL');ensureNuKhutbahSchema(db);}
  connections.set(key,db);
  return db;
}

/** Moves rows an earlier version kept in the state database, then removes its tables there. */
export function migrateNuKhutbah(nuDb,stateDb) {
  if(!stateDb||stateDb===nuDb)return 0;
  if(!stateDb.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nu_khutbah'").get())return 0;
  let moved=0;
  if(nuDb.prepare('SELECT COUNT(*) n FROM nu_khutbah').get().n===0) {
    const columns='url,slug,title,kind,language,author,published_at,excerpt,body,fetch_failures,listed_at,fetched_at';
    const insert=nuDb.prepare(`INSERT OR IGNORE INTO nu_khutbah(${columns}) VALUES(${columns.split(',').map(()=>'?').join(',')})`);
    const rows=stateDb.prepare(`SELECT ${columns} FROM nu_khutbah`).raw().all();
    const meta=stateDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='nu_khutbah_meta'").get()?stateDb.prepare('SELECT key,value FROM nu_khutbah_meta').all():[];
    nuDb.transaction(()=>{
      for(const row of rows)moved+=insert.run(...row).changes;
      for(const {key,value} of meta)setMeta(nuDb,key,value);
    })();
  }
  stateDb.exec('DROP TABLE IF EXISTS nu_khutbah; DROP TABLE IF EXISTS nu_khutbah_meta;');
  return moved;
}

const getMeta=(stateDb,key)=>stateDb.prepare('SELECT value FROM nu_khutbah_meta WHERE key=?').get(key)?.value??null;
const setMeta=(stateDb,key,value)=>stateDb.prepare('INSERT INTO nu_khutbah_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,String(value));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function fetchText(fetchImpl,url) {
  const res=await fetchImpl(url,{headers:{'User-Agent':USER_AGENT},signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw fail(`HTTP ${res.status}`,502);
  return res.text();
}

/**
 * One polite step: the newest list pages, the next older list page(s) until the end is reached,
 * then the bodies of khutbah not fetched yet. Safe to repeat; nothing is fetched twice.
 */
export async function syncNuKhutbah({stateDb,fetchImpl=fetch,listPages=3,articleLimit=25,delayMs=1500}) {
  ensureNuKhutbahSchema(stateDb);
  const insert=stateDb.prepare(`INSERT INTO nu_khutbah(url,slug,title,kind,language) VALUES(?,?,?,?,?)
    ON CONFLICT(url) DO UPDATE SET title=excluded.title,kind=excluded.kind,language=excluded.language`);
  let listed=0,fresh=0,fetched=0,failed=0;
  const readList=async page=>{
    const posts=parseNuKhutbahListHtml(await fetchText(fetchImpl,page===1?LIST_BASE:`${LIST_BASE}/${page}`));
    for(const post of posts) {
      const known=stateDb.prepare('SELECT 1 FROM nu_khutbah WHERE url=?').get(post.url);
      insert.run(post.url,post.slug,post.title,khutbahKind(post.title),khutbahLanguage(post.title));
      listed++;if(!known)fresh++;
    }
    return posts.length;
  };
  // Newest first, so a new Friday khutbah appears within one run.
  await readList(1);
  if(getMeta(stateDb,'backfill_done')!=='1') {
    let next=Math.max(2,Number(getMeta(stateDb,'backfill_next'))||2);
    for(let i=0;i<listPages;i++) {
      await wait(delayMs);
      // Each list page also carries a sidebar of popular khutbah, so an empty page has fewer than 3 links.
      const count=await readList(next).catch(()=>-1);
      if(count<0)break;
      if(count<3||next>=400){setMeta(stateDb,'backfill_done','1');break;}
      setMeta(stateDb,'backfill_next',++next);
    }
  }
  const pending=stateDb.prepare('SELECT url FROM nu_khutbah WHERE fetched_at IS NULL AND fetch_failures<3 ORDER BY listed_at DESC, rowid ASC LIMIT ?').all(articleLimit);
  const save=stateDb.prepare('UPDATE nu_khutbah SET title=COALESCE(NULLIF(?,\'\'),title),kind=?,language=?,author=?,published_at=?,excerpt=?,body=?,fetched_at=CURRENT_TIMESTAMP WHERE url=?');
  const miss=stateDb.prepare('UPDATE nu_khutbah SET fetch_failures=fetch_failures+1 WHERE url=?');
  for(const {url} of pending) {
    await wait(delayMs);
    try {
      const article=parseNuOnlineArticleHtml(await fetchText(fetchImpl,url),url);
      const body=khutbahReferenceText(article.paragraphs);
      if(body.length<200)throw fail('Isi khutbah tidak terbaca.',422);
      const title=article.title||'';
      const kindTitle=title||stateDb.prepare('SELECT title FROM nu_khutbah WHERE url=?').get(url)?.title;
      save.run(title,khutbahKind(kindTitle),khutbahLanguage(kindTitle),article.author||null,article.publishedAt||null,body.slice(0,300),body,url);
      fetched++;
    } catch {miss.run(url);failed++;}
  }
  return {listed,fresh,fetched,failed,...nuKhutbahStatus(stateDb)};
}

export function nuKhutbahStatus(stateDb) {
  ensureNuKhutbahSchema(stateDb);
  const row=stateDb.prepare('SELECT COUNT(*) total, COALESCE(SUM(body IS NOT NULL),0) ready, COALESCE(SUM(fetched_at IS NULL AND fetch_failures<3),0) pending FROM nu_khutbah').get();
  return {total:row.total,ready:row.ready,pending:row.pending,backfillDone:getMeta(stateDb,'backfill_done')==='1',backfillNext:Number(getMeta(stateDb,'backfill_next'))||2};
}

const STOPWORDS=new Set('dan atau yang di ke dari dalam untuk pada dengan ini itu adalah sebagai bagi kita kami kamu anda para serta agar supaya tentang terhadap oleh akan juga tidak bukan menjadi jadi cara ada khutbah jumat jum’at jumah idul fitri adha nikah naskah tema islam muslim bahasa jawa sunda'.split(' '));
/** Lowercase words of 3+ letters without common particles, with simple Indonesian affixes removed. */
export function themeTokens(text) {
  const words=String(text||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[’'`]/g,'').split(/[^a-z0-9]+/).filter(w=>w.length>=3&&!STOPWORDS.has(w));
  return [...new Set(words.map(stem))].filter(w=>w.length>=3);
}
function stem(word) {
  let w=word.replace(/(?:lah|kah|nya|pun)$/,'');
  w=w.replace(/(?:kan|an|i)$/,m=>w.length-m.length>=4?'':m);
  w=w.replace(/^(?:meng|meny|mem|men|me|peng|peny|pem|pen|pe|ber|be|ter|di|ke|se)/,m=>w.length-m.length>=4?'':m);
  return w;
}

/** Khutbah whose title or body shares words with the theme, title matches first. */
export function searchNuKhutbah(stateDb,{theme,type='jumat',language='indonesia',limit=5}) {
  ensureNuKhutbahSchema(stateDb);
  const tokens=themeTokens(theme).slice(0,8);
  if(!tokens.length)return [];
  const where=tokens.map(()=>'(title LIKE ? OR body LIKE ?)').join(' OR ');
  const rows=stateDb.prepare(`SELECT url,title,kind,language,published_at,excerpt,body FROM nu_khutbah WHERE body IS NOT NULL AND (${where})`)
    .all(...tokens.flatMap(token=>[`%${token}%`,`%${token}%`]));
  const wanted=['fitri','adha','nikah'].includes(type)?type:'jumat';
  // Rare words decide the match: in "menjaga amanah", amanah says more than menjaga.
  const total=Math.max(1,stateDb.prepare('SELECT COUNT(*) n FROM nu_khutbah WHERE body IS NOT NULL').get().n);
  const seen=rows.map(row=>({row,title:themeTokens(row.title),body:` ${String(row.body).toLowerCase()} `}));
  const inTitle=(title,token)=>title.some(word=>word===token||word.startsWith(token)||token.startsWith(word)&&word.length>=4);
  const weight=new Map(tokens.map(token=>{
    const df=seen.filter(item=>inTitle(item.title,token)||item.body.includes(token)).length;
    return [token,Math.log(1+total/Math.max(1,df))];
  }));
  const maxWeight=tokens.reduce((sum,token)=>sum+weight.get(token),0);
  const scored=[];
  for(const {row,title,body} of seen) {
    let titleWeight=0,bodyHits=0,covered=0;
    for(const token of tokens) {
      const w=weight.get(token);
      if(inTitle(title,token))titleWeight+=w;
      const count=body.split(token).length-1;
      if(count){bodyHits+=w*Math.min(count,5);covered+=w;}
    }
    // Without a title match, the body must hold most of the theme's weight.
    if(!titleWeight&&covered<maxWeight*0.7)continue;
    let score=titleWeight*20+bodyHits;
    if(titleWeight>=maxWeight-1e-9)score+=15;
    score+=row.kind===wanted?12:-12;
    if(row.language===language)score+=6;else if(row.language!=='indonesia')score-=8;
    scored.push({row,score});
  }
  scored.sort((a,b)=>b.score-a.score||String(b.row.published_at||'').localeCompare(String(a.row.published_at||'')));
  return scored.slice(0,limit).map(({row})=>({url:row.url,title:row.title,kind:row.kind,language:row.language,publishedAt:row.published_at||null,
    excerpt:String(row.excerpt||'').slice(0,240)}));
}

/** The stored reference for compose; null when it was never fetched. Only official NU Online URLs. */
export function loadNuKhutbahReference(url,db=nuKhutbahDb({readonly:true})) {
  let safe;
  try{safe=validateNuOnlineUrl(url);}catch{return null;}
  if(!db)return null;
  try {
    const row=db.prepare('SELECT url,title,body FROM nu_khutbah WHERE url=? AND body IS NOT NULL').get(safe);
    return row?{url:row.url,title:row.title,text:row.body}:null;
  } catch {return null;}
}

/**
 * Background sync: every 5 minutes while older khutbah remain, then every 6 hours for new ones.
 * Off under the test runner or with NU_KHUTBAH_SYNC=0.
 */
export function startNuKhutbahSync({getStateDb,fetchImpl=fetch,env=process.env}) {
  let timer=null,running=null,stopped=false;
  // One run at a time, whether started by the timer or by an administrator.
  const run=async()=>{
    const stateDb=getStateDb();
    if(!stateDb)return null;
    if(!running)running=syncNuKhutbah({stateDb,fetchImpl}).finally(()=>{running=null;});
    return running;
  };
  if(env.NU_KHUTBAH_SYNC==='0'||env.NODE_TEST_CONTEXT)return {stop(){},run};
  const schedule=ms=>{if(stopped)return;clearTimeout(timer);timer=setTimeout(tick,ms);timer.unref?.();};
  async function tick() {
    let next=6*3600000;
    try {
      const status=await run();
      if(status&&(!status.backfillDone||status.pending>0))next=5*60000;
    } catch(error) {
      console.warn('[NU khutbah] sync failed:',error.message);
      next=30*60000;
    }
    schedule(next);
  }
  schedule(Number(env.NU_KHUTBAH_SYNC_DELAY_MS)||90000);
  return {stop(){stopped=true;clearTimeout(timer);},run};
}

export function registerNuKhutbah(app,{getStateDb:getLegacyDb,requireAdmin,fetchImpl=fetch,env=process.env,getNuDb}) {
  // Opened on first use, so registering the routes (e.g. in tests) creates no file.
  let migrated=false;
  const getStateDb=getNuDb??(()=>{
    const db=nuKhutbahDb({env});
    if(!migrated){
      migrated=true;
      try{const moved=migrateNuKhutbah(db,getLegacyDb?.());if(moved)console.info(`[NU khutbah] ${moved} khutbah dipindah ke ${nuKhutbahFile(env)}`);}
      catch(error){console.warn('[NU khutbah] migration failed:',error.message);}
    }
    return db;
  });
  const sync=startNuKhutbahSync({getStateDb,fetchImpl,env});
  const limits=new Map();
  app.get('/api/khutbah/nu-online',(req,res)=>{
    const stateDb=getStateDb();
    if(!stateDb)return res.status(503).json({status:'error',message:'Database belum tersedia.'});
    const theme=String(req.query.theme||'').trim();
    if(theme.length<3||theme.length>150)return res.status(400).json({status:'error',message:'Isi tema sepanjang 3–150 karakter.'});
    const ip=req.ip||'unknown',now=Date.now();
    for(const [id,entry] of limits)if(now-entry.start>60000)limits.delete(id);
    const entry=limits.get(ip)||{start:now,count:0};
    if(entry.count>=30)return res.status(429).json({status:'error',message:'Terlalu banyak pencarian. Tunggu sebentar.'});
    entry.count++;limits.set(ip,entry);
    try {
      const results=searchNuKhutbah(stateDb,{theme,type:String(req.query.type||'jumat'),language:String(req.query.language||'indonesia')});
      const {ready}=nuKhutbahStatus(stateDb);
      res.set('Cache-Control','no-store').json({status:'success',results,indexed:ready});
    } catch {
      res.status(500).json({status:'error',message:'Referensi NU Online belum dapat dicari.'});
    }
  });
  app.get('/api/admin/nu-khutbah/status',requireAdmin,(_req,res)=>{
    const stateDb=getStateDb();
    if(!stateDb)return res.status(503).json({error:'Database state belum tersedia.'});
    res.json({success:true,...nuKhutbahStatus(stateDb)});
  });
  app.post('/api/admin/nu-khutbah/sync',requireAdmin,async(_req,res)=>{
    const stateDb=getStateDb();
    if(!stateDb)return res.status(503).json({error:'Database state belum tersedia.'});
    try {
      res.json({success:true,...await sync.run()});
    } catch(error) {res.status(error.status||500).json({error:error.message});}
  });
  return sync;
}
