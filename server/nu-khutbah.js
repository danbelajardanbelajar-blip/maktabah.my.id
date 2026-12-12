// Buat Khutbah: khutbah dari NU Online (islam.nu.or.id/khutbah) sebagai referensi gagasan.
// NU Online tidak menyediakan pencarian sisi server, jadi daftar dan isi khutbah disalin bertahap
// ke database state. Isi hanya dipakai sebagai bahan gagasan AI dan cuplikan pendek; pembaca diarahkan
// ke tautan aslinya. Ayat dan hadis tetap hanya dari database (lihat khutbah-compose.js).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Database from 'better-sqlite3';
import {parseNuOnlineArticleHtml,validateNuOnlineUrl,decodeHtmlEntities} from './nu-online.js';
import {generateKhutbahDocx} from './khutbah-library.js';
import {registerKhutbahSuggest} from './khutbah-suggest.js';
import {PRINT_ACTIONS_CSS,printActionsHtml,printActionsScript} from './print-actions.js';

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
  // The whole article (both khutbah, Arabic included) for the reader; older rows get it when first read.
  const columns=stateDb.prepare('PRAGMA table_info(nu_khutbah)').all().map(column=>column.name);
  if(!columns.includes('paragraphs'))stateDb.exec('ALTER TABLE nu_khutbah ADD COLUMN paragraphs TEXT');
  // A number that never changes (rowids may after VACUUM): the khutbah's book id in the library reader.
  if(!columns.includes('book_no')) {
    stateDb.exec(`ALTER TABLE nu_khutbah ADD COLUMN book_no INTEGER;
      UPDATE nu_khutbah SET book_no=rowid;
      CREATE UNIQUE INDEX IF NOT EXISTS nu_khutbah_book_no ON nu_khutbah(book_no);
      CREATE TRIGGER IF NOT EXISTS nu_khutbah_book_no_new AFTER INSERT ON nu_khutbah WHEN new.book_no IS NULL
      BEGIN UPDATE nu_khutbah SET book_no=(SELECT COALESCE(MAX(book_no),0)+1 FROM nu_khutbah) WHERE rowid=new.rowid; END;`);
  }
}

const MAX_ARTICLE=150000;
/** The article's paragraphs as stored for the reader: trimmed, non-empty, within a size limit. */
function articleParagraphs(paragraphs) {
  const kept=[];let size=0;
  for(const raw of paragraphs||[]) {
    const text=String(raw).replace(/\s+/g,' ').trim();
    if(!text)continue;
    if(size+text.length>MAX_ARTICLE)break;
    size+=text.length;kept.push(text);
  }
  return kept;
}

/**
 * Reader sections of a khutbah article: the opening note, Khutbah I and Khutbah II, each a list of
 * Arabic and Latin paragraphs. NU Online's own printing hint is left out.
 */
export function nuKhutbahSections(paragraphs) {
  const sections=[];
  let current={title:'Pengantar',blocks:[]},headings=0;
  for(const raw of paragraphs||[]) {
    const text=String(raw).replace(/\s*Untuk mencetak(?:nya|\s+naskah)\b[\s\S]*$/i,'').trim();
    if(!text)continue;
    const heading=text.match(/^khutbah\s+(i{1,2}|pertama|kedua|1|2)\s*[.:]?$/i);
    if(heading) {
      if(current.blocks.length)sections.push(current);
      headings++;
      current={title:/^(ii|kedua|2)$/i.test(heading[1])?'Khutbah II':'Khutbah I',blocks:[]};
      continue;
    }
    current.blocks.push({kind:arabicShare(text)>0.5?'arabic':'latin',text});
  }
  if(current.blocks.length)sections.push(current);
  if(!headings&&sections.length===1)sections[0].title='Naskah khutbah';
  return sections;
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

/** The canonical islam.nu.or.id address of a khutbah link from nu.or.id; null for anything else. */
export function nuKhutbahUrl(raw) {
  let safe;
  try{safe=new URL(validateNuOnlineUrl(raw));}catch{return null;}
  const slug=safe.pathname.match(/^\/khutbah\/([^/]+)\/?$/)?.[1];
  if(!slug||/^\d+$/.test(slug))return null;
  return `https://islam.nu.or.id/khutbah/${slug}`;
}

/** Reads one khutbah article; throws when its first khutbah has no readable prose. */
async function fetchKhutbahArticle(fetchImpl,url,{needBody=true}={}) {
  const article=parseNuOnlineArticleHtml(await fetchText(fetchImpl,url),url);
  const body=khutbahReferenceText(article.paragraphs);
  // The reader can show a khutbah whose prose is too short to serve as an AI reference.
  if(needBody&&body.length<200)throw fail('Isi khutbah tidak terbaca.',422);
  if(!article.paragraphs?.length)throw fail('Naskah khutbah tidak terbaca.',422);
  return {title:article.title||'',author:article.author||null,publishedAt:article.publishedAt||null,body,paragraphs:JSON.stringify(articleParagraphs(article.paragraphs))};
}

/**
 * One polite step: the newest list pages, the next older list page(s) until the end is reached,
 * then the bodies of khutbah not fetched yet. Safe to repeat; nothing is fetched twice.
 */
export async function syncNuKhutbah({stateDb,fetchImpl=fetch,listPages=3,articleLimit=25,delayMs=1500,shouldStop=()=>false}) {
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
    for(let i=0;i<listPages&&!shouldStop();i++) {
      await wait(delayMs);
      // Each list page also carries a sidebar of popular khutbah, so an empty page has fewer than 3 links.
      const count=await readList(next).catch(()=>-1);
      if(count<0)break;
      if(count<3||next>=400){setMeta(stateDb,'backfill_done','1');break;}
      setMeta(stateDb,'backfill_next',++next);
    }
  }
  const pending=stateDb.prepare('SELECT url FROM nu_khutbah WHERE fetched_at IS NULL AND fetch_failures<3 ORDER BY listed_at DESC, rowid ASC LIMIT ?').all(articleLimit);
  const save=stateDb.prepare('UPDATE nu_khutbah SET title=COALESCE(NULLIF(?,\'\'),title),kind=?,language=?,author=?,published_at=?,excerpt=?,body=?,paragraphs=?,fetched_at=CURRENT_TIMESTAMP WHERE url=?');
  const miss=stateDb.prepare('UPDATE nu_khutbah SET fetch_failures=fetch_failures+1 WHERE url=?');
  for(const {url} of pending) {
    if(shouldStop())break;
    await wait(delayMs);
    try {
      const article=await fetchKhutbahArticle(fetchImpl,url);
      const kindTitle=article.title||stateDb.prepare('SELECT title FROM nu_khutbah WHERE url=?').get(url)?.title;
      save.run(article.title,khutbahKind(kindTitle),khutbahLanguage(kindTitle),article.author,article.publishedAt,article.body.slice(0,300),article.body,article.paragraphs,url);
      fetched++;
    } catch {miss.run(url);failed++;}
  }
  // This run's counts; the status keeps its own total of khutbah given up on as failedTotal.
  const {failed:failedTotal,...status}=nuKhutbahStatus(stateDb);
  return {...status,failedTotal,listed,fresh,fetched,failed};
}

export function nuKhutbahStatus(stateDb) {
  ensureNuKhutbahSchema(stateDb);
  const row=stateDb.prepare('SELECT COUNT(*) total, COALESCE(SUM(body IS NOT NULL),0) ready, COALESCE(SUM(fetched_at IS NULL AND fetch_failures<3),0) pending, COALESCE(SUM(body IS NULL AND fetch_failures>=3),0) failed FROM nu_khutbah').get();
  return {total:row.total,ready:row.ready,pending:row.pending,failed:row.failed,backfillDone:getMeta(stateDb,'backfill_done')==='1',backfillNext:Number(getMeta(stateDb,'backfill_next'))||2};
}

/** Imports the given khutbah links now (an administrator's paste), replacing what was stored for them. */
export async function importNuKhutbahUrls({stateDb,fetchImpl=fetch,urls,delayMs=300}) {
  ensureNuKhutbahSchema(stateDb);
  const upsert=stateDb.prepare(`INSERT INTO nu_khutbah(url,slug,title,kind,language,author,published_at,excerpt,body,paragraphs,fetch_failures,fetched_at)
    VALUES(@url,@slug,@title,@kind,@language,@author,@publishedAt,@excerpt,@body,@paragraphs,0,CURRENT_TIMESTAMP)
    ON CONFLICT(url) DO UPDATE SET title=excluded.title,kind=excluded.kind,language=excluded.language,author=excluded.author,
      published_at=excluded.published_at,excerpt=excluded.excerpt,body=excluded.body,paragraphs=excluded.paragraphs,fetch_failures=0,fetched_at=CURRENT_TIMESTAMP`);
  const results=[];
  for(const [i,raw] of urls.entries()) {
    const url=nuKhutbahUrl(raw);
    if(!url){results.push({url:String(raw),status:'error',message:'Bukan tautan khutbah islam.nu.or.id/khutbah/….'});continue;}
    if(results.some(item=>item.url===url))continue;
    if(i)await wait(delayMs);
    try {
      const article=await fetchKhutbahArticle(fetchImpl,url);
      const known=stateDb.prepare('SELECT title FROM nu_khutbah WHERE url=?').get(url);
      const title=article.title||known?.title||url.split('/').pop();
      upsert.run({url,slug:url.split('/').pop(),title,kind:khutbahKind(title),language:khutbahLanguage(title),author:article.author,publishedAt:article.publishedAt,excerpt:article.body.slice(0,300),body:article.body,paragraphs:article.paragraphs});
      results.push({url,title,status:known?'updated':'added'});
    } catch(error) {
      results.push({url,status:'error',message:error.status===422?error.message:`Gagal membuka halaman (${error.message}).`});
    }
  }
  return results;
}

/**
 * A stored khutbah in full for the reader. Rows listed or fetched before the reader existed have no
 * article yet: it is fetched from NU Online once (when allowed) and kept. Null when the khutbah is not stored.
 */
/** Library reader ids of NU Online khutbah: far above any book id, never stored in the library. */
export const NU_BOOK_BASE=1800000000;
export const nuBookId=bookNo=>Number.isSafeInteger(bookNo)?NU_BOOK_BASE+bookNo:null;
export const isNuBookId=id=>Number.isSafeInteger(id)&&id>NU_BOOK_BASE&&id<NU_BOOK_BASE+100000000;

export async function readNuKhutbah({stateDb,fetchImpl=fetch,url,bookId,allowFetch=true}) {
  ensureNuKhutbahSchema(stateDb);
  let safe;
  if(bookId!==undefined) {
    if(!isNuBookId(bookId))throw fail('Khutbah tidak valid.');
    safe=stateDb.prepare('SELECT url FROM nu_khutbah WHERE book_no=?').get(bookId-NU_BOOK_BASE)?.url;
    if(!safe)return null;
  } else {
    safe=nuKhutbahUrl(url);
    if(!safe)throw fail('Tautan khutbah NU Online tidak valid.');
  }
  const select=stateDb.prepare('SELECT url,title,kind,language,author,published_at,paragraphs,book_no FROM nu_khutbah WHERE url=?');
  let row=select.get(safe);
  if(!row)return null;
  if(!row.paragraphs) {
    // allowFetch may be a function, asked only when a fetch is really needed.
    if(!(typeof allowFetch==='function'?allowFetch():allowFetch))throw fail('Terlalu banyak naskah baru dibuka. Tunggu sebentar lalu coba lagi.',429);
    const article=await fetchKhutbahArticle(fetchImpl,safe,{needBody:false});
    const body=article.body.length>=200?article.body:null;
    stateDb.prepare(`UPDATE nu_khutbah SET paragraphs=@paragraphs,author=COALESCE(author,@author),published_at=COALESCE(published_at,@publishedAt),
      body=COALESCE(body,@body),excerpt=COALESCE(excerpt,@excerpt),
      fetch_failures=CASE WHEN @readable THEN 0 ELSE fetch_failures END,
      fetched_at=CASE WHEN @readable THEN COALESCE(fetched_at,CURRENT_TIMESTAMP) ELSE fetched_at END WHERE url=@url`)
      .run({paragraphs:article.paragraphs,author:article.author,publishedAt:article.publishedAt,body,excerpt:body?.slice(0,300)??null,readable:body?1:0,url:safe});
    row=select.get(safe);
  }
  let paragraphs=[];
  try{paragraphs=JSON.parse(row.paragraphs);}catch{paragraphs=[];}
  return {url:row.url,bookId:nuBookId(row.book_no),title:row.title,kind:row.kind,language:row.language,author:row.author||null,publishedAt:row.published_at||null,sections:nuKhutbahSections(paragraphs)};
}

const KINDS=new Set(['jumat','fitri','adha','nikah']);
const LANGS=new Set(['indonesia','jawa','sunda','madura','daerah']);
/**
 * One page of stored khutbah, newest first (with words: titles holding more of them first). Every
 * word must be in the title or the body.
 * Public: titles, dates, and a short opening only; the reader goes to NU Online for the khutbah.
 */
export function listNuKhutbah(stateDb,{q='',kind='',language='',status='',page=1,pageSize=20}={},{admin=false}={}) {
  ensureNuKhutbahSchema(stateDb);
  const where=[],args=[],tokens=themeTokens(q).slice(0,8);
  for(const token of tokens){where.push('(title LIKE ? OR body LIKE ?)');args.push(`%${token}%`,`%${token}%`);}
  if(KINDS.has(kind)){where.push('kind=?');args.push(kind);}
  if(LANGS.has(language)){where.push('language=?');args.push(language);}
  if(admin&&status==='ready')where.push('body IS NOT NULL');
  if(admin&&status==='pending')where.push('body IS NULL AND fetch_failures<3');
  if(admin&&status==='failed')where.push('body IS NULL AND fetch_failures>=3');
  const clause=where.length?`WHERE ${where.join(' AND ')}`:'';
  const total=stateDb.prepare(`SELECT COUNT(*) n FROM nu_khutbah ${clause}`).get(...args).n;
  const size=Math.min(50,Math.max(1,Number(pageSize)||20));
  const current=Math.min(Math.max(1,Math.floor(Number(page))||1),Math.max(1,Math.ceil(total/size)));
  const rows=stateDb.prepare(`SELECT url,title,kind,language,author,published_at,excerpt,body IS NOT NULL ready,fetch_failures,fetched_at,book_no FROM nu_khutbah ${clause}
    ORDER BY ${tokens.length?`(${tokens.map(()=>'(title LIKE ?)').join('+')}) DESC, `:''}published_at IS NULL, published_at DESC, rowid ASC LIMIT ? OFFSET ?`)
    .all(...args,...tokens.map(token=>`%${token}%`),size,(current-1)*size);
  const items=rows.map(row=>({url:row.url,bookId:nuBookId(row.book_no),title:row.title,kind:row.kind,language:row.language,author:row.author||null,publishedAt:row.published_at||null,
    excerpt:String(row.excerpt||'').replace(/\s+/g,' ').slice(0,240),
    ...(admin?{ready:Boolean(row.ready),failures:row.fetch_failures,fetchedAt:row.fetched_at||null}:{})}));
  return {items,total,page:current,pageSize:size};
}

const STOPWORDS=new Set('dan atau yang di ke dari dalam untuk pada dengan ini itu adalah sebagai bagi kita kami kamu anda para serta agar supaya tentang terhadap oleh akan juga tidak bukan menjadi jadi cara ada khutbah jumat jum’at jumah idul fitri adha nikah naskah tema islam muslim bahasa jawa sunda'.split(' '));
/** Lowercase words of 3+ letters without common particles, with simple Indonesian affixes removed. */
export function themeTokens(text) {
  const words=String(text||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[’'`]/g,'').split(/[^a-z0-9]+/).filter(w=>w.length>=3&&!STOPWORDS.has(w));
  return [...new Set(words.map(stem))].filter(w=>w.length>=3);
}
export function stem(word) {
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
  const rows=stateDb.prepare(`SELECT url,title,kind,language,published_at,excerpt,body,book_no FROM nu_khutbah WHERE body IS NOT NULL AND (${where})`)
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
  return scored.slice(0,limit).map(({row})=>({url:row.url,bookId:nuBookId(row.book_no),title:row.title,kind:row.kind,language:row.language,publishedAt:row.published_at||null,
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
  // An administrator's fast import: one round after another, with a short pause between requests,
  // until every list page and body is in, nothing moves any more, or it is stopped.
  const fastDelay=Number(env.NU_KHUTBAH_FAST_DELAY_MS??500);
  const job={running:false,stopping:false,startedAt:null,finishedAt:null,rounds:0,fresh:0,fetched:0,failed:0,error:null};
  const startJob=({retryFailed=false}={})=>{
    if(job.running)return job;
    const stateDb=getStateDb();
    if(!stateDb)throw fail('Database khutbah belum tersedia.',503);
    if(retryFailed)stateDb.prepare('UPDATE nu_khutbah SET fetch_failures=0 WHERE body IS NULL').run();
    Object.assign(job,{running:true,stopping:false,startedAt:new Date().toISOString(),finishedAt:null,rounds:0,fresh:0,fetched:0,failed:0,error:null});
    job.done=(async()=>{
      try {
        let before=nuKhutbahStatus(stateDb);
        while(!job.stopping) {
          if(running)await running.catch(()=>{});
          if(job.stopping)break;
          running=syncNuKhutbah({stateDb,fetchImpl,listPages:10,articleLimit:40,delayMs:fastDelay,shouldStop:()=>job.stopping}).finally(()=>{running=null;});
          const result=await running;
          job.rounds++;job.fresh+=result.fresh;job.fetched+=result.fetched;job.failed+=result.failed;
          if(result.backfillDone&&result.pending===0)break;
          const moved=result.fetched||result.failed||result.backfillNext!==before.backfillNext||result.backfillDone!==before.backfillDone;
          if(!moved){job.error='Tidak ada kemajuan: halaman daftar NU Online tidak dapat dibuka.';break;}
          before=result;
        }
      } catch(error) {job.error=error.message;}
      finally {Object.assign(job,{running:false,stopping:false,finishedAt:new Date().toISOString()});}
    })();
    return job;
  };
  const stopJob=()=>{if(job.running)job.stopping=true;return job;};
  const jobStatus=()=>({running:job.running,stopping:job.stopping,startedAt:job.startedAt,finishedAt:job.finishedAt,rounds:job.rounds,fresh:job.fresh,fetched:job.fetched,failed:job.failed,error:job.error});
  const controls={run,startJob,stopJob,jobStatus,job};
  if(env.NU_KHUTBAH_SYNC==='0'||env.NODE_TEST_CONTEXT)return {stop(){job.stopping=true;},...controls};
  const schedule=ms=>{if(stopped)return;clearTimeout(timer);timer=setTimeout(tick,ms);timer.unref?.();};
  async function tick() {
    let next=6*3600000;
    // The administrator's fast import is already doing the work.
    if(job.running)return schedule(5*60000);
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
  return {stop(){stopped=true;job.stopping=true;clearTimeout(timer);},...controls};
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
  registerKhutbahSuggest(app,{getStateDb});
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
  const listLimits=new Map();
  app.get('/api/khutbah/nu-online/list',(req,res)=>{
    const ip=req.ip||'unknown',now=Date.now();
    for(const [id,entry] of listLimits)if(now-entry.start>60000)listLimits.delete(id);
    const entry=listLimits.get(ip)||{start:now,count:0};
    if(entry.count>=60)return res.status(429).json({status:'error',message:'Terlalu banyak permintaan. Tunggu sebentar.'});
    entry.count++;listLimits.set(ip,entry);
    const q=String(req.query.q||'').trim();
    if(q.length>150)return res.status(400).json({status:'error',message:'Kata kunci paling panjang 150 karakter.'});
    try {
      const stateDb=getStateDb();
      const result=listNuKhutbah(stateDb,{q,kind:String(req.query.kind||''),language:String(req.query.language||''),page:req.query.page});
      const {total,ready}=nuKhutbahStatus(stateDb);
      res.set('Cache-Control','no-store').json({status:'success',...result,stored:total,ready});
    } catch {
      res.status(500).json({status:'error',message:'Daftar khutbah NU Online belum dapat dimuat.'});
    }
  });
  // Opening an older khutbah in the reader fetches it from NU Online once; that part is limited per visitor.
  const readLimits=new Map();
  const freshAllowed=req=>{
    const ip=req.ip||'unknown',now=Date.now();
    for(const [id,entry] of readLimits)if(now-entry.start>60000)readLimits.delete(id);
    const entry=readLimits.get(ip)||{start:now,count:0};
    if(entry.count>=20)return false;
    entry.count++;readLimits.set(ip,entry);return true;
  };
  registerNuKhutbahBook(app,{getStateDb,fetchImpl,allowFetch:freshAllowed});
  app.get('/api/admin/nu-khutbah/status',requireAdmin,(_req,res)=>{
    const stateDb=getStateDb();
    if(!stateDb)return res.status(503).json({error:'Database state belum tersedia.'});
    res.json({success:true,...nuKhutbahStatus(stateDb),job:sync.jobStatus()});
  });
  app.get('/api/admin/nu-khutbah/list',requireAdmin,(req,res)=>{
    try {
      res.json({success:true,...listNuKhutbah(getStateDb(),{q:String(req.query.q||'').slice(0,150),kind:String(req.query.kind||''),status:String(req.query.status||''),page:req.query.page},{admin:true})});
    } catch {res.status(500).json({error:'Daftar khutbah belum dapat dimuat.'});}
  });
  app.post('/api/admin/nu-khutbah/import',requireAdmin,async(req,res)=>{
    const urls=Array.isArray(req.body?.urls)?req.body.urls.filter(url=>typeof url==='string'&&url.trim()).map(url=>url.trim()):[];
    if(!urls.length)return res.status(400).json({error:'Tempel minimal satu tautan khutbah NU Online.'});
    if(urls.length>30)return res.status(400).json({error:'Paling banyak 30 tautan sekali import.'});
    try {
      const results=await importNuKhutbahUrls({stateDb:getStateDb(),fetchImpl,urls,delayMs:Number(env.NU_KHUTBAH_FAST_DELAY_MS??300)});
      res.json({success:true,results,...nuKhutbahStatus(getStateDb())});
    } catch(error) {res.status(error.status||500).json({error:error.message});}
  });
  app.post('/api/admin/nu-khutbah/fast/start',requireAdmin,(req,res)=>{
    try {
      sync.startJob({retryFailed:req.body?.retryFailed===true});
      res.json({success:true,job:sync.jobStatus(),...nuKhutbahStatus(getStateDb())});
    } catch(error) {res.status(error.status||500).json({error:error.message});}
  });
  app.post('/api/admin/nu-khutbah/fast/stop',requireAdmin,(_req,res)=>{
    sync.stopJob();
    res.json({success:true,job:sync.jobStatus()});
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

const escapeHtml=value=>String(value).replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[char]);
const sourceText=khutbah=>`Sumber: NU Online${khutbah.author?`, ${khutbah.author}`:''}${khutbah.publishedAt?` (${String(khutbah.publishedAt).slice(0,10)})`:''}`;
/**
 * The khutbah as one reader page: one line per paragraph (the reader sets each line's direction),
 * section titles in bold, and the link to NU Online at the top and at the end.
 */
export function nuKhutbahPageText(khutbah) {
  // Not "Sumber:": the reader would style everything after it as a bahtsul masail reference list.
  const link=`${escapeHtml(sourceText(khutbah).replace(/^Sumber: /,'Naskah dari '))} — <a href="${escapeHtml(khutbah.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(khutbah.url)}</a>`;
  const lines=[link,''];
  for(const section of khutbah.sections) {
    lines.push(`<strong>${escapeHtml(section.title)}</strong>`);
    for(const block of section.blocks)lines.push(escapeHtml(block.text));
    lines.push('');
  }
  lines.push(link);
  return lines.join('\n');
}

/**
 * NU Online khutbah in the library reader, as books with ids above NU_BOOK_BASE and one page each.
 * Registered before the library's own book routes; any other id goes on to them unchanged.
 */
export function registerNuKhutbahBook(app,{getStateDb,fetchImpl=fetch,allowFetch=()=>true}) {
  const load=async(req,res,id)=>{
    const khutbah=await readNuKhutbah({stateDb:getStateDb(),fetchImpl,bookId:id,allowFetch:()=>allowFetch(req)});
    if(!khutbah){res.status(404).json({data:null,error:'Khutbah tidak ditemukan.'});return null;}
    return khutbah;
  };
  const failed=(res,error)=>res.status(error.status||502).json({data:null,error:error.status&&error.status<500?error.message:'Naskah belum dapat dimuat dari NU Online. Coba lagi nanti.'});
  const page=khutbah=>({id:1,part:1,page:1,text:nuKhutbahPageText(khutbah)});
  const route=(path,param,work)=>app.get(path,async(req,res,next)=>{
    const id=Number(req.params[param]);
    if(!isNuBookId(id))return next();
    res.set('Cache-Control','no-store');
    try{const khutbah=await load(req,res,id);if(khutbah)await work(khutbah,req,res);}
    catch(error){failed(res,error);}
  });
  route('/api/book/:id','id',(khutbah,_req,res)=>res.json({error:null,data:{bkid:khutbah.bookId,bk:khutbah.title,cat:null,category:'Khutbah NU Online',
    book_inf:`${sourceText(khutbah)} — ${khutbah.url}`,betaka:`${sourceText(khutbah)}\n${khutbah.url}`,auth:khutbah.author||'NU Online',author_inf:null,HigriD:null,AD:null,
    author_profiles:[],total_pages:1,source_url:khutbah.url}}));
  const only=(khutbah,req,res)=>res.json({error:null,data:page(khutbah)});
  const none=(_khutbah,_req,res)=>res.json({error:null,data:null});
  route('/api/book/:id/page','id',only);
  route('/api/book/:id/first','id',only);
  route('/api/book/:id/last','id',only);
  route('/api/book/:id/page/:pageId','id',(khutbah,req,res)=>res.json({error:null,data:Number(req.params.pageId)<=1?page(khutbah):null}));
  for(const path of ['/api/book/:id/next/:currentPageId','/api/book/:id/prev/:currentPageId','/api/book/:id/next_juz/:currentPageId','/api/book/:id/prev_juz/:currentPageId'])route(path,'id',none);
  route('/api/book/:id/position/:pageId','id',(_khutbah,_req,res)=>res.json({error:null,data:{index:1,total:1,part:1,page:1,parts:[{part:1,count:1,first:1,last:1}]}}));
  route('/api/book/:id/goto','id',only);
  route('/api/book/:id/pages','id',(khutbah,req,res)=>res.json({error:null,done:true,data:Number(req.query.after)>=1?[]:[page(khutbah)]}));
  route('/api/toc/:bookId','bookId',(khutbah,_req,res)=>res.json({error:null,data:khutbah.sections.map((section,i)=>({id:1,lvl:1,sub:i,tit:section.title}))}));
  route('/api/matn_sharh/:bookId/:pageId','bookId',(_khutbah,_req,res)=>res.json({data:[],groups:[],error:null}));
  route('/api/book/:id/search','id',(khutbah,req,res)=>{
    const words=String(req.query.q||'').toLowerCase().split(/\s+/).filter(Boolean).slice(0,10);
    const text=khutbah.sections.flatMap(section=>section.blocks.map(block=>block.text)).join(' ');
    const lower=text.toLowerCase(),at=words.length?lower.indexOf(words[0]):-1;
    const hit=words.length&&words.every(word=>lower.includes(word));
    const snippet=hit?`${at>60?'…':''}${text.slice(Math.max(0,at-60),at)}\uE000${text.slice(at,at+words[0].length)}\uE001${text.slice(at+words[0].length,at+words[0].length+100)}…`:'';
    res.json({total:hit?1:0,page:1,pages:1,pageSize:20,words,matching:'all',results:hit?[{pageId:1,part:1,page:1,snippet}]:[]});
  });
  route('/api/download/:id','id',async(khutbah,_req,res)=>{
    const buffer=await generateKhutbahDocx({title:khutbah.title,sections:khutbah.sections,source:{url:khutbah.url,label:'NU Online',author:khutbah.author,publishedAt:khutbah.publishedAt}});
    const name=khutbah.url.split('/').pop().replace(/[^A-Za-z0-9-]+/g,'-').slice(0,100)||'khutbah';
    res.set({'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':`attachment; filename="${name}.docx"`}).send(buffer);
  });
  route('/api/download/:id/pdf','id',(khutbah,_req,res)=>{
    res.set({'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex, nofollow'}).send(nuKhutbahPrintHtml(khutbah));
  });
}

/** Printable page of a khutbah (the reader's PDF button): opens the print dialog, link to the source on top and at the end. */
export function nuKhutbahPrintHtml(khutbah) {
  const source=`<p class="source">${escapeHtml(sourceText(khutbah))} — <a href="${escapeHtml(khutbah.url)}">${escapeHtml(khutbah.url)}</a></p>`;
  const body=khutbah.sections.map(section=>`<h2>${escapeHtml(section.title)}</h2>${section.blocks.map(block=>block.kind==='arabic'
    ?`<p dir="rtl" lang="ar">${escapeHtml(block.text)}</p>`:`<p dir="auto" class="latin">${escapeHtml(block.text)}</p>`).join('')}`).join('');
  return `<!doctype html><html lang="id"><head><meta charset="UTF-8"><title>${escapeHtml(khutbah.title)}</title><style>@page{margin:18mm}body{font:12pt/1.6 Calibri,Arial,sans-serif;color:#000;max-width:800px;margin:0 auto}h1{font-size:16pt;text-align:center}h2{font-size:13pt;border-bottom:1px solid #999;break-after:avoid}p[lang=ar]{font:19pt/2 "Traditional Arabic",Amiri,"Noto Naskh Arabic",serif;text-align:justify}.latin{text-align:justify}.source{font-size:10pt}a{color:#0563c1;word-break:break-all}${PRINT_ACTIONS_CSS}</style></head><body>${printActionsHtml(escapeHtml(khutbah.title))}<h1>${escapeHtml(khutbah.title)}</h1>${source}${body}${source}${printActionsScript({autoPrintMs:300})}</body></html>`;
}
