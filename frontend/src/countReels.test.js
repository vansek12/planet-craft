import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCountReels,sampleReels,reserveCountLabel} from './countReels.js';
test('localized reels preserve decimal places, grouping, direction and exact endpoints',()=>{
 for(const [a,b,l] of [['9','100','en'],['99.3 MB','101.2 MB','en'],['1 234,1 ГБ','994,02 ГБ','ru'],['Used: 0.00 GB','Used: 3.14 GB','en']]){
  const m=buildCountReels(a,b,l);assert.ok(m);
  const end=sampleReels(m,500,450).filter(x=>x.opacity===1).map(x=>x.str??x.cells[1]).join('');
  assert.equal(end,b);
  const begin=sampleReels(m,0,450).filter(x=>x.opacity===1).map(x=>x.str??x.cells[1]).join('');
  assert.equal(begin,a);
 }
 assert.equal(buildCountReels('—','12','en'),null);
 assert.equal(buildCountReels('8 GB','1024 KB','en'),null);
 assert.equal(reserveCountLabel('9%','en',3),'888%');
});
test('retargeting a moving reel preserves its current sub-cell position',()=>{
 const first=buildCountReels('123','895','en'),mid=sampleReels(first,156,440);
 const positions=new Map(mid.filter(c=>c.k!==undefined).map(c=>[c.k,c]));
 const next=buildCountReels('615','302','en',positions);
 const begin=sampleReels(next,0,420);for(const col of begin.filter(c=>c.k!==undefined))assert.ok(Math.abs(col.pos-positions.get(col.k).pos)<1e-8);
});
