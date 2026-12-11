import test from 'node:test';
import assert from 'node:assert/strict';
import {locateQuote,shareText,lineLanguage,speechChunks,whatsappLink} from '../src/lib/reader-text.ts';
import {readerDisplay,pageKey} from '../src/lib/reader-display.ts';

test('a saved quotation is found across lines of the page, whatever its spacing',()=>{
  const pieces=['قال رسول الله ','صلى الله عليه وسلم',' إنما الأعمال بالنيات'];
  const found=locateQuote(pieces,'الله صلى  الله\nعليه');
  assert.deepEqual(found,{start:[0,9],end:[1,13]});
  assert.equal(pieces[0].slice(9).trim()+' '+pieces[1].slice(0,13),'الله صلى الله عليه');
  assert.deepEqual(locateQuote(pieces,'بالنيات'),{start:[2,14],end:[2,21]});
  assert.equal(locateQuote(pieces,'غير موجود'),null);
  assert.equal(locateQuote(pieces,'   '),null);
});

test('a shared quotation carries the book, its place and the link back to the page',()=>{
  const text=shareText({quote:'إنما  الأعمال\nبالنيات',source:{bookTitle:'صحيح البخاري',part:1,page:6,url:'https://maktab.my.id/#/read/12/34'}});
  assert.equal(text,'“إنما الأعمال بالنيات”\n\n— صحيح البخاري, Jilid 1, Hal. 6\n\nBaca di al Maktabah as Sunniyyah: https://maktab.my.id/#/read/12/34');
  const page=shareText({source:{bookTitle:'Khutbah',part:1,page:1,url:'u',sourceUrl:'https://islam.nu.or.id/khutbah/a'}});
  assert.ok(page.startsWith('— Khutbah')&&page.includes('Sumber: https://islam.nu.or.id/khutbah/a'));
  assert.ok(whatsappLink('a b&c').endsWith('a%20b%26c'));
});

test('read-out pieces follow the language of each line and stay short',()=>{
  assert.equal(lineLanguage('قال رسول الله صلى الله عليه وسلم'),'ar');
  assert.equal(lineLanguage('Jamaah yang dirahmati Allah,'),'id');
  assert.equal(lineLanguage('Artinya: "قال"'),'id');
  const chunks=speechChunks(['قال رسول الله.','','Kalimat pertama. Kalimat kedua!'],15);
  assert.deepEqual(chunks.map(c=>[c.line,c.lang]),[[0,'ar'],[2,'id'],[2,'id']]);
  assert.ok(speechChunks(['kata '.repeat(200)],50).every(c=>c.text.length<=75));
});

test('display settings fall back to defaults, and page keys never fire while typing or in scroll mode',()=>{
  assert.deepEqual(readerDisplay({}),{lineHeight:2.2,width:'normal',mode:'page'});
  assert.deepEqual(readerDisplay({readerLineHeight:2.6,readerWidth:'wide',readerMode:'scroll'}),{lineHeight:2.6,width:'wide',mode:'scroll'});
  assert.deepEqual(readerDisplay({readerLineHeight:9,readerWidth:'x',readerMode:'y'}),{lineHeight:2.2,width:'normal',mode:'page'});
  assert.equal(pageKey({key:'ArrowRight'},'page'),'next');
  assert.equal(pageKey({key:'PageUp'},'page'),'prev');
  assert.equal(pageKey({key:'End'},'page'),'last');
  assert.equal(pageKey({key:'ArrowRight',ctrlKey:true},'page'),null);
  assert.equal(pageKey({key:'ArrowRight',target:{tagName:'INPUT'}},'page'),null);
  assert.equal(pageKey({key:'ArrowRight'},'scroll'),null);
  assert.equal(pageKey({key:'a'},'page'),null);
});
