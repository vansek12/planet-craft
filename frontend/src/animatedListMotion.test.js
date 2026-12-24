import test from 'node:test'
import assert from 'node:assert/strict'
import {createAnimatedListMotion} from './animatedListMotion.js'
import {cancelInteraction,revealListRowVisibility} from './interactionMotion.js'

function fixture(){
 const observers=[],revealed=[],reconciled=[],disposed=[]
 const doc={defaultView:{}}
 const row=(key,{staticRow=false,inert=false,top=0}={})=>({
  key,top,ownerDocument:doc,isConnected:true,
  getAttribute:k=>k==='data-motion-key'?key:null,
  hasAttribute:k=>k==='data-pc-list-static'&&staticRow,
  closest:s=>s==='[data-motion-key]'?null:inert?{}:null,
 })
 const root=(...children)=>{const listeners=new Map();return {
  ownerDocument:doc,isConnected:true,children,
  querySelectorAll:()=>children.filter(x=>x.isConnected),
  contains:x=>children.includes(x)&&x.isConnected,
  addEventListener:(name,fn)=>listeners.set(name,fn),
  removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name)},
  fire:(name,target)=>listeners.get(name)?.({target:{closest:()=>target}}),listeners
 }}
 const control=createAnimatedListMotion({
  observe(_doc,cb,options){
   const watched=new Set()
   const o={watched,options,dead:false,observe:r=>watched.add(r),unobserve:r=>watched.delete(r),
    disconnect(){o.dead=true;watched.clear()},
    emit(items){cb(items.map(([target,ratio])=>({target,isIntersecting:ratio>0,intersectionRatio:ratio,boundingClientRect:{top:target.top,left:0}})))}
   }
   observers.push(o);return o
  },
  reveal(row,{index}){const a={row,index,cancelled:0,cancel(){a.cancelled++}};revealed.push(a);return a},
  reconcile:(root,opts)=>reconciled.push({root,opts}),dispose:r=>disposed.push(r)
 })
 return {row,root,control,observers,revealed,reconciled,disposed}
}
test('real exposure gate: intersecting stable rows reveal once in screen order and not offscreen',()=>{
 const f=fixture(),a=f.row('a',{top:20}),b=f.row('b',{top:0}),c=f.row('c',{top:60}),hero=f.row('hero',{staticRow:true})
 const r=f.root(a,b,c,hero);f.control.sync(r)
 const o=f.observers[0];assert.equal(o.options.root,null);assert.deepEqual([...o.watched],[a,b,c])
 o.emit([[a,.9],[c,.1],[b,.8]])
 assert.deepEqual(f.revealed.map(x=>[x.row.key,x.index]),[['b',0],['a',1]])
 o.emit([[a,0],[a,1],[c,0],[c,.9]])
 assert.deepEqual(f.revealed.map(x=>x.row.key),['b','a','c'])
 assert.equal(o.watched.size,0)
 f.control.dispose();assert.equal(r.listeners.size,0);assert.ok(o.dead)
})
test('exits, stable remounts, prior callbacks and reorder do not restart entrances',()=>{
 const f=fixture(),a=f.row('owner-a'),b=f.row('owner-b'),r=f.root(a,b)
 f.control.sync(r);const old=f.observers[0];old.emit([[a,1],[b,.6],[b,0]])
 assert.deepEqual(f.revealed.map(x=>x.row.key),['owner-a'])
 f.control.suspend();assert.ok(old.dead);assert.equal(f.revealed[0].cancelled,1)
 const anew=f.row('owner-a'),fresh=f.row('owner-c'),r2=f.root(anew,fresh)
 f.control.sync(r2,{structural:true,clipRoot:r2})
 const current=f.observers.at(-1);assert.deepEqual([...current.watched],[fresh])
 old.emit([[b,1]]);current.emit([[fresh,1]]);assert.deepEqual(f.revealed.map(x=>x.row.key),['owner-a','owner-c'])
 r2.children.reverse();f.control.sync(r2,{structural:true});assert.equal(f.reconciled.at(-1).opts.entry,false)
 assert.equal(f.revealed.length,2)
 f.control.dispose()
})
test('focus, rapid pointer action, row removal and disposal settle only this entrance',()=>{
 const f=fixture(),a=f.row('x'),b=f.row('y'),r=f.root(a,b)
 f.control.sync(r);f.observers[0].emit([[a,1],[b,1]])
 r.fire('focusin',a);assert.equal(f.revealed.find(x=>x.row===a).cancelled,1)
 b.isConnected=false;f.control.sync(r);assert.equal(f.revealed.find(x=>x.row===b).cancelled,1)
 f.control.dispose();assert.equal(f.revealed.find(x=>x.row===b).cancelled,1)
})
test('bounded initial stagger, inert rows and very large lists have a safe static fallback',()=>{
 const f=fixture(),rows=Array.from({length:25},(_,i)=>f.row(String(i),{inert:i===0,top:i}))
 const r=f.root(...rows);f.control.sync(r);const o=f.observers[0]
 o.emit(rows.map(x=>[x,1]));assert.equal(f.revealed.length,8);assert.ok(f.revealed.every(x=>x.row.key!=='0'));assert.equal(o.watched.size,0)
 const huge=f.root(...Array.from({length:1201},(_,i)=>f.row('big'+i))),before=f.reconciled.length;f.control.sync(huge)
 assert.equal(f.observers.length,1);assert.equal(f.revealed.length,8);assert.equal(f.reconciled.length,before)
 const disposed=f.disposed.length;f.control.sync(huge);assert.equal(f.disposed.length,disposed);assert.equal(f.reconciled.length,before)
 huge.children.splice(2);f.control.sync(huge);assert.equal(f.reconciled.length,before+1);assert.equal(f.observers.length,2)
 f.control.dispose()
})
function nativeRow({mode='full',paused=false,effects=false,hidden=false,reduced=false,forced=false,selected=false,focused=false}={}){
 const calls=[]
 const doc={hidden,documentElement:{dataset:{motion:mode,paused:String(paused),effectsPaused:String(effects),motionLevel:'max'}},
  defaultView:{matchMedia:q=>({matches:q.includes('forced-colors')?forced:reduced}),getComputedStyle:()=>({getPropertyValue:()=>''})}}
 const row={isConnected:true,ownerDocument:doc,matches:()=>selected,closest:()=>null,querySelector:()=>null,contains:x=>x===row,
  animate(frames,options){const effect={frames,options,cancelled:0,cancel(){effect.cancelled++;effect.oncancel?.()}};calls.push(effect);return effect}}
 doc.activeElement=focused?row:null
 return {row,calls}
}
test('the actual shared native animation is a finite, pixel-aligned spring with no glyph scaling',()=>{
 const f=nativeRow();const animation=revealListRowVisibility(f.row,{index:100})
 assert.ok(animation);assert.equal(animation.options.id,'pc-row-visibility')
 assert.ok(animation.options.delay<=90);assert.ok(animation.options.duration<=450)
 assert.ok(animation.frames.every(frame=>!frame.scale && !frame.transform && frame.opacity>0 && /^-?\d+px -?\d+px$/.test(frame.translate)))
 assert.equal(animation.frames.at(-1).opacity,1)
 cancelInteraction(f.row);assert.equal(animation.cancelled,1)
})
test('visible row effects respect paused/game/reduced/hidden/forced colors/focus and selection',()=>{
 for(const mode of [{mode:'off'},{mode:'reduced'},{paused:true},{effects:true},{hidden:true},{reduced:true},{forced:true},{selected:true},{focused:true}]){
  const f=nativeRow(mode);assert.equal(revealListRowVisibility(f.row),undefined);assert.equal(f.calls.length,0)
 }
})
