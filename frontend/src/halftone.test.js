import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc'
import {HALFTONE_PERIOD,HALFTONE_MAX_POINTS,HALFTONE_MAX_PIXELS,halftoneBudget,sampleHalftone,attenuation,phaseEnergy,halftonePolicy,createHalftoneLoop} from './halftoneField.js'
import {createGLHalftone,vertexSource,fragmentSource} from './halftoneRenderer.js'

test('card-wide lattice and capped DPR/area across normal, tiny and extreme resize',()=>{
 for(const [w,h,dpr] of [[800,88,2],[320,120,4],[1536,256,2.4],[10000,160,1],[9,9,3],[650,300,1],[10,10000,3]]){
  const b=halftoneBudget(w,h,dpr)
  assert.ok(b.dpr<=1.5)
  assert.ok(b.columns*b.rows<=HALFTONE_MAX_POINTS)
  assert.ok(b.pixelWidth*b.pixelHeight<=HALFTONE_MAX_PIXELS)
  assert.ok(b.pixelWidth<=2048&&b.pixelHeight<=2048)
  assert.ok(b.pitch>0&&b.columns>0&&b.rows>0)
 }
 assert.equal(halftoneBudget(0,88,1),null)
 assert.equal(halftoneBudget(800,NaN,1),null)
})
test('continuous field creates varied and breathable relief across the entire real card',()=>{
 const b=halftoneBudget(800,88,1.5)
 const groups=Array.from({length:8},()=>[]),marks=[]
 for(let j=0;j<b.rows;j++)for(let i=0;i<b.columns;i++){
  const x=(i+.5)*b.pitch,y=(j+.5)*b.pitch
  const p=sampleHalftone(x,y,b,11.4)
  groups[Math.min(7,Math.floor(x/100))].push(p.alpha);marks.push(p)
  assert.ok(Number.isFinite(p.radius)&&p.radius>0&&p.radius<=b.pitch*.401)
  assert.ok(p.alpha>=0&&p.alpha<=.70)
 }
 for(const group of groups){const avg=group.reduce((a,x)=>a+x,0)/group.length;assert.ok(avg>.12&&avg<.63)}
 assert.ok(marks.some(p=>p.alpha<.10)&&marks.some(p=>p.alpha>.40))
 assert.ok(marks.some(p=>p.hatch>.1)&&marks.some(p=>p.hatch<.001))
 const a=sampleHalftone(347,37,b,0),b1=sampleHalftone(347,37,b,HALFTONE_PERIOD)
 assert.deepEqual(a,b1)
 const near=sampleHalftone(347,37,b,.02),late=sampleHalftone(347,37,b,13)
 assert.ok(Math.abs(near.height-a.height)<.02)
 assert.ok(Math.abs(late.height-a.height)>.005)
})
test('cursor deforms local relief, not screen-wide motion; shields only attenuate actual content',()=>{
 const b=halftoneBudget(800,88,1.25)
 const p=sampleHalftone(412,44,b,5)
 const near=sampleHalftone(412,44,b,5,[390,30,1])
 const far=sampleHalftone(72,40,b,5),farPointer=sampleHalftone(72,40,b,5,[390,30,1])
 assert.ok(Math.abs(near.height-p.height)>.0005)
 assert.ok(Math.abs(far.height-farPointer.height)<1e-6)
 const shield=[[20,24,200,64]]
 assert.equal(attenuation(40,44,shield),.07)
 assert.equal(attenuation(400,44,shield),1)
 assert.ok(attenuation(205,44,shield)>.07&&attenuation(205,44,shield)<1)
 assert.equal(phaseEnergy('unknown'),0)
 assert.ok(phaseEnergy('starting')>phaseEnergy('checking'))
})
test('strict policy: visibility, hidden, pause, running game, reduced/off, forced contrast and static fallback',()=>{
 assert.deepEqual(halftonePolicy({}),{paint:true,animate:true,fps:24})
 assert.equal(halftonePolicy({level:'max'}).fps,30)
 for(const state of [{visible:false},{intersecting:false},{hidden:true},{paused:true},{forced:true}]){
  assert.equal(halftonePolicy(state).paint,false);assert.equal(halftonePolicy(state).animate,false)
 }
 for(const state of [{effectsPaused:true},{motion:'off'},{motion:'reduced'},{reduced:true},{staticOnly:true}]){
  assert.equal(halftonePolicy(state).paint,true);assert.equal(halftonePolicy(state).animate,false)
 }
})
test('one frame pending, draw cap, cancellation, no paused time advance, CPU static single-frame invalidation',()=>{
 const pending=new Map(),draws=[];let next=0
 const loop=createHalftoneLoop({request:cb=>{pending.set(++next,cb);return next},cancel:id=>pending.delete(id),draw:(dt,active)=>draws.push([dt,active])})
 const tick=t=>{for(const [id,cb] of [...pending]){pending.delete(id);cb(t)}}
 loop.setPolicy(halftonePolicy({visible:false}));assert.equal(pending.size,0)
 loop.setPolicy(halftonePolicy({level:'max'}));loop.invalidate();loop.invalidate();assert.equal(pending.size,1)
 for(let t=0;t<=1000;t+=1000/60){tick(t);loop.invalidate();assert.equal(pending.size,1)}
 assert.ok(draws.length<=31)
 loop.setPolicy(halftonePolicy({hidden:true}));assert.equal(pending.size,0)
 const before=draws.length;tick(5000);assert.equal(draws.length,before)
 loop.setPolicy(halftonePolicy({effectsPaused:true}));tick(15000)
 assert.equal(pending.size,0);assert.deepEqual(draws.at(-1),[0,false])
 loop.invalidate();loop.invalidate();assert.equal(pending.size,1);tick(15100)
 assert.equal(pending.size,0);assert.equal(draws.length,before+2)
 loop.setPolicy(halftonePolicy({}));tick(16000);assert.deepEqual(draws.at(-1),[0,true])
 loop.dispose();assert.equal(pending.size,0);loop.invalidate();assert.equal(pending.size,0)
})
function fakeGL({compileOK=true}={}){
 const counts={},calls=[],fn=name=>(...args)=>{counts[name]=(counts[name]||0)+1;calls.push([name,...args]);return {}}
 const gl={counts,calls,VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,ALIASED_POINT_SIZE_RANGE:5,
  ARRAY_BUFFER:6,STATIC_DRAW:7,FLOAT:8,COLOR_BUFFER_BIT:9,POINTS:10,
  lost:false,isContextLost(){return this.lost},getParameter:()=>[1,64],
  getShaderParameter:()=>compileOK,getShaderInfoLog:()=>'',getProgramParameter:()=>true,getProgramInfoLog:()=>'',getUniformLocation:()=>({}),getAttribLocation:()=>0}
 for(const name of ['createShader','shaderSource','compileShader','deleteShader','createProgram','attachShader','linkProgram','deleteProgram','createBuffer','deleteBuffer','viewport','useProgram','bindBuffer','bufferData','enableVertexAttribArray','vertexAttribPointer','clearColor','clear','uniform2f','uniform1f','uniform3fv','uniform4fv','uniform1i','drawArrays'])gl[name]=fn(name)
 return gl
}
test('WebGL renderer uses one bounded point-grid draw, reuses resources, disposes and fails safely',()=>{
 const gl=fakeGL(),canvas={getContext:(kind,options)=>{assert.equal(kind,'webgl');assert.equal(options.failIfMajorPerformanceCaveat,true);return gl}}
 const r=createGLHalftone(canvas),b=halftoneBudget(800,88,2)
 const s={time:1,energy:0,pointer:[0,0,0],neutral:[.8,.8,.8],accent:[.2,.4,.7],light:0,shields:[]}
 assert.ok(r.draw(b,s)&&r.draw(b,s))
 assert.equal(gl.counts.bufferData,1);assert.equal(gl.counts.drawArrays,2)
 assert.equal(gl.calls.find(c=>c[0]==='drawArrays')[3],b.columns*b.rows)
 assert.equal(canvas.width,b.pixelWidth);assert.equal(canvas.height,b.pixelHeight)
 r.dispose();assert.equal(gl.counts.deleteBuffer,1);assert.equal(gl.counts.deleteProgram,1)
 assert.equal(createGLHalftone({getContext:()=>null}),null)
 const broken=fakeGL({compileOK:false});assert.equal(createGLHalftone({getContext:()=>broken}),null);assert.equal(broken.counts.deleteShader,1)
 const lost=fakeGL(),renderer=createGLHalftone({getContext:()=>lost});lost.lost=true
 assert.equal(renderer.draw(b,s),false);renderer.dispose()
 assert.match(vertexSource,/u_shields\[8\]/);assert.match(fragmentSource,/gl_PointCoord/)
})
test('actual Vue integration compiles and prop-only reactivation ensures GPU or static-only policy',()=>{
 const source=readFileSync(new URL('./DynamicHalftone.vue',import.meta.url),'utf8')
 const {descriptor,errors}=parse(source,{filename:'DynamicHalftone.vue'});assert.deepEqual(errors,[])
 const script=compileScript(descriptor,{id:'halftone'});assert.ok(script.content)
 const template=compileTemplate({source:descriptor.template.content,filename:'DynamicHalftone.vue',id:'halftone',compilerOptions:{bindingMetadata:script.bindings}})
 assert.deepEqual(template.errors,[])
 assert.match(source,/watch\(\(\)=>props\.visible,\(\)=>invalidate/)
 assert.match(source,/function invalidate[\s\S]*?ensureRenderer\(\);loop\?\.invalidate\(\)/)
 assert.match(source,/if\(!glRenderer\)\{staticOnly=true;readPolicy\(\)\}/)
 assert.match(source,/webglcontextlost/);assert.match(source,/loop\?\.dispose\(\)/)
 assert.match(source,/pointer-events:none/);assert.match(source,/data-pc-halftone-shield/)
})
