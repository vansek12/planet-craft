import test from 'node:test'
import assert from 'node:assert/strict'
import {scrollEdgeMetrics,scrollEdgeMode,blurEdgeBudget} from './scrollEdges.js'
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
 for(const option of [{paused:true},{hidden:true},{forcedColors:true}])assert.equal(scrollEdgeMode(option),'off')
 for(const option of [{motion:'off'},{motion:'reduced'},{reduceMotion:true},{effectsPaused:true},{reduceTransparency:true},{backdrop:false}])assert.equal(scrollEdgeMode(option),'fade')
})
test('one shallow layer per edge, two scrollers maximum and a bounded high-DPI pixel budget',()=>{
 const make=(priority,width)=>({priority,metrics:scrollEdgeMetrics({...view,scrollTop:100,clientWidth:width})})
 const first=make(3,320),second=make(2,320),third=make(1,320)
 assert.deepEqual([...blurEdgeBudget([third,first,second],1)],[first,second])
 assert.deepEqual([...blurEdgeBudget([first,second,third],2,70000)],[first])
 assert.equal(blurEdgeBudget([make(1,2000)],2,10000).size,0)
})
