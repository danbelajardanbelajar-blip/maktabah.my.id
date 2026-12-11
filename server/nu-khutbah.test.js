import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import express from 'express';
import {
  parseNuKhutbahListHtml, khutbahKind, khutbahLanguage, khutbahReferenceText, syncNuKhutbah,
  searchNuKhutbah, loadNuKhutbahReference, themeTokens, registerNuKhutbah, migrateNuKhutbah, ensureNuKhutbahSchema,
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
