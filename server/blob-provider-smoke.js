// Opt-in live provider smoke. Only an explicitly commissioned, empty private
// FREE bucket; one random test prefix, synthetic empty ZIP, known-key cleanup.
// Credentials enter process stdin or environment, never command args/output.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const {once}=require('node:events');
const crypto=require('node:crypto');
const {Bucket}=require('@upstash/blob');
const {createBlobLive}=require('./live-packs-blob');
async function run(token){
 if(!token)throw Error('MISSING_TOKEN');
 const bucket=new Bucket({token,cache:'no-store',enableTelemetry:false,retry:false});
 const prefix='pc-provider-fixture/'+crypto.randomBytes(16).toString('hex')+'/';
 const touched=new Set();
 const scoped={
  publicUrl:k=>bucket.publicUrl(prefix+k),list:options=>bucket.list({...options,prefix}),
  get:k=>bucket.get(prefix+k),info:k=>bucket.info(prefix+k),
  put:(k,b,o)=>{const key=prefix+k;touched.add(key);return bucket.put(key,b,o)},
  del:k=>bucket.del(prefix+k),
 };
 const opts={bucket:scoped,authenticate:a=>a==='fixture-owner'?'owner':null,deliver:()=>{},bootstrap:true};
 const a=createBlobLive(opts),zip=Buffer.concat([Buffer.from([80,75,5,6]),Buffer.alloc(18)]);
 let server;
 try{
  assert.equal(await bucket.publicUrl(prefix+'private-check'),undefined);
  await a.prepare();
  const created=await a.command('owner',{t:'live_create',name:'Synthetic fixture',version:'1.21.4',loader:'fabric'});
  const restart=createBlobLive({...opts,bootstrap:false});await restart.prepare();
  assert.equal((await restart.command('owner',{t:'live_status',id:created.id})).revision,0);
  server=http.createServer((req,res)=>{void a.http(req,res,created.id)});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/snapshot';
  const up=await fetch(url,{method:'PUT',headers:{authorization:'fixture-owner','x-pack-revision':'0'},body:zip});
  assert.equal(up.status,200);assert.equal((await up.json()).revision,1);
  assert.equal((await restart.command('owner',{t:'live_status',id:created.id})).revision,1);
  const down=await fetch(url,{headers:{authorization:'fixture-owner','x-pack-revision':'1'}});
  assert.equal(down.status,200);assert.deepEqual(Buffer.from(await down.arrayBuffer()),zip);
  const bad=await fetch(url,{headers:{authorization:'no','x-pack-revision':'1'}});
  assert.equal(bad.status,401);await bad.arrayBuffer();
 }finally{
  if(server){await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
  // no bulk prefix deletion: only keys explicitly attempted by this script.
  for(const key of touched)await bucket.del(key);
  const left=await bucket.list({prefix,limit:10});
  assert.equal(left.blobs.length,0);
 }
 console.log('Private provider smoke PASS: conditional index, immutable checked snapshot, new backend read, authorized loopback download, exact cleanup');
}
async function main(){
 let token=process.env.UPSTASH_BLOB_TOKEN||'';
 if(process.argv.includes('--stdin-token')){
  token=await new Promise((resolve,reject)=>{
   let input='';
   const stdin=process.stdin;
   if(stdin.isTTY)stdin.setRawMode(true);
   stdin.setEncoding('utf8');stdin.resume();
   const finish=()=>{stdin.off('data',read);stdin.off('end',finish);stdin.pause();if(stdin.isTTY)stdin.setRawMode(false);resolve(input.trim())};
   const read=chunk=>{input+=chunk;if(input.length>8192){finish();return}if(/[\r\n]/.test(input))finish()};
   stdin.on('data',read);stdin.once('end',finish);stdin.once('error',reject);
   console.log('READY_FOR_PRIVATE_TOKEN');
  });
 }
 await run(token);
}
main().catch(e=>{console.error('Provider smoke failed:',e?.code&&/^[a-z_]+$/.test(e.code)?e.code:e?.name||'error');process.exitCode=1});
