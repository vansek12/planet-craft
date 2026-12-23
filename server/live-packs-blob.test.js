const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const http=require('node:http');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');
const {createBlobLive,INDEX,PREFIX,PER_FILE,TOTAL}=require('./live-packs-blob');
const {inspectLegacyTree,migrateLegacyTree}=require('./live-packs-migrate');
const {dedicatedMount,createStoragePolicy}=require('./live-pack-storage');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const EMPTY_ZIP=Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)]);
const error=code=>Object.assign(Error(code),{code});
function fakeBucket({isPrivate=true}={}){
 const objects=new Map();let seq=0,offline=false,afterWrite=null;
 const check=()=>{if(offline)throw error('request_failed')};
 const metadata=(key,o)=>({path:key,etag:o.etag,size:o.bytes.length,metadata:o.metadata||{}});
 return {
  objects,setOffline:v=>{offline=v},failAfterWrite:fn=>{afterWrite=fn},
  async publicUrl(){check();return isPrivate?undefined:'https://example.test/public'},
  async list(){check();return {blobs:[...objects.keys()].slice(0,1).map(path=>({path})),cursor:undefined}},
  async get(key){check();const o=objects.get(key);if(!o)throw error('not_found');return {...metadata(key,o),body:new Response(o.bytes).body}},
  async info(key){check();const o=objects.get(key);if(!o)throw error('not_found');return metadata(key,o)},
  async put(key,body,options={}){
   check();let bytes=typeof body==='string'?Buffer.from(body):Buffer.from(await new Response(body).arrayBuffer());
   const previous=objects.get(key);
   if(options.allowOverwrite===false&&previous)throw error('already_exists');
   if(options.ifUnchanged&&options.ifUnchanged!==previous?.etag)throw error('conflict');
   if(options.sha256&&digest(bytes)!==options.sha256)throw error('checksum_mismatch');
   if(options.size!==undefined&&bytes.length!==options.size)throw error('invalid_input');
   const o={bytes,etag:String(++seq),metadata:options.metadata};objects.set(key,o);
   if(afterWrite?.(key,bytes)){afterWrite=null;throw error('request_failed')}
   return metadata(key,o);
  },
  async del(key){check();objects.delete(key)},
 };
}
const opts=bucket=>({bucket,authenticate:h=>['owner','viewer','other'].includes(h)?h:null,deliver:()=>{},bootstrap:true});
const profile={name:'Fixture only',version:'1.21.4',loader:'fabric'};
async function listen(t,service){
 const server=http.createServer((req,res)=>{void service.http(req,res,req.url.split('/')[1])});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
 const url='http://127.0.0.1:'+server.address().port;
 return async(id,revision,user,method='GET',body)=>fetch(url+'/'+id+'/snapshot',{method,headers:{authorization:user,'x-pack-revision':String(revision)},...(body?{body}:{})});
}
test('Render guard recognizes a separate writable real mount, not the ephemeral root or shadowed prefix',()=>{
 const mount='1 0 0:1 / / rw - overlay overlay rw\n2 1 8:1 / /var/data rw - ext4 /dev/fixture rw\n3 2 0:2 / /var/data/tmp rw - tmpfs tmpfs rw';
 assert.equal(dedicatedMount('/var/data/packs',mount),true);
 assert.equal(dedicatedMount('/var/database/packs',mount),false);
 assert.equal(dedicatedMount('/var/data/tmp/packs',mount),false);
 assert.equal(dedicatedMount('/var/data/packs',mount.replace('/var/data rw','/var/data ro')),false);
 assert.equal(createStoragePolicy({fallback:'fixture',render:true}).status().writable,false);
 assert.equal(createStoragePolicy({fallback:'fixture',render:false}).status().writable,true);
});
test('private empty bucket bootstrap only; missing index in nonempty bucket or public bucket never starts empty',async()=>{
 const bucket=fakeBucket();
 await assert.rejects(createBlobLive({...opts(bucket),bootstrap:false}).prepare(),/LIVE_STORAGE_UNAVAILABLE/);
 await createBlobLive(opts(bucket)).prepare();
 assert.ok(bucket.objects.has(INDEX));
 await assert.rejects(createBlobLive(opts(fakeBucket({isPrivate:false}))).prepare(),/LIVE_STORAGE_UNAVAILABLE/);
 await bucket.put(PREFIX+'objects/'+'a'.repeat(32)+'/'+'b'.repeat(32)+'.zip',EMPTY_ZIP);
 bucket.objects.delete(INDEX); // synthetic in-memory fault injection only
 await assert.rejects(createBlobLive(opts(bucket)).prepare(),/LIVE_STORAGE_UNAVAILABLE/);
});
test('real loopback HTTP transfers and fresh backend restart: private membership, CAS, rollback, corruption, failure, retention', {timeout:30000},async t=>{
 const bucket=fakeBucket(),a=createBlobLive(opts(bucket));await a.prepare();
 const first=await a.command('owner',{t:'live_create',...profile,clientKey:'fixture-one'});
 assert.equal((await a.command('owner',{t:'live_create',...profile,clientKey:'fixture-one'})).id,first.id);
 const {id,invite}=first,request=await listen(t,a);
 let response=await request(id,0,'owner','PUT',EMPTY_ZIP);assert.equal(response.status,200);assert.equal((await response.json()).revision,1);
 // New backend process object, no local data or manifest cache carried over.
 const b=createBlobLive({...opts(bucket),bootstrap:false});await b.prepare();
 assert.equal((await b.command('owner',{t:'live_status',id})).revision,1);
 const second=await listen(t,b);
 response=await second(id,1,'owner');assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),EMPTY_ZIP);
 assert.equal((await second(id,1,'invalid')).status,401);
 assert.equal((await second(id,1,'other')).status,403);
 await assert.rejects(b.command('other',{t:'live_status',id}),/LIVE_FORBIDDEN/);
 await assert.rejects(b.command('viewer',{t:'live_join',id,invite:'a'.repeat(48)}),/Invalid share code/);
 assert.equal((await b.command('viewer',{t:'live_join',id,invite})).role,'viewer');
 assert.equal((await second(id,1,'viewer','PUT',EMPTY_ZIP)).status,403);
 await b.command('owner',{t:'live_role',id,login:'viewer',role:'editor'});
 const concurrent=await Promise.all([request(id,1,'owner','PUT',EMPTY_ZIP),second(id,1,'viewer','PUT',EMPTY_ZIP)]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);for(const r of concurrent)await r.arrayBuffer();
 assert.equal((await b.command('owner',{t:'live_status',id})).revision,2);
 const invalid=await second(id,2,'owner','PUT',Buffer.alloc(22,0x55));assert.equal(invalid.status,422);await invalid.arrayBuffer();
 assert.equal((await a.command('owner',{t:'live_status',id})).revision,2);
 const rolled=await b.command('owner',{t:'live_rollback',id,revision:1,expectedRevision:2});
 assert.equal(rolled.revision,3);assert.equal(rolled.history[0].rolledBackFrom,1);
 const manifest=(await b.readIndex()).index;assert.equal(manifest.packs[id].history[0].object,manifest.packs[id].history[2].object);
 // Commit succeeds at storage then response is lost. No deletion of the
 // published object and no fake success to the HTTP caller.
 bucket.failAfterWrite((key,bytes)=>key===INDEX&&JSON.parse(bytes).packs[id]?.revision===4);
 const uncertain=await second(id,3,'owner','PUT',EMPTY_ZIP);assert.equal(uncertain.status,503);await uncertain.arrayBuffer();
 assert.equal((await a.command('owner',{t:'live_status',id})).revision,4);
 response=await request(id,4,'owner');assert.equal(response.status,200);await response.arrayBuffer();
 for(let revision=4;revision<7;revision++){const r=await request(id,revision,'owner','PUT',EMPTY_ZIP);assert.equal(r.status,200);await r.arrayBuffer()}
 await b.reap();
 const final=(await b.readIndex()).index,p=final.packs[id];assert.equal(p.history.length,5);assert.equal(p.revision,7);
 for(const h of p.history)assert.ok(bucket.objects.has(h.object));
 const head=p.history[0].object;bucket.objects.delete(head);
 assert.equal((await a.command('owner',{t:'live_status',id})).snapshotAvailable,false);
 assert.equal((await request(id,7,'owner')).status,404);
 await assert.rejects(a.command('owner',{t:'live_status',id:'f'.repeat(32)}),/LIVE_PACK_MISSING/);
 bucket.setOffline(true);
 await assert.rejects(a.command('owner',{t:'live_status',id}),/LIVE_STORAGE_UNAVAILABLE/);
 bucket.setOffline(false);assert.equal((await a.command('owner',{t:'live_status',id})).revision,7);
});
test('free aggregate reservation cap is enforced before new snapshot bytes are accepted',async t=>{
 const bucket=fakeBucket(),service=createBlobLive(opts(bucket));await service.prepare();
 const {id}=await service.command('owner',{t:'live_create',...profile});
 let remaining=TOTAL;
 await service.change(index=>{for(let n=0;remaining>0;n++){
   const packId=n.toString(16).padStart(32,'0'),amount=Math.min(PER_FILE,remaining);remaining-=amount;
   index.objects[PREFIX+'objects/'+packId+'/'+'b'.repeat(32)+'.zip']={packId,bytes:amount,state:'reserved',expires:Date.now()+3600000};
 }});
 const request=await listen(t,service),result=await request(id,0,'owner','PUT',EMPTY_ZIP);
 assert.equal(result.status,413);await result.arrayBuffer();
 assert.equal((await service.command('owner',{t:'live_status',id})).revision,0);
 assert.equal([...bucket.objects.keys()].filter(k=>k!==INDEX).length,0);
});
test('migration imports exact IDs/invite/roles/history, is idempotent and keeps every source file',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-blob-migrate-test-'));
 t.after(async()=>{assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-blob-migrate-test-/);await fs.rm(dir,{recursive:true,force:true})});
 const id='a'.repeat(32),folder=path.join(dir,id),source={...profile,id,owner:'owner',invite:'b'.repeat(48),members:[{login:'viewer',role:'editor'}],revision:2,history:[{revision:2,author:'owner'},{revision:1}]};
 await fs.mkdir(folder);await fs.writeFile(path.join(folder,'pack.json'),JSON.stringify(source));for(const n of [1,2])await fs.writeFile(path.join(folder,'snapshot-'+n+'.zip'),EMPTY_ZIP);
 // An unreferenced file stays in source; it is not blindly published or deleted.
 await fs.writeFile(path.join(folder,'snapshot-3.zip'),EMPTY_ZIP);
 const plan=await inspectLegacyTree(dir);assert.equal(plan.packs.length,1);assert.equal(plan.bytes,44);
 const bucket=fakeBucket(),backend=createBlobLive(opts(bucket));
 assert.deepEqual(await migrateLegacyTree(backend,plan),{imported:1,skipped:0});
 assert.deepEqual(await migrateLegacyTree(backend,plan),{imported:0,skipped:1});
 const restored=createBlobLive({...opts(bucket),bootstrap:false});await restored.prepare();
 const view=await restored.command('owner',{t:'live_history',id});
 assert.equal(view.invite,source.invite);assert.equal(view.members[0].role,'editor');assert.equal(view.revision,2);assert.equal(view.history.length,2);
 assert.deepEqual(await fs.readdir(folder),['pack.json','snapshot-1.zip','snapshot-2.zip','snapshot-3.zip']);
 assert.equal(await fs.readFile(path.join(folder,'pack.json'),'utf8'),JSON.stringify(source));
});
