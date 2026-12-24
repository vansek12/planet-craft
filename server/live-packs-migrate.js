// Explicit, non-destructive migration from a previously exported/local pack
// tree. Dry-run is default. Never reads the friends DB or any account token,
// never deletes/transforms source files and never overwrites an existing pack.
const fs=require('node:fs/promises');
const nativeFs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {createBlobLive,zipShape,PREFIX,PER_FILE,TOTAL}=require('./live-packs-blob');
const ID=/^[a-f0-9]{32}$/;
const INVITE=/^[a-f0-9]{48}$/;
const LOADERS=new Set(['vanilla','fabric','forge','quilt','neoforge','forgeoptifine','optifine']);
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const random=()=>crypto.randomBytes(16).toString('hex');
async function fileHash(file){
 const h=crypto.createHash('sha256');
 for await(const part of nativeFs.createReadStream(file))h.update(part);
 return h.digest('hex');
}
async function inspectLegacyTree(directory){
 const root=await fs.realpath(directory),entries=await fs.readdir(root,{withFileTypes:true}),packs=[];
 let bytes=0;
 for(const entry of entries){
  if(!ID.test(entry.name))continue;
  if(!entry.isDirectory())throw Error('LEGACY_INVALID_SOURCE');
  const folder=path.join(root,entry.name),manifest=path.join(folder,'pack.json');
  const stat=await fs.lstat(manifest);
  if(!stat.isFile()||stat.size>1_000_000)throw Error('LEGACY_INVALID_SOURCE');
  const source=JSON.parse(await fs.readFile(manifest,'utf8'));
  if(!source||source.id!==entry.name||typeof source.owner!=='string'||!source.owner||!INVITE.test(source.invite||'')||
    typeof source.name!=='string'||source.name.length>48||!/^[\w.-]{1,32}$/.test(source.version||'')||!LOADERS.has(source.loader)||
    !Number.isSafeInteger(source.revision)||source.revision<0||!Array.isArray(source.members)||source.members.length>100||
    source.members.some(m=>!m||typeof m.login!=='string'||!['viewer','editor'].includes(m.role)))throw Error('LEGACY_INVALID_SOURCE');
  const old=source.history||(source.revision?[{revision:source.revision}]:[]);
  if(!Array.isArray(old)||old.length>5||(source.revision===0&&old.length)||(source.revision>0&&old[0]?.revision!==source.revision))throw Error('LEGACY_INVALID_SOURCE');
  const revisions=new Set(),files=[];
  for(const record of old){
    const revision=record?.revision;
    if(!Number.isSafeInteger(revision)||revision<1||revision>source.revision||revisions.has(revision))throw Error('LEGACY_INVALID_SOURCE');
    revisions.add(revision);
    const file=path.join(folder,'snapshot-'+revision+'.zip'),st=await fs.lstat(file);
    if(!st.isFile()||st.size<22||st.size>PER_FILE)throw Error('LEGACY_FREE_QUOTA_OR_INVALID_SOURCE');
    await zipShape(file,st.size);
    files.push({file,bytes:st.size,sha256:await fileHash(file),revision,record});
    bytes+=st.size;if(bytes>TOTAL)throw Error('LEGACY_FREE_QUOTA_OR_INVALID_SOURCE');
  }
  packs.push({source,files,manifestHash:sha(JSON.stringify(source))});
 }
 if(packs.length>200)throw Error('LEGACY_FREE_QUOTA_OR_INVALID_SOURCE');
 return {packs,bytes};
}
async function migrateLegacyTree(backend,plan){
 await backend.prepare();await backend.reap();
 let imported=0,skipped=0;
 for(const {source,files,manifestHash} of plan.packs){
  const existing=(await backend.readIndex()).index.packs[source.id];
  if(existing){
   if(existing.migratedFrom!==manifestHash||existing.owner!==source.owner||existing.invite!==source.invite||existing.revision<source.revision)throw Error('LEGACY_PACK_CONFLICT');
   skipped++;continue;
  }
  const slots=files.map(f=>({...f,key:PREFIX+'objects/'+source.id+'/'+random()+'.zip'}));
  await backend.change(index=>{
   if(index.packs[source.id]||Object.values(index.objects).some(o=>o.packId===source.id&&o.state==='reserved'))throw Error('LEGACY_PACK_CONFLICT');
   if(Object.keys(index.packs).length>=200||Object.values(index.objects).reduce((sum,o)=>sum+o.bytes,0)+slots.reduce((sum,o)=>sum+o.bytes,0)>TOTAL)throw Error('LEGACY_FREE_QUOTA_OR_INVALID_SOURCE');
   for(const f of slots)index.objects[f.key]={packId:source.id,bytes:f.bytes,state:'reserved',expires:Date.now()+60*60*1000};
  });
  // Source remains untouched. A failed/uncertain upload leaves reserved objects
  // accounted for; nothing can be joined/downloaded from this pack until a
  // successful manifest CAS. Every object is content-checked by storage.
  for(const f of slots)await backend.putFile(f.key,f.file,f.bytes,f.sha256);
  await backend.change(index=>{
   if(index.packs[source.id])throw Error('LEGACY_PACK_CONFLICT');
   for(const f of slots){
    const o=index.objects[f.key];
    if(!o||o.state!=='reserved'||o.expires<=Date.now())throw Error('LEGACY_PACK_CONFLICT');
    Object.assign(o,{state:'live',sha256:f.sha256});delete o.expires;
   }
   index.packs[source.id]={
    id:source.id,owner:source.owner,invite:source.invite,name:source.name,version:source.version,loader:source.loader,revision:source.revision,
    members:source.members.map(m=>({login:m.login,role:m.role})),migratedFrom:manifestHash,
    ...(typeof source.creation==='string'&&/^[\w-]{1,64}$/.test(source.creation)?{creation:source.creation}:{}),
    history:slots.map(f=>({revision:f.revision,author:f.record.author,timestamp:f.record.timestamp,rolledBackFrom:f.record.rolledBackFrom,object:f.key})),
   };
  });
  imported++;
 }
 return {imported,skipped};
}
async function cli(){
 const args=process.argv.slice(2),apply=args.includes('--apply'),source=args.find(x=>!x.startsWith('--'));
 if(!source){console.error('Usage: node live-packs-migrate.js <exported-pack-tree> [--apply]');process.exitCode=2;return}
 // Print counts only, never manifests, names, invite codes, paths or hashes.
 const plan=await inspectLegacyTree(source);
 console.log(JSON.stringify({packs:plan.packs.length,archives:plan.packs.reduce((n,p)=>n+p.files.length,0),bytes:plan.bytes,dryRun:!apply}));
 if(!apply)return;
 const token=String(process.env.UPSTASH_BLOB_TOKEN||'').trim();if(!token)throw Error('LIVE_STORAGE_UNAVAILABLE');
 const {Bucket}=require('@upstash/blob');
 const backend=createBlobLive({bucket:new Bucket({token,cache:'no-store',enableTelemetry:false,retry:false}),authenticate:()=>null,deliver:()=>{},bootstrap:process.env.LIVE_PACKS_BLOB_BOOTSTRAP==='1'});
 console.log(JSON.stringify(await migrateLegacyTree(backend,plan)));
}
if(require.main===module)cli().catch(error=>{const code=/^(LEGACY_[A-Z_]+|LIVE_[A-Z_]+)$/.test(error?.message||'')?error.message:'MIGRATION_FAILED';console.error(code);process.exitCode=1});
module.exports={inspectLegacyTree,migrateLegacyTree};
