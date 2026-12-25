const test=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const crypto=require('node:crypto');const {once}=require('node:events');const {createBlobLive,INDEX}=require('./live-packs-blob');const A=require('./admin-state');
const EMPTY_ZIP=Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)]);
const actor='apanel-'+('a'.repeat(24));const id=()=>crypto.randomBytes(16).toString('hex');
function fakeBucket(){
 const objects=new Map();let seq=0,hold=null,lose=false;const error=code=>Object.assign(Error(code),{code});const metadata=(key,o)=>({path:key,etag:o.etag,size:o.bytes.length,metadata:o.metadata||{}});
 return {objects,
  holdObject(){let release,arrive;const arrived=new Promise(r=>arrive=r),wait=new Promise(r=>release=r);hold={arrive,wait};return {arrived,release}},
  loseIndexAck(){lose=true},
  async publicUrl(){return undefined},async list(){return {blobs:[...objects.keys()].slice(0,1).map(path=>({path}))}},
  async get(key){const o=objects.get(key);if(!o)throw error('not_found');return {...metadata(key,o),body:new Response(o.bytes).body}},
  async info(key){const o=objects.get(key);if(!o)throw error('not_found');return metadata(key,o)},
  async put(key,body,options={}){
   const bytes=typeof body==='string'?Buffer.from(body):Buffer.from(await new Response(body).arrayBuffer());
   if(key!==INDEX&&hold){const pending=hold;hold=null;pending.arrive();await pending.wait;}
   const previous=objects.get(key);if(options.allowOverwrite===false&&previous)throw error('already_exists');if(options.ifUnchanged&&options.ifUnchanged!==previous?.etag)throw error('conflict');
   const o={bytes,etag:String(++seq),metadata:options.metadata};objects.set(key,o);if(key===INDEX&&lose){lose=false;throw error('request_failed')}return metadata(key,o);
  },async del(key){objects.delete(key)},
 };
}
const opts=(bucket,clock=Date.now)=>({bucket,authenticate:h=>['owner','viewer','third'].includes(h)?h:null,deliver:()=>{},bootstrap:true,clock});
const profile={name:'Fixture only',version:'1.21.4',loader:'fabric',clientKey:'fixture-create'};
async function listen(t,service){const server=http.createServer((req,res)=>{void service.http(req,res,req.url.split('/')[1])});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(r=>{server.close(r);server.closeAllConnections()}));const base='http://127.0.0.1:'+server.address().port;return async(id,revision,user,method='GET',body)=>{const response=await fetch(`${base}/${id}/snapshot`,{method,headers:{authorization:user,'x-pack-revision':String(revision)},...(body?{body}:{})});const bytes=Buffer.from(await response.arrayBuffer());return {status:response.status,bytes}};}
async function change(service,kind,target,params={}){const {index}=await service.readIndex();const action=A.validateAction({kind,target,params,reason:'fixture only',expectedRevision:A.revision(index,'pack',kind.startsWith('pack.')?target:undefined)});return service.adminCommit(action,actor,id(),Date.now());}
test('Blob pack freeze CAS rejects in-flight final publish, preserves committed archive/readers across restart, unfreeze is reversible', {timeout:20000},async t=>{
 let now=Date.now();const bucket=fakeBucket(),service=createBlobLive(opts(bucket,()=>now));await service.prepare();const transfer=await listen(t,service);
 let p=await service.command('owner',{t:'live_create',...profile});assert.equal((await transfer(p.id,0,'owner','PUT',EMPTY_ZIP)).status,200);
 p=await service.command('owner',{t:'live_status',id:p.id});await service.command('viewer',{t:'live_join',id:p.id,invite:p.invite});
 const before=(await service.readIndex()).index,old=before.packs[p.id].history[0].object;assert.equal(before.packs[p.id].revision,1);
 const hold=bucket.holdObject();const pending=transfer(p.id,1,'owner','PUT',EMPTY_ZIP);await hold.arrived;
 const receipt=await change(service,'pack.freeze',p.id);assert.equal(receipt.after,true);assert.equal(receipt.store,'pack');hold.release();assert.equal((await pending).status,423);
 let current=(await service.readIndex()).index;assert.equal(current.packs[p.id].revision,1);assert.equal(current.packs[p.id].history[0].object,old);assert.equal(current.objects[old].state,'live');assert(bucket.objects.has(old));assert.equal(current.admin.audit[0].kind,'pack.freeze');
 const got=await transfer(p.id,1,'viewer');assert.equal(got.status,200);assert.deepEqual(got.bytes,EMPTY_ZIP);
 assert.equal((await service.command('viewer',{t:'live_status',id:p.id})).storageWritable,false);
 await assert.rejects(service.command('owner',{t:'live_role',id:p.id,login:'viewer',role:'editor'}),/LIVE_FEATURE_DISABLED/);
 await assert.rejects(service.command('third',{t:'live_join',id:p.id,invite:p.invite}),/LIVE_FEATURE_DISABLED/);
 const restarted=createBlobLive(opts(bucket,()=>now));await restarted.prepare();assert.equal((await restarted.command('owner',{t:'live_status',id:p.id})).storageWritable,false);assert.equal((await restarted.adminInspect(p.id)).headSnapshotStatus,'verified');
 await change(restarted,'pack.unfreeze',p.id);current=(await restarted.readIndex()).index;assert.equal(current.admin.audit.length,2);assert.equal(current.admin.audit[0].kind,'pack.unfreeze');assert.equal((await restarted.command('owner',{t:'live_status',id:p.id})).storageWritable,true);assert(bucket.objects.has(old));
 // The ambiguous abandoned upload reservation remains charged until existing
 // lease/retention cleanup runs; no committed revision was deleted.
 assert(Object.values(current.objects).some(o=>o.state==='reserved'));
 now+=3600001;await restarted.reap();assert(bucket.objects.has(old));
});
test('granular pack flags enforce existing read/idempotent behavior and audit shares exact CAS, lost ACK does not repeat', {timeout:20000},async t=>{
 const bucket=fakeBucket(),service=createBlobLive(opts(bucket));await service.prepare();const transfer=await listen(t,service);
 let p=await service.command('owner',{t:'live_create',...profile});assert.equal((await transfer(p.id,0,'owner','PUT',EMPTY_ZIP)).status,200);p=await service.command('owner',{t:'live_status',id:p.id});await service.command('viewer',{t:'live_join',id:p.id,invite:p.invite});
 await change(service,'flag.set','packCreation',{enabled:false});assert.equal((await service.command('owner',{t:'live_create',...profile})).id,p.id);await assert.rejects(service.command('owner',{t:'live_create',...profile,clientKey:'another'}),/LIVE_FEATURE_DISABLED/);
 await change(service,'flag.set','packJoin',{enabled:false});assert.equal((await service.command('viewer',{t:'live_join',id:p.id,invite:p.invite})).role,'viewer');await assert.rejects(service.command('third',{t:'live_join',id:p.id,invite:p.invite}),/LIVE_FEATURE_DISABLED/);
 await change(service,'flag.set','packWrites',{enabled:false});assert.equal((await transfer(p.id,1,'owner','PUT',EMPTY_ZIP)).status,423);assert.equal((await transfer(p.id,1,'viewer')).status,200);assert.equal((await service.command('owner',{t:'live_status',id:p.id})).storageWritable,false);
 const {index}=await service.readIndex();assert.equal(index.admin.audit.length,3);const action=A.validateAction({kind:'flag.set',target:'packWrites',expectedRevision:A.revision(index,'pack'),params:{enabled:true},reason:'fixture only'});const receiptId=id();bucket.loseIndexAck();await assert.rejects(service.adminCommit(action,actor,receiptId,Date.now()),/LIVE_STORAGE_UNAVAILABLE/);
 const after=(await service.readIndex()).index;assert.equal(after.admin.audit.length,4);assert.equal(after.admin.audit[0].id,receiptId);assert.equal(A.flag(after,'pack','packWrites'),true);await assert.rejects(service.adminCommit(action,actor,receiptId,Date.now()),/ADMIN_STATE_CHANGED/);assert.equal((await service.readIndex()).index.admin.audit.length,4);
});
