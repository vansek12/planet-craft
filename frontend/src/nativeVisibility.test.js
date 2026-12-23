import test from 'node:test'
import assert from 'node:assert/strict'
import {watchNativeMinimized} from './nativeVisibility.js'
function clock(){
 let time=0,next=0;const jobs=new Map()
 const flush=()=>Promise.resolve().then(()=>Promise.resolve())
 return {now:()=>time,schedule:(fn,delay)=>{jobs.set(++next,{fn,at:time+delay});return next},
  cancel:id=>jobs.delete(id),count:()=>jobs.size,async advance(ms){const end=time+ms
   for(;;){const first=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];if(!first||first[1].at>end)break
    time=first[1].at;jobs.delete(first[0]);first[1].fn();await flush()}
   time=end;await flush()
  }}
}
test('real native minimized safety poll detects a missing WebView visibility event and restore',async()=>{
 const c=clock(),seen=[];let native=false
 const watch=watchNativeMinimized({...c,query:async()=>native,onState:v=>seen.push(v)})
 await c.advance(0);assert.deepEqual(seen,[false]);assert.equal(c.count(),1)
 native=true;await c.advance(480);assert.deepEqual(seen,[false,true]);assert.equal(c.count(),1)
 native=false;await c.advance(750);assert.deepEqual(seen,[false,true,false])
 watch.dispose();await c.advance(3000);assert.equal(c.count(),0);assert.equal(seen.length,3)
})
test('concurrent focus/size signals coalesce, stale replies cannot resume a minimized window',async()=>{
 const c=clock(),seen=[],pending=[];let calls=0
 const watch=watchNativeMinimized({...c,query:()=>{calls++;return new Promise(r=>pending.push(r))},onState:v=>seen.push(v)})
 await c.advance(0);assert.equal(calls,1)
 watch.refresh();watch.refresh();await c.advance(300);assert.equal(calls,1)
 pending.shift()(false);await c.advance(0);assert.deepEqual(seen,[]);await c.advance(1);assert.equal(calls,2)
 pending.shift()(true);await c.advance(0);assert.deepEqual(seen,[true])
 watch.refresh();await c.advance(120);assert.equal(calls,3)
 watch.dispose();pending.shift()(false);await c.advance(3000);assert.deepEqual(seen,[true]);assert.equal(c.count(),0)
})
test('native read failure is reported once until actual recovery; no overlapping retries',async()=>{
 const c=clock(),errors=[],seen=[];let fails=true,calls=0
 const watch=watchNativeMinimized({...c,query:async()=>{calls++;if(fails)throw Error('unavailable');return false},onState:v=>seen.push(v),onError:e=>errors.push(e.message)})
 await c.advance(0);await c.advance(1000);assert.equal(calls,3);assert.deepEqual(errors,['unavailable'])
 fails=false;await c.advance(480);assert.deepEqual(seen,[false])
 fails=true;await c.advance(480);assert.deepEqual(errors,['unavailable','unavailable'])
 watch.dispose()
})
