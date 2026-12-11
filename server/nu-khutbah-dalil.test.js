import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {nuQuotes,quranMatch,skeleton,nuKhutbahDalil,quoteSpan,plainWords,libraryMatch} from './nu-khutbah-dalil.js';

const FALAQ=['قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ','مِنْ شَرِّ مَا خَلَقَ','وَمِنْ شَرِّ غَاسِقٍ إِذَا وَقَبَ','وَمِنْ شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ','وَمِنْ شَرِّ حَاسِدٍ إِذَا حَسَدَ'];
const AMANAH='إِنَّ اللَّهَ يَأْمُرُكُمْ أَنْ تُؤَدُّوا الْأَمَانَاتِ إِلَى أَهْلِهَا وَإِذَا حَكَمْتُمْ بَيْنَ النَّاسِ أَنْ تَحْكُمُوا بِالْعَدْلِ';
const TAUBAH='إِنَّ عِدَّةَ الشُّهُورِ عِنْدَ اللَّهِ اثْنَا عَشَرَ شَهْرًا فِي كِتَابِ اللَّهِ يَوْمَ خَلَقَ السَّمَاوَاتِ وَالْأَرْضَ مِنْهَا أَرْبَعَةٌ حُرُمٌ ذَلِكَ الدِّينُ الْقَيِّمُ فَلَا تَظْلِمُوا فِيهِنَّ أَنْفُسَكُمْ وَقَاتِلُوا الْمُشْرِكِينَ كَافَّةً';
function quranDb() {
  const db=new Database(':memory:');
  db.exec('CREATE TABLE quran_ayah(surah_id INTEGER,ayah_no INTEGER,text TEXT)');
  FALAQ.forEach((text,i)=>db.prepare('INSERT INTO quran_ayah VALUES(113,?,?)').run(i+1,text));
  db.prepare('INSERT INTO quran_ayah VALUES(4,58,?)').run(AMANAH);
  db.prepare('INSERT INTO quran_ayah VALUES(2,1,?)').run('الم');
  db.prepare('INSERT INTO quran_ayah VALUES(9,36,?)').run(TAUBAH);
  return db;
}

test('quotations are the Arabic of the first khutbah after its opening and before the closing prayer',()=>{
  const quotes=nuQuotes(['Naskah khutbah berikut ini.','Khutbah I','اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِيْنَ','Jamaah yang dirahmati Allah,',FALAQ.join('، '),'Artinya, “Katakanlah …” (QS Al-Falaq: 1-5).','لَا تَحَاسَدُوا وَلَا تَنَاجَشُوا','Artinya, “Janganlah kalian saling dengki.” (HR Muslim).','بَارَكَ اللهُ لِيْ وَلَكُمْ','Khutbah II','اَلْحَمْدُ للهِ حَمْدًا كَمَا أَمَرَ']);
  assert.equal(quotes.length,2);
  assert.ok(quotes[1].note.includes('HR Muslim'));
});

test('verses are matched whole or as a fragment, in different spellings, and taken from the database',()=>{
  const db=quranDb();
  const whole=quranMatch(db,'قُلْ اَعُوْذُ بِرَبِّ الْفَلَقِۙ مِنْ شَرِّ مَا خَلَقَۙ وَمِنْ شَرِّ غَاسِقٍ اِذَا وَقَبَۙ');
  assert.deepEqual([whole.surah,whole.from,whole.verses.length,whole.surahName],[113,1,3,'Al-Falaq']);
  assert.equal(whole.verses[0].text,FALAQ[0],'the text is the database verse');
  const fragment=quranMatch(db,'قَالَ اللهُ تَعَالَى: إِنَّ اللهَ يَأْمُرُكُمْ اَنْ تُؤَدُّوا الْاَمٰنٰتِ اِلٰٓى اَهْلِهَا');
  assert.deepEqual([fragment.surah,fragment.from],[4,58]);
  assert.equal(quranMatch(db,'لَا تَحَاسَدُوا وَلَا تَنَاجَشُوا وَلَا تَبَاغَضُوا'),null);
  assert.deepEqual(skeleton('الْأَمَانَاتِ'),skeleton('الْاَمٰنٰتِ'));
  db.close();
});

test('an article gives its verse from the database; without a hadith index no hadith is guessed',async()=>{
  const db=quranDb();
  const html=`<html><body><div id="detail-content">${['Khutbah I','اَلْحَمْدُ لِلّٰهِ','Jamaah sekalian,',FALAQ.join(' '),'Artinya …','لَا تَحَاسَدُوا وَلَا تَنَاجَشُوا وَلَا تَبَاغَضُوا وَلَا تَدَابَرُوا','Artinya … (HR Muslim)','Khutbah II'].map(p=>`<p>${p}</p>`).join('')}</div><footer></footer></body></html>`;
  const result=await nuKhutbahDalil({db,additional:false,html,url:'https://islam.nu.or.id/khutbah/x',hadithDirectory:'/tidak/ada'});
  assert.deepEqual([result.ayah.surah,result.ayah.from,result.ayah.verses.length],[113,1,5]);
  assert.deepEqual(result.dalil,[]);
  assert.equal(result.unmatched,1);
  db.close();
});

test('a verse quoted with words left out in the middle is still found; a short common phrase is not guessed',()=>{
  const db=quranDb();
  const gap=quranMatch(db,'إِنَّ عِدَّةَ الشُّهُوْرِ عِنْدَ اللهِ اثْنَا عَشَرَ شَهْرًا فِيْ كِتَابِ اللهِ يَوْمَ خَلَقَ السَّمٰوٰتِ وَالْاَرْضَ مِنْهَآ اَرْبَعَةٌ حُرُمٌ ۗ فَلَا تَظْلِمُوْا فِيْهِنَّ اَنْفُسَكُمْ');
  assert.deepEqual([gap.surah,gap.from,gap.verses[0].text],[9,36,TAUBAH]);
  assert.equal(quranMatch(db,'مِنْ شَرِّ مَا'),null);
  db.close();
});

const PAGE='وقد اختلف العلماء في أي الأشهر الحرم أفضل فقال الحسن و غيره أفضلها شهر الله المحرم و روى وهب بن جرير عن قرة بن خالد عن الحسن قال : إن الله افتتح السنة بشهر حرام و ختمها بشهر حرام فليس شهر في السنة بعد شهر رمضان أعظم عند الله من المحرم و كان يسمى شهر الله الأصم';
const HASAN='عَنِ الْحَسَنِ قَالَ: إِنَّ اللهَ افْتَتَحَ السَّنَةَ بِشَهْرٍ حَرَامٍ، وَخَتَمَهَا بِشَهْرٍ حَرَامٍ، فَلَيْسَ شَهْرٌ فِي السَّنَةِ بَعْدَ شَهْرِ رَمَضَانَ أَعْظَمَ عِنْدَ اللهِ مِنَ الْمُحَرَّمِ';

test('a saying is taken as the exact stretch of the page that lines up with it',()=>{
  assert.equal(quoteSpan(PAGE,HASAN),'عن الحسن قال : إن الله افتتح السنة بشهر حرام و ختمها بشهر حرام فليس شهر في السنة بعد شهر رمضان أعظم عند الله من المحرم');
  assert.equal(quoteSpan(PAGE,'لَا تَحَاسَدُوا وَلَا تَنَاجَشُوا وَلَا تَبَاغَضُوا وَلَا تَدَابَرُوا'),null);
  assert.deepEqual(plainWords('إِنَّ اللهَ افْتَتَحَ'),['إن','الله','افتتح']);
});

test('a saying outside hadith books is found in any book through the full-text index',async()=>{
  const db=new Database(':memory:');
  db.exec(`CREATE TABLE books_meta(bkid INTEGER PRIMARY KEY,bk TEXT);CREATE TABLE pages(id INTEGER,book_id INTEGER,part INTEGER,page INTEGER,nass TEXT);
    CREATE VIRTUAL TABLE pages_fts USING fts5(nass, content='pages');`);
  db.prepare('INSERT INTO books_meta VALUES(7,?)').run('لطائف المعارف');
  db.prepare('INSERT INTO pages(rowid,id,book_id,part,page,nass) VALUES(1,36,7,1,36,?)').run(PAGE);
  db.exec("INSERT INTO pages_fts(pages_fts) VALUES('rebuild')");
  const found=await libraryMatch(db,false,HASAN);
  assert.deepEqual([found.bkid,found.pageId,found.page,found.title],[7,36,36,'لطائف المعارف']);
  assert.ok(found.text.startsWith('عن الحسن قال')&&found.text.endsWith('من المحرم'));
  db.close();
});
