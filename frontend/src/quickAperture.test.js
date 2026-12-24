import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeAperture,validAperture,apertureFrames,surfaceShape,apertureEase,surfaceProgress,apertureOpacity,apertureContentPlacement,QUICK_SURFACE_MS} from './quickAperture.js'
test('measured quick row normalized into actual client stage',()=>{
 const a=normalizeAperture({left:20,top:330,right:820,bottom:374},{left:0,top:0,width:840,height:530},10,'library')
 assert(validAperture(a,'library'));assert(Math.abs(a.t-330/530*1000)<1e-6);assert(Math.abs(a.rx-10/840*1000)<1e-6)
 assert.equal(apertureFrames(a).length,25);assert.equal(QUICK_SURFACE_MS,390)
 const forward=apertureFrames(a),back=apertureFrames(a,true)
 assert.notEqual(forward[0].d,forward.at(-1).d);assert.notEqual(back[0].d,back.at(-1).d)
 assert.equal(back.at(-1).opacity,0);assert.equal(forward.at(-1).opacity,0)
 // Both directions paint exactly one positive shared surface (not a wipe).
 assert.equal(forward[0].d.split(' M ').length,1)
 assert.equal(back[0].d.split(' M ').length,1)
})
test('unmeasurable/offstage/invalid command never creates an aperture',()=>{
 const s={left:0,top:0,width:840,height:530},r={left:0,top:600,right:20,bottom:640}
 assert.equal(normalizeAperture(r,s,5,'create'),null)
 assert.equal(normalizeAperture({...r,top:0,bottom:20},s,5,'friends'),null)
 assert.deepEqual(apertureFrames({key:'settings',l:NaN}),[])
})
test('radius releases monotonically while path bounds remain inside client',()=>{
 const a=normalizeAperture({left:10,top:30,right:190,bottom:70},{left:0,top:0,width:200,height:100},100,'catalog')
 assert(a.rx<=(a.r-a.l)/2&&a.ry<=(a.b-a.t)/2)
 const f=apertureFrames(a)
 assert(f.every((k,i)=>k.offset===i/24&&!/NaN|Infinity/.test(k.d)))
 assert.equal(f.at(-1).d,apertureFrames({...a,l:0,t:0,r:1000,b:1000,rx:0,ry:0})[0].d)
})

test('reverse can retarget from its actual painted intermediate rectangle into the original row',()=>{
 const a=normalizeAperture({left:10,top:60,right:190,bottom:75},{left:0,top:0,width:200,height:100},6,'create')
 const panel=normalizeAperture({left:35,top:15,right:165,bottom:86},{left:0,top:0,width:200,height:100},12,'create')
 const mid=surfaceShape(a,panel,.45);const forward=apertureFrames(a,false,panel),reverse=apertureFrames(a,true,panel,mid)
 assert.equal(reverse[0].d,apertureFrames({...mid,key:'create'},false,panel)[0].d)
 assert.equal(reverse.at(-1).d,forward[0].d)
 assert.ok(Math.abs(surfaceProgress(a,panel,mid)-apertureEase(.45))<1e-10)
 assert.deepEqual(apertureOpacity(0),{home:1,surface:0,page:0});assert.deepEqual(apertureOpacity(1),{home:0,surface:1,page:1})
 assert.ok(apertureOpacity(.5).home<.9&&apertureOpacity(.5).page===1)
})

test('video reference uses an exactly reversible, symmetric ease',()=>{
 for(let i=0;i<=100;i++){const p=i/100;assert(Math.abs(apertureEase(p)+apertureEase(1-p)-1)<1e-10)}
 assert.equal(apertureEase(0),0);assert.equal(apertureEase(1),1)
 assert(apertureEase(.25)<.2&&apertureEase(.75)>.8)
})
test('actual focal content moves to the small aperture and never stretches along one axis',()=>{
 const base={left:0,top:0,width:840,height:530},pill={left:20,top:330,width:800,height:44},focus={y:.12}
 const opened=apertureContentPlacement(base,pill,focus,0,2)
 assert.equal(opened.scale,1)
 assert(Math.abs(base.top+focus.y*base.height+opened.ty-(pill.top+pill.height/2))<1)
 const rest=apertureContentPlacement(base,base,focus,1,2)
 assert.deepEqual(rest,{scale:1,tx:0,ty:0})
 for(let i=0;i<=20;i++){
  const p=i/20,box={left:p*20,top:p*330,width:840-p*40,height:530-p*486}
  const a=apertureContentPlacement(base,box,focus,1-p,2)
  assert(Number.isFinite(a.tx)&&Number.isFinite(a.ty)&&a.scale===1)
  assert(!('scaleX' in a)&&!('scaleY' in a))
 }
})
