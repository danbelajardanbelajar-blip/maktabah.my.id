// Buat Khutbah: ayat dan hadis dari khutbah NU Online yang dipilih sebagai referensi.
// Teks Arab NU Online hanya dipakai untuk MENCARI: ayat diambil dari tabel quran_ayah dan hadis dari
// halaman Kutub Hadis di database. Kutipan yang tidak ditemukan di database tidak dipakai.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseNuOnlineArticleHtml,validateNuOnlineUrl} from './nu-online.js';
import {normalizeHadith,searchHadith,activeHadithIndex} from './hadith-search-core.js';
import {quotableSources} from './khutbah-dalil.js';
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
      // Two verses fitting equally well cannot be told apart.
      if(scored.length&&(scored.length===1||scored[0].share>scored[1].share))hits=[scored[0].row];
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
  // Bukhari and Muslim first, then the nine books (Kutub Tis'ah), then every book of Kutub Hadis.
  for(const [group,phrase] of ['two','nine','all'].flatMap(group=>[...new Set(windows)].map(phrase=>[group,phrase]))) {
    let results=[];
    try{({results}=searchHadith({paths,indexPath,query:{q:phrase,matching:'phrase',group}}));}catch{return null;}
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
    if(!candidates.length)continue;
    const allowed=await filterAllowedAiReferences(db,candidates,additional,{signal});
    for(const reference of allowed) {
      const [source]=quotableSources(db,[reference],additional,[],{stripSanad:true});
      if(!source?.units.length)continue;
      // A chapter heading (باب …) often quotes a verse; it is not a hadith.
      const unit=source.units.filter(text=>!/^[\d\s\-–.()]*باب\b/u.test(normalizeHadith(text))).reduce((best,text)=>{
        const n=sharedWords(text,quoteWords);
        return n>best.n?{text,n}:best;
      },{text:'',n:0});
      if(unit.n<needed)continue;
      return {bkid:source.bkid,pageId:source.pageId,title:source.title,juz:source.juz,page:source.page,text:unit.text};
    }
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
  let ayah=null;const dalil=[];
  for(const quote of quotes) {
    const verse=quranMatch(db,quote.arabic);
    if(verse){if(!ayah)ayah=verse;continue;}
    if(dalil.length>=MAX_HADITH)continue;
    const hadith=await hadithMatch(db,additional,quote.arabic,{paths,indexPath});
    if(hadith&&!dalil.some(item=>item.bkid===hadith.bkid&&item.pageId===hadith.pageId))dalil.push(hadith);
  }
  return {title:article.title,ayah,dalil,quotes:quotes.length,unmatched:quotes.length-(ayah?1:0)-dalil.length};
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
    try {
      const page=await fetchImpl(url,{headers:{'User-Agent':'MaktabahIndexer/1.0 (+https://maktab.my.id)'},signal:AbortSignal.timeout(15000)});
      if(!page.ok)return reject(502,'Khutbah NU Online belum dapat dibuka. Coba lagi.');
      const result=await nuKhutbahDalil({db,additional:hasAdditional(),html:await page.text(),url});
      if(cache.size>=200)cache.delete(cache.keys().next().value);
      cache.set(url,{at:now,result});
      res.set('Cache-Control','no-store').json({status:'success',...result});
    } catch(error) {
      console.warn('[NU khutbah dalil]',error.message);
      reject(error.status||500,'Ayat dan hadis dari referensi belum dapat diambil. Coba lagi.');
    }
  });
}
