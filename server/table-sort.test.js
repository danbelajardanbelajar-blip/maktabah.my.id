import test from 'node:test';
import assert from 'node:assert/strict';
import {compareValues,sortRows,nextSort} from '../src/lib/table-sort.ts';

test('compareValues orders numbers numerically, text naturally and empty values last',()=>{
  assert.ok(compareValues(2,10)<0);
  assert.ok(compareValues('Kitab 2','Kitab 10')<0);
  assert.ok(compareValues('',1)>0);
  assert.ok(compareValues(null,'a')>0);
  assert.equal(compareValues(undefined,''),0);
});
test('sortRows sorts a copy stably and keeps empty values last in both directions',()=>{
  const rows=[{id:3,n:'b'},{id:1,n:''},{id:2,n:'a'},{id:4,n:'a'}];
  const acc={id:r=>r.id,n:r=>r.n};
  assert.deepEqual(sortRows(rows,{key:'id',dir:'asc'},acc).map(r=>r.id),[1,2,3,4]);
  assert.deepEqual(sortRows(rows,{key:'id',dir:'desc'},acc).map(r=>r.id),[4,3,2,1]);
  assert.deepEqual(sortRows(rows,{key:'n',dir:'asc'},acc).map(r=>r.id),[2,4,3,1]);
  assert.deepEqual(sortRows(rows,{key:'n',dir:'desc'},acc).map(r=>r.id),[3,2,4,1]);
  assert.deepEqual(rows.map(r=>r.id),[3,1,2,4]);
  assert.deepEqual(sortRows(rows,null,acc).map(r=>r.id),[3,1,2,4]);
  assert.deepEqual(sortRows(rows,{key:'missing',dir:'asc'},acc).map(r=>r.id),[3,1,2,4]);
});
test('nextSort cycles none, ascending, descending and back to none',()=>{
  assert.deepEqual(nextSort(null,'a'),{key:'a',dir:'asc'});
  assert.deepEqual(nextSort({key:'a',dir:'asc'},'a'),{key:'a',dir:'desc'});
  assert.equal(nextSort({key:'a',dir:'desc'},'a'),null);
  assert.deepEqual(nextSort({key:'a',dir:'desc'},'b'),{key:'b',dir:'asc'});
});
