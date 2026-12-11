import test from 'node:test';
import assert from 'node:assert/strict';
import {FIRST_OPENINGS,SECOND_OPENINGS,stripHadithSanad,buildKhutbah,khutbahText,emptyKhutbah,pickVerses,loadKhutbah,saveKhutbah,loadLocalKhutbahRecords,saveLocalKhutbahRecords,upsertLocalKhutbahRecord,deleteLocalKhutbahRecord,missingParts,wordEstimate,toggleDalil,composeRequest,applyComposition,khutbahSegments,removeDalilSegment,composeKey,KHUTBAH_TYPES,khutbahDocument,khutbahPrintHtml,KHUTBAH_STORAGE_KEY,KHUTBAH_MAX_DALIL} from '../src/lib/khutbah.ts';
import {parseNavigation,navigationHash} from '../src/lib/navigation.ts';
import {visitPath} from '../src/lib/visit-tracker.js';

const rukun=sections=>sections.map(section=>section.blocks.map(block=>block.rukun).filter(Boolean));
const ayah={surah:3,surahName:"Ali 'Imran",from:102,verses:[{no:102,text:'اتَّقُوا اللَّهَ'}]};
const memory=(value=null)=>({value,getItem(){return this.value;},setItem(_key,next){this.value=next;}});

test('every khutbah keeps its pillars in order, whatever the user typed',()=>{
  const draft={...emptyKhutbah(),theme:'Amanah',ayah,first:'Isi pertama',second:'Isi kedua',translation:'Bertakwalah'};
  assert.deepEqual(rukun(buildKhutbah(draft)),[
    ['Hamdalah','Shalawat','Wasiat takwa','Ayat Al-Qur’an'],
    ['Hamdalah','Shalawat','Wasiat takwa','Doa untuk kaum mukminin'],
  ]);
  const text=khutbahText(draft);
  for(const part of ['Khutbah Jumat: Amanah','اتَّقُوا اللَّهَ ﴿١٠٢﴾',"QS. Ali 'Imran [3]: 102",'Isi pertama','Bertakwalah'])assert.ok(text.includes(part),part);
  assert.ok(!text.includes('Isi kedua')&&!text.includes('belum'));assert.deepEqual(missingParts(draft),[]);
});
test('an incomplete draft is marked instead of being filled in',()=>{
  const draft=emptyKhutbah();
  assert.ok(khutbahText(draft).includes('[Ayat Al-Qur’an belum dipilih]'));
  assert.ok(!rukun(buildKhutbah(draft))[0].includes('Ayat Al-Qur’an'));
  assert.equal(missingParts(draft).length,2);
});
test('verse selection needs a complete consecutive range of at most five verses',()=>{
  const verses=Array.from({length:7},(_,i)=>({ayah_no:i+1,text:`ayat ${i+1}`}));
  assert.deepEqual(pickVerses(verses,2,3).map(v=>v.no),[2,3]);
  for(const [from,to] of [[0,1],[3,2],[1,6],[7,8],[1.5,2],[NaN,1]])assert.equal(pickVerses(verses,from,to),null,`${from}-${to}`);
});
test('the draft survives a reload and damaged storage falls back to an empty draft',()=>{
  const store=memory(),draft={...emptyKhutbah(),theme:'Sabar',minutes:15,ayah,first:'a'};
  assert.equal(saveKhutbah(store,draft),true);assert.deepEqual(loadKhutbah(store),draft);
  for(const bad of ['{','null','[]','"x"'])assert.deepEqual(loadKhutbah(memory(bad)),emptyKhutbah(),bad);
  const tampered=loadKhutbah(memory(JSON.stringify({...draft,minutes:99,ayah:{...ayah,from:5}})));
  assert.equal(tampered.ayah,null);assert.equal(tampered.minutes,10);
  assert.equal(saveKhutbah({setItem(){throw new Error('quota');}},draft),false);
  assert.ok(KHUTBAH_STORAGE_KEY);
});
test('word estimate counts only the Indonesian text the khatib wrote',()=>{
  assert.deepEqual(wordEstimate({...emptyKhutbah(),theme:'tidak dihitung',first:Array(240).fill('kata').join(' ')}),{words:240,minutes:2,target:1200});
});
test('chosen dalil keep their source, toggle off, stay bounded and survive a reload',()=>{
  const item={bkid:7,pageId:3,title:'صحيح البخاري',juz:1,page:12,text:'أد الأمانة'};
  const draft={...emptyKhutbah(),ayah,dalil:toggleDalil([],item),first:'a'};
  const text=khutbahText(draft);
  assert.ok(text.includes('أد الأمانة')&&text.includes('(⁨صحيح البخاري⁩, juz 1, hlm. 12)'));
  assert.ok(text.indexOf('أد الأمانة')>text.indexOf('﴿١٠٢﴾'));
  assert.deepEqual(toggleDalil(draft.dalil,item),[]);
  let many=[];for(let i=0;i<KHUTBAH_MAX_DALIL+2;i++)many=toggleDalil(many,{...item,pageId:i});
  assert.equal(many.length,KHUTBAH_MAX_DALIL);
  const store=memory();saveKhutbah(store,draft);assert.deepEqual(loadKhutbah(store).dalil,[item]);
  assert.deepEqual(loadKhutbah(memory(JSON.stringify({dalil:[null,{bkid:'x'},'y']}))).dalil,[]);
});
test('composition sends references only and fills the draft without overwriting the khatib',()=>{
  const item={bkid:7,pageId:3,title:'كتاب',juz:1,page:2,text:'نص'};
  const draft={...emptyKhutbah(),theme:' Amanah ',ayah,dalil:[item]};
  assert.equal(composeRequest(emptyKhutbah()),null);
  assert.deepEqual(composeRequest(draft),{type:'jumat',theme:'Amanah',language:'indonesia',length:'sedang',minutes:10,ayah:{surah:3,from:102,to:102},dalil:[{bkid:7,pageId:3,text:'نص'}]});
  const result={ayahTranslation:'arti ayat',dalilTranslations:['arti dalil'],first:'satu',second:'dua'};
  const filled=applyComposition(draft,draft,result);
  assert.equal(filled.translation,'arti ayat');assert.equal(filled.dalil[0].translation,'arti dalil');
  assert.ok(khutbahText(filled).includes('Artinya: “arti dalil”'));
  const store=memory();saveKhutbah(store,filled);assert.deepEqual(loadKhutbah(store),filled);
  assert.equal(applyComposition({...draft,translation:'milik saya'},draft,result).translation,'milik saya');
  const changed=applyComposition({...draft,ayah:null,dalil:[]},draft,result);
  assert.equal(changed.translation,'');assert.deepEqual(changed.dalil,[]);
});
test('Eid keeps the pillars and adds takbir; a wedding khutbah is single with its fixed verses',()=>{
  const base={...emptyKhutbah(),theme:'Syukur',ayah,first:'isi',second:'kedua'};
  const takbir=section=>section.blocks[0].text.match(/اَللّٰهُ أَكْبَرُ/g)?.length;
  for(const type of ['fitri','adha']){
    const sections=buildKhutbah({...base,type});
    assert.deepEqual(sections.map(takbir),[9,7]);
    assert.deepEqual(rukun(sections),rukun(buildKhutbah(base)));
    assert.ok(khutbahText({...base,type}).startsWith(`Khutbah ${KHUTBAH_TYPES[type]}: Syukur`));
  }
  const fixed=[{surah:4,surahName:'An-Nisa',from:1,verses:[{no:1,text:'النساء'}]}];
  const wedding={...base,type:'nikah',ayah:null,fixed};
  const sections=buildKhutbah(wedding);
  assert.equal(sections.length,1);assert.deepEqual(rukun(sections),[[]]);
  const text=khutbahText(wedding);
  assert.ok(text.includes('النساء ﴿١﴾')&&text.includes('isi')&&!text.includes('kedua')&&!text.includes('belum'));
  assert.deepEqual(missingParts(wedding),[]);
  assert.ok(missingParts({...wedding,fixed:[]}).length);
  const store=memory();saveKhutbah(store,{...wedding,savedId:4});assert.deepEqual(loadKhutbah(store),{...wedding,savedId:4});
  assert.equal(loadKhutbah(memory(JSON.stringify({type:'toString'}))).type,'jumat');
});
test('Word and print outputs carry the previewed script and escape typed HTML',()=>{
  const draft={...emptyKhutbah(),theme:'<img src=x>',first:'<script>alert(1)</script>'};
  assert.equal(khutbahDocument(draft).sections.length,2);
  assert.deepEqual(Object.keys(khutbahDocument(draft).sections[0].blocks[0]),['kind','text']);
  const html=khutbahPrintHtml(draft);
  assert.ok(!html.includes('<script>')&&!html.includes('<img')&&html.includes('&lt;script&gt;'));
});
test('the khutbah page has its own shareable, tracked route',()=>{
  assert.equal(navigationHash('khutbah'),'#/buat-khutbah');
  assert.equal(parseNavigation('#/buat-khutbah').tab,'khutbah');
  assert.equal(visitPath('https://maktab.my.id/#/buat-khutbah'),'/buat-khutbah');
  assert.equal(navigationHash('nu_khutbah'),'#/khutbah-nu-online');
  assert.equal(parseNavigation('#/khutbah-nu-online').tab,'nu_khutbah');
  assert.equal(visitPath('https://maktab.my.id/#/khutbah-nu-online'),'/khutbah-nu-online');
});
test('dalil and ayah are placed inside sermon text without translation before text, sanad is trimmed, and openingIndex updates both khutbahs',()=>{
  const item={bkid:7,pageId:3,title:'صحيح البخاري',juz:1,page:12,text:'حدثنا مسدد حدثنا يحيى عن سفيان عن أبي هريرة قال رسول الله صلى الله عليه وسلم: أد الأمانة',translation:'Tunaikan amanah'};
  const inlineDraft={...emptyKhutbah(),ayah,translation:'Bertakwalah',dalil:[item],language:'jawa',openingIndex:4,first:'Paragraf pembuka.\n\n[[AYAT]]\n\n[[DALIL:1]]\n\nParagraf penutup.'};
  const text=khutbahText(inlineDraft);
  assert.ok(text.indexOf('Paragraf pembuka.')<text.indexOf('Tegesipun: “Bertakwalah”'));
  assert.ok(text.indexOf('Paragraf pembuka.')<text.indexOf('قال رسول الله'));
  assert.ok(!text.includes('حدثنا مسدد'));
  assert.ok(text.indexOf('أد الأمانة')<text.indexOf('Paragraf penutup.'));
  assert.ok(text.includes('Tegesipun: “Tunaikan amanah”'));
  assert.ok(text.includes(FIRST_OPENINGS[4][0].text)&&text.includes(SECOND_OPENINGS[4][0].text));
  assert.equal(stripHadithSanad(item.text),'قال رسول الله صلى الله عليه وسلم: أد الأمانة');
  assert.deepEqual(rukun(buildKhutbah(inlineDraft)),[
    ['Hamdalah','Shalawat','Wasiat takwa','Ayat Al-Qur’an'],
    ['Hamdalah','Shalawat','Wasiat takwa','Doa untuk kaum mukminin'],
  ]);
  assert.equal(wordEstimate(inlineDraft).words,7);
});
test('local khutbah records support add, edit, delete and migrate legacy draft',()=>{
  const legacyStore={data:new Map([[KHUTBAH_STORAGE_KEY,JSON.stringify({...emptyKhutbah(),theme:'Amanah',first:'Isi'})]]),getItem(k){return this.data.get(k)??null;},setItem(k,v){this.data.set(k,v);}};
  const migrated=loadLocalKhutbahRecords(legacyStore);
  assert.equal(migrated.length,1);assert.equal(migrated[0].title,'Khutbah Jumat: Amanah');
  const added=upsertLocalKhutbahRecord([],undefined,{...emptyKhutbah(),theme:'Sabar',first:'Isi sabar'});
  assert.equal(added.records.length,1);
  const edited=upsertLocalKhutbahRecord(added.records,added.id,{...emptyKhutbah(),theme:'Syukur',first:'Isi syukur'});
  assert.equal(edited.records.length,1);assert.equal(edited.records[0].title,'Khutbah Jumat: Syukur');
  assert.equal(saveLocalKhutbahRecords(legacyStore,edited.records),true);
  assert.equal(loadLocalKhutbahRecords(legacyStore)[0].draft.theme,'Syukur');
  assert.deepEqual(deleteLocalKhutbahRecord(edited.records,added.id),[]);
});
test('an NU Online reference is requested by link, cited after the script, and only kept for NU Online',()=>{
  const reference={url:'https://islam.nu.or.id/khutbah/khutbah-jumat-sabar-AAA11',title:'Khutbah Jumat: Sabar'};
  const draft={...emptyKhutbah(),theme:'Sabar',ayah:{surah:3,from:102,surahName:'Ali Imran',verses:[{no:102,text:'نص'}]},reference};
  assert.deepEqual(composeRequest(draft).reference,{url:reference.url});
  const sections=buildKhutbah(draft);
  assert.equal(sections.at(-1).title,'Rujukan');
  assert.ok(sections.at(-1).blocks[0].text.includes(reference.url));
  assert.equal(buildKhutbah({...draft,type:'nikah'}).at(-1).title,'Rujukan');
  assert.ok(!buildKhutbah({...draft,reference:null}).some(section=>section.title==='Rujukan'));
  const store=new Map();const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  saveKhutbah(storage,draft);
  assert.deepEqual(loadKhutbah(storage).reference,reference);
  saveKhutbah(storage,{...draft,reference:{url:'https://example.com/khutbah',title:'Lain'}});
  assert.equal(loadKhutbah(storage).reference,null);
});
test('the AI script splits into parts and a dalil is removed with its explanation, renumbering the rest',()=>{
  const dalil=n=>({bkid:n,pageId:n,title:`Kitab ${n}`,juz:1,page:n,text:`نص ${n}`,translation:`Terjemah ${n}`});
  const draft={...emptyKhutbah(),theme:'Amanah',ayah:{surah:3,from:102,surahName:'Ali Imran',verses:[{no:102,text:'آية'}]},translation:'Bertakwalah.',
    dalil:[dalil(1),dalil(2),dalil(3)],
    first:'Jamaah rahimakumullah, mari bertakwa.\n\n[[AYAT]]\n\nAyat ini mengajak takwa.\n\nRasulullah bersabda:\n\n[[DALIL:1]]\n\nPenjelasan dalil satu.\n\n[[DALIL:2]]\n\nPenjelasan dalil dua.\n\nSemoga kita amanah.'};
  draft.composedKey=composeKey(draft);
  const parts=khutbahSegments(draft);
  assert.deepEqual(parts.map(p=>[p.kind,p.dalil??null]),[['intro',null],['ayah',null],['dalil',1],['dalil',2],['closing',null],['dalil',3]]);
  assert.deepEqual(parts[2].blocks.map(b=>b.text),['Rasulullah bersabda:','نص 1','Artinya: “Terjemah 1” (⁨Kitab 1⁩, juz 1, hlm. 1)','Penjelasan dalil satu.']);
  const without1=removeDalilSegment(draft,1);
  assert.equal(without1.first,'Jamaah rahimakumullah, mari bertakwa.\n\n[[AYAT]]\n\nAyat ini mengajak takwa.\n\n[[DALIL:1]]\n\nPenjelasan dalil dua.\n\nSemoga kita amanah.');
  assert.deepEqual(without1.dalil.map(d=>d.bkid),[2,3]);
  assert.equal(without1.composedKey,composeKey(without1),'a removal is not a reason to compose again');
  // A dalil the text never placed is dropped from the list only.
  const without3=removeDalilSegment(draft,3);
  assert.equal(without3.first,draft.first);assert.equal(without3.dalil.length,2);
  assert.equal(removeDalilSegment(draft,9),draft);
});
test('verse and hadith come from the NU Online reference only when none was chosen, and only once',async()=>{
  const {referenceToFill,fillFromReference}=await import('../src/lib/khutbah.ts');
  const reference={url:'https://islam.nu.or.id/khutbah/a',title:'A'};
  const ayah={surah:113,from:1,surahName:'Al-Falaq',verses:[{no:1,text:'قل'}]};
  const hadith={bkid:5,pageId:9,title:'صحيح مسلم',juz:4,page:1986,text:'لا تحاسدوا'};
  const empty={...emptyKhutbah(),theme:'Dengki',reference};
  assert.equal(referenceToFill({...empty,reference:null}),null);
  assert.deepEqual(referenceToFill(empty),reference);
  const filled=fillFromReference(empty,reference.url,{ayah,dalil:[hadith]});
  assert.deepEqual([filled.ayah,filled.dalil,filled.autoFilledFrom],[ayah,[hadith],`${reference.url}#v3`]);
  assert.deepEqual(referenceToFill({...empty,autoFilledFrom:reference.url}),reference,'an attempt by the older matcher is repeated once');
  assert.deepEqual(referenceToFill({...empty,ayah,autoFilledFrom:`${reference.url}#v2`}),reference,'hadith removed after the v2 matcher are matched again once');
  assert.equal(referenceToFill(filled),null);
  assert.equal(referenceToFill({...filled,dalil:[]}),null,'removing every hadith does not bring them back');
  const own={...empty,ayah:{...ayah,surah:2},translation:'Terjemah sendiri',dalil:[{...hadith,bkid:1}]};
  assert.equal(referenceToFill(own),null);
  const onlyHadith=fillFromReference({...own,dalil:[]},reference.url,{ayah,dalil:[hadith]});
  assert.deepEqual([onlyHadith.ayah.surah,onlyHadith.translation,onlyHadith.dalil.length],[2,'Terjemah sendiri',1]);
});
test('a script written before the dalil changed is outdated, and dalil left unexplained are listed and removable',async()=>{
  const {scriptOutdated,undiscussedDalil,removeDalil,requestRecompose,composeKey}=await import('../src/lib/khutbah.ts');
  const dalil=n=>({bkid:n,pageId:n,title:`Kitab ${n}`,juz:1,page:n,text:`نص ${n}`});
  const base={...emptyKhutbah(),theme:'Muharram',ayah:{surah:2,from:197,surahName:'Al-Baqarah',verses:[{no:197,text:'آية'}]},
    first:'Pembuka.\n\n[[AYAT]]\n\nPenjelasan ayat.\n\n[[DALIL:1]]\n\nPenjelasan dalil satu.',dalil:[dalil(1)]};
  const composed={...base,composedKey:composeKey(base)};
  assert.equal(scriptOutdated(composed),false);
  assert.deepEqual(undiscussedDalil(composed),[]);
  const added={...composed,dalil:[dalil(1),dalil(2),dalil(3)]};
  assert.equal(scriptOutdated(added),true,'dalil chosen after composing');
  assert.deepEqual(undiscussedDalil(added),[2,3]);
  const cleaned=removeDalil(added,[2,3]);
  assert.deepEqual(cleaned.dalil.map(d=>d.bkid),[1]);
  assert.equal(cleaned.first,base.first);
  assert.equal(scriptOutdated(requestRecompose(composed)),true);
  assert.equal(scriptOutdated({...base,first:''}),true,'no script yet');
  assert.equal(scriptOutdated(base),false,'a script written by hand before this step existed is kept');
});
test('a khutbah from NU Online is copied and printed with the link to its source',async()=>{
  const {nuKhutbahText,nuKhutbahPrintHtml,nuKhutbahReaderHash,nuKhutbahUrlFromSlug}=await import('../src/lib/nu-khutbah.ts');
  const url='https://islam.nu.or.id/khutbah/khutbah-jumat-sabar-AAA11';
  const article={url,title:'Khutbah Jumat: Sabar',kind:'jumat',language:'indonesia',author:'Penulis NU',publishedAt:'2026-10-15T11:30:57+07:00',
    sections:[{title:'Khutbah I',blocks:[{kind:'arabic',text:'الحمد لله'},{kind:'latin',text:'Jamaah <yang> dirahmati Allah,'}]}]};
  const text=nuKhutbahText(article);
  assert.ok(text.startsWith('Khutbah Jumat: Sabar\n\nSumber: NU Online, Penulis NU (2026-10-15) — '+url));
  assert.ok(text.endsWith(url)&&text.includes('KHUTBAH I\n\nالحمد لله'));
  const html=nuKhutbahPrintHtml(article);
  assert.equal(html.split(`<a href="${url}">`).length-1,2,'the link opens and closes the printed khutbah');
  assert.ok(html.includes('<p dir="rtl" lang="ar">الحمد لله</p>')&&html.includes('Jamaah &lt;yang&gt;'));
  assert.equal(nuKhutbahReaderHash(url),'#/khutbah-nu-online?baca=khutbah-jumat-sabar-AAA11');
  assert.equal(nuKhutbahUrlFromSlug('khutbah-jumat-sabar-AAA11'),url);
  assert.equal(nuKhutbahUrlFromSlug('../x'),null);
});
