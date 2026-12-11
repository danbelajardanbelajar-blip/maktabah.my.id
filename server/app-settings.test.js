import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS,READER_FONT_SIZE,SETTINGS_STORAGE_KEY,loadSettings,normalizeReaderFontSize,parseStoredSettings,sameSettings,saveSettings,stepReaderFontSize} from '../src/lib/app-settings.ts';

const memory=(initial={})=>{const values=new Map(Object.entries(initial));return {values,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v))};};

test('reader font size is clamped, rounded and falls back on invalid values',()=>{
  assert.equal(normalizeReaderFontSize(32),32);
  assert.equal(normalizeReaderFontSize('40'),40);
  assert.equal(normalizeReaderFontSize(27.6),28);
  assert.equal(normalizeReaderFontSize(2),READER_FONT_SIZE.min);
  assert.equal(normalizeReaderFontSize(500),READER_FONT_SIZE.max);
  for(const bad of [undefined,null,'',' ','abc',NaN,Infinity,{},[]])assert.equal(normalizeReaderFontSize(bad),READER_FONT_SIZE.default);
});

test('reader steps stop at the bounds',()=>{
  assert.equal(stepReaderFontSize(32,READER_FONT_SIZE.readerStep),36);
  assert.equal(stepReaderFontSize(62,READER_FONT_SIZE.readerStep),READER_FONT_SIZE.max);
  assert.equal(stepReaderFontSize(18,-READER_FONT_SIZE.readerStep),READER_FONT_SIZE.min);
  assert.equal(stepReaderFontSize('x',READER_FONT_SIZE.settingsStep),READER_FONT_SIZE.default+2);
});

test('stored settings survive a reload and keep unknown keys',()=>{
  const storage=memory();
  saveSettings(storage,{...DEFAULT_SETTINGS,theme:'dark',fontSize:40,future:'kept'});
  const loaded=loadSettings(storage);
  assert.equal(loaded.fontSize,40);
  assert.equal(loaded.theme,'dark');
  assert.equal(loaded.future,'kept');
  assert.ok(sameSettings(loaded,parseStoredSettings(storage.getItem(SETTINGS_STORAGE_KEY))));
});

test('missing, partial or corrupt settings never break loading',()=>{
  assert.deepEqual(loadSettings(memory()),DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings(memory({[SETTINGS_STORAGE_KEY]:'{broken'})),DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings(memory({[SETTINGS_STORAGE_KEY]:'[1,2]'})),DEFAULT_SETTINGS);
  assert.deepEqual(loadSettings(memory({[SETTINGS_STORAGE_KEY]:'null'})),DEFAULT_SETTINGS);
  const partial=loadSettings(memory({[SETTINGS_STORAGE_KEY]:JSON.stringify({theme:'sepia',fontSize:'999',arabicFont:5})}));
  assert.equal(partial.theme,'sepia');
  assert.equal(partial.fontSize,READER_FONT_SIZE.max);
  assert.equal(partial.arabicFont,DEFAULT_SETTINGS.arabicFont);
  assert.equal(partial.latinFont,DEFAULT_SETTINGS.latinFont);
});

test('unavailable storage keeps the app working',()=>{
  const broken={getItem(){throw Error('denied');},setItem(){throw Error('quota');}};
  assert.deepEqual(loadSettings(broken),DEFAULT_SETTINGS);
  assert.doesNotThrow(()=>saveSettings(broken,DEFAULT_SETTINGS));
});
