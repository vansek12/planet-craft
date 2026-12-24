import test from 'node:test'
import assert from 'node:assert/strict'
import {ARC_MORE,ARC_CLOSE,solveActionArc} from './arcMenuGeometry.js'
const options=['friends','operations','primary','manage','fav','folder','library','settings','size'].map(key=>({key,label:key}))
const B=(left,top,right,bottom)=>({left,top,right,bottom})
const base={bounds:B(0,0,840,526),anchor:B(706,476,828,514),blocked:B(12,80,828,170),items:options}
const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
function safe(layout,{bounds,blocked,anchor,gap=8}){
 const {pivot,diameter,slots,close,fan}=layout
 assert.equal(close.item.key,ARC_CLOSE);assert.ok(fan.path.startsWith('M ')&&fan.path.includes(' A ')&&fan.path.endsWith(' Z'));assert.ok(fan.corner.y-fan.radius>=(blocked?.bottom??bounds.top)-.001);assert.ok(fan.corner.x-fan.radius>=bounds.left)
 for(const [i,p] of slots.entries()){
  const box=B(p.x-diameter/2,p.y-diameter/2,p.x+diameter/2,p.y+diameter/2)
  assert.ok(p.x<=pivot.x+.001&&p.y<=pivot.y+.001)
  assert.ok(box.left>=bounds.left&&box.top>=bounds.top&&box.right<=bounds.right&&box.bottom<=bounds.bottom)
  assert.ok(!overlap(box,anchor)&&(!blocked||!overlap(box,blocked)));assert.ok(!overlap(box,B(close.x-close.diameter/2,close.y-close.diameter/2,close.x+close.diameter/2,close.y+close.diameter/2)))
  for(const other of slots.slice(i+1))assert.ok(Math.hypot(p.x-other.x,p.y-other.y)>=diameter+gap-.001)
  if(p.labelBox){assert.ok(p.labelBox.left>=bounds.left&&p.labelBox.top>=bounds.top&&p.labelBox.right<=bounds.right&&p.labelBox.bottom<=bounds.bottom);assert.ok(!blocked||!overlap(p.labelBox,blocked))}
 }
}
test('default compact Home yields real ordered utility actions and overflow',()=>{
 const r=solveActionArc(base);assert.ok(r);assert.equal(r.radius,156);assert.equal(r.diameter,46);assert.ok(Math.abs(r.slots[0].y-r.pivot.y)<2);assert.ok(Math.abs(r.slots.at(-1).x-r.pivot.x)<2);assert.ok(base.bounds.right-(r.slots.at(-1).x+r.diameter/2)<20);assert.equal(r.slots[0].item.key,'friends');assert.equal(r.slots[1].item.key,'operations');assert.equal(r.slots.at(-1).item.key,ARC_MORE);safe(r,base)
})
test('radius, size, spacing and labels change actual geometry safely',()=>{
 for(const radius of [100,145,190])for(const buttonSize of [32,38,46,48])for(const gap of [4,8,14])for(const labels of ['off','hover','always']){
  const p={...base,radius,buttonSize,gap,labels};const r=solveActionArc(p);assert.ok(r,JSON.stringify(p));assert.equal(r.diameter,buttonSize);assert.ok(r.radius<=radius);safe(r,p);if(labels==='off')assert.ok(r.slots.every(s=>!s.labelBox))
  if(labels==='always')for(const [i,s] of r.slots.entries())for(const other of r.slots.slice(i+1))assert.ok(!overlap(s.labelBox,other.labelBox))
 }
})
test('custom order, hidden and empty set preserve access through one real overflow',()=>{
 const chosen=[options[7],options[0]];const r=solveActionArc({...base,items:chosen,completeCount:options.length});assert.deepEqual(r.slots.map(s=>s.item.key),['settings','friends',ARC_MORE]);const empty=solveActionArc({...base,items:[],completeCount:9});assert.deepEqual(empty.slots.map(s=>s.item.key),[ARC_MORE]);const all=solveActionArc({...base,items:chosen,completeCount:2});assert.deepEqual(all.slots.map(s=>s.item.key),['settings','friends'])
})
test('compact stage avoids blocked resume card; impossible geometry requests classic',()=>{
 for(const [w,h] of [[420,300],[300,260]]){const p={...base,bounds:B(0,0,w,h),anchor:B(w-116,h-49,w-12,h-12),blocked:B(12,20,w-12,60)};const r=solveActionArc(p);assert.ok(r);safe(r,p);assert.equal(r.slots.at(-1).item.key,ARC_MORE)}
 assert.equal(solveActionArc({...base,bounds:B(0,0,90,90),anchor:B(20,54,78,84),blocked:B(0,0,90,50)}),null)
})
