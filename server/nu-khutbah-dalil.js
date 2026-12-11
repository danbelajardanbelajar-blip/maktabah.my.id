// Buat Khutbah: ayat dan hadis dari khutbah NU Online yang dipilih sebagai referensi.
// Teks Arab NU Online hanya dipakai untuk MENCARI: ayat diambil dari tabel quran_ayah dan hadis dari
// halaman Kutub Hadis di database. Kutipan yang tidak ditemukan di database tidak dipakai.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseNuOnlineArticleHtml,validateNuOnlineUrl} from './nu-online.js';
import {normalizeHadith,searchHadith,activeHadithIndex} from './hadith-search-core.js';
import {filterAllowedAiReferences,policyBody} from './ai-book-policy.js';
import {quoteUnits} from './ai-evidence.js';
import {loadAiPage} from './ai-source.js';

const SURAHS=JSON.parse(fs.readFileSync(new URL('../src/data/quran-surahs.json',import.meta.url),'utf8'));
const HADITH_DIRECTORY=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','dev-data','hadith-search');
const ARABIC=/[؀-ۿ]/gu;
const MAX_VERSES=5,MAX_HADITH=4;

const arabicShare=text=>{const letters=String(text).replace(/[\s\d\p{P}]/gu,'');return letters?(String(text).match(ARABIC)||[]).length/letters.length:0;};
/** Letters only: vowels, hamza seats and long vowels differ between editions, the consonants do not. */
export const skeleton=text=>normalizeHadith(String(text).replace(/[ۖ-ۭ]/gu,''))
  .replace(/[اويىءئؤ]/gu,'').replace(/ة/gu,'ه').split(' ').filter(Boolean);

/**
 * Arabic quotations of the first khutbah: after its opening (the Arabic before the first
 * Indonesian paragraph) and before the closing prayer or the second khutbah.
 */
export function nuQuotes(paragraphs) {
  const list=(paragraphs||[]).map(p=>String(p).trim()).filter(Boolean);
  const start=list.findIndex(p=>/^khutbah\s+(?:i|pertama|1)\b\.?$/i.test(p));
  const end=list.findIndex((p,i)=>i>start&&/^khutbah\s+(?:ii|kedua|2)\b\.?$/i.test(p));
  const body=list.slice(start>=0?start+1:0,end>start?end:list.length);
  const quotes=[];let prose=false;
  for(let i=0;i<body.length;i++) {
    const p=body[i];
    if(arabicShare(p)<=0.3){prose=true;continue;}
    if(!prose)continue;
    if(/^بارك الله/u.test(normalizeHadith(p)))break;
    quotes.push({arabic:p,note:arabicShare(body[i+1]||'')<=0.3?String(body[i+1]||'').slice(0,400):''});
  }
  return quotes;
}

const quranIndex=new WeakMap();
function quranRows(db) {
  if(!quranIndex.has(db)) {
    let rows=[];
    try{rows=db.prepare('SELECT surah_id,ayah_no,text FROM quran_ayah ORDER BY surah_id,ayah_no').all();}catch{rows=[];}
    quranIndex.set(db,rows.map(row=>({surah:row.surah_id,no:row.ayah_no,text:row.text,skel:` ${skeleton(row.text).join(' ')} `,words:skeleton(row.text).length})));
  }
  return quranIndex.get(db);
}

/** How many words of the quotation appear in the verse in the same order (gaps allowed). */
function inOrder(quote,verse) {
  let at=0,n=0;
  for(const word of quote){const found=verse.indexOf(word,at);if(found>=0){n++;at=found+1;}}
  return n;
}

/**
 * Verses a quotation holds: whole verses inside it, or a fragment of one verse. A fragment starts
 * with 5 words exactly as in the verse; quoters often leave words out in the middle
 * ("… مِنْهَا أَرْبَعَةٌ حُرُمٌ فَلَا تَظْلِمُوا …" without ذلك الدين القيم), so 85% of its words in order is enough.
 */
export function quranMatch(db,arabic) {
  const rows=quranRows(db),words=skeleton(arabic);
  if(words.length<3)return null;
  const quote=` ${words.join(' ')} `;
  let hits=rows.filter(row=>row.words>=3&&quote.includes(row.skel));
  if(!hits.length) {
    // A fragment, possibly after an opening such as "Allah berfirman" or ta'awwudz.
    for(let skip=0;skip<=12&&!hits.length&&words.length-skip>=5;skip++) {
      const rest=words.slice(skip),head=` ${rest.slice(0,5).join(' ')} `;
      const scored=rows.filter(row=>row.skel.includes(head))
        .map(row=>({row,share:inOrder(rest,row.skel.trim().split(' '))/rest.length}))
        .filter(item=>item.share>=0.85)
        .sort((a,b)=>b.share-a.share);
      // Verses sharing the quoted words (An-Nisa' 48 and 116) are still a verse, never a hadith:
      // the first in mushaf order is taken.
      if(scored.length)hits=[scored[0].row];
    }
  }
  if(!hits.length)return null;
  // The first run of consecutive verses in one surah.
  const run=[hits[0]];
  for(const row of hits.slice(1)) {
    const last=run[run.length-1];
    if(row.surah===last.surah&&row.no===last.no+1&&run.length<MAX_VERSES)run.push(row);else break;
  }
  return {surah:run[0].surah,surahName:SURAHS[run[0].surah-1]?.latin||`Surah ${run[0].surah}`,from:run[0].no,verses:run.map(row=>({no:row.no,text:row.text}))};
}

/** Quotation words found in a sentence; a word may differ in its ending (يؤذ / يؤذي). */
export function sharedWords(text,quoteWords) {
  const words=normalizeHadith(text).split(' ').filter(Boolean);
  let n=0;
  for(const q of quoteWords)if(words.some(w=>w===q||Math.min(w.length,q.length)>=3&&(w.startsWith(q)||q.startsWith(w))))n++;
  return n;
}
/** The page sentence sharing most words with the quotation, literal from the stored page. */
function bestUnit(text,quoteWords) {
  let best=null,score=0;
  for(const unit of quoteUnits(policyBody(text))) {
    const n=sharedWords(unit,quoteWords);
    if(n>score){score=n;best=unit;}
  }
  return {unit:best,score};
}

/**
 * A hadith page holding the quotation's wording (phrase search in Kutub Hadis), from a book the
 * AI source policy allows, as one literal sentence of that page.
 */
export async function hadithMatch(db,additional,arabic,{paths,indexPath,signal}={}) {
  const words=normalizeHadith(arabic).split(' ').filter(Boolean);
  if(words.length<4||!indexPath)return null;
  const quoteWords=new Set(words);
  // Common openings ("whoever believes in Allah and the Last Day") recur across many hadith,
  // so the sentence must hold most of the quotation's words, not just a phrase of it.
  const needed=Math.max(Math.min(4,quoteWords.size),Math.ceil(quoteWords.size*0.8));
  const windows=[];
  for(const size of [7,5]) {
    if(words.length<size)continue;
    for(const at of [0,Math.floor((words.length-size)/2),words.length-size])windows.push(words.slice(at,at+size).join(' '));
  }
  if(words.length<5)windows.push(words.join(' '));
  const search=(phrase,group)=>{try{return searchHadith({paths,indexPath,query:{q:phrase,matching:'phrase',group}}).results;}catch{return null;}};
  // One look in every hadith book first: a scholar's saying is in none of them, so skip the rest.
  const present=[...new Set(windows)].filter(phrase=>search(phrase,'all')?.length);
  if(!present.length)return null;
  // Bukhari and Muslim first, then the nine books (Kutub Tis'ah), then every book of Kutub Hadis.
  for(const [group,phrase] of ['two','nine','all'].flatMap(group=>present.map(phrase=>[group,phrase]))) {
    const results=search(phrase,group);
    if(!results)return null;
    const candidates=[];
    for(const hit of results) {
      if(candidates.length>=8)break;
      let page;
      try{page=loadAiPage(db,hit.bookId,hit.pageId,additional);}catch{continue;}
      // Page 0 is an editor's introduction.
      if(Number(page.page)===0)continue;
      const {unit,score}=bestUnit(page.text,quoteWords);
      if(!unit||score<needed)continue;
      candidates.push({bkid:hit.bookId,pageId:hit.pageId,title:page.title,juz:page.juz,page:page.page,excerpt:unit});
    }
    const picked=await pickQuote(db,additional,candidates,quoteWords,needed,signal);
    if(picked)return picked;
  }
  return null;
}

/** The first candidate page the AI source policy allows, as its literal sentence holding the quotation. */
async function pickQuote(db,additional,candidates,quoteWords,needed,signal,arabic=null) {
  if(!candidates.length)return null;
  const allowed=await filterAllowedAiReferences(db,candidates.slice(0,8),additional,{signal});
  for(const reference of allowed) {
    // A scholar's words sit inside long prose: take exactly the quoted stretch of the page.
    if(arabic) {
      const span=quoteSpan(loadAiPage(db,reference.bkid,reference.pageId,additional).text,arabic);
      if(span)return {bkid:reference.bkid,pageId:reference.pageId,title:reference.title,juz:reference.juz,page:reference.page,text:span};
      continue;
    }
    // The hadith itself, from its opening to its end, without the chain of narrators; a hadith
    // running over to the next page is incomplete, so another edition is tried.
    const span=matanSpan(loadAiPage(db,reference.bkid,reference.pageId,additional).text,quoteWords,needed);
    if(!span)continue;
    return {bkid:reference.bkid,pageId:reference.pageId,title:reference.title,juz:reference.juz,page:reference.page,text:span};
  }
  return null;
}

/**
 * The stretch of a hadith page holding the quotation's words (any order, at most three other words
 * between two of them), widened to the opening quotation mark before it and to the end of the
 * hadith after it. Null when the hadith runs past the end of the page or sits in a chapter heading.
 */
export function matanSpan(pageText,quoteWords,needed) {
  const text=String(pageText);
  const words=[...quoteWords];
  const tokens=[...text.matchAll(/[\p{L}\p{M}]+/gu)].map(m=>({norm:normalizeHadith(m[0]),start:m.index,end:m.index+m[0].length})).filter(t=>t.norm);
  const hit=tokens.map(token=>words.some(q=>sameWord(token.norm,q)));
  let best={count:0,from:-1,to:-1};
  for(let i=0;i<tokens.length;i++) {
    if(!hit[i])continue;
    let count=1,last=i;
    for(let j=i+1;j<tokens.length&&j-last<=4;j++)if(hit[j]){count++;last=j;}
    if(count>best.count)best={count,from:i,to:last};
  }
  if(best.count<needed)return null;
  let start=tokens[best.from].start,end=tokens[best.to].end;
  // The opening quotation mark of the saying, when it is close before the first matched word.
  const open=Math.max(text.lastIndexOf('«',start),text.lastIndexOf('"',start),text.lastIndexOf('“',start));
  if(open>=0&&start-open<=40&&!/[»”.؟!]/u.test(text.slice(open+1,start)))start=open;
  // The end of the saying: its closing mark or the end of its sentence, within a short distance.
  const rest=text.slice(end);
  const close=rest.search(/[»”"]|[.؟!](?=\s|$)/u);
  if(close>=0&&close<=200)end+=close+1;
  // No end before the page does: unless its last word closes the quotation, the hadith goes on overleaf.
  else if(close<0&&rest.trim().length<200&&!sameWord(tokens[best.to].norm,words[words.length-1]))return null;
  const span=text.slice(start,end).trim();
  // A chapter heading (باب …) often quotes a verse; it is not a hadith.
  const before=text.slice(Math.max(0,start-120),start).replace(HARAKAT,'');
  if(/^[\d\s\-–.()«"“]*باب(?!\p{L})/u.test(normalizeHadith(span))||/(?:^|\s)باب(?!\p{L})[^.\d]*$/u.test(before))return null;
  return span;
}

const sameWord=(w,q)=>w===q||Math.min(w.length,q.length)>=3&&(w.startsWith(q)||q.startsWith(w));
/**
 * The exact stretch of the page that lines up with the quotation: its words in order, at most three
 * other words between two of them. Literal page text, so compose accepts it as the dalil.
 */
export function quoteSpan(pageText,arabic) {
  const quote=normalizeHadith(arabic).split(' ').filter(Boolean);
  const tokens=[...String(pageText).matchAll(/[\p{L}\p{M}]+/gu)].map(m=>({norm:normalizeHadith(m[0]),start:m.index,end:m.index+m[0].length})).filter(t=>t.norm);
  let best={count:0,from:-1,to:-1};
  for(let i=0;i<tokens.length;i++) {
    const k=quote.slice(0,4).findIndex(q=>sameWord(tokens[i].norm,q));
    if(k<0)continue;
    let count=1,qi=k+1,last=i,gap=0;
    for(let j=i+1;j<tokens.length&&qi<quote.length&&gap<=3;j++) {
      const hit=quote.slice(qi,qi+2).findIndex(q=>sameWord(tokens[j].norm,q));
      if(hit>=0){count++;qi+=hit+1;last=j;gap=0;}else gap++;
    }
    if(count>best.count)best={count,from:i,to:last};
  }
  if(best.count<Math.max(4,Math.ceil(quote.length*0.8)))return null;
  return String(pageText).slice(tokens[best.from].start,tokens[best.to].end);
}

const HARAKAT=/[\u064B-\u065F\u0670\u0640\u06D6-\u06ED]/gu;
/** Words to look up as written: only vowel marks go, since the library index keeps hamza and alef forms. */
export function plainWords(text) {
  return String(text).replace(HARAKAT,'').replace(/[^\p{L}]+/gu,' ').trim().split(' ').filter(word=>word.length>1);
}

/**
 * A quotation that is neither a verse nor in Kutub Hadis, such as a saying of a scholar or a
 * companion, looked up in every book through the library's full-text index. Phrases are built from
 * words whose spelling does not vary (no alef, hamza or alef maqsura), so editions agree on them.
 */
export async function libraryMatch(db,additional,arabic,{signal}={}) {
  const words=normalizeHadith(arabic).split(' ').filter(Boolean);
  if(words.length<5)return null;
  const quoteWords=new Set(words);
  const needed=Math.max(4,Math.ceil(quoteWords.size*0.8));
  const plain=plainWords(arabic),stable=word=>!/[اأإآٱىءئؤ]/u.test(word);
  const windows=[];
  for(let at=0;at+4<=plain.length;at++)if(plain.slice(at,at+4).every(stable))windows.push(plain.slice(at,at+4).join(' '));
  for(const at of [0,Math.max(0,plain.length-5)])if(plain.length>=5)windows.push(plain.slice(at,at+5).join(' '));
  const schemas=['main',...(additional?['tambahan']:[])].filter(schema=>{
    try{return Boolean(db.prepare(`SELECT 1 FROM ${schema}.sqlite_master WHERE name='pages_fts' AND type='table'`).get());}catch{return false;}
  });
  const tried=new Set();
  for(const phrase of [...new Set(windows)].slice(0,4)) {
    const candidates=[];
    for(const schema of schemas) {
      let hits=[];
      const fts=schema==='main'?'pages_fts':`${schema}.pages_fts`;
      try{hits=db.prepare(`SELECT p.id AS pageId,p.book_id AS bkid FROM ${fts} JOIN ${schema}.pages p ON p.rowid=pages_fts.rowid WHERE pages_fts MATCH ? AND p.page>0 LIMIT 15`).all(`"${phrase.replace(/"/g,'')}"`);}catch{continue;}
      for(const hit of hits) {
        const id=`${hit.bkid}:${hit.pageId}`;
        if(tried.has(id))continue;
        tried.add(id);
        let page;
        try{page=loadAiPage(db,hit.bkid,hit.pageId,additional);}catch{continue;}
        const {unit,score}=bestUnit(page.text,quoteWords);
        if(unit&&score>=needed)candidates.push({bkid:hit.bkid,pageId:hit.pageId,title:page.title,juz:page.juz,page:page.page,excerpt:unit});
      }
    }
    const picked=await pickQuote(db,additional,candidates,quoteWords,needed,signal,arabic);
    if(picked)return picked;
  }
  return null;
}

/** Verse and hadith of an NU Online khutbah, taken from the databases. */
export async function nuKhutbahDalil({db,additional,html,url,hadithDirectory=HADITH_DIRECTORY}) {
  const article=parseNuOnlineArticleHtml(html,url);
  const quotes=nuQuotes(article.paragraphs);
  const files=db.pragma('database_list');
  const paths=['main',...(additional?['tambahan']:[])].map(name=>files.find(file=>file.name===name)?.file).filter(Boolean);
  const indexPath=activeHadithIndex(hadithDirectory);
  let ayah=null,verses=0;const dalil=[];
  for(const quote of quotes) {
    const verse=quranMatch(db,quote.arabic);
    if(verse){verses++;if(!ayah)ayah=verse;continue;}
    if(dalil.length>=MAX_HADITH)continue;
    // Hadith books first; a scholar's or companion's saying is then looked up in every book.
    const found=await hadithMatch(db,additional,quote.arabic,{paths,indexPath})
      ??await libraryMatch(db,additional,quote.arabic);
    if(found&&!dalil.some(item=>item.bkid===found.bkid&&item.pageId===found.pageId))dalil.push(found);
  }
  return {title:article.title,ayah,dalil,quotes:quotes.length,unmatched:quotes.length-verses-dalil.length};
}

export function registerNuKhutbahDalil(app,{getDb,hasAdditional,fetchImpl=fetch,isBusy=()=>false}) {
  const limits=new Map();
  // Matching takes several seconds; the same khutbah is matched again after six hours at most.
  const cache=new Map();
  app.get('/api/khutbah/nu-online/dalil',async(req,res)=>{
    const reject=(status,message)=>res.status(status).json({status:'error',message});
    let url;
    try{url=validateNuOnlineUrl(req.query.url);}catch{return reject(400,'Referensi NU Online tidak valid.');}
    if(!url.startsWith('https://islam.nu.or.id/khutbah/'))return reject(400,'Referensi harus berupa khutbah NU Online.');
    const db=getDb();
    if(!db||isBusy())return reject(503,'Database kitab belum tersedia. Coba lagi sebentar.');
    const ip=req.ip||'unknown',now=Date.now();
    for(const [id,entry] of limits)if(now-entry.start>60000)limits.delete(id);
    const cached=cache.get(url);
    if(cached&&now-cached.at<6*3600000)return res.set('Cache-Control','no-store').json({status:'success',...cached.result});
    const entry=limits.get(ip)||{start:now,count:0};
    if(entry.count>=10)return reject(429,'Terlalu banyak permintaan. Tunggu sebentar.');
    entry.count++;limits.set(ip,entry);
    // Matching can take tens of seconds: whitespace keeps proxies from closing the connection
    // (JSON allows leading spaces), so errors after the first byte are reported in the body.
    res.set({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});
    const heartbeat=setInterval(()=>{if(!res.destroyed)res.write(' ');},10000);heartbeat.unref();
    const finish=payload=>{if(!res.destroyed)res.end(JSON.stringify(payload));};
    try {
      const page=await fetchImpl(url,{headers:{'User-Agent':'MaktabahIndexer/1.0 (+https://maktab.my.id)'},signal:AbortSignal.timeout(15000)});
      if(!page.ok)return finish({status:'error',message:'Khutbah NU Online belum dapat dibuka. Coba lagi.'});
      const result=await nuKhutbahDalil({db,additional:hasAdditional(),html:await page.text(),url});
      if(cache.size>=200)cache.delete(cache.keys().next().value);
      cache.set(url,{at:now,result});
      finish({status:'success',...result});
    } catch(error) {
      console.warn('[NU khutbah dalil]',error.message);
      finish({status:'error',message:'Ayat dan hadis dari referensi belum dapat diambil. Coba lagi.'});
    } finally {clearInterval(heartbeat);}
  });
}
