const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const WebSocket=require('ws');
test('real service cold-redeploy mechanism: remote accounts survive, ephemeral pack tree does not; explicit old disk recovers; unavailable Render storage refuses writes', {timeout:25000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-cold-deploy-proof-'));
 let child,ws;
 let saved=JSON.stringify({schema:2,users:{}});
 const remote=http.createServer(async(req,res)=>{
  if(req.method==='GET'){res.end(JSON.stringify({result:saved}));return}
  let body='';for await(const chunk of req)body+=chunk;
  const [cmd,script,count,key,revision,payload]=JSON.parse(body);
  assert.deepEqual([cmd,count,key],['EVAL','1','planet_craft_db']);
  const ok=crypto.createHash('sha1').update(saved).digest('hex')===revision;
  if(ok)saved=payload;
  res.end(JSON.stringify({result:ok?1:0}));
 });
 remote.listen(0,'127.0.0.1');await once(remote,'listening');
 async function stop(){
  ws?.terminate();ws=null;
  if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited}
 }
 t.after(async()=>{
  await stop();await new Promise(resolve=>{remote.close(resolve);remote.closeAllConnections()});
  assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-cold-deploy-proof-/);
  await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
 });
 let url,queue=[],waiter=null,request=0;
 function next(match){return new Promise((resolve,reject)=>{
  const at=queue.findIndex(match);if(at>=0){resolve(queue.splice(at,1)[0]);return}
  const timer=setTimeout(()=>{waiter=null;reject(Error('Missing synthetic WS event'))},5000);
  waiter={match,resolve:m=>{clearTimeout(timer);waiter=null;resolve(m)}};
 })}
 const send=m=>ws.send(JSON.stringify(m));
 async function start(name,packs,render=false){
  queue=[];waiter=null;
  child=spawn(process.execPath,[path.join(__dirname,'server.js')],{windowsHide:true,env:{
   PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,name+'.json'),...(packs?{LIVE_PACKS_DIR:path.join(dir,packs)}:{}),
   ...(render?{RENDER:'true'}:{}),UPSTASH_REDIS_REST_TOKEN:'local-synthetic-only',UPSTASH_REDIS_REST_URL:'http://127.0.0.1:'+remote.address().port,SystemRoot:process.env.SystemRoot||''
  },stdio:['ignore','pipe','inherit']});
  const [out]=await once(child.stdout,'data');url='ws://127.0.0.1:'+out.toString().trim().split(' ').pop();
  ws=new WebSocket(url);ws.on('message',raw=>{const m=JSON.parse(raw);if(waiter?.match(m))waiter.resolve(m);else queue.push(m)});
  await once(ws,'open');
 }
 async function live(t,data={}){
  const id=String(++request);send({t,request:id,...data});const m=await next(m=>m.t==='live_response'&&m.request===id);
  if(m.error)throw Error(m.error);return m.pack;
 }
 const login='fixture',password='synthetic-only';
 async function loginToken(token){send({t:'auth_token',login,token});await next(m=>m.t==='state')}
 await start('first','pack-disk-first');
 send({t:'register',login,password});const {token}=await next(m=>m.t==='auth_ok');await next(m=>m.t==='state');
 const pack=await live('live_create',{name:'Fixture',loader:'fabric',version:'1.21.4'});
 let response=await fetch(url.replace('ws:','http:')+'/live-packs/'+pack.id+'/snapshot',{method:'PUT',headers:{authorization:'Bearer '+login+':'+token,'x-pack-revision':'0'},body:Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)])});
 assert.equal(response.status,200);await response.arrayBuffer();await stop();
 // Simulates the actual production configuration gap: durable account
 // snapshot but an independent/empty pack filesystem after redeploy.
 await start('second','pack-disk-second');await loginToken(token);
 await assert.rejects(live('live_status',{id:pack.id}),/LIVE_PACK_MISSING/);await stop();
 // Same persistent tree preserves BOTH pack metadata and actual ZIP.
 await start('third','pack-disk-first');await loginToken(token);
 assert.equal((await live('live_status',{id:pack.id})).snapshotAvailable,true);
 response=await fetch(url.replace('ws:','http:')+'/live-packs/'+pack.id+'/snapshot',{headers:{authorization:'Bearer '+login+':'+token,'x-pack-revision':'1'}});
 assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,22);await stop();
 // Render without a dedicated mount is now explicitly storage-unavailable,
 // not a missing pack on a newly invented writable filesystem.
 await start('fourth',null,true);await loginToken(token);
 await assert.rejects(live('live_status',{id:pack.id}),/LIVE_STORAGE_UNAVAILABLE/);
 await assert.rejects(live('live_create',{name:'Not published',loader:'fabric',version:'1.21.4'}),/LIVE_STORAGE_UNAVAILABLE/);
 const health=await (await fetch(url.replace('ws:','http:')+'/healthz')).json();
 assert.equal(health.persistent,true);assert.equal(health.sharedPackWritable,false);
 assert.equal(health.sharedPackStorage,'unconfigured');
 assert.equal((await fs.stat(path.join(dir,'pack-disk-first',pack.id,'snapshot-1.zip'))).size,22);
});
