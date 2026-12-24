import test from 'node:test'
import assert from 'node:assert/strict'
import {scrollEdgeMetrics,scrollEdgeMode,blurEdgeBudget,scrollEdgeStrength,scrollEdgeRadius,scrollEdgeDepth,scrollEdgeSizeFactor} from './scrollEdges.js'
import {EDGE_STEPS,edgeSampleGeometry} from './scrollEdgeLayers.js'
test('eight cumulative spatial masks sum in Gaussian variance to 24px at the edge',()=>{
 let variance=0,last=0
 EDGE_STEPS.forEach((s,i)=>{
  assert.deepEqual([s.start,s.end],[12.5*i,12.5*(i+1)])
  assert.ok(s.radius>last);last=s.radius;variance+=s.radius*s.radius
  assert.ok(Math.abs(Math.sqrt(variance)-24*(2**((i+1)/2)-1)/15)<1e-10)
 })
 assert.equal(EDGE_STEPS.length,8);assert.ok(Math.abs(Math.sqrt(variance)-24)<1e-10)
})
const view={scrollHeight:500,clientHeight:100,clientWidth:320,depth:24}
test('scroll extent, progressive reveal, boundaries and focused edge are independent',()=>{
 assert.equal(scrollEdgeMetrics({...view,scrollHeight:101}),null)
 const top=scrollEdgeMetrics({...view,scrollTop:-12})
 assert.equal(top.top,0);assert.equal(top.bottom,1);assert.equal(top.topY,0);assert.equal(top.bottomY,76)
 const near=scrollEdgeMetrics({...view,scrollTop:6}),later=scrollEdgeMetrics({...view,scrollTop:16})
 assert.ok(near.top>0&&near.top<later.top&&later.top<1)
 const middle=scrollEdgeMetrics({...view,scrollTop:200,hideTop:true})
 assert.equal(middle.top,0);assert.equal(middle.bottom,1);assert.equal(middle.topY,200);assert.equal(middle.bottomY,276)
 const bottom=scrollEdgeMetrics({...view,scrollTop:999})
 assert.equal(bottom.top,1);assert.equal(bottom.bottom,0);assert.equal(bottom.bottomY+bottom.depth,500)
 assert.equal(scrollEdgeMetrics({...view,clientHeight:20}),null)
})
test('native hidden, high contrast, running game, reduced/off and unsupported effects respect policy',()=>{
 assert.equal(scrollEdgeMode(), 'blur')
 for(const option of [{paused:true},{hidden:true},{forcedColors:true},{enabled:false}])assert.equal(scrollEdgeMode(option),'off')
 for(const option of [{effectsPaused:true},{backdrop:false}])assert.equal(scrollEdgeMode(option),'fade')
 for(const option of [{motion:'off'},{motion:'reduced'},{reduceMotion:true},{osReducedTransparency:true},{reduceTransparency:true}])assert.equal(scrollEdgeMode(option),'blur')
})
test('eight contributing layers per edge, two scrollers maximum and a bounded high-DPI pixel budget',()=>{
 const make=(priority,width)=>({priority,metrics:scrollEdgeMetrics({...view,scrollTop:100,clientWidth:width})})
 const first=make(3,320),second=make(2,320),third=make(1,320)
 assert.deepEqual([...blurEdgeBudget([third,first,second],1)],[first,second])
 assert.deepEqual([...blurEdgeBudget([first,second,third],2,550000)],[first])
 assert.equal(blurEdgeBudget([make(1,2000)],2,10000).size,0)
})

test('native-sized split views keep 80px continuation beyond chrome and 8 layers per edge within ordinary DPI budget',()=>{
 const make=(width,priority)=>({priority,metrics:scrollEdgeMetrics({scrollTop:300,scrollHeight:1600,clientHeight:740,clientWidth:width,depth:80,topOverlap:100,bottomOverlap:44})})
 const first=make(440,1),second=make(700,0)
 assert.equal(first.metrics.topDepth,180);assert.equal(first.metrics.bottomDepth,124)
 assert.equal(first.metrics.topFade,115)
 assert.equal(blurEdgeBudget([first,second],2).size,2)
 const compact=scrollEdgeMetrics({scrollHeight:900,clientHeight:200,clientWidth:800,scrollTop:80,depth:100,topOverlap:68,bottomOverlap:46})
 assert.ok(compact.topDepth+compact.bottomDepth<=164.001)
})

test('maximum user blur at compact 840×530 stays optical on DPR3, excessive area stays bounded',()=>{const r={metrics:scrollEdgeMetrics({scrollTop:300,scrollHeight:1800,clientWidth:830,clientHeight:496,depth:100,topOverlap:54})};assert.equal(blurEdgeBudget([r],3).size,1);assert.equal(blurEdgeBudget([r],5).size,0)})

test('independent surface strength migrates from content and supports an explicit zero',()=>{
 const old={pcImmersiveBlurStrength:'30'}
 assert.equal(scrollEdgeStrength('content',old),30);assert.equal(scrollEdgeStrength('sidebar',old),30);assert.equal(scrollEdgeStrength('settings',old),30)
 const split={...old,pcImmersiveBlurSidebarStrength:'0',pcImmersiveBlurSettingsStrength:'16'}
 assert.equal(scrollEdgeStrength('sidebar',split),0);assert.equal(scrollEdgeStrength('settings',split),16);assert.equal(scrollEdgeStrength('content',split),30)
 assert.equal(scrollEdgeStrength('sidebar',{pcImmersiveBlurSidebarStrength:'500'}),32)
})
test('compact sidebar uses a softer single-row edge without changing content or saved settings',()=>{
 const data={pcImmersiveBlurDepth:'80',pcImmersiveBlurSidebarStrength:'28',pcImmersiveBlurStrength:'28'}
 assert.equal(scrollEdgeStrength('sidebar',data),28)
 assert.equal(scrollEdgeRadius('sidebar',28),4.48);assert.equal(scrollEdgeRadius('sidebar',32),5.12);assert.equal(scrollEdgeRadius('sidebar',0),0)
 assert.equal(scrollEdgeRadius('content',28),28);assert.equal(scrollEdgeRadius('settings',28),28)
 assert.equal(scrollEdgeDepth('sidebar',data),12.8);assert.ok(Math.abs(scrollEdgeDepth('sidebar',{pcImmersiveBlurDepth:'100'},20.8)-20.8)<.001)
 assert.equal(scrollEdgeDepth('content',data),80);assert.equal(scrollEdgeDepth('settings',data),80)
})
test('settings blur adapts smoothly to the actual scrollport and accessibility scale',()=>{
 const data={pcImmersiveBlurDepth:'80'}
 assert.ok(Math.abs(scrollEdgeDepth('settings',data,16,476)-32)<.001)
 assert.ok(Math.abs(scrollEdgeRadius('settings',28,476)-11.2)<.001)
 assert.equal(scrollEdgeRadius('settings',0,476),0)
 assert.equal(scrollEdgeDepth('settings',data,16,700),80)
 assert.equal(scrollEdgeRadius('settings',28,700),28)
 assert.ok(scrollEdgeSizeFactor('settings',600)>0.40&&scrollEdgeSizeFactor('settings',600)<1)
 assert.ok(scrollEdgeSizeFactor('settings',600,20.8)<scrollEdgeSizeFactor('settings',600,16))
 assert.equal(scrollEdgeDepth('content',data,16,476),80);assert.equal(scrollEdgeRadius('content',28,476),28)
 assert.equal(scrollEdgeDepth('sidebar',data,16,476),12.8)
})
test('continuous edge reveal has exact zero at boundaries and a gentle start and end',()=>{
 const strengths=[0,1,1.1,2,3,7,12,23,24].map(scrollTop=>scrollEdgeMetrics({...view,scrollTop}).top)
 assert.deepEqual(strengths.slice(0,2),[0,0]);assert.ok(strengths[2]<.0001)
 assert.ok(strengths.every((v,i)=>!i||v>=strengths[i-1]))
 assert.equal(strengths.at(-1),1)
})
test('one small opt-in preview never consumes normal priority or an excessive budget',()=>{
 const normal=(width,priority=0)=>({priority,metrics:scrollEdgeMetrics({...view,scrollTop:100,clientWidth:width})})
 const first=normal(320,2),second=normal(320,1),preview={...normal(180,100),preview:true}
 assert.deepEqual([...blurEdgeBudget([preview,second,first],1)],[first,second,preview])
 const tooBig={...normal(1100,100),preview:true};assert.ok(!blurEdgeBudget([tooBig,first,second],3).has(tooBig))
})

test('transparent prefixes trim filter size without moving cumulative absolute mask stops',()=>{
 for(const strength of [.25,1,1.33333])for(const ramp of [26,64,100,115]){
  const depth=ramp+40,geometry=EDGE_STEPS.map(step=>edgeSampleGeometry(step,depth,ramp,strength))
  geometry.forEach((g,i)=>{
   const step=EDGE_STEPS[i],a=step.start/100*ramp,b=step.end/100*ramp
   assert.equal(g.start+g.trim,a);assert.equal(g.end+g.trim,b);assert.ok(g.trim>=0&&g.trim<depth)
   if(g.trim)assert.ok(a-g.trim>=3*step.radius*strength+2-1e-8)
  })
 }
 assert.ok(EDGE_STEPS.reduce((n,step)=>n+edgeSampleGeometry(step,160,115,28/24).trim,0)>125)
})
