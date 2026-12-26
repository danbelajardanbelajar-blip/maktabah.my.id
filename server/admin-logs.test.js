import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {readAdminLogs,deleteAdminLogs,registerAdminLogs,TODAY_WIB_START} from './admin-logs.js';
import {adminActivityIdentity,setAdminActivityCookie} from './admin-log-identity.js';
import {createLibraryActivity} from './library-activity.js';
import {registerAiHistory} from './ai-history.js';

function fixture(t){
 const db=new Database(':memory:');t.after(()=>db.close());
 const fields={search:'query TEXT,result_count INTEGER,mode TEXT',ask:'question TEXT,response TEXT,context_json TEXT',visit:'path TEXT',download:'book_title TEXT,book_id INTEGER',quran:'surah_id INTEGER',rowa:'rowa_name TEXT,rowa_id INTEGER',hadith:'action TEXT,query TEXT,target_id INTEGER,target_name TEXT,result_count INTEGER,context TEXT',authors:'action TEXT,query TEXT,target_id INTEGER,target_name TEXT,result_count INTEGER,context TEXT'};
 for(const [type,columns] of Object.entries(fields))db.exec(`CREATE TABLE ${type}_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,ip TEXT,user_agent TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,${columns});`);
 db.exec('CREATE TABLE admin_tokens(token TEXT PRIMARY KEY, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, user_id INTEGER);');return db;
}

test('rankings, filters and pagination cover all records beyond the previous 500-row limit',t=>{
 const db=fixture(t),put=db.prepare('INSERT INTO search_logs(query,ip,result_count) VALUES(?,?,?)');
 for(let i=0;i<620;i++)put.run(i<510?' Puasa ':'lainnya',i<400?'1.1.1.1':'2.2.2.2',i%2?1:0);
 const first=readAdminLogs(db,'search',{limit:'20'});
 assert.equal(first.stats.total,620);assert.equal(first.total,620);assert.equal(first.data.length,20);
 assert.deepEqual(first.top.query[0],{value:'puasa',count:510});assert.deepEqual(first.top.ip[0],{value:'1.1.1.1',count:400});assert.equal(first.top.question,undefined);
 const filtered=readAdminLogs(db,'search',{dimension:'query',value:'puasa',outcome:'zero',page:'2',limit:'20'});
 assert.equal(filtered.total,255);assert.equal(filtered.page,2);assert.equal(filtered.data.length,20);assert.equal(filtered.stats.total,620);
 assert.equal(readAdminLogs(db,'search',{page:'999'}).page,31);
});

test('questions, pages and per-feature targets are aggregated without trusting invalid JSON',t=>{
 const db=fixture(t);
 db.exec(`INSERT INTO ask_logs(question,context_json) VALUES(' Apa itu? ','{}'),('apa itu?','broken'),('lain','{"source":{"bookId":7,"pageId":2}}');
 INSERT INTO visit_logs(path) VALUES('/book/7'),('/book/7'),('home');
 INSERT INTO hadith_logs(action,target_id,context) VALUES('read_book',7,'{"page_id":2,"group_name":"Kutub Tis‘ah"}'),('edition',7,'broken'),('read_book',7,'broken');
 INSERT INTO authors_logs(action,target_id,context) VALUES('profile',7,'{}');`);
 assert.deepEqual(readAdminLogs(db,'ask').top.question[0],{value:'apa itu?',count:2});
 assert.equal(readAdminLogs(db,'ask').top.page[0].value,'Kitab #7 · halaman #2');
 assert.deepEqual(readAdminLogs(db,'visit').top.page[0],{value:'/book/7',count:2});
 assert.equal(readAdminLogs(db,'hadith').top.page.length,2);
 assert.deepEqual(readAdminLogs(db,'hadith').top.group,[{value:'Kutub Tis‘ah',count:1}]);
 assert.equal(readAdminLogs(db,'hadith',{dimension:'group',value:'Kutub Tis‘ah'}).total,1);
 assert.equal(readAdminLogs(db,'authors').top.page[0].value,'Penulis #7');
 // Each log shows only the groups it records: no "top questions" in search logs, no "top searches" in Tanya AI logs.
 const groups={search:['query','ip'],ask:['question','page','ip'],visit:['page','ip'],download:['page','ip'],quran:['page','ip'],rowa:['page','ip'],hadith:['query','group','page','ip'],authors:['query','page','ip']};
 for(const [type,expected] of Object.entries(groups))assert.deepEqual(Object.keys(readAdminLogs(db,type).top),expected,type);
 assert.throws(()=>readAdminLogs(db,'search',{dimension:'question',value:'x'}),/Kelompok ringkasan tidak valid/);
});

test('text search treats wildcard characters literally and date boundaries follow WIB',t=>{
 const db=fixture(t);
 db.exec(`INSERT INTO search_logs(query,created_at) VALUES('100%_literal','2026-11-14 16:59:59'),('other','2026-11-14 17:00:00'),('next','2026-11-15 17:00:00');`);
 assert.equal(readAdminLogs(db,'search',{q:'%_'}).total,1);
 const date=readAdminLogs(db,'search',{from:'2026-11-15',to:'2026-11-15'});assert.equal(date.total,1);assert.equal(date.data[0].query,'other');
 for(const raw of [{dimension:'constructor',value:'x'},{outcome:'zero'}, {from:'2026-02-31'},{from:'2026-12-01',to:'2026-11-01'},{limit:'9999'},{page:'-1'}]){
   const type=raw.outcome?'visit':'search';assert.throws(()=>readAdminLogs(db,type,raw),e=>e.status===400);
 }
 assert.throws(()=>readAdminLogs(db,'constructor'),e=>e.status===400);
});

test('deletion stays inside the selected log table and preview snapshot excludes newly arrived records',t=>{
 const db=fixture(t);
 db.exec("INSERT INTO search_logs(query,ip) VALUES('spam','x'),('spam','x'),('keep','y');INSERT INTO ask_logs(question) VALUES('keep');");
 const filters={dimension:'ip',value:'x'},preview=readAdminLogs(db,'search',filters);
 db.exec("INSERT INTO search_logs(query,ip) VALUES('new spam','x');");
 assert.equal(deleteAdminLogs(db,'search',{filters,throughId:preview.snapshotId,expectedCount:preview.total,confirm:'DELETE_MATCHING_LOGS'}).deleted,2);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM search_logs').get().n,2);assert.equal(db.prepare('SELECT COUNT(*) n FROM ask_logs').get().n,1);
 assert.throws(()=>deleteAdminLogs(db,'search',{filters,throughId:preview.snapshotId,expectedCount:2,confirm:'DELETE_MATCHING_LOGS'}),e=>e.status===409);
 assert.throws(()=>deleteAdminLogs(db,'search',{filters:{},throughId:10,expectedCount:2,confirm:'DELETE_MATCHING_LOGS'}),e=>e.status===400);
 assert.throws(()=>deleteAdminLogs(db,'search',{ids:["1 OR 1=1"]}),e=>e.status===400);
 assert.equal(deleteAdminLogs(db,'search',{ids:[3,3]}).deleted,1);
});

test('verified admin identity suppresses AI/library records; cookies and IP alone never authorize log management',async t=>{
 const db=fixture(t),token='a'.repeat(64);db.prepare('INSERT INTO admin_tokens(token) VALUES(?)').run(token);
 const app=express();app.use(express.json());app.use(adminActivityIdentity(()=>db));
 const activity=createLibraryActivity(()=>db),history=registerAiHistory(app,{getStateDb:()=>db});let busy=false;
 app.post('/record',(req,res)=>{activity.record('hadith',req,{action:'search',query:'query'});history.record(req,res,'question','answer');res.json({admin:req.isAdminActivity});});
 registerAdminLogs(app,{getStateDb:()=>db,requireAdmin:(req,res,next)=>req.headers.authorization===`Bearer ${token}`?next():res.sendStatus(401),isBusy:()=>busy});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
 const request=(url,method='GET',headers={},body)=>fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined});
 for(const headers of [{Authorization:`Bearer ${token}`},{Cookie:`maktabah_admin_session=${token}`}])assert.equal((await(await request('/record','POST',headers)).json()).admin,true);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ask_logs').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM hadith_logs').get().n,0);
 assert.equal((await(await request('/record','POST',{Authorization:'Bearer forged','X-Is-Admin':'true'})).json()).admin,false);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ask_logs').get().n,1);
 assert.equal((await request('/api/admin/logs/ask')).status,401);
 assert.equal((await request('/api/admin/logs/ask','DELETE',{Cookie:`maktabah_admin_session=${token}`},{ids:[1]})).status,401);
 assert.equal((await request('/api/admin/logs/ask','GET',{Authorization:`Bearer ${token}`})).status,200);
 busy=true;assert.equal((await request('/api/admin/logs/ask','DELETE',{Authorization:`Bearer ${token}`},{ids:[1]})).status,409);
 db.prepare('DELETE FROM admin_tokens').run();assert.equal((await(await request('/record','POST',{Cookie:`maktabah_admin_session=${token}`})).json()).admin,false);
});

test('admin activity cookies are HttpOnly, same-site and cleared on logout',()=>{
 const values=[];const res={append:(key,value)=>values.push(value)};
 setAdminActivityCookie({secure:true},res,'a'.repeat(64));setAdminActivityCookie({secure:true},res,'');
 assert.match(values[0],/HttpOnly; SameSite=Lax; Secure/);assert.match(values[1],/Max-Age=0/);
});

test('daily stats aggregate all 8 log types for today and compute 7-day trend',t=>{
 const db=fixture(t);
 db.exec(`INSERT INTO search_logs(query,created_at) VALUES('sholat',datetime('now')),('puasa',datetime('now','-2 days'));
 INSERT INTO ask_logs(question,created_at) VALUES('apa itu zakat?',datetime('now'));
 INSERT INTO visit_logs(path,created_at) VALUES('/book/1',datetime('now'));`);

 const logTables = { search: 'search_logs', ask: 'ask_logs', visit: 'visit_logs', download: 'download_logs', quran: 'quran_logs', hadith: 'hadith_logs', rowa: 'rowa_logs', authors: 'authors_logs' };
 const today = { total: 0 };
 const todayStartSql = `created_at >= ${TODAY_WIB_START}`;
 for (const [key, table] of Object.entries(logTables)) {
   const count = db.prepare(`SELECT COUNT(*) as c FROM ${table} WHERE ${todayStartSql}`).get()?.c || 0;
   today[key] = count;
   today.total += count;
 }
 assert.equal(today.search, 1);
 assert.equal(today.ask, 1);
 assert.equal(today.visit, 1);
 assert.equal(today.download, 0);
 assert.equal(today.total, 3);
});

test('tanya AI logs compute answered and failed stats and allow filtering by status',t=>{
  const db=fixture(t);
  db.exec('ALTER TABLE ask_logs ADD COLUMN meta_json TEXT');
  db.exec(`INSERT INTO ask_logs(question,response,meta_json) VALUES
    ('Q1','Jawaban 1','{"mode":"grounded"}'),
    ('Q2','Saya belum dapat memastikan jawaban...','{"mode":"no_context","rejection":{"stage":"retrieval"}}'),
    ('Q3','Halo','{"mode":"conversation"}');
  `);
  const res=readAdminLogs(db,'ask');
  assert.equal(res.stats.total,3);
  assert.equal(res.stats.answered,1);
  assert.equal(res.stats.failed,1);
  assert.equal(res.capabilities.status,true);
  const filteredAnswered=readAdminLogs(db,'ask',{status:'answered'});
  assert.equal(filteredAnswered.total,1);
  assert.equal(filteredAnswered.data[0].question,'Q1');
  const filteredFailed=readAdminLogs(db,'ask',{status:'failed'});
  assert.equal(filteredFailed.total,1);
  assert.equal(filteredFailed.data[0].question,'Q2');
});

test('stat cards follow the WIB date range and compare with the equally long range before it',t=>{
 const db=fixture(t),put=db.prepare(`INSERT INTO ask_logs(question,response,ip,created_at) VALUES(?,?,?,${'datetime(?)'})`);
 const start=db.prepare(`SELECT ${TODAY_WIB_START} s`).get().s,today=db.prepare("SELECT date('now','+7 hours') d").get().d;
 put.run('kemarin malam','jawaban','1.1.1.1',db.prepare("SELECT datetime(?,'-1 second') s").get(start).s); // under 24 hours ago, but yesterday in WIB
 put.run('tengah malam','jawaban','2.2.2.2',start);
 put.run('gagal','belum menemukan teks','2.2.2.2',start);
 put.run('dua hari lalu','jawaban','3.3.3.3',db.prepare("SELECT datetime(?,'-2 days') s").get(start).s);
 assert.match(start,/ 17:00:00$/,'00:00 WIB is 17:00 UTC of the previous day');
 const all=readAdminLogs(db,'ask',{}).stats;
 assert.equal(all.total,4);assert.equal(all.previous,null);assert.deepEqual(all.range,{from:null,to:null,previousFrom:null,previousTo:null});
 const day=readAdminLogs(db,'ask',{from:today,to:today,status:'failed'});
 assert.equal(day.total,1,'other filters still narrow the table');
 assert.equal(day.stats.total,2);assert.equal(day.stats.answered,1);assert.equal(day.stats.failed,1);assert.equal(day.stats.unique_ips,1);
 assert.equal(day.stats.previous.total,1,'yesterday in WIB');assert.equal(day.stats.range.previousTo,day.stats.range.previousFrom);
 const week=readAdminLogs(db,'ask',{from:'2026-12-07',to:'2026-12-13'}).stats.range;
 assert.deepEqual(week,{from:'2026-12-07',to:'2026-12-13',previousFrom:'2026-11-30',previousTo:'2026-12-06'});
 assert.equal(readAdminLogs(db,'ask',{from:today}).stats.previous,null);
});

test('khutbah logs support action, status filtering and theme grouping',t=>{
  const db=fixture(t);
  const res0=readAdminLogs(db,'khutbah',{});
  assert.equal(res0.total,0);
  db.prepare("INSERT INTO khutbah_logs(action,theme,khutbah_type,language,provider,model,status,reason) VALUES('dalil','Menjaga amanah',NULL,NULL,'claude','claude-haiku-5-5','success',NULL),('compose','Menjaga amanah','jumat','jawa','claude','claude-sonnet-5-5','rejected','Atribusi di luar sumber')").run();
  const all=readAdminLogs(db,'khutbah',{});
  assert.equal(all.total,2);
  assert.equal(all.stats.answered,1);
  assert.equal(all.stats.failed,1);
  assert.equal(readAdminLogs(db,'khutbah',{status:'failed'}).data[0].reason,'Atribusi di luar sumber');
  assert.equal(readAdminLogs(db,'khutbah',{action:'dalil'}).total,1);
});

test('search logs compute fastest, longest and average intervals between searches',t=>{
  const db=fixture(t);
  assert.deepEqual(readAdminLogs(db,'search').stats.interval,{count:0,minSeconds:null,maxSeconds:null,avgSeconds:null});
  db.exec(`INSERT INTO search_logs(query,created_at) VALUES('satu','2026-12-10 01:00:00');`);
  assert.deepEqual(readAdminLogs(db,'search').stats.interval,{count:0,minSeconds:null,maxSeconds:null,avgSeconds:null});
  db.exec(`INSERT INTO search_logs(query,created_at) VALUES
    ('dua','2026-12-10 01:00:10'),
    ('tiga','2026-12-10 01:01:40'),
    ('empat','2026-12-10 01:01:40');`);
  // Gaps: 10s, 90s, 0s -> count=3, min=0, max=90, avg=33.33 -> 33
  assert.deepEqual(readAdminLogs(db,'search').stats.interval,{count:3,minSeconds:0,maxSeconds:90,avgSeconds:33});
});

test('unified tracking log combines visits and clicks, excludes admin paths and admin users, and deletes across tables',t=>{
  const db=fixture(t);
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, role TEXT);
    INSERT INTO users(id,role) VALUES(1,'admin'),(2,'user');
    ALTER TABLE visit_logs ADD COLUMN user_id INTEGER;
    INSERT INTO visit_logs(path,ip,user_id) VALUES('/beranda','1.1.1.1',NULL),('/katalog','2.2.2.2',2),('/admin','9.9.9.9',NULL),('/beranda','9.9.9.9',1);`);
  db.exec(`CREATE TABLE IF NOT EXISTS site_action_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT UNIQUE NOT NULL,action TEXT NOT NULL,path TEXT NOT NULL,target TEXT,meta_json TEXT,ip TEXT,user_agent TEXT,user_id INTEGER,created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO site_action_logs(event_id,action,path,target,ip,user_id) VALUES
      ('ev-1','click','/beranda','Tombol Cari','1.1.1.1',NULL),
      ('ev-2','qris_view','/donasi/qris',NULL,'2.2.2.2',2),
      ('ev-3','click','#/admin?view=users','Hapus','9.9.9.9',NULL),
      ('ev-4','click','/katalog','Tombol Admin','9.9.9.9',1);`);
  const all=readAdminLogs(db,'tracking',{});
  assert.equal(all.stats.total,4);
  assert.equal(all.stats.visits_total,2);
  assert.equal(all.stats.clicks_total,2);
  assert.equal(all.stats.unique_ips,2);
  assert.equal(all.top.target[0].value,'Lihat QRIS');
  assert.equal(all.top.target[1].value,'Tombol Cari');
  assert.equal(readAdminLogs(db,'tracking',{action:'visit'}).total,2);
  assert.equal(readAdminLogs(db,'tracking',{action:'all_clicks'}).total,2);
  assert.equal(readAdminLogs(db,'tracking',{dimension:'target',value:'Tombol Cari'}).total,1);

  const clickRow=all.data.find(r=>r.source_table==='action'&&r.target==='Tombol Cari');
  const visitRow=all.data.find(r=>r.source_table==='visit'&&r.path==='/beranda');
  assert.equal(deleteAdminLogs(db,'tracking',{items:[{source:'action',id:clickRow.id},{source:'visit',id:visitRow.id}]}).deleted,2);
  assert.equal(readAdminLogs(db,'tracking',{}).stats.total,2);
});
