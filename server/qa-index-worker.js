import {parentPort,workerData} from 'node:worker_threads';
import Database from 'better-sqlite3';
import {findQaPairs} from './qa-detect.js';

// Full-library scan for Tanya Jawab (started by startQaScan in qa-index.js). Opens every library file read-only,
// checks each book that is new, changed or decided under an older QA_INDEX_VERSION, and posts results in batches.
// A book without "pertanyaan" anywhere is ruled out by one SQL LIKE probe, so mostly-Arabic libraries scan quickly.
// After each book it pauses for `pauseRatio` times the time that book took, leaving CPU and disk to visitors.
const {sources,known,pauseRatio=1,batchSize=50}=workerData;
const pause=ms=>{if(ms>0)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);};
const dbs=[];
try {
  for (const source of sources) {
    if (!['main','tambahan'].includes(source.schema)) throw Error('Invalid schema');
    const db=new Database(source.file,{readonly:true,fileMustExist:true,timeout:5000});
    db.pragma('query_only=ON');dbs.push(db);
  }
  const ids=new Set();
  for (const db of dbs) for (const r of db.prepare('SELECT bkid FROM books_meta').iterate()) ids.add(r.bkid);
  // Same fingerprint as the search policy: page count and highest rowid per source.
  const fingerprints=new Map();
  dbs.forEach((db,i)=>{
    for (const r of db.prepare('SELECT book_id,count(*) c,max(rowid) m FROM pages GROUP BY book_id').iterate()) {
      fingerprints.set(r.book_id,`${fingerprints.get(r.book_id)||''}${i}:${r.c}:${r.m};`);
    }
  });
  const decided=new Map(known);
  // Books the full-text index says mention "pertanyaan" go first, so the list fills within minutes on a large
  // library; every other pending book is still checked afterwards, in case the FTS index lags behind the pages.
  const priority=new Set();
  for (const db of dbs) {
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='pages_fts'").get()) continue;
      for (const r of db.prepare("SELECT DISTINCT p.book_id FROM pages_fts f JOIN pages p ON p.rowid=f.rowid WHERE pages_fts MATCH 'pertanyaan'").iterate()) priority.add(r.book_id);
    } catch {}
  }
  const pending=[...ids].filter(id=>decided.get(id)!==(fingerprints.get(id)||''))
    .sort((a,b)=>(priority.has(b)-priority.has(a))||a-b);
  parentPort.postMessage({type:'start',books:ids.size,pending:pending.length,candidates:pending.filter(id=>priority.has(id)).length,ids:[...ids]});
  const probes=dbs.map(db=>db.prepare("SELECT 1 FROM pages WHERE book_id=? AND nass LIKE '%pertanyaan%' LIMIT 1"));
  const pages=dbs.map(db=>db.prepare('SELECT id,nass FROM pages WHERE book_id=? ORDER BY id ASC'));
  let batch=[];
  for (const id of pending) {
    const started=Date.now();
    let result={pairs:0,items:[]};
    const hit=probes.findIndex(probe=>probe.get(id));
    if (hit>=0) {
      const reading=function*(){for (let i=hit;i<pages.length;i++) yield* pages[i].iterate(id);};
      result=findQaPairs(reading());
    }
    batch.push([id,result.pairs,result.items,fingerprints.get(id)||'']);
    if (batch.length>=batchSize) { parentPort.postMessage({type:'batch',results:batch}); batch=[]; }
    pause(Math.min(2000,(Date.now()-started)*pauseRatio));
  }
  if (batch.length) parentPort.postMessage({type:'batch',results:batch});
  parentPort.postMessage({type:'done'});
} catch (error) {
  parentPort.postMessage({type:'error',message:error.message});
} finally {
  for (const db of dbs) db.close();
}
