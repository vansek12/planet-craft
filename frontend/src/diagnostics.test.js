import test from 'node:test'
import assert from 'node:assert/strict'
import {createDiagnosticReporter,guardedInvoke,DIAGNOSTIC_LIMIT} from './diagnostics.js'
function fixture(){
 let time=1700000000000,task=null
 const state=new Map(),output=[]
 const storage={getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v)}
 const r=createDiagnosticReporter({storage,windowLabel:'main',now:()=>time,consoleSink:x=>output.push(x),schedule:f=>{task=f;return 1},cancel:()=>{task=null}})
 return {r,state,output,storage,tick:()=>time+=4000,flush:()=>task?.()}
}
test('report metadata only, including for unexpected tokens and malicious context',()=>{
 const f=fixture(), e=new TypeError("Cannot read properties of undefined (reading 'querySelector') password=TOPSECRET https://test/?token=PRIVATE C:\\Users\\Jane\\secret.jar")
 e.stack="TypeError token=TOPSECRET\n at a (C:\\Users\\Jane\\project\\App.vue:12:34)\n at https://private.test/?token=PRIVATE"
 const record=f.r.report('vue',e,{operation:'secret-private-id',route:'private-name',severity:'password'})
 f.flush()
 assert.equal(record.code,'null-query-selector')
 assert.deepEqual(record.location,{file:'App.vue',line:12,column:34})
 assert.equal(record.route,'');assert.equal(record.operation,'')
 for(const v of [f.output,f.r.snapshot(),[...f.state.values()]])assert.doesNotMatch(JSON.stringify(v),/TOPSECRET|PRIVATE|Jane|password|private-name|secret-private-id|secret\.jar/)
})
test('bounded coalescing, persistence on explicit flush and validation of old entries',()=>{
 const f=fixture()
 f.r.report('ipc','STALE_SETTINGS',{operation:'save_launcher_data'})
 f.r.report('ipc','STALE_SETTINGS',{operation:'save_launcher_data'})
 assert.equal(f.r.snapshot().at(-1).count,2);assert.equal(f.output.length,1)
 for(let i=0;i<DIAGNOSTIC_LIMIT+7;i++){f.tick();f.r.report('ipc','Network error',{operation:'load_launcher_data'})}
 f.r.flush();assert.equal(f.r.snapshot().length,DIAGNOSTIC_LIMIT)
 f.state.set('pc.diagnostics.v1.control',JSON.stringify([{id:'exfiltrate',at:999,source:'evil',code:'PRIVATE'}]))
 assert.equal(f.r.snapshot().length,DIAGNOSTIC_LIMIT)
 assert.doesNotMatch(JSON.stringify(f.r.snapshot()),/PRIVATE|exfiltrate/)
})
test('reporter cannot break application if storage, sink or Error getters throw',()=>{
 const r=createDiagnosticReporter({storage:{getItem(){throw Error()},setItem(){throw Error()}},consoleSink(){throw Error()},schedule(){throw Error()}})
 const e={get message(){throw Error()},get name(){throw Error()},get stack(){throw Error()}}
 assert.doesNotThrow(()=>r.report('window',e));assert.doesNotThrow(()=>r.flush())
 assert.equal(r.snapshot().length,1)
})
test('IPC wrapper preserves original result/rejected object, supports binary arguments and no retries',async()=>{
 const calls=[],reports=[],original={domain:'WORLD_BUSY: sensitive'}
 const fn=guardedInvoke((...args)=>{calls.push(args);if(args[0]==='launch_instance')throw original;return args[1]},()=>({route:'instance'}),(...a)=>reports.push(a))
 const bytes=new Uint8Array([1,2]),opts={headers:{secret:'not logged'}}
 assert.equal(await fn('append_local_input',bytes,opts),bytes)
 assert.equal(calls[0][2],opts)
 await assert.rejects(fn('launch_instance',{}),e=>e===original)
 assert.equal(calls.length,2);assert.equal(reports[0][2].operation,'launch_instance')
})

test('export diagnostics retain only known failure code, never destination or archive contents',()=>{
 const f=fixture()
 for(const code of ['EXPORT_BUSY','EXPORT_TARGET_EXISTS','EXPORT_UNSAFE_TARGET','EXPORT_INVALID_SOURCE','EXPORT_TOO_LARGE','EXPORT_LOADER_VERSION_UNAVAILABLE','EXPORT_UNSUPPORTED_LOADER','EXPORT_FAILED']){
  f.tick()
  assert.equal(f.r.report('ipc',code+': C:\\Users\\PrivateName\\secret.mrpack token=PASSWORD',{operation:'export_mrpack'}).code,code)
 }
 f.r.flush()
 assert.doesNotMatch(JSON.stringify([...f.state.values(),...f.output]),/PrivateName|secret\.mrpack|PASSWORD|Users/)
})

test('known live-pack failure classes retain only code and bounded operation name',()=>{
 const f=fixture()
 for(const code of ['LIVE_PACK_MISSING','LIVE_FORBIDDEN','LIVE_SERVER_ERROR','LIVE_REQUEST_TIMEOUT','LIVE_SNAPSHOT_MISSING','LIVE_TRANSFER_NETWORK','LIVE_ACCOUNT_MISMATCH','LIVE_INVALID_RESPONSE']){
  f.tick()
  const event=f.r.report('network',new Error(code+': secret token=PRIVATE_LOGIN https://private.test/?token=ACCESS'),{operation:'live-request'})
  assert.equal(event.code,code);assert.equal(event.operation,'live-request')
 }
 f.r.flush()
 assert.doesNotMatch(JSON.stringify([...f.state.values(),...f.output]),/PRIVATE_LOGIN|ACCESS|private\.test|secret token/)
})
