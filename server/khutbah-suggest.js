// Theme suggestions for "Buat Khutbah": as the user types a theme, khutbah from the NU Online collection whose
// title fits are offered. Matching is done in memory over every title (about two thousand): whole words, word
// roots (kesabaran ~ sabar), the word still being typed (sab… → sabar), small typos (amanat ~ amanah) and, more
// weakly, the excerpt. The khutbah type and language chosen in the form rank their own khutbah first.
import {stem,nuBookId} from './nu-khutbah.js';

const MAX_RESULTS=8;
const QUERY_STOP=new Set('dan yang di ke dari untuk dengan dalam pada bagi serta atau itu ini khutbah tentang'.split(' '));
const KIND_LABEL={jumat:'Khutbah Jumat',fitri:'Khutbah Idul Fitri',adha:'Khutbah Idul Adha',nikah:'Khutbah Nikah'};

/** Lowercase words without accents or apostrophes (Sya'ban → syaban). */
export function words(text) {
  return String(text||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[’'`‘]/g,'')
    .split(/[^a-z0-9]+/).filter(Boolean);
}

/** One spelling for the common variants of Arabic loanwords: ramadhan/ramadan, shalat/salat/sholat, qurban/kurban, dzikir/zikir. */
export function canon(word) {
  return word.replace(/dh/g,'d').replace(/dz/g,'z').replace(/sh/g,'s').replace(/sy/g,'s').replace(/ts/g,'s').replace(/th/g,'t').replace(/kh/g,'k')
    .replace(/q/g,'k').replace(/(?<=[^aiueo])o(?=[^aiueo]|$)/g,'a').replace(/(.)\1+/g,'$1');
}

/** The theme part of an NU title: "Khutbah Idul Fitri 1446 H: Menjaga Amanah" → "Menjaga Amanah". */
export function titleTheme(title) {
  const text=String(title||'').replace(/\s+/g,' ').trim();
  const theme=text.replace(/^khutbah\s+(?:jum['’]?at|idul\s+(?:fitri|adha)|id\S*\s+\S+|nikah|gerhana\s+\S+|istisqa)\b[^:]{0,40}:\s*/i,'');
  return (theme||text).replace(/^["“'‘]+|["”'’]+$/g,'').trim();
}

/** Edit distance, giving up (returning max+1) as soon as it exceeds max. */
export function distance(a,b,max) {
  if(Math.abs(a.length-b.length)>max)return max+1;
  let previous=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++) {
    const row=[i];let best=i;
    for(let j=1;j<=b.length;j++) {
      row[j]=Math.min(previous[j]+1,row[j-1]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));
      if(row[j]<best)best=row[j];
    }
    if(best>max)return max+1;
    previous=row;
  }
  return previous[b.length];
}

/** Rows {url,title,kind,language,published_at,excerpt,book_no} → what matching needs, worked out once. */
export function buildSuggestIndex(rows) {
  return rows.map(row=>{
    const theme=titleTheme(row.title);
    const titleWords=[...new Set(words(row.title))];
    const excerptWords=[...new Set(words(String(row.excerpt||'').slice(0,500)))];
    return {row,theme,themeText:words(theme).join(' '),titleWords,titleStems:titleWords.map(stem),titleCanon:titleWords.map(canon),
      excerptWords,excerptStems:new Set(excerptWords.map(stem)),year:Number(String(row.published_at||'').slice(0,4))||0};
  });
}

function wordScore(entry,word,typing) {
  const root=stem(word),spelling=canon(word);
  let best=0;
  entry.titleWords.forEach((candidate,i)=>{
    let score=0;
    if(candidate===word)score=3;
    else if(spelling.length>=3&&entry.titleCanon[i]===spelling)score=2.8;
    else if(root.length>=3&&entry.titleStems[i]===root)score=2.6;
    else if(typing&&spelling.length>=3&&entry.titleCanon[i].startsWith(spelling))score=1.9;
    else if(typing&&word.length>=2&&candidate.startsWith(word))score=2+word.length/candidate.length/2;
    else if(!typing&&word.length>=4&&candidate.startsWith(word))score=1.6;
    else if(word.length>=4&&candidate[0]===word[0]) {
      // A typo in a finished word, or in the part of the word typed so far.
      const target=typing&&candidate.length>word.length?candidate.slice(0,word.length):candidate;
      if(distance(word,target,word.length>=7?2:1)<=(word.length>=7?2:1))score=typing?1.1:1.3;
    }
    if(score>best)best=score;
  });
  if(best)return best;
  if(root.length>=3&&entry.excerptStems.has(root))return 0.6;
  if(typing&&word.length>=3&&entry.excerptWords.some(candidate=>candidate.startsWith(word)))return 0.5;
  return 0;
}

/** Up to eight khutbah whose title fits what has been typed, best first, one per theme. */
export function suggestThemes(index,query,{type='',language='',limit=MAX_RESULTS}={}) {
  const all=words(query);
  if(!all.length)return [];
  // The last word is still being typed unless the query ends with a space.
  const typingLast=!/\s$/.test(String(query));
  const terms=all.map((word,i)=>({word,typing:typingLast&&i===all.length-1})).filter(({word,typing})=>typing||!QUERY_STOP.has(word));
  if(!terms.length)return [];
  const phrase=all.join(' '),thisYear=new Date().getFullYear();
  const scored=[];
  for(const entry of index) {
    let score=0,missing=0,missingTyped=false;
    for(const {word,typing} of terms) {
      const found=wordScore(entry,word,typing);
      if(found)score+=found;else{missing++;missingTyped||=!typing;}
    }
    // Every word should fit. One may be missing, ranked well below full matches, when the query has three or more
    // words or the missing one is the word still being typed.
    if(missing>1||!score||(missing&&(score<2||terms.length<2||(missingTyped&&terms.length<3))))continue;
    score-=missing*2.5;
    if(entry.themeText.startsWith(phrase))score+=2.5;
    else if(entry.themeText.includes(phrase))score+=1.5;
    if(type&&entry.row.kind===type)score+=1;
    else if(type&&type!=='jumat')score-=0.5;
    if(language&&entry.row.language===language)score+=0.8;
    if(entry.year)score+=Math.max(0,0.3-(thisYear-entry.year)*0.05);
    scored.push({entry,score});
  }
  scored.sort((a,b)=>b.score-a.score||b.entry.year-a.entry.year);
  const seen=new Set(),results=[];
  for(const {entry} of scored) {
    const key=entry.themeText;
    if(seen.has(key))continue;
    seen.add(key);
    const {row}=entry;
    results.push({theme:entry.theme,title:row.title,kind:row.kind,kindLabel:KIND_LABEL[row.kind]||'Khutbah',language:row.language,
      url:row.url,bookId:row.book_no?nuBookId(row.book_no):null,year:entry.year||null});
    if(results.length>=limit)break;
  }
  return results;
}

/** GET /api/khutbah/nu-online/suggest?q=&type=&language= — rebuilt when the collection changes (checked each minute). */
export function registerKhutbahSuggest(app,{getStateDb}) {
  let cache={index:[],signature:'',checked:0};
  const currentIndex=()=>{
    const now=Date.now();
    if(now-cache.checked<60000&&cache.signature)return cache.index;
    const db=getStateDb();
    const {n,last}=db.prepare('SELECT COUNT(*) n, MAX(rowid) last FROM nu_khutbah').get();
    const signature=`${n}:${last}`;
    if(signature!==cache.signature)
      cache.index=buildSuggestIndex(db.prepare('SELECT url,title,kind,language,published_at,excerpt,book_no FROM nu_khutbah').all());
    cache={index:cache.index,signature,checked:now};
    return cache.index;
  };
  const limits=new Map();
  app.get('/api/khutbah/nu-online/suggest',(req,res)=>{
    const ip=req.ip||'unknown',now=Date.now();
    for(const [id,entry] of limits)if(now-entry.start>60000)limits.delete(id);
    const entry=limits.get(ip)||{start:now,count:0};
    if(entry.count>=120)return res.status(429).json({status:'error',message:'Terlalu banyak permintaan. Tunggu sebentar.'});
    entry.count++;limits.set(ip,entry);
    const q=String(req.query.q||'');
    if(q.trim().length<2||q.length>150)return res.json({status:'success',results:[]});
    try {
      const results=suggestThemes(currentIndex(),q,{type:String(req.query.type||''),language:String(req.query.language||'')});
      res.set('Cache-Control','no-store').json({status:'success',results});
    } catch {
      res.status(500).json({status:'error',message:'Saran tema belum dapat dimuat.'});
    }
  });
}
