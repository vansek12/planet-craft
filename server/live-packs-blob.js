// Durable shared packs for an explicitly configured PRIVATE Upstash Blob bucket.
// The existing friends/account Redis key is never touched by this backend.
// Authoritative metadata lives in one small ETag-CAS index. Snapshot bytes
// are immutable objects; nothing is visible before a successful index commit.
const crypto=require('node:crypto');
const admin=require('./admin-state');
const fs=require('node:fs/promises');
const nativeFs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const PREFIX='pc-live/v1/';
const INDEX=PREFIX+'index.json';
const ID=/^[a-f0-9]{32}$/;
const INVITE=/^[a-f0-9]{48}$/;
const OBJECT=/^pc-live\/v1\/objects\/[a-f0-9]{32}\/[a-f0-9]{32}\.zip$/;
const SHA=/^[a-f0-9]{64}$/;
const LOADERS=new Set(['vanilla','fabric','forge','quilt','neoforge','forgeoptifine','optifine']);
const PER_FILE=128*1024*1024,TOTAL=800_000_000,INDEX_LIMIT=1_000_000,MAX_PACKS=200,HISTORY=5,LEASE=60*60*1000;
const MAX_PACKS_PER_OWNER=16;
const unavailable=()=>Error('LIVE_STORAGE_UNAVAILABLE');
const conflict=()=>Error('LIVE_CONFLICT');
const quota=()=>Error('LIVE_SERVER_LIMIT');
const missing=()=>Error('LIVE_SNAPSHOT_MISSING');
const randomId=()=>crypto.randomBytes(16).toString('hex');
const dict=value=>value&&typeof value==='object'&&!Array.isArray(value);
const role=(p,u)=>p.owner===u?'owner':p.members.find(m=>m.login===u)?.role;
const mayWrite=(p,u)=>['owner','editor'].includes(role(p,u));
const safeInt=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const bounded=(task,ms=20000)=>{let timer;return Promise.race([Promise.resolve(task),new Promise((_,reject)=>{timer=setTimeout(()=>reject(unavailable()),ms)})]).finally(()=>clearTimeout(timer));};
const absent=e=>e?.code==='not_found';
const casConflict=e=>['already_exists','conflict'].includes(e?.code);
const quotaError=e=>['too_large','rate_limited','quota_exceeded','storage_limit'].includes(e?.code)||e?.status===413||e?.status===429;
const providerError=e=>quotaError(e)?quota():unavailable();
const freshIndex=()=>({schema:1,packs:{},objects:{}});
function assertPack(p,id){
 if(!dict(p)||p.id!==id||!ID.test(id)||typeof p.owner!=='string'||!p.owner||
 !INVITE.test(p.invite||'')||typeof p.name!=='string'||p.name.length>48||
 !/^[\w.-]{1,32}$/.test(p.version||'')||!LOADERS.has(p.loader)||!safeInt(p.revision)||
 !Array.isArray(p.members)||p.members.length>100||p.members.some(m=>!m||typeof m.login!=='string'||!['viewer','editor'].includes(m.role))||
 !Array.isArray(p.history)||p.history.length>HISTORY)throw unavailable();
 if((p.revision===0&&p.history.length)||(p.revision>0&&p.history[0]?.revision!==p.revision))throw unavailable();
 const revisions=new Set();
 for(const h of p.history){
  if(!h||!safeInt(h.revision,1)||h.revision>p.revision||revisions.has(h.revision)||!OBJECT.test(h.object||''))throw unavailable();
  revisions.add(h.revision);
 }
}
function references(index){return new Set(Object.values(index.packs).flatMap(p=>p.history.map(h=>h.object)))}
function validateIndex(index){
 if(index?.schema!==1||!dict(index.packs)||!dict(index.objects)||Object.keys(index.packs).length>MAX_PACKS)throw unavailable();
 for(const [id,p] of Object.entries(index.packs))assertPack(p,id);
 for(const [key,o] of Object.entries(index.objects)){
  if(!OBJECT.test(key)||!dict(o)||!ID.test(o.packId||'')||!key.startsWith(PREFIX+'objects/'+o.packId+'/')||
     !safeInt(o.bytes,22)||o.bytes>PER_FILE||!['reserved','live','retired'].includes(o.state)||
     (o.state==='reserved'&&!safeInt(o.expires,1))||(o.state==='live'&&!SHA.test(o.sha256||'')))throw unavailable();
 }
 for(const p of Object.values(index.packs))for(const h of p.history){
  const o=index.objects[h.object];
  if(!o||o.state!=='live'||o.packId!==p.id)throw unavailable();
 }
 if(Object.values(index.objects).reduce((sum,o)=>sum+o.bytes,0)>TOTAL)throw unavailable();
 admin.validateAdmin(index,'pack');
 return index;
}
function encoded(index){
 const payload=JSON.stringify(validateIndex(index));if(Buffer.byteLength(payload)>INDEX_LIMIT)throw quota();return payload;
}
function getPack(index,id){if(!ID.test(id||''))throw Error('LIVE_INVALID_ID');const p=index.packs[id];if(!p)throw Error('LIVE_PACK_MISSING');return p}
function knownHistory(p,revision){return p.history.find(h=>h.revision===revision)}
function writablePack(index,p){return admin.flag(index,'pack','packWrites')&&!admin.moderation(index,'pack',p.id)}
function requirePackFlag(index,key,p){if(!admin.flag(index,'pack',key)||(p&&admin.moderation(index,'pack',p.id)))throw Error('LIVE_FEATURE_DISABLED')}
function view(p,user,available=p.revision>0,writable=true){
 if(!role(p,user))throw Error('LIVE_FORBIDDEN');
 return {id:p.id,name:p.name,version:p.version,loader:p.loader,revision:p.revision,role:role(p,user),owner:p.owner,
  snapshotAvailable:available,storageWritable:writable,...(p.owner===user?{invite:p.invite,members:p.members}: {})};
}
function publicHistory(p,index){return p.history.map(({object,...h})=>({...h,bytes:index.objects[object].bytes}))}
function growHistory(index,pack,entry){
 pack.revision=entry.revision;pack.history=[entry,...pack.history].slice(0,HISTORY);
 const used=references(index);
 // Retire only snapshots already dropped by the existing five-revision
 // retention rule. Never delete an archive still mentioned by any revision.
 for(const [key,o] of Object.entries(index.objects))if(o.state==='live'&&!used.has(key))o.state='retired';
}
// Reject obviously malformed ZIPs before publishing a new revision. Native
// extraction additionally verifies every file/path/CRC and expanded size.
async function zipShape(file,size){
 if(!safeInt(size,22))throw Error('LIVE_ARCHIVE_INVALID');
 const handle=await fs.open(file,'r');
 try{
  const tail=Buffer.alloc(Math.min(size,65557));await handle.read(tail,0,tail.length,size-tail.length);
  let e=-1;for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){e=i;break}
  if(e<0||tail.readUInt16LE(e+4)!==0||tail.readUInt16LE(e+6)!==0)throw Error('LIVE_ARCHIVE_INVALID');
  const count=tail.readUInt16LE(e+10),centralSize=tail.readUInt32LE(e+12),start=tail.readUInt32LE(e+16),stop=size-tail.length+e;
  if(count>2000||tail.readUInt16LE(e+8)!==count||start+centralSize!==stop)throw Error('LIVE_ARCHIVE_INVALID');
  let cursor=start,expanded=0;const names=new Set(),header=Buffer.alloc(46),decoder=new TextDecoder('utf-8',{fatal:true});
  for(let n=0;n<count;n++){
   if(cursor+46>stop||(await handle.read(header,0,46,cursor)).bytesRead!==46||header.readUInt32LE(0)!==0x02014b50)throw Error('LIVE_ARCHIVE_INVALID');
   const length=header.readUInt16LE(28),extra=header.readUInt16LE(30),comment=header.readUInt16LE(32);
   const name=Buffer.alloc(length);expanded+=header.readUInt32LE(24);
   if(!length||length>1024||cursor+46+length+extra+comment>stop||header.readUInt32LE(42)>=start||expanded>1024*1024*1024||
      header.readUInt16LE(34)!==0||(header.readUInt16LE(8)&1))throw Error('LIVE_ARCHIVE_INVALID');
   await handle.read(name,0,length,cursor+46);
   let text;try{text=decoder.decode(name)}catch{throw Error('LIVE_ARCHIVE_INVALID')}
   const [folder,filename,...rest]=text.split('/');
   if(rest.length||!filename||/[\\<>:"|?*\x00-\x1f]/.test(filename)||filename.startsWith('.')||filename.includes('..')||
     !((folder==='mods'&&/\.jar(?:\.disabled)?$/i.test(filename))||(['resourcepacks','shaderpacks'].includes(folder)&&/\.zip(?:\.disabled)?$/i.test(filename)))||
     names.has(text.toLowerCase()))throw Error('LIVE_ARCHIVE_INVALID');
   names.add(text.toLowerCase());cursor+=46+length+extra+comment;
  }
  if(cursor!==stop)throw Error('LIVE_ARCHIVE_INVALID');
 }finally{await handle.close()}
}
async function temporary(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-live-blob-'));const file=path.join(dir,'snapshot.zip');
 return {file,cleanup:async()=>{await fs.unlink(file).catch(()=>{});await fs.rmdir(dir).catch(()=>{})}};
}
async function stage(stream,file,length){
 let bytes=0;const hash=crypto.createHash('sha256');
 await pipeline(stream,new Transform({transform(chunk,_,done){bytes+=chunk.length;if(bytes>length)return done(Error('LIVE_ARCHIVE_INVALID'));hash.update(chunk);done(null,chunk)}}),
  nativeFs.createWriteStream(file,{flags:'wx',mode:0o600}),{signal:AbortSignal.timeout(750000)});
 if(bytes!==length)throw Error('LIVE_ARCHIVE_INVALID');
 return hash.digest('hex');
}
function createBlobLive({bucket,authenticate,deliver,bootstrap=false,clock=Date.now}){
 let checkedPrivate=false,ready=false,initializing=null,cleaning=false,downloads=0,uploads=0;
 const activeLocal=new Set();
 async function checkPrivate(){
  if(checkedPrivate)return;
  // Never publish through a public bucket, even with a wrong token.
  try{if(await bounded(bucket.publicUrl(INDEX)))throw unavailable();checkedPrivate=true}catch{throw unavailable()}
 }
 async function readIndex(optional=false){
  await checkPrivate();
  let download;
  try{download=await bounded(bucket.get(INDEX))}
  catch(e){if(optional&&absent(e))return null;ready=false;throw providerError(e)}
  if(!download.etag||!safeInt(download.size)||download.size>INDEX_LIMIT){ready=false;await download.body?.cancel().catch(()=>{});throw unavailable()}
  try{
   const body=await bounded(new Response(download.body).text());
   if(Buffer.byteLength(body)>INDEX_LIMIT)throw unavailable();
   const index=validateIndex(JSON.parse(body));ready=true;return {index,etag:download.etag};
  }catch{ready=false;throw unavailable()}
 }
 async function prepare(){
  if(initializing)return initializing;
  initializing=(async()=>{
   const stored=await readIndex(true);if(stored)return stored.index;
   // Initialization is explicit and allowed only on an entirely empty bucket.
   // Missing metadata in a nonempty bucket must NEVER produce an empty index.
   if(!bootstrap)throw unavailable();
   const list=await bounded(bucket.list({limit:1})).catch(e=>{throw providerError(e)});
   if(list.blobs.length||list.cursor)throw unavailable();
   try{await bounded(bucket.put(INDEX,encoded(freshIndex()),{allowOverwrite:false,cache:'no-store',contentType:'application/json'}))}
   catch(e){if(!casConflict(e))throw providerError(e)}
   return (await readIndex()).index;
  })().finally(()=>{initializing=null});
  return initializing;
 }
 async function change(fn){
  for(let attempt=0;attempt<4;attempt++){
   const {index,etag}=await readIndex();
   const result=fn(index);
   if(result?.unchanged)return result.value;
   const payload=encoded(index);
   try{
    await bounded(bucket.put(INDEX,payload,{ifUnchanged:etag,cache:'no-store',contentType:'application/json'}));
    ready=true;return result?.value;
   }catch(e){if(casConflict(e))continue;ready=false;throw providerError(e)}
  }
  throw conflict();
 }
 async function hasSnapshot(index,p,revision=p.revision){
  if(!revision)return false;
  const h=knownHistory(p,revision),o=h&&index.objects[h.object];
  if(!o)return false;
  try{
   const info=await bounded(bucket.info(h.object));
   if(info.size!==o.bytes||info.metadata?.sha256!==o.sha256)throw unavailable();
   return true;
  }catch(e){if(absent(e))return false;throw providerError(e)}
 }
 function push(p,available=p.revision>0,writable=true){
  for(const u of [p.owner,...p.members.map(m=>m.login)])try{deliver(u,{t:'live_changed',pack:view(p,u,available,writable)})}catch{}
 }
 async function reap(){
  if(cleaning)return;cleaning=true;
  try{
   const {index}=await readIndex();
   const expired=Object.entries(index.objects).filter(([key,o])=>o.state==='reserved'&&o.expires<clock()&&!activeLocal.has(key)).map(([key])=>key);
   if(expired.length)await change(doc=>{for(const key of expired){const o=doc.objects[key];if(o?.state==='reserved'&&o.expires<clock()&&!activeLocal.has(key))o.state='retired'}});
   const current=expired.length?(await readIndex()).index:index;
   const retired=Object.entries(current.objects).filter(([,o])=>o.state==='retired').slice(0,4);
   for(const [key] of retired){
    // Retired objects cannot be reused by an upload, rollback or migration.
    // No bytes are released from the quota until delete has actually succeeded.
    await bounded(bucket.del(key));
    await change(doc=>{if(doc.objects[key]?.state==='retired'&&!references(doc).has(key))delete doc.objects[key]});
   }
  }catch{}finally{cleaning=false}
 }
 function currentGuard(current){if(!current())throw Error('LIVE_AUTH_REQUIRED')}
 async function command(user,m,{current=()=>true}={}){
  currentGuard(current);
  if(m.t==='live_create'){
   if(typeof m.name!=='string'||!/^[\w.-]{1,32}$/.test(m.version||'')||!LOADERS.has(m.loader))throw Error('Invalid pack settings');
   const creation=typeof m.clientKey==='string'&&/^[\w-]{1,64}$/.test(m.clientKey)?m.clientKey:null;
   const id=randomId(),invite=crypto.randomBytes(24).toString('hex');
   const {pack,index}=await change(index=>{
    currentGuard(current);
    const existing=creation&&Object.values(index.packs).find(p=>p.owner===user&&p.creation===creation);
    if(existing)return {unchanged:true,value:{pack:existing,index}};
    requirePackFlag(index,'packCreation');
    // New creations only: keep old packs, retries, reads and existing memberships intact.
    const packs=Object.values(index.packs);
    if(packs.length>=MAX_PACKS||packs.filter(p=>p.owner===user).length>=MAX_PACKS_PER_OWNER)throw quota();
    const p={id,invite,owner:user,members:[],revision:0,history:[],creation,name:m.name.trim().slice(0,48)||'Minecraft',version:m.version,loader:m.loader};
    index.packs[id]=p;return {value:{pack:p,index}};
   });
   // Retrying creation is a read of the same authenticated owner's pack.
   // A valid revision number alone is not proof its archive still exists.
   const available=await hasSnapshot(index,pack);currentGuard(current);
   return view(pack,user,available,writablePack(index,pack));
  }
  const {index}=await readIndex(),p=getPack(index,m.id);
  if(m.t==='live_join'){
   if(typeof m.invite!=='string'||!INVITE.test(m.invite)||!crypto.timingSafeEqual(Buffer.from(p.invite),Buffer.from(m.invite))||!p.revision)throw Error('Invalid share code');
   if(!await hasSnapshot(index,p))throw missing();
   const updated=await change(doc=>{
    currentGuard(current);const next=getPack(doc,p.id);
    if(next.revision!==p.revision||next.invite!==p.invite)throw conflict();
    if(role(next,user))return {unchanged:true,value:{pack:next,index:doc}};
    requirePackFlag(doc,'packJoin',next);
    if(next.members.length>=100)throw Error('Shared pack is full');
    next.members.push({login:user,role:'viewer'});return {value:{pack:next,index:doc}};
   });push(updated.pack,updated.pack.revision>0,writablePack(updated.index,updated.pack));return view(updated.pack,user,updated.pack.revision>0,writablePack(updated.index,updated.pack));
  }
  if(!role(p,user))throw Error('LIVE_FORBIDDEN');
  if(m.t==='live_status'||m.t==='live_history'){
   const available=await hasSnapshot(index,p);
   return {...view(p,user,available,writablePack(index,p)),...(m.t==='live_history'?{history:publicHistory(p,index)}:{})};
  }
  if(p.owner!==user)throw Error('LIVE_FORBIDDEN');
  if(m.t==='live_role'){
   requirePackFlag(index,'packWrites',p);
   if(!['viewer','editor'].includes(m.role))throw Error('Invalid pack role');
   if(!p.members.some(x=>x.login===m.login))throw Error('Invalid pack role');
   const available=await hasSnapshot(index,p);
   const updated=await change(doc=>{
    currentGuard(current);const next=getPack(doc,p.id);if(next.owner!==user)throw Error('LIVE_FORBIDDEN');
    // Availability was inspected for this exact revision, not a concurrent
    // publisher's newer head. Ask the owner to refresh instead of lying.
    if(next.revision!==p.revision)throw conflict();
    requirePackFlag(doc,'packWrites',next);
    const member=next.members.find(x=>x.login===m.login);if(!member)throw Error('Invalid pack role');
    if(member.role===m.role)return {unchanged:true,value:next};
    member.role=m.role;return {value:next};
   });push(updated,available);return view(updated,user,available);
  }
  if(m.t==='live_rollback'){
   requirePackFlag(index,'packWrites',p);
   const old=knownHistory(p,m.revision);
   if(m.expectedRevision!==p.revision)throw conflict();
   if(!old||m.revision===p.revision||!await hasSnapshot(index,p,m.revision))throw missing();
   const updated=await change(doc=>{
    currentGuard(current);const next=getPack(doc,p.id);
    if(next.owner!==user)throw Error('LIVE_FORBIDDEN');
    requirePackFlag(doc,'packWrites',next);
    if(next.revision!==p.revision||Object.values(doc.objects).some(o=>o.packId===p.id&&o.state==='reserved'&&o.expires>=clock()))throw conflict();
    if(knownHistory(next,m.revision)?.object!==old.object)throw missing();
    growHistory(doc,next,{revision:next.revision+1,author:user,timestamp:clock(),object:old.object,rolledBackFrom:m.revision});
    return {value:{pack:next,index:doc}};
   });push(updated.pack);void reap();return {...view(updated.pack,user),history:publicHistory(updated.pack,updated.index)};
  }
  throw Error('Unknown share command');
 }
 async function putFile(key,file,bytes,sha256){
  const stream=nativeFs.createReadStream(file);
  try{
   const result=await bounded(bucket.put(key,Readable.toWeb(stream),{size:bytes,maxSize:PER_FILE,contentType:'application/zip',
    allowOverwrite:false,sha256,multipart:false,metadata:{sha256},cache:'no-store'}),780000);
   if(result.size!==bytes)throw unavailable();
  }finally{stream.destroy()}
 }
 async function http(req,res,id){
  const fail=status=>{if(!res.headersSent&&!res.destroyed){res.writeHead(status);res.end()}};
  const user=authenticate(req.headers.authorization);if(!user){fail(401);return}
  let local=null,reserved=null,attempted=false,committed=false,uploading=false,downloading=false;
  try{
   const {index}=await readIndex(),p=index.packs[id];if(!p||!role(p,user)){fail(403);return}
   const revision=Number(req.headers['x-pack-revision']);
   if(revision!==p.revision){fail(409);return}
   if(req.method==='GET'){
    if(!revision){fail(409);return}if(downloads>=2){fail(503);return}
    const h=knownHistory(p,revision),o=h&&index.objects[h.object];if(!o){fail(404);return}
    downloading=true;downloads++;local=await temporary();
    let download;try{download=await bounded(bucket.get(h.object))}catch(e){if(absent(e)){fail(404);return}throw providerError(e)}
    if(download.size!==o.bytes||download.metadata?.sha256!==o.sha256){await download.body?.cancel().catch(()=>{});throw unavailable()}
    const sha256=await stage(Readable.fromWeb(download.body),local.file,o.bytes);
    if(sha256!==o.sha256)throw unavailable();
    const latest=(await readIndex()).index,active=latest.packs[id];
    if(authenticate(req.headers.authorization)!==user){fail(401);return}
    if(!active||!role(active,user)){fail(403);return}
    if(active.revision!==revision||knownHistory(active,revision)?.object!==h.object){fail(409);return}
    if(res.destroyed)return;
    res.writeHead(200,{'Content-Type':'application/zip','Content-Length':o.bytes,'Cache-Control':'no-store'});
    await pipeline(nativeFs.createReadStream(local.file),res);return;
   }
   if(req.method!=='PUT'){fail(405);return}
   if(!mayWrite(p,user)){fail(403);return}
   requirePackFlag(index,'packWrites',p);
   const bytes=Number(req.headers['content-length']);
   if(!safeInt(bytes,22)||bytes>PER_FILE){fail(413);return}
   if(uploads>=1){fail(409);return}
   uploading=true;uploads++;await reap();
   const key=PREFIX+'objects/'+id+'/'+randomId()+'.zip';
   // Charge the bytes to the global CAS ledger BEFORE accepting the upload.
   await change(doc=>{
    const active=getPack(doc,id);
    if(authenticate(req.headers.authorization)!==user||!mayWrite(active,user))throw Error('LIVE_FORBIDDEN');
    requirePackFlag(doc,'packWrites',active);
    if(active.revision!==revision||Object.values(doc.objects).some(o=>o.packId===id&&o.state==='reserved'&&o.expires>=clock()))throw conflict();
    if(Object.values(doc.objects).reduce((n,o)=>n+o.bytes,0)+bytes>TOTAL)throw quota();
    doc.objects[key]={packId:id,bytes,state:'reserved',expires:clock()+LEASE};return {value:key};
   });
   reserved=key;activeLocal.add(key);local=await temporary();
   const sha256=await stage(req,local.file,bytes);await zipShape(local.file,bytes);
   attempted=true;await putFile(key,local.file,bytes,sha256);
   const updated=await change(doc=>{
    const active=getPack(doc,id),o=doc.objects[key];
    if(authenticate(req.headers.authorization)!==user||!mayWrite(active,user))throw Error('LIVE_FORBIDDEN');
    requirePackFlag(doc,'packWrites',active);
    if(active.revision!==revision||!o||o.state!=='reserved'||o.expires<=clock())throw conflict();
    Object.assign(o,{state:'live',sha256});delete o.expires;
    growHistory(doc,active,{revision:revision+1,author:user,timestamp:clock(),object:key});return {value:active};
   });
   committed=true;
   if(!res.destroyed){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(view(updated,user)))}
   push(updated);void reap();
  }catch(e){
   const code=e?.message;
   if(res.headersSent){res.destroy();return}
   fail(code==='LIVE_SERVER_LIMIT'||quotaError(e)?413:code==='LIVE_CONFLICT'?409:code==='LIVE_FEATURE_DISABLED'?423:code==='LIVE_FORBIDDEN'?403:code==='LIVE_AUTH_REQUIRED'?401:code==='LIVE_ARCHIVE_INVALID'?422:503);
  }finally{
   if(reserved){
    activeLocal.delete(reserved);
    // If upload was attempted or publication acknowledgement was lost, its
    // object may exist and/or be committed. Keep the reservation until it can
    // be reconciled, rather than deleting on an ambiguous error.
    if(!attempted&&!committed)try{await change(doc=>{if(doc.objects[reserved]?.state==='reserved')delete doc.objects[reserved]})}catch{}
   }
   if(uploading)uploads--;if(downloading)downloads--;
   await local?.cleanup();
  }
 }
 // Administrative views expose only metadata via server projections. Frozen
 // state, global pack flags and receipt are one ETag-CAS index transaction.
 async function adminInspect(id){
  const {index}=await readIndex();const p=index.packs[id];
  if(!p)throw new admin.AdminError(404,'ADMIN_NOT_FOUND');
  let headSnapshotStatus='none';
  if(p.revision)try{headSnapshotStatus=await hasSnapshot(index,p)?'verified':'missing'}catch{headSnapshotStatus='unavailable'}
  return {index,headSnapshotStatus};
 }
 async function adminCommit(action,actorKeyId,id,now){
  // Only announce a verified existing head. The revision is bound by the
  // prepared action and CAS; never equate a nonzero revision with usable bytes.
  let available=false;
  if(action.kind.startsWith('pack.')){const {index}=await readIndex();const p=index.packs[action.target];if(p)try{available=await hasSnapshot(index,p)}catch{}}
  const result=await change(index=>({value:{receipt:admin.applyAction(index,action,actorKeyId,id,now),index}}));
  const target=result.index.packs[action.target];
  if(target)push(target,available,writablePack(result.index,target));
  return result.receipt;
 }
 return {command,http,prepare,readIndex,adminInspect,adminCommit,change,putFile,reap,status:()=>({writable:ready,mode:ready?'private-blob':'blob-unavailable',verified:ready}),bucket};
}
module.exports={createBlobLive,zipShape,validateIndex,INDEX,PREFIX,PER_FILE,TOTAL,MAX_PACKS_PER_OWNER};
