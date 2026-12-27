import test from 'node:test'
import assert from 'node:assert/strict'
import {createStaticHalftone} from './halftoneRenderer.js'
import {DITHER_MAX_CELLS,DITHER_MAX_PIXELS,BAYER8,halftoneBudget,ditherWave,ditherAlpha,attenuation,halftonePolicy,createHalftoneLoop} from './halftoneField.js'
test('2 CSS px cells on normal card; bounded two-pass budget through extreme resize',()=>{
 for(const [w,h,d] of [[800,88,2],[320,120,4],[1536,256,2.4],[10000,160,1],[9,9,3],[650,300,1],[10,10000,3]]){
  const b=halftoneBudget(w,h,d)
  assert.ok(b.dpr<=1.5&&b.columns*b.rows<=DITHER_MAX_CELLS&&b.pixelWidth*b.pixelHeight<=DITHER_MAX_PIXELS)
  assert.ok(b.pixelWidth<=2048&&b.pixelHeight<=2048)
 }
 assert.equal(halftoneBudget(800,88,1.5).cell,3);assert.equal(halftoneBudget(800,88,1).cell,2)
 assert.equal(halftoneBudget(0,88,1),null)
})
test('actual Bayer ordering/four levels and changing, coherent wave field',()=>{
 assert.deepEqual([...BAYER8].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i))
 const levels=new Set();let shifted=0,local=0
 for(let j=0;j<20;j++)for(let i=0;i<100;i++){
  const x=i/21-2,y=j/25-.4,f=ditherWave(x,y,0)
  levels.add(ditherAlpha(f,i,j));shifted+=Math.abs(ditherWave(x,y,3)-f);local+=Math.abs(ditherWave(x+.001,y,0)-f)
 }
 assert.deepEqual([...levels].sort(),[0,1/3,2/3,1].sort());assert.ok(shifted>100&&local<shifted/10)
 const bounds=[[10,20,110,70]];assert.equal(attenuation(20,40,bounds),.08);assert.equal(attenuation(200,40,bounds),1)
})
test('hidden/offscreen/contrast no work; reduced/game one static frame; full motion targets 60 actual FPS',()=>{
 for(const s of [{visible:false},{intersecting:false},{hidden:true},{paused:true},{forced:true},{enabled:false}])assert.equal(halftonePolicy(s).paint,false)
 for(const s of [{effectsPaused:true},{motion:'off'},{motion:'reduced'},{reduced:true},{staticOnly:true}])assert.deepEqual(halftonePolicy(s),{animate:false,paint:true,fps:60})
 const pending=new Map(),frames=[];let id=0
 const loop=createHalftoneLoop({request:cb=>(pending.set(++id,cb),id),cancel:i=>pending.delete(i),draw:(dt,active)=>frames.push([dt,active])})
 const tick=t=>{for(const [i,cb]of [...pending]){pending.delete(i);cb(t)}}
 loop.setPolicy(halftonePolicy({level:'max'}));for(let i=0;i<60;i++)tick(i*1000/60)
 assert.ok(frames.length===60)
 loop.setPolicy(halftonePolicy({effectsPaused:true}));tick(1500);assert.equal(pending.size,0);assert.deepEqual(frames.at(-1),[0,false])
 loop.setPolicy(halftonePolicy({}));loop.setPolicy(halftonePolicy({hidden:true}));assert.equal(pending.size,0)
 loop.dispose();loop.invalidate();assert.equal(pending.size,0)
})

test('60fps phase survives 60/75/120/144/240Hz and real slower displays; no catch-up burst',()=>{
 function run(refresh,timed){
  let now=0,id=0,callbacks=0,paints=0,elapsed=0
  const frames=new Map(),timers=new Map()
  const loop=createHalftoneLoop({
   request:cb=>(frames.set(++id,cb),id),cancel:i=>frames.delete(i),draw:dt=>{paints++;elapsed+=dt},
   ...(timed?{now:()=>now,wait:(cb,ms)=>(timers.set(++id,{cb,at:now+ms}),id),clearWait:i=>timers.delete(i)}:{})
  })
  loop.setPolicy(halftonePolicy())
  for(let i=0;i<refresh*3;i++){
   now=i*1000/refresh
   for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.cb()}
   const before=paints
   for(const [key,cb] of [...frames]){frames.delete(key);callbacks++;cb(now)}
   assert.ok(paints-before<=1,'one draw at most per actual display frame')
  }
  assert.ok(Math.abs(paints-Math.min(refresh,60)*3)<=1,refresh+' Hz produced '+paints+' frames')
  assert.ok(elapsed>2.9&&elapsed<=3)
  loop.setPolicy(halftonePolicy({paused:true}))
  assert.equal(timers.size,0);assert.equal(frames.size,0)
  loop.dispose();loop.invalidate();assert.equal(frames.size,0);assert.equal(timers.size,0)
  return {callbacks,paints}
 }
 for(const refresh of [30,60,75,120,144,240]){run(refresh,false);run(refresh,true)}
 const before=run(240,false),after=run(240,true)
 assert.equal(after.paints,before.paints)
 assert.ok(after.callbacks<before.callbacks*.8,JSON.stringify({before,after}))
})
test('real static renderer omits identical paints, reuses ImageData, and invalidates actual palette/mutable shields',()=>{
 let allocations=0,writes=0,latest
 const context={createImageData(width,height){allocations++;return {width,height,data:new Uint8ClampedArray(width*height*4)}},putImageData(image){writes++;latest=image.data.slice()}}
 const canvas={width:1,height:1,getContext:()=>context},r=createStaticHalftone(canvas)
 const budget=halftoneBudget(120,50,1),state={time:2,neutral:[.8,.85,.9],accent:[.2,.9,.4],light:0,intensity:1,shields:[[10,10,40,30]],intro:1}
 assert.ok(r.draw(budget,state));const original=latest
 for(let i=0;i<10;i++)assert.ok(r.draw(budget,state))
 assert.equal(writes,1);assert.equal(allocations,1)
 state.accent[0]=.95;assert.ok(r.draw(budget,state));assert.equal(writes,2);assert.equal(allocations,1);assert.notDeepEqual(latest,original)
 const painted=latest;state.shields[0][2]=80;assert.ok(r.draw(budget,state));assert.equal(writes,3);assert.equal(allocations,1);assert.notDeepEqual(latest,painted)
 r.draw(halftoneBudget(180,50,1),state);assert.equal(allocations,2)
 r.dispose({preserveCanvas:true});assert.equal(canvas.width,180);assert.equal(canvas.height,50)
 r.dispose();assert.equal(canvas.width,1);assert.equal(canvas.height,1)
})
