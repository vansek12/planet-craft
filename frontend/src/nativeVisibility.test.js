import test from 'node:test'
import assert from 'node:assert/strict'
import {watchNativeMinimized,watchNativeActivity,validNativeActivity,startupArtMayPaint} from './nativeVisibility.js'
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

const activity=(extra={})=>({visible:true,minimized:false,maximized:false,focused:true,presented:true,eventDriven:true,...extra})
test('native activity event retires frequent renderer polling and immediately applies minimize, hide, focus, maximize and restore',async()=>{
 const c=clock(),seen=[];let calls=0;const watcher=watchNativeActivity({...c,query:async()=>{calls++;return activity()},onState:s=>seen.push(s)});
 await c.advance(0);assert.equal(calls,1);assert.equal(watcher.eventDriven(),true);
 await c.advance(3000);assert.equal(calls,1);
 watcher.accept(activity({focused:false}));assert.equal(seen.at(-1).focused,false);
 watcher.accept(activity({minimized:true,focused:false}));assert.equal(seen.at(-1).minimized,true);
 watcher.accept(activity({visible:false,focused:false}));assert.equal(seen.at(-1).visible,false);
 watcher.accept(activity({maximized:true}));assert.equal(seen.at(-1).maximized,true);assert.equal(seen.at(-1).visible,true);
 await c.advance(4999);assert.equal(calls,1);await c.advance(1);assert.equal(calls,2);assert.equal(c.count(),1);
 watcher.dispose();await c.advance(10000);assert.equal(c.count(),0);assert.equal(calls,2)
})
test('in-flight repair cannot overwrite a native event, and explicit refresh has one owner',async()=>{
 const c=clock(),seen=[],pending=[];let calls=0;const watcher=watchNativeActivity({...c,query:()=>{calls++;return new Promise(r=>pending.push(r))},onState:v=>seen.push(v)});
 await c.advance(0);assert.equal(calls,1);
 watcher.accept(activity({visible:false,minimized:true,focused:false}));pending.shift()(activity());await c.advance(1);
 assert.equal(seen.length,1);assert.equal(seen[0].visible,false);assert.equal(calls,1);
 watcher.refresh();watcher.refresh();await c.advance(119);assert.equal(calls,2);
 pending.shift()(activity({focused:false}));await c.advance(0);assert.equal(seen.length,2);assert.equal(seen[1].visible,true);assert.equal(c.count(),1);
 watcher.dispose();assert.equal(c.count(),0)
})
test('legacy host retains bounded fallback, event switches to slow repair; malformed events ignored',async()=>{
 const c=clock();let calls=0;const seen=[];const watcher=watchNativeActivity({...c,query:async()=>{calls++;return activity({eventDriven:false})},onState:s=>seen.push(s)});
 await c.advance(0);await c.advance(960);assert.equal(calls,3);assert.equal(watcher.eventDriven(),false);
 assert.equal(validNativeActivity({visible:true}),false);assert.equal(watcher.accept({visible:true}),false);
 assert.equal(watcher.accept(activity()),true);await c.advance(3000);assert.equal(calls,3);assert.equal(watcher.eventDriven(),true);
 watcher.dispose();assert.equal(c.count(),0)
})

test('startup artwork remains gated until both usable DOM and the actual visible native presentation',()=>{
 assert.equal(startupArtMayPaint(null,true,false),false);
 assert.equal(startupArtMayPaint(activity({presented:false,visible:false,focused:false}),true,false),false);
 assert.equal(startupArtMayPaint(activity({presented:true,visible:true}),false,true),false);
 assert.equal(startupArtMayPaint(activity({presented:true,visible:true}),true,true),false);
 assert.equal(startupArtMayPaint(activity({minimized:true}),true,false),false);
 assert.equal(startupArtMayPaint(activity({visible:false}),true,false),false);
 assert.equal(startupArtMayPaint(activity({focused:false}),true,false),true);
 assert.equal(startupArtMayPaint(activity(),true,false),true)
})
