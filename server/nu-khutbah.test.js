import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import JSZip from 'jszip';
import {
  parseNuKhutbahListHtml, khutbahKind, khutbahLanguage, khutbahReferenceText, syncNuKhutbah,
  searchNuKhutbah, loadNuKhutbahReference, themeTokens, registerNuKhutbah, migrateNuKhutbah, ensureNuKhutbahSchema,
  listNuKhutbah, importNuKhutbahUrls, nuKhutbahUrl, startNuKhutbahSync, nuKhutbahStatus, nuKhutbahSections, readNuKhutbah, nuKhutbahPageText, isNuBookId, NU_BOOK_BASE,
} from './nu-khutbah.js';

const listPage=slugs=>`<html><body>${slugs.map(([slug,title])=>`<a href="/khutbah/${slug}"><h2>${title}</h2></a>`).join('')}<a href="/khutbah/2">2</a></body></html>`;
const paragraph=text=>`<p>${text}</p>`;
const article=(title,body)=>`<html><head><script type="application/ld+json">${JSON.stringify({'@type':'NewsArticle',headline:title,datePublished:'2026-10-15T11:30:57+07:00',author:{name:'Penulis NU'}})}</script></head><body><div id="detail-content">${[
  'Naskah khutbah Jumat berikut ini dengan judul tersebut. Untuk mencetak naskah khutbah Jumat ini, klik ikon print.',
  'Khutbah I',
  'اَلْحَمْدُ لِلّٰهِ الَّذِي أَنْزَلَ عَلىَ عَبْدِهِ الْكِتَابَ تَبْصِرَةً لِأُوْلِي الْأَلْبَابِ',
  ...body,
  'Khutbah II',
  'Isi khutbah kedua tidak dipakai sebagai referensi apa pun di aplikasi.',
].map(paragraph).join('')}</div><footer></footer></body></html>`;

const SABAR=['Ma’asyiral Muslimin jamaah Jumat yang dirahmati Allah, kesabaran adalah bekal utama dalam menghadapi ujian kehidupan sehari-hari.',
  'Orang yang sabar tidak mudah mengeluh ketika kesulitan datang, dan ia tetap berusaha memperbaiki keadaan dengan tenang serta penuh harap.',
  'Marilah kita melatih kesabaran di rumah, di tempat kerja, dan di tengah masyarakat agar hidup menjadi lebih damai dan penuh berkah.'];
const LISAN=['Jamaah yang dirahmati Allah, menjaga lisan adalah bagian dari akhlak mulia yang sangat ditekankan dalam ajaran agama kita.',
  'Di zaman media sosial, menjaga jari sama pentingnya dengan menjaga lisan, karena tulisan kita dapat melukai banyak orang sekaligus.',
  'Mari kita biasakan berkata baik atau diam, dan menahan diri dari menyebarkan kabar yang belum jelas kebenarannya.'];

function fakeNu() {
  const requests=[];
  const pages={
    'https://islam.nu.or.id/khutbah':listPage([['khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11','Khutbah Jumat: Meraih Keberkahan dengan Sabar'],['khutbah-idul-fitri-kembali-suci-BBB22','Khutbah Idul Fitri: Kembali Suci']]),
    'https://islam.nu.or.id/khutbah/2':listPage([['khutbah-jumat-bahasa-jawa-njagi-lisan-CCC33','Khutbah Jumat Bahasa Jawa: Njagi Lisan'],['khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44','Khutbah Jumat: Menjaga Lisan di Media Sosial'],['khutbah-jumat-tanpa-isi-EEE55','Khutbah Jumat: Tanpa Isi yang Terbaca']]),
    'https://islam.nu.or.id/khutbah/3':listPage([]),
    'https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11':article('Khutbah Jumat: Meraih Keberkahan dengan Sabar',SABAR),
    'https://islam.nu.or.id/khutbah/khutbah-idul-fitri-kembali-suci-BBB22':article('Khutbah Idul Fitri: Kembali Suci',SABAR),
    'https://islam.nu.or.id/khutbah/khutbah-jumat-bahasa-jawa-njagi-lisan-CCC33':article('Khutbah Jumat Bahasa Jawa: Njagi Lisan',LISAN),
    'https://islam.nu.or.id/khutbah/khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44':article('Khutbah Jumat: Menjaga Lisan di Media Sosial',LISAN),
    'https://islam.nu.or.id/khutbah/khutbah-jumat-tanpa-isi-EEE55':article('Khutbah Jumat: Tanpa Isi yang Terbaca',['Pendek.']),
  };
  const fetchImpl=async url=>{
    requests.push(url);
    return url in pages?new Response(pages[url],{status:200}):new Response('not found',{status:404});
  };
  return {fetchImpl,requests};
}

test('list pages yield khutbah links without pagination, and titles give kind and language',()=>{
  const posts=parseNuKhutbahListHtml(listPage([['khutbah-jumat-sabar-AAA11','Khutbah Jumat: Sabar dalam Ujian'],['khutbah-jumat-sabar-AAA11','Khutbah Jumat: Sabar dalam Ujian']])+'<a href="https://islam.nu.or.id/khutbah/7">7</a>');
  assert.deepEqual(posts,[{url:'https://islam.nu.or.id/khutbah/khutbah-jumat-sabar-AAA11',slug:'khutbah-jumat-sabar-AAA11',title:'Khutbah Jumat: Sabar dalam Ujian'}]);
  assert.equal(khutbahKind('Khutbah Idul Fitri 1447 H: Kembali Suci'),'fitri');
  assert.equal(khutbahKind('Khutbah Idul Adha: Ikhlas Berkurban'),'adha');
  assert.equal(khutbahKind('Khutbah Nikah: Membangun Keluarga'),'nikah');
  assert.equal(khutbahKind('Khutbah Jumat: Keutamaan Kurban'),'jumat');
  assert.equal(khutbahLanguage('Khutbah Jumat Bahasa Jawa: Njagi Lisan'),'jawa');
  assert.equal(khutbahLanguage('Khutbah Jumat Bahasa Sunda: Sabar'),'sunda');
  assert.equal(khutbahLanguage('Khutbah Jumat: Sabar'),'indonesia');
});

test('the reference text keeps the first khutbah prose and drops Arabic, notes and the second khutbah',()=>{
  const text=khutbahReferenceText(['Naskah khutbah Jumat berikut ini dengan judul X. Untuk mencetak naskah ini, klik.','Khutbah I','اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِيْنَ وَالصَّلَاةُ وَالسَّلَامُ',...SABAR,'Khutbah II','Isi khutbah kedua.']);
  assert.ok(text.startsWith('Ma’asyiral Muslimin'));
  assert.ok(!/[؀-ۿ]/.test(text));
  assert.ok(!text.includes('khutbah kedua')&&!text.includes('mencetak'));
});

test('sync lists every page once, stores readable bodies, and search ranks by theme, kind and language',async()=>{
  const db=new Database(':memory:');
  const {fetchImpl,requests}=fakeNu();
  const first=await syncNuKhutbah({stateDb:db,fetchImpl,listPages:5,delayMs:0});
  assert.equal(first.total,5);assert.equal(first.ready,4);assert.equal(first.backfillDone,true);
  assert.equal(first.fetched,4);assert.equal(first.failed,1);
  const again=await syncNuKhutbah({stateDb:db,fetchImpl,listPages:5,delayMs:0});
  assert.equal(again.fresh,0);
  // Only the newest list page and the unreadable article (second of three tries) are fetched again.
  assert.deepEqual(requests.slice(-2),['https://islam.nu.or.id/khutbah','https://islam.nu.or.id/khutbah/khutbah-jumat-tanpa-isi-EEE55']);

  const lisan=searchNuKhutbah(db,{theme:'Menjaga lisan',type:'jumat',language:'indonesia'});
  assert.equal(lisan[0].title,'Khutbah Jumat: Menjaga Lisan di Media Sosial');
  assert.ok(lisan[0].excerpt.length>20&&lisan[0].publishedAt);
  // Each result can be opened in the library reader.
  assert.ok(isNuBookId(lisan[0].bookId));
  // A closer title still wins; the regional-language khutbah only drops below it for other languages.
  assert.deepEqual(searchNuKhutbah(db,{theme:'menjaga lisan',type:'jumat',language:'jawa'}).map(item=>item.language),['indonesia','jawa']);
  assert.deepEqual(searchNuKhutbah(db,{theme:'lisan',type:'jumat',language:'jawa'}).map(item=>item.language),['jawa','indonesia']);
  // Same body; the Jumat title names the theme, so it leads whichever kind is asked for.
  assert.deepEqual(searchNuKhutbah(db,{theme:'kesabaran',type:'jumat'}).map(item=>item.kind),['jumat','fitri']);
  assert.equal(searchNuKhutbah(db,{theme:'kembali suci',type:'fitri'})[0].title,'Khutbah Idul Fitri: Kembali Suci');
  assert.deepEqual(searchNuKhutbah(db,{theme:'zakat fitrah'}),[]);
  assert.deepEqual(searchNuKhutbah(db,{theme:'dan yang di'}),[]);

  const reference=loadNuKhutbahReference('https://islam.nu.or.id/khutbah/khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44',db);
  assert.ok(reference.text.includes('menjaga lisan'));
  assert.equal(loadNuKhutbahReference('https://islam.nu.or.id/khutbah/khutbah-jumat-tanpa-isi-EEE55',db),null);
  assert.equal(loadNuKhutbahReference('http://islam.nu.or.id/khutbah/x',db),null);
  db.close();
});

test('theme words drop particles and common affixes',()=>{
  assert.deepEqual(themeTokens('Menjaga kejujuran dalam berdagang'),['jaga','jujur','dagang']);
});

test('the public search route validates the theme and reports an index still being prepared',async t=>{
  const db=new Database(':memory:');
  const app=express();
  registerNuKhutbah(app,{getNuDb:()=>db,requireAdmin:(_req,res)=>res.sendStatus(401),fetchImpl:fakeNu().fetchImpl,env:{NU_KHUTBAH_SYNC:'0'}});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${base}/api/khutbah/nu-online?theme=ab`)).status,400);
  const empty=await (await fetch(`${base}/api/khutbah/nu-online?theme=sabar`)).json();
  assert.deepEqual(empty,{status:'success',results:[],indexed:0});
  assert.equal((await fetch(`${base}/api/admin/nu-khutbah/sync`,{method:'POST'})).status,401);
});

test('a rare theme word outranks a common one',()=>{
  const db=new Database(':memory:');
  searchNuKhutbah(db,{theme:'sabar'});
  const add=(slug,title,body)=>db.prepare("INSERT INTO nu_khutbah(url,slug,title,body,excerpt,fetched_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)").run(`https://islam.nu.or.id/khutbah/${slug}`,slug,title,body,body.slice(0,50));
  for(let i=0;i<6;i++)add(`jaga-${i}`,`Khutbah Jumat: Menjaga Kesehatan ${i}`,'Menjaga kesehatan adalah ikhtiar. Mari menjaga tubuh dan menjaga pola makan.');
  add('amanah','Khutbah Jumat: Amanah dalam Pekerjaan','Amanah adalah titipan. Orang yang memegang amanah akan menjaganya dengan sungguh-sungguh.');
  assert.equal(searchNuKhutbah(db,{theme:'Menjaga amanah'})[0].title,'Khutbah Jumat: Amanah dalam Pekerjaan');
  db.close();
});

test('rows kept in the library by the first version move to their own database once',()=>{
  const library=new Database(':memory:'),own=new Database(':memory:');
  ensureNuKhutbahSchema(library);ensureNuKhutbahSchema(own);
  library.prepare("INSERT INTO nu_khutbah(url,slug,title,body,fetched_at) VALUES('https://islam.nu.or.id/khutbah/a','a','Khutbah Jumat: A','Isi',CURRENT_TIMESTAMP)").run();
  library.prepare("INSERT INTO nu_khutbah_meta VALUES('backfill_next','7')").run();
  assert.equal(migrateNuKhutbah(own,library),1);
  assert.equal(own.prepare('SELECT title FROM nu_khutbah').get().title,'Khutbah Jumat: A');
  assert.equal(own.prepare("SELECT value FROM nu_khutbah_meta WHERE key='backfill_next'").get().value,'7');
  assert.equal(library.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'nu_khutbah%'").get().n,0);
  assert.equal(migrateNuKhutbah(own,library),0);
  library.close();own.close();
});

test('the public list pages through every stored khutbah, filtered by words, kind and language',async()=>{
  const db=new Database(':memory:');
  await syncNuKhutbah({stateDb:db,fetchImpl:fakeNu().fetchImpl,listPages:5,delayMs:0});
  const all=listNuKhutbah(db,{pageSize:2});
  assert.deepEqual([all.total,all.items.length,all.page],[5,2,1]);
  assert.equal(listNuKhutbah(db,{pageSize:2,page:99}).page,3,'a page past the end shows the last one');
  assert.ok(all.items.every(item=>item.url.startsWith('https://islam.nu.or.id/khutbah/')&&!('ready' in item)&&!('body' in item)));
  assert.ok(all.items[0].excerpt.length<=240);
  assert.deepEqual(listNuKhutbah(db,{q:'menjaga lisan'}).items.map(item=>item.language).sort(),['indonesia','jawa']);
  assert.deepEqual(listNuKhutbah(db,{kind:'fitri'}).items.map(item=>item.kind),['fitri']);
  // Both bodies speak of patience; the khutbah named after it comes first.
  db.prepare("UPDATE nu_khutbah SET published_at='2027-01-01T00:00:00+07:00' WHERE kind='fitri'").run();
  assert.equal(listNuKhutbah(db,{q:'sabar'}).items[0].title,'Khutbah Jumat: Meraih Keberkahan dengan Sabar');
  assert.deepEqual(listNuKhutbah(db,{language:'jawa'}).items.map(item=>item.title),['Khutbah Jumat Bahasa Jawa: Njagi Lisan']);
  const pending=listNuKhutbah(db,{status:'pending'},{admin:true});
  assert.deepEqual(pending.items.map(item=>[item.title,item.ready,item.failures]),[['Khutbah Jumat: Tanpa Isi yang Terbaca',false,1]]);
  db.close();
});

test('an administrator imports pasted khutbah links at once, and only khutbah links',async()=>{
  const db=new Database(':memory:');
  assert.equal(nuKhutbahUrl('https://www.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11/'),'https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11');
  assert.equal(nuKhutbahUrl('https://islam.nu.or.id/khutbah/2'),null);
  assert.equal(nuKhutbahUrl('https://islam.nu.or.id/syariah/x'),null);
  assert.equal(nuKhutbahUrl('https://contoh.com/khutbah/x'),null);
  const results=await importNuKhutbahUrls({stateDb:db,fetchImpl:fakeNu().fetchImpl,delayMs:0,urls:[
    'https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11',
    'https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11#ulang',
    'https://islam.nu.or.id/khutbah/khutbah-jumat-tanpa-isi-EEE55',
    'https://islam.nu.or.id/khutbah/tidak-ada',
    'bukan tautan',
  ]});
  assert.deepEqual(results.map(item=>item.status),['added','error','error','error']);
  assert.equal(results[0].title,'Khutbah Jumat: Meraih Keberkahan dengan Sabar');
  assert.match(results[1].message,/tidak terbaca/);
  const again=await importNuKhutbahUrls({stateDb:db,fetchImpl:fakeNu().fetchImpl,delayMs:0,urls:['https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11']});
  assert.equal(again[0].status,'updated');
  assert.deepEqual([nuKhutbahStatus(db).total,nuKhutbahStatus(db).ready],[1,1]);
  db.close();
});

test('the fast import runs round after round until everything is in, and can be stopped',async()=>{
  const db=new Database(':memory:');
  const sync=startNuKhutbahSync({getStateDb:()=>db,fetchImpl:fakeNu().fetchImpl,env:{NU_KHUTBAH_SYNC:'0',NU_KHUTBAH_FAST_DELAY_MS:'0'}});
  const job=sync.startJob();
  assert.equal(sync.startJob(),job,'a second start joins the running import');
  await job.done;
  const status=sync.jobStatus();
  assert.equal(status.running,false);assert.equal(status.error,null);
  assert.deepEqual([status.fetched,status.failed>=1],[4,true]);
  assert.deepEqual([nuKhutbahStatus(db).ready,nuKhutbahStatus(db).pending,nuKhutbahStatus(db).failed],[4,0,1]);
  const retry=sync.startJob({retryFailed:true});
  sync.stopJob();
  await retry.done;
  assert.equal(sync.jobStatus().running,false);
  db.close();
});

test('admin routes for the list, the link import and the fast import need an administrator',async t=>{
  const db=new Database(':memory:');
  const app=express();app.use(express.json());
  const admin=(req,res,next)=>req.headers.authorization==='Bearer ok'?next():res.sendStatus(401);
  registerNuKhutbah(app,{getNuDb:()=>db,requireAdmin:admin,fetchImpl:fakeNu().fetchImpl,env:{NU_KHUTBAH_SYNC:'0',NU_KHUTBAH_FAST_DELAY_MS:'0'}});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  const post=(path,body,auth='ok')=>fetch(`${base}${path}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${auth}`},body:JSON.stringify(body)});
  for(const path of ['/api/admin/nu-khutbah/import','/api/admin/nu-khutbah/fast/start','/api/admin/nu-khutbah/fast/stop'])assert.equal((await post(path,{},'x')).status,401);
  assert.equal((await fetch(`${base}/api/admin/nu-khutbah/list`)).status,401);
  assert.equal((await post('/api/admin/nu-khutbah/import',{urls:[]})).status,400);
  const imported=await (await post('/api/admin/nu-khutbah/import',{urls:['https://islam.nu.or.id/khutbah/khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44']})).json();
  assert.deepEqual([imported.results[0].status,imported.ready],['added',1]);
  const list=await (await fetch(`${base}/api/khutbah/nu-online/list?q=lisan`)).json();
  assert.deepEqual([list.status,list.total,list.stored,list.items[0].title],['success',1,1,'Khutbah Jumat: Menjaga Lisan di Media Sosial']);
  const adminList=await (await fetch(`${base}/api/admin/nu-khutbah/list?status=ready`,{headers:{Authorization:'Bearer ok'}})).json();
  assert.equal(adminList.items[0].ready,true);
  const started=await (await post('/api/admin/nu-khutbah/fast/start',{})).json();
  assert.equal(started.job.running,true);
  await post('/api/admin/nu-khutbah/fast/stop',{});
  for(let i=0;i<50&&(await (await fetch(`${base}/api/admin/nu-khutbah/status`,{headers:{Authorization:'Bearer ok'}})).json()).job.running;i++)await new Promise(r=>setTimeout(r,20));
});

test('the reader splits an article into its opening, Khutbah I and Khutbah II, without the printing hint',()=>{
  const sections=nuKhutbahSections(['Teks khutbah berikut ini berjudul “Sabar”. Untuk mencetak naskah khutbah Jumat ini, silakan klik ikon print.','Khutbah I','اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِيْنَ','Jamaah yang dirahmati Allah,','Khutbah II','اَللّٰهُمَّ اغْفِرْ لِلْمُؤْمِنِيْنَ','Penulis NU']);
  assert.deepEqual(sections.map(section=>section.title),['Pengantar','Khutbah I','Khutbah II']);
  assert.equal(sections[0].blocks[0].text,'Teks khutbah berikut ini berjudul “Sabar”.');
  assert.deepEqual(sections[1].blocks.map(block=>block.kind),['arabic','latin']);
  assert.deepEqual(sections[2].blocks.map(block=>block.kind),['arabic','latin']);
  assert.deepEqual(nuKhutbahSections(['Khutbah nikah tanpa judul bagian, hanya satu naskah.']).map(section=>section.title),['Naskah khutbah']);
  assert.equal(nuKhutbahSections(['Berikut naskah khutbah Jumat yang berjudul “Rajab”. Untuk mencetaknya, silakan klik ikon print berwarna merah. Semoga bermanfaat.'])[0].blocks[0].text,'Berikut naskah khutbah Jumat yang berjudul “Rajab”.');
});

test('a stored khutbah opens in full; an older one is fetched once, and only a stored khutbah opens',async()=>{
  const db=new Database(':memory:');
  const {fetchImpl,requests}=fakeNu();
  await syncNuKhutbah({stateDb:db,fetchImpl,listPages:5,delayMs:0});
  const url='https://islam.nu.or.id/khutbah/khutbah-jumat-meraih-keberkahan-dengan-sabar-AAA11';
  const count=requests.length;
  const full=await readNuKhutbah({stateDb:db,fetchImpl,url,allowFetch:false});
  assert.equal(requests.length,count,'the article kept by the sync needs no fetch');
  assert.deepEqual(full.sections.map(section=>section.title),['Pengantar','Khutbah I','Khutbah II']);
  assert.ok(full.sections[1].blocks.some(block=>block.kind==='arabic'));
  assert.equal(full.author,'Penulis NU');
  db.prepare('UPDATE nu_khutbah SET paragraphs=NULL').run();
  await assert.rejects(readNuKhutbah({stateDb:db,fetchImpl,url,allowFetch:()=>false}),{status:429});
  await readNuKhutbah({stateDb:db,fetchImpl,url,allowFetch:()=>true});
  assert.equal(requests.at(-1),url);
  await readNuKhutbah({stateDb:db,fetchImpl,url,allowFetch:false});
  assert.equal(await readNuKhutbah({stateDb:db,fetchImpl,url:'https://islam.nu.or.id/khutbah/belum-ada'}),null);
  await assert.rejects(readNuKhutbah({stateDb:db,fetchImpl,url:'https://contoh.com/khutbah/x'}),{status:400});
  // A khutbah too short to be an AI reference still opens in the reader.
  const short='https://islam.nu.or.id/khutbah/khutbah-jumat-tanpa-isi-EEE55';
  const opened=await readNuKhutbah({stateDb:db,fetchImpl,url:short});
  assert.ok(opened.sections.length);
  assert.equal(nuKhutbahStatus(db).ready,4,'it is still not counted as a reference');
  db.close();
});

test('khutbah open in the library reader as books of one page, with the NU Online link in the page, Word and PDF',async t=>{
  const db=new Database(':memory:');
  const {fetchImpl}=fakeNu();
  await syncNuKhutbah({stateDb:db,fetchImpl,listPages:5,delayMs:0});
  const app=express();
  registerNuKhutbah(app,{getNuDb:()=>db,requireAdmin:(_req,res)=>res.sendStatus(401),fetchImpl,env:{NU_KHUTBAH_SYNC:'0'}});
  // The library's own routes come after; ordinary book ids must reach them.
  app.get('/api/book/:id',(_req,res)=>res.json({data:'kitab'}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});
  const base=`http://127.0.0.1:${server.address().port}`;
  const get=path=>fetch(`${base}${path}`);
  const url='https://islam.nu.or.id/khutbah/khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44';
  const item=listNuKhutbah(db,{q:'media sosial'}).items[0];
  assert.ok(isNuBookId(item.bookId)&&item.bookId>NU_BOOK_BASE);
  assert.deepEqual((await (await get('/api/book/12')).json()),{data:'kitab'});
  const info=(await (await get(`/api/book/${item.bookId}`)).json()).data;
  assert.deepEqual([info.bkid,info.bk,info.total_pages,info.source_url,info.category],[item.bookId,'Khutbah Jumat: Menjaga Lisan di Media Sosial',1,url,'Khutbah NU Online']);
  const page=(await (await get(`/api/book/${item.bookId}/page/1`)).json()).data;
  assert.equal(page.id,1);
  const lines=page.text.split('\n');
  assert.ok(lines[0].includes(`<a href="${url}"`)&&lines.at(-1).includes(`<a href="${url}"`),'the link opens and closes the page');
  assert.ok(lines[0].startsWith('Naskah dari NU Online, Penulis NU'),'no "Sumber:" heading, which the reader styles as a reference list');
  assert.ok(lines.includes('<strong>Khutbah I</strong>')&&lines.includes('<strong>Khutbah II</strong>'));
  assert.deepEqual((await (await get(`/api/book/${item.bookId}/page`)).json()).data,page);
  assert.equal((await (await get(`/api/book/${item.bookId}/next/1`)).json()).data,null);
  assert.deepEqual((await (await get(`/api/toc/${item.bookId}`)).json()).data.map(entry=>entry.tit),['Pengantar','Khutbah I','Khutbah II']);
  assert.equal((await (await get(`/api/book/${item.bookId}/search?q=lisan`)).json()).total,1);
  assert.equal((await get(`/api/book/${NU_BOOK_BASE+999}`)).status,404);
  const docx=await get(`/api/download/${item.bookId}`);
  assert.match(docx.headers.get('content-disposition'),/khutbah-jumat-menjaga-lisan-di-media-sosial-DDD44\.docx/);
  const zip=await JSZip.loadAsync(Buffer.from(await docx.arrayBuffer()));
  assert.ok((await zip.file('word/document.xml').async('string')).includes('Sumber: NU Online'));
  assert.ok((await zip.file('word/_rels/document.xml.rels').async('string')).includes(url),'the source is a clickable link');
  const pdf=await (await get(`/api/download/${item.bookId}/pdf`)).text();
  assert.equal(pdf.split(`<a href="${url}">`).length-1,2);
  assert.ok(pdf.includes('window.print()'));
});

test('the reader page escapes the article text',()=>{
  const text=nuKhutbahPageText({url:'https://islam.nu.or.id/khutbah/a-1',author:null,publishedAt:null,sections:[{title:'Khutbah I',blocks:[{kind:'latin',text:'<script>x</script>'}]}]});
  assert.ok(text.includes('&lt;script&gt;x&lt;/script&gt;')&&!text.includes('<script>'));
});
