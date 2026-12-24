import test from 'node:test'
import assert from 'node:assert/strict'
import {summarizeProcess,frameSeries,compareEligibility,compareFrames,benchmarkRecommendations,measuredCollectorRecommendation} from './benchmarkPresentation.js'
const row={id:'a',instance_id:'fixture',scenario:'same route',status:'completed',requested_secs:30,elapsed_ms:30000,config:{version:'1.21.4',loader:'fabric'},options:{maxFps:144,renderDistance:16},frames:{presents:{average_fps:100}}}
test('comparison requires same conditions and explicit manual confirmation',()=>{
 const b={...row,id:'b',frames:{presents:{average_fps:120}}}
 assert.equal(compareEligibility(row,b), 'confirm')
 assert.equal(compareFrames(row,b,'presents',true),20)
 assert.equal(compareFrames(row,{...b,options:{maxFps:60}},'presents',true),null)
 assert.equal(compareFrames(row,b,'displayed',true),null)
 assert.equal(compareEligibility(row,{...b,scenario:''},true),'scenario')
})
test('unavailable process and frame data remain null',()=>{
 assert.deepEqual(summarizeProcess({process:[{cpu_cores:null,working_set_bytes:null}]}),{cpuCores:null,workingSetPeak:null,privatePeak:null,samples:1})
 assert.equal(frameSeries({series:[]}),null)
 const graph=frameSeries({series:[{avg_ms:10,max_ms:80},{avg_ms:20,max_ms:40}]})
 assert.equal(graph.maxMs,80)
 assert.ok(graph.max.includes(',0'))
})
test('recommendations never invent measured bottlenecks from missing metrics',()=>{
 const fallback=benchmarkRecommendations({effectiveConfig:{policy:{game_mode:false}}})
 assert.equal(fallback.some(x=>x.source==='measured'),false)
 assert.ok(fallback.find(x=>x.code==='capture'))
 assert.deepEqual(fallback.find(x=>x.code==='background').proposal.policy,{game_mode:true})
 const high=benchmarkRecommendations({latest:{...row,config:{...row.config,gc:'g1'},gc:{max_pause_ms:70},process:[{cpu_cores:1.2}]},hardware:{ram_total_mb:8192},effectiveConfig:{memoryMb:7168,policy:{gc:'g1',memory_mode:'manual'}}})
 assert.ok(high.find(x=>x.code==='gc').proposal.measured)
 assert.ok(!benchmarkRecommendations({latest:{...row,config:{...row.config,gc:'parallel'},gc:{max_pause_ms:70}},effectiveConfig:{policy:{gc:'g1'}}}).find(x=>x.code==='gc').proposal)
 assert.equal(high.find(x=>x.code==='heap').source,'hardware')
})

test('FPS cap inference uses options captured during the measurement, not changed settings',()=>{
 const old={...row,options:{maxFps:144},frames:{presents:{average_fps:60}}}
 assert.ok(!benchmarkRecommendations({latest:old,options:{maxFps:60}}).find(x=>x.code==='limit'))
 assert.ok(benchmarkRecommendations({latest:{...old,options:{maxFps:60}},options:{maxFps:144}}).find(x=>x.code==='limit'))
})

test('dormant heap and cancelled captures cannot produce a misleading recommendation',()=>{
 const hardware={ram_total_mb:8192},cancelled={...row,status:'cancelled',options:{maxFps:100},gc:{max_pause_ms:70},frames:{presents:{average_fps:99},gpu_busy_ms_mean:30}}
 const auto={memoryMb:8000,policy:{memory_mode:'auto',gc:'g1'}}
 assert.ok(!benchmarkRecommendations({latest:cancelled,hardware,effectiveConfig:auto}).some(x=>['heap','gc','limit','gpu'].includes(x.code)))
 assert.ok(!benchmarkRecommendations({hardware,effectiveConfig:{...auto,preview:{memory:{xmx_mb:4096}}}}).some(x=>x.code==='heap'))
 assert.ok(benchmarkRecommendations({hardware,effectiveConfig:{...auto,preview:{memory:{xmx_mb:7168}}}}).some(x=>x.code==='heap'))
})
test('experimental GC suggestion requires same current version/runtime/heap, complete samples and measured improvement',()=>{
 const cfg={version:'1.21.4',loader:'fabric',java_major:21,java_version:'21.0.6',java_distribution:'temurin',xms_mb:512,xmx_mb:4096,gc_logging:true}
 const a={...row,config:{...cfg,gc:'g1'},frames:{presents:{frames:1300,p99_ms:30,average_fps:60}},gc:{pause_count:4,max_pause_ms:60}}
 const b={...row,id:'b',config:{...cfg,gc:'genzgc'},frames:{presents:{frames:1300,p99_ms:20,average_fps:62}},gc:{pause_count:5,max_pause_ms:28}}
 const preview={requirement:{game_version:'1.21.4',loader:'fabric'},runtime:{major:21,version:'21.0.6',distribution:'temurin'},memory:{xms_mb:512,xmx_mb:4096},selected_gc:'g1',supported_gc:['g1','genzgc']}
 const context={confirmed:true,instanceId:'fixture',effectiveConfig:{preview}}
 assert.equal(measuredCollectorRecommendation(a,b,context).policy.gc,'genzgc')
 for(const c of [{...context,confirmed:false},{...context,instanceId:'other'},{...context,effectiveConfig:{preview:{...preview,supported_gc:['g1']}}}])assert.equal(measuredCollectorRecommendation(a,b,c),null)
 for(const r of [{...b,status:'cancelled'},{...b,config:{...b.config,java_version:null}},{...b,config:{...b.config,xmx_mb:6144}},{...b,frames:{presents:{...b.frames.presents,average_fps:30}}},{...b,gc:{pause_count:0,max_pause_ms:0}}])assert.equal(measuredCollectorRecommendation(a,r,context),null)
})
