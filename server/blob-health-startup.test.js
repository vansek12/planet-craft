const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
test('Blob warm-up starts without a user request, never blocks health/Friends and never retries on health polling',{timeout:15000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-blob-health-'));
 const preloader=path.join(dir,'fixture-provider.cjs');
 // Test-only provider in the child process. An IPC gate holds the initial
 // credential/private readiness check; no real token or external network.
 await fs.writeFile(preloader,`
 const Module=require('node:module'),original=Module._load,objects=new Map();let seq=0;
 class Bucket{
  async publicUrl(){process.send({type:'probe'});await new Promise((resolve,reject)=>{
    const listener=m=>{if(m?.type==='release'){process.off('message',listener);m.fail?reject(Error('fixture outage')):resolve()}};
    process.on('message',listener);
  });return undefined}
  async get(key){const o=objects.get(key);if(!o)throw Object.assign(Error('missing'),{code:'not_found'});return {etag:o.etag,size:o.bytes.length,metadata:{},body:new Response(o.bytes).body}}
  async list(){return {blobs:[...objects.keys()].map(path=>({path}))}}
  async put(key,body){const bytes=Buffer.from(body);const etag=String(++seq);objects.set(key,{bytes,etag});return {size:bytes.length,etag}}
 }
 Module._load=function(spec,...args){if(spec==='@upstash/blob')return {Bucket};return original.call(this,spec,...args)};
 `);
 let child;
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited}}
 t.after(async()=>{await stop();assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-blob-health-/);await fs.rm(dir,{recursive:true,force:true,maxRetries:3})});
 async function run(fail){
  child=spawn(process.execPath,['--require',preloader,path.join(__dirname,'server.js')],{windowsHide:true,env:{
   PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,fail?'fail.json':'ok.json'),UPSTASH_BLOB_TOKEN:'fixture-only',LIVE_PACKS_BLOB_BOOTSTRAP:'1',
   SystemRoot:process.env.SystemRoot||''
  },stdio:['ignore','pipe','pipe','ipc']});
  let probes=0,resolveProbe;const probed=new Promise(resolve=>{resolveProbe=resolve});
  child.on('message',m=>{if(m?.type==='probe'){probes++;resolveProbe()}});
  const [out]=await once(child.stdout,'data');
  const port=out.toString().match(/(\d+)\s*$/)?.[1];assert.ok(port);
  await probed;
  const health=async()=>await (await fetch('http://127.0.0.1:'+port+'/healthz')).json();
  const during=await health();assert.equal(during.ready,true);assert.equal(during.sharedPackWritable,false);
  child.send({type:'release',fail});
  if(!fail){
    let after;
    for(let n=0;n<40;n++){after=await health();if(after.sharedPackWritable)break;await new Promise(r=>setTimeout(r,25))}
    assert.equal(after.sharedPackWritable,true);assert.equal(after.sharedPackStorage,'private-blob');
    assert.equal(after.sharedPackDurabilityVerified,true);
  }else{
    for(let n=0;n<5;n++){const after=await health();assert.equal(after.ready,true);assert.equal(after.sharedPackWritable,false);await new Promise(r=>setTimeout(r,40))}
  }
  assert.equal(probes,1);
  await stop();
 }
 await run(false);await run(true);
});
