import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {acceptHarakat,stripHarakat,readHarakatLines,vocalizeLines,registerReaderHarakat} from './reader-harakat.js';

const PLAIN='الحمد لله رب العالمين';
const VOWELED='اَلْحَمْدُ لِلّٰهِ رَبِّ الْعَالَمِيْنَ';

test('only vowel marks may be added: letters, words and punctuation stay exactly as they were',()=>{
  assert.equal(stripHarakat('اَلْحَمْدُ لِلَّهِ'),'الحمد لله');
  assert.equal(acceptHarakat('الحمد لله رب العالمين','اَلْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ'),'اَلْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ');
  assert.equal(acceptHarakat('قال: الحمد لله.','قَالَ: الْحَمْدُ لِلَّهِ.'),'قَالَ: الْحَمْدُ لِلَّهِ.');
  assert.equal(acceptHarakat('الحمد لله رب العالمين','اَلْحَمْدُ لِلَّهِ رَبِّ'),null,'a word left out');
  assert.equal(acceptHarakat('الحمد لله','اَلشُّكْرُ لِلَّهِ'),null,'a word replaced');
  assert.equal(acceptHarakat('الحمد لله','اَلْحَمْدُ لِلَّهِ.'),null,'punctuation added');
  assert.equal(acceptHarakat('الحمد لله',undefined),null);
});

test('the page must hold Arabic within the size limit',()=>{
  assert.throws(()=>readHarakatLines({lines:['Hanya teks latin.']}),{code:'NO_ARABIC'});
  assert.throws(()=>readHarakatLines({lines:'x'}),{status:400});
  assert.throws(()=>readHarakatLines({lines:['قال '.repeat(2000)]}),{status:413});
  assert.deepEqual(readHarakatLines({lines:['  قال  الله ','Latin']}),['قال الله','Latin']);
});

test('lines the AI changed are kept as written, Latin lines are not sent',async()=>{
  const prompts=[];
  const generate=async prompt=>{
    const {lines}=JSON.parse(prompt);prompts.push(lines);
    return {text:JSON.stringify({lines:lines.map(line=>line===PLAIN?VOWELED:'كَلَامٌ آخَرُ')})};
  };
  const result=await vocalizeLines(['Pengantar',PLAIN,'قال رسول الله'],{generate});
  assert.deepEqual(prompts,[[PLAIN,'قال رسول الله']]);
  assert.deepEqual(result.lines,['Pengantar',VOWELED,'قال رسول الله']);
  assert.deepEqual([result.changed,result.rejected],[1,1]);
  const broken=await vocalizeLines([PLAIN],{generate:async()=>({text:'bukan json'})});
  assert.deepEqual([broken.lines,broken.changed],[[PLAIN],0]);
});

test('the route answers with the vowelled lines, reports a failed check, and limits each visitor',async t=>{
  const app=express();app.use(express.json());
  let mode='good';
  registerReaderHarakat(app,{generate:async prompt=>({text:JSON.stringify({lines:JSON.parse(prompt).lines.map(()=>mode==='good'?VOWELED:'نص آخر')})})});
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
  const post=body=>fetch(`http://127.0.0.1:${server.address().port}/api/reader/harakat`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const ok=await (await post({lines:[PLAIN]})).json();
  assert.deepEqual([ok.status,ok.lines,ok.changed],['success',[VOWELED],1]);
  mode='bad';
  const bad=await (await post({lines:[PLAIN]})).json();
  assert.deepEqual([bad.status,bad.code],['error','UNVERIFIED']);
  assert.equal((await post({lines:['latin']})).status,400);
  for(let i=0;i<8;i++)await post({lines:[PLAIN]});
  assert.equal((await post({lines:[PLAIN]})).status,429);
});
