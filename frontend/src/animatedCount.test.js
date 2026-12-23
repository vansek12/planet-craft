import test from 'node:test';
import assert from 'node:assert/strict';
import {planCount,sampleCount,countMotionAllowed,countValue,claimCountIntro,formatStorageCount,formatMemoryCount,formatCompactCount,formatTransferCount,formatRamStat,byteUnitKey,trackCount} from './animatedCount.js';
test('real count curve is bounded in both directions and settles exactly',()=>{
  for(const [from,target] of [[0,100],[100,0],[3.1,3.8],[999999,1200000],[-100,0]]){
    const p=planCount(from,target,100,260);
    let prior=from;
    for(let i=100;i<=400;i+=4){
      const {value}=sampleCount(p,i);
      assert.ok(value>=Math.min(from,target)&&value<=Math.max(from,target));
      assert.ok(target>=from?value>=prior:value<=prior);
      prior=value;
    }
    assert.equal(sampleCount(p,400).value,target);
    assert.equal(sampleCount(p,400).done,true);
  }
  assert.equal(planCount(30,10,0,180,null,true),null);
  assert.equal(planCount(0,100,0,0),null);
  assert.equal(countValue(null),null);
  assert.equal(countValue(NaN),null);
});
test('retargeting continues from displayed value, shares bounded deadline and never fakes progress after reset',()=>{
  const first=planCount(0,10,0,240,null,true);
  const displayed=sampleCount(first,60).value;
  const latest=planCount(displayed,20,60,240,first.deadline,true);
  assert.equal(sampleCount(latest,60).value,displayed);
  assert.equal(latest.deadline,first.deadline);
  assert.equal(planCount(20,30,480,240,first.deadline,true),null);
  assert.equal(planCount(20,1,80,240,first.deadline,true),null);
});
test('units stay localized and fixed at destination',()=>{
  assert.equal(formatMemoryCount(2048,8192,'en'),'2 GB');
  assert.equal(formatMemoryCount(2048,8192,'ru'),'2 ГБ');
  assert.match(formatStorageCount(1048576,2147483648,'en'),/ GB$/);
  assert.equal(formatStorageCount(2147483648,2147483648,'ru'),'2,00 ГБ');
  assert.equal(formatCompactCount(200000,1200000,'en'),'0.2M');
  assert.equal(formatCompactCount(1200000,1200000,'ru'),new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1}).format(1200000));
  assert.equal(formatTransferCount(0,0,'en'),'0 B');
  assert.equal(formatTransferCount(1024,1048576,'en'),'0.0 MB');
  assert.equal(formatRamStat(16384,16384,'en'),'16 GB');
  assert.equal(byteUnitKey(1023,'en'),'en:B');
  assert.equal(byteUnitKey(1024,'en'),'en:KB');
});
test('motion honors paused/game/hidden/off/reduced/forced colors and does not replay intro',()=>{
  let reduced=false,forced=false;
  const doc={hidden:false,documentElement:{dataset:{motion:'full',paused:'false',effectsPaused:'false'}},defaultView:{matchMedia:q=>({matches:q.includes('reduced')?reduced:forced})}};
  assert.equal(countMotionAllowed(doc),true);
  for(const key of ['paused','effectsPaused']){doc.documentElement.dataset[key]='true';assert.equal(countMotionAllowed(doc),false);doc.documentElement.dataset[key]='false';}
  doc.hidden=true;assert.equal(countMotionAllowed(doc),false);doc.hidden=false;
  doc.documentElement.dataset.motion='reduced';assert.equal(countMotionAllowed(doc),false);doc.documentElement.dataset.motion='full';
  reduced=true;assert.equal(countMotionAllowed(doc),false);reduced=false;
  forced=true;assert.equal(countMotionAllowed(doc),false);
  assert.equal(claimCountIntro(doc,'memory:fixture'),true);
  assert.equal(claimCountIntro(doc,'memory:fixture'),false);
});
test('disabled scheduler settles; active metrics share one RAF and detach listeners after cancellation',()=>{
  let id=0,callbacks=new Map(),listenerCount=0,obsCount=0;
  const doc={hidden:false,documentElement:{dataset:{motion:'full',paused:'false',effectsPaused:'false'}},
    addEventListener(){listenerCount++},removeEventListener(){listenerCount--},
    defaultView:{
      requestAnimationFrame(fn){callbacks.set(++id,fn);return id;},
      cancelAnimationFrame(id){callbacks.delete(id);},
      matchMedia(){return {matches:false,addEventListener(){listenerCount++},removeEventListener(){listenerCount--}}},
      MutationObserver:class {constructor(fn){this.fn=fn}observe(){obsCount++}disconnect(){obsCount--}}
    }};
  const one={ownerDocument:doc,isConnected:true},two={ownerDocument:doc,isConnected:true};
  let steps=0,settled=0;
  const a=trackCount(one,()=>{steps++;return true},()=>settled++);
  const b=trackCount(two,()=>{steps++;return false},()=>settled++);
  assert.equal(callbacks.size,1);
  const [frame,callback]=callbacks.entries().next().value;callbacks.delete(frame);callback(16);
  assert.equal(steps,2);assert.equal(callbacks.size,1);
  b();a();
  assert.equal(listenerCount,0);assert.equal(obsCount,0);assert.equal(callbacks.size,0);
  doc.hidden=true;trackCount(one,()=>false,()=>settled++);
  assert.equal(settled,1);
});
