// Actual server.js WebSocket/HTTP protocol on loopback; all storage and
// identities are disposable fixtures. Never inherit provider credentials.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const WebSocket=require('ws');
const emptyZip=Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)]);
const profile={name:'Local recovery fixture',version:'1.21.4',loader:'fabric'};
const provider=String.raw`
const Module=require('node:module'),original=Module._load,objects=new Map();let seq=0,offline=false;
const fail=code=>Object.assign(Error(code),{code});
const check=()=>{if(offline)throw fail('request_failed')};
const metadata=o=>({etag:o.etag,size:o.bytes.length,metadata:o.metadata||{}});
class Bucket{
 async publicUrl(){check();return undefined}
 async get(key){check();const o=objects.get(key);if(!o)throw fail('not_found');return {...metadata(o),body:new Response(o.bytes).body}}
 async info(key){check();const o=objects.get(key);if(!o)throw fail('not_found');return metadata(o)}
 async list(){check();return {blobs:[...objects.keys()].slice(0,1).map(path=>({path}))}}
 async put(key,body,options={}){
  check();const bytes=typeof body==='string'?Buffer.from(body):Buffer.from(await new Response(body).arrayBuffer()),old=objects.get(key);
  if(options.allowOverwrite===false&&old)throw fail('already_exists');
  if(options.ifUnchanged&&options.ifUnchanged!==old?.etag)throw fail('conflict');
  if(options.size!==undefined&&options.size!==bytes.length)throw fail('invalid_input');
  const o={bytes,etag:String(++seq),metadata:options.metadata};objects.set(key,o);return metadata(o);
 }
 async del(key){check();objects.delete(key)}
}
Module._load=function(spec,...args){if(spec==='@upstash/blob')return {Bucket};return original.call(this,spec,...args)};
process.on('message',m=>{
 try{
  if(m.kind==='offline')offline=m.value;
  else{
   const key='pc-live/v1/index.json',o=objects.get(key),index=JSON.parse(o.bytes),pack=index.packs[m.id];
   if(!pack)throw Error('fixture pack absent');
   if(m.kind==='removeHead')objects.delete(pack.history[0].object);
   else if(m.kind==='removeManifest'){
    for(const [object,row] of Object.entries(index.objects))if(row.packId===m.id){delete index.objects[object];objects.delete(object)}
    delete index.packs[m.id];objects.set(key,{bytes:Buffer.from(JSON.stringify(index)),etag:String(++seq)});
   }
  }
  process.send({fixtureAck:m.request});
 }catch{process.send({fixtureAck:m.request,error:true})}
});
`;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function start(t,{blob}){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-recovery-ws-'));
 const preload=path.join(dir,'fixture-provider.cjs');if(blob)await fs.writeFile(preload,provider);
 const env={PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,'data.json'),LIVE_PACKS_DIR:path.join(dir,'packs'),SystemRoot:process.env.SystemRoot||''};
 if(blob)Object.assign(env,{UPSTASH_BLOB_TOKEN:'fixture-token-not-real',LIVE_PACKS_BLOB_BOOTSTRAP:'1'});
 const child=spawn(process.execPath,[...(blob?['--require',preload]:[]),path.join(__dirname,'server.js')],{windowsHide:true,env,stdio:['ignore','pipe','pipe','ipc']});
 const clients=[];
 t.after(async()=>{
  for(const ws of clients)ws.terminate();
  if(child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited}
  assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));
  assert.match(path.basename(dir),/^pc-recovery-ws-/);
  await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
 });
 const [out]=await once(child.stdout,'data');
 const port=out.toString().match(/(\d+)\s*$/)?.[1];assert.ok(port);
 const base='http://127.0.0.1:'+port,wsUrl='ws://127.0.0.1:'+port;
 if(blob){let status;for(let i=0;i<80;i++){status=await (await fetch(base+'/healthz')).json();if(status.sharedPackWritable)break;await pause(25)}assert.equal(status.sharedPackStorage,'private-blob')}
 let faultSeq=0;
 const fault=(kind,data={})=>new Promise((resolve,reject)=>{
  const request=++faultSeq,listener=m=>{if(m?.fixtureAck!==request)return;cleanup();m.error?reject(Error('Fixture fault failed')):resolve()};
  const cleanup=()=>{clearTimeout(timer);child.off('message',listener)},timer=setTimeout(()=>{cleanup();reject(Error('Fixture fault timeout'))},3000);
  child.on('message',listener);child.send({kind,request,...data});
 });
 async function client(login){
  const ws=new WebSocket(wsUrl);clients.push(ws);
  const queue=[];let waiter;
  ws.on('message',raw=>{const m=JSON.parse(raw);if(waiter?.match(m))waiter.finish(m);else queue.push(m)});
  const next=match=>new Promise((resolve,reject)=>{
   const i=queue.findIndex(match);if(i>=0)return resolve(queue.splice(i,1)[0]);
   assert.equal(waiter,undefined);const timer=setTimeout(()=>{waiter=undefined;reject(Error('Fixture event timeout'))},5000);
   waiter={match,finish(m){clearTimeout(timer);waiter=undefined;resolve(m)}};
  });
  await once(ws,'open');ws.send(JSON.stringify({t:'register',login,password:'fixture-only'}));
  const auth=await next(m=>m.t==='auth_ok');await next(m=>m.t==='state');
  let seq=0;
  async function command(t,data={}){
   const request=String(++seq);ws.send(JSON.stringify({t,request,...data}));return next(m=>m.t==='live_response'&&m.request===request);
  }
  const live=async(t,data={})=>{const r=await command(t,data);assert.equal(r.error,undefined);return r.pack};
  async function snapshot(id,revision,method='GET'){
   const res=await fetch(base+'/live-packs/'+id+'/snapshot',{method,headers:{authorization:'Bearer '+login+':'+auth.token,'x-pack-revision':String(revision)},...(method==='PUT'?{body:emptyZip}:{})});
   const bytes=Buffer.from(await res.arrayBuffer());
   return {status:res.status,...(res.status===200&&method==='PUT'?{pack:JSON.parse(bytes)}:{}),bytes};
  }
  return {live,command,next,snapshot};
 }
 return {client,fault};
}
test('private Blob WS distinguishes missing metadata, missing head, transient outage and explicit new owner share',{timeout:30000},async t=>{
 const s=await start(t,{blob:true}),owner=await s.client('alpha'),viewer=await s.client('bravo'),stranger=await s.client('other');
 const first=await owner.live('live_create',{...profile,clientKey:'original-fixture'});
 const {id,invite}=first;assert.equal((await owner.snapshot(id,0,'PUT')).pack.revision,1);
 assert.equal((await viewer.live('live_join',{id,invite})).role,'viewer');assert.equal((await viewer.snapshot(id,1,'PUT')).status,403);
 assert.equal((await stranger.command('live_status',{id})).error,'LIVE_FORBIDDEN');assert.equal((await stranger.snapshot(id,1)).status,403);
 assert.equal((await owner.live('live_status',{id})).snapshotAvailable,true);
 assert.equal((await owner.live('live_history',{id})).history[0].revision,1);
 await s.fault('removeHead',{id});
 const absent=await owner.live('live_status',{id});assert.equal(absent.snapshotAvailable,false);assert.equal(absent.role,'owner');
 assert.equal((await owner.snapshot(id,1)).status,404);
 assert.equal((await owner.live('live_history',{id})).snapshotAvailable,false);
 // Retrying creation with the same stable key must not invent another pack
 // or claim a lost snapshot exists.
 const same=await owner.live('live_create',{...profile,clientKey:'original-fixture'});assert.equal(same.id,id);assert.equal(same.snapshotAvailable,false);
 const role=await owner.live('live_role',{id,login:'bravo',role:'editor'});assert.equal(role.snapshotAvailable,false);
 const changed=await viewer.next(m=>m.t==='live_changed'&&m.pack?.id===id&&m.pack?.role==='editor');assert.equal(changed.pack.snapshotAvailable,false);
 const published=await owner.snapshot(id,1,'PUT');assert.equal(published.status,200);assert.equal(published.pack.revision,2);
 assert.equal(published.pack.id,id);assert.equal(published.pack.invite,invite);
 assert.equal(published.pack.members[0].role,'editor');assert.equal((await owner.snapshot(id,1,'PUT')).status,409);
 assert.deepEqual((await owner.snapshot(id,2)).bytes,emptyZip);
 const other=await stranger.live('live_create',{...profile,clientKey:'unrelated'});
 await s.fault('removeManifest',{id});
 for(const command of ['live_status','live_history'])assert.equal((await owner.command(command,{id})).error,'LIVE_PACK_MISSING');
 assert.equal((await owner.snapshot(id,2,'PUT')).status,403);
 await s.fault('offline',{value:true});
 assert.equal((await owner.command('live_status',{id})).error,'LIVE_STORAGE_UNAVAILABLE');
 await s.fault('offline',{value:false});
 assert.equal((await owner.command('live_status',{id})).error,'LIVE_PACK_MISSING');
 const recovery=await owner.live('live_create',{...profile,clientKey:'recover-'+id});
 assert.notEqual(recovery.id,id);assert.notEqual(recovery.invite,invite);
 assert.equal(recovery.revision,0);assert.equal(recovery.snapshotAvailable,false);assert.deepEqual(recovery.members,[]);
 assert.equal((await owner.live('live_create',{...profile,clientKey:'recover-'+id})).id,recovery.id);
 assert.equal((await owner.snapshot(recovery.id,0,'PUT')).pack.revision,1);
 assert.equal((await owner.command('live_status',{id})).error,'LIVE_PACK_MISSING');
 assert.equal((await stranger.live('live_status',{id:other.id})).id,other.id);
 assert.equal((await owner.command('live_status',{id:other.id})).error,'LIVE_FORBIDDEN');
});
test('standalone WS create retry is idempotent and owner-scoped',{timeout:15000},async t=>{
 const s=await start(t,{blob:false}),a=await s.client('alpha'),b=await s.client('bravo');
 const args={...profile,clientKey:'recover-fixture'};
 const first=await a.live('live_create',args),again=await a.live('live_create',args);
 assert.equal(first.id,again.id);assert.equal(first.invite,again.invite);
 const separate=await b.live('live_create',args);assert.notEqual(separate.id,first.id);
 assert.equal((await a.command('live_status',{id:separate.id})).error,'LIVE_FORBIDDEN');
 assert.equal((await a.snapshot(first.id,0,'PUT')).status,200);
 const existing=await a.live('live_create',args);assert.equal(existing.id,first.id);assert.equal(existing.revision,1);assert.equal(existing.snapshotAvailable,true);
});
