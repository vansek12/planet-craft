import test from 'node:test';
import assert from 'node:assert/strict';
import { createPostWriteReads } from './postWriteReads.js';
test('committed write releases the UI before delayed or rejected metadata; stale responses cannot win', async()=>{
  const item={}, jobs=createPostWriteReads(), errors=[], updates=[];
  let locked=true,finishOld,failNew;
  await jobs.run(item, async()=>1, ()=>locked=false, current=>new Promise(r=>finishOld=r).then(v=>{if(current()) updates.push(v)}), e=>errors.push(e.message));
  assert.equal(locked,false);
  // Start another real mutation before the previous reconciliation returns.
  locked=true; await jobs.run(item,async()=>2,()=>locked=false,()=>new Promise((_,r)=>failNew=r),e=>errors.push(e.message));
  finishOld('stale'); failNew(new Error('offline')); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(locked,false); assert.deepEqual(errors,['offline']); assert.deepEqual(updates,[]);
});
