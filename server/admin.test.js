const test=require('node:test');const assert=require('node:assert/strict');const crypto=require('node:crypto');const http=require('node:http');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');const {spawn}=require('node:child_process');const {once}=require('node:events');const WebSocket=require('ws');const {createAdminRouter,signatureMessage,parseKeys}=require('./admin');
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function signer(scopes=['read','moderate','flags'],seed=crypto.randomBytes(32)){
 const privateKey=crypto.createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'});
 const raw=crypto.createPublicKey(privateKey).export({format:'der',type:'spki'}).subarray(-32);
 const keyId='apanel-'+sha(raw).slice(0,24),publicKey=raw.toString('base64');
 return {keyId,config:{keyId,publicKey,scopes},sign:m=>crypto.sign(null,signatureMessage(m),privateKey).toString('base64')};
}
async function post(base,route,body,headers={}){
 const response=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});
 return {status:response.status,body:await response.json()};
}
async function prepareSigned(base,s,route,body){
 const payload=JSON.stringify(body),bodySha256=sha(payload),request={keyId:s.keyId,method:'POST',path:route,bodySha256};
 const response=await post(base,'/admin/v1/challenge',request);assert.equal(response.status,200,JSON.stringify(response.body));
 const {nonce,expiresAt}=response.body,signature=s.sign({...request,nonce,expiresAt});
 return {payload,headers:{'X-PC-Admin-Key':s.keyId,'X-PC-Admin-Nonce':nonce,'X-PC-Admin-Signature':signature}};
}
async function signed(base,s,route,body={}){const target='/admin/v1/'+route,{payload,headers}=await prepareSigned(base,s,target,body);return post(base,target,payload,headers)}
async function listen(t,handler){const server=http.createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));return `http://127.0.0.1:${server.address().port}`;}

test('Ed25519 exact protocol vector matches native signer; malformed config fails closed',()=>{
 const s=signer(['read'],Buffer.alloc(32,7));assert.equal(s.keyId,'apanel-fe812c12f3ab4ce6ac5db69a');assert.equal(s.config.publicKey,'6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iw=');
 const message={keyId:s.keyId,nonce:Buffer.alloc(32,9).toString('base64url'),expiresAt:1760000000000,path:'/admin/v1/users/list',bodySha256:sha('{"filter":"online","limit":5}')};
 assert.equal(s.sign(message),'TTQGlbh8iY1Z1aENLGgxj9Ybh2D/mGNldz0UXv8O4EnknfZzUFvfzIUsHh0XKrDjoQTzjljT04FAm7grWe8TDg==');
 assert.equal(parseKeys(JSON.stringify([s.config])).size,1);assert.equal(parseKeys(JSON.stringify([{...s.config,keyId:'apanel-'+('0'.repeat(24))}])).size,0);assert.equal(parseKeys(JSON.stringify([{...s.config,scopes:['*']}])).size,0);
});
test('loopback challenge replay, matched invalid signature burns nonce, exact path/body, scopes, expiry and confirmation', {timeout:15000},async t=>{
 let now=1760000000000,writes=0;const admin=signer(),reader=signer(['read']);const handlers={'users/list':()=>({items:[]}),previewAction:()=>({requiredText:'BLOCK fixture',effects:'fixture only'}),commitAction:(_a,_k,id)=>{writes++;return {id}}};
 const router=createAdminRouter({keyConfig:JSON.stringify([admin.config,reader.config]),handlers,clock:()=>now});const base=await listen(t,(req,res)=>router.http(req,res));
 assert.equal((await post(base,'/admin/v1/users/list',{})).status,401);
 const identity=await signed(base,admin,'identity');assert.deepEqual(identity.body,{keyId:admin.keyId,scopes:['read','moderate','flags']});
 let req=await prepareSigned(base,admin,'/admin/v1/users/list',{});assert.equal((await post(base,'/admin/v1/users/list',req.payload,req.headers)).status,200);assert.equal((await post(base,'/admin/v1/users/list',req.payload,req.headers)).status,401);
 req=await prepareSigned(base,admin,'/admin/v1/users/list',{});const invalid={...req.headers,'X-PC-Admin-Signature':Buffer.alloc(64,1).toString('base64')};assert.equal((await post(base,'/admin/v1/users/list',req.payload,invalid)).status,401);assert.equal((await post(base,'/admin/v1/users/list',req.payload,req.headers)).status,401);
 req=await prepareSigned(base,admin,'/admin/v1/users/list',{});assert.equal((await post(base,'/admin/v1/users/detail',req.payload,req.headers)).status,401);assert.equal((await post(base,'/admin/v1/users/list','{"tampered":true}',req.headers)).status,401);
 req=await prepareSigned(base,admin,'/admin/v1/users/list',{});now+=46000;assert.equal((await post(base,'/admin/v1/users/list',req.payload,req.headers)).status,401);
 const action={kind:'user.block',target:'fixture',expectedRevision:'social:0',params:{},reason:'fixture only'};
 assert.equal((await signed(base,reader,'actions/prepare',action)).status,403);
 let result=await signed(base,admin,'actions/prepare',action);assert.equal(result.status,200);const id=result.body.confirmationId;
 assert.equal((await signed(base,admin,'actions/commit',{confirmationId:id,confirmationText:'wrong'})).status,400);assert.equal(writes,0);
 assert.equal((await signed(base,admin,'actions/commit',{confirmationId:id,confirmationText:'BLOCK fixture'})).status,200);assert.equal(writes,1);
 assert.equal((await signed(base,admin,'actions/commit',{confirmationId:id,confirmationText:'BLOCK fixture'})).status,409);assert.equal(writes,1);
 result=await signed(base,admin,'actions/prepare',action);now+=121000;assert.equal((await signed(base,admin,'actions/commit',{confirmationId:result.body.confirmationId,confirmationText:'BLOCK fixture'})).status,409);assert.equal(writes,1);
 const disabled=createAdminRouter({keyConfig:'malformed',handlers});const disabledBase=await listen(t,(q,r)=>disabled.http(q,r));assert.equal((await post(disabledBase,'/admin/v1/identity',{})).status,503);
});

// A real process and real WS protocol with a local synthetic CAS provider. No
// Render/Upstash credentials, data or network requests leave the loopback host.
test('existing server signed read redaction, reversible block/flags, telemetry, audit CAS and failed write', {timeout:35000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-admin-fixture-'));let saved=JSON.stringify({schema:2,users:{}}),reject=false,child,base;const connections=[];const s=signer();
 const remote=http.createServer(async(req,res)=>{
  if(req.method==='GET'){res.end(JSON.stringify({result:saved}));return;}
  let body='';for await(const chunk of req)body+=chunk;const command=JSON.parse(body);
  if(command[0]==='PING'){res.end(JSON.stringify({result:'PONG'}));return;}
  assert.equal(command[0],'EVAL');assert.equal(command[3],'planet_craft_db');const candidate=JSON.parse(command[5]);
  if(reject&&candidate.admin?.audit?.[0]?.target==='legacyShares'){reject=false;res.writeHead(503);res.end();return;}
  const exact=command[5]===saved,ok=crypto.createHash('sha1').update(saved).digest('hex')===command[4];if(ok)saved=command[5];res.end(JSON.stringify({result:exact?2:ok?1:0}));
 });remote.listen(0,'127.0.0.1');await once(remote,'listening');
 async function stop(){connections.splice(0).forEach(ws=>ws.terminate());if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}}
 t.after(async()=>{await stop();await new Promise(r=>{remote.close(r);remote.closeAllConnections()});assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-admin-fixture-/);await fs.rm(dir,{recursive:true,force:true,maxRetries:3})});
 async function start(file){child=spawn(process.execPath,[path.join(__dirname,'server.js')],{windowsHide:true,env:{PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,file),LIVE_PACKS_DIR:path.join(dir,'packs'),UPSTASH_REDIS_REST_TOKEN:'synthetic-fixture',UPSTASH_REDIS_REST_URL:`http://127.0.0.1:${remote.address().port}`,PC_ADMIN_PUBLIC_KEYS:JSON.stringify([s.config]),SystemRoot:process.env.SystemRoot||''},stdio:['ignore','pipe','inherit']});const [data]=await once(child.stdout,'data');base='http://127.0.0.1:'+data.toString().trim().split(' ').pop();}
 async function socket(message){const ws=new WebSocket(base.replace('http:','ws:')),queue=[],waiters=[];connections.push(ws);ws.on('message',raw=>{const m=JSON.parse(raw);const i=waiters.findIndex(x=>x.match(m));if(i<0)queue.push(m);else{const w=waiters.splice(i,1)[0];clearTimeout(w.timer);w.resolve(m)}});await once(ws,'open');ws.send(JSON.stringify(message));return {ws,send:m=>ws.send(JSON.stringify(m)),next:match=>new Promise((resolve,reject)=>{const i=queue.findIndex(match);if(i>=0){resolve(queue.splice(i,1)[0]);return}const w={match,resolve,timer:setTimeout(()=>reject(Error('missing fixture socket event')),4000)};waiters.push(w);})};}
 const read=(route,body={})=>signed(base,s,route,body);
 async function change(kind,target,expectedRevision,params={}){const prepared=await read('actions/prepare',{kind,target,expectedRevision,params,reason:'fixture only'});assert.equal(prepared.status,200,JSON.stringify(prepared.body));return read('actions/commit',{confirmationId:prepared.body.confirmationId,confirmationText:prepared.body.requiredText});}
 await start('first.json');
 const alice=await socket({t:'register',login:'admin-fixture-alice',password:'fixture-password',nick:'Private fixture',avatar:'https://example.invalid/avatar',bio:'Fixture bio'});const old=(await alice.next(m=>m.t==='auth_ok')).token;await alice.next(m=>m.t==='state');
 // A freshly issued, valid ordinary launcher login is not an administrator.
 // Validate every protected route without exposing the token to test output.
 for(const route of ['identity','users/list','users/detail','packs/list','packs/detail','flags/list','server/status','server/logs','analytics','audit/list','actions/prepare','actions/commit','challenge']){
   const denied=await post(base,'/admin/v1/'+route,{},{authorization:'Bearer '+'admin-fixture-alice'+':'+old});
   assert.deepEqual(denied,{status:401,body:{error:'ADMIN_AUTH_REQUIRED'}},route);
 }
 const bob=await socket({t:'register',login:'admin-fixture-bob',password:'fixture-password'});await bob.next(m=>m.t==='auth_ok');await bob.next(m=>m.t==='state');
 const listing=await read('users/list');assert.equal(listing.status,200);const row=listing.body.items.find(x=>x.login==='admin-fixture-alice');assert.equal(row.online,true);assert(!JSON.stringify(listing.body).includes(old));assert(!row.h&&!row.pwHash&&!row.avatar);
 const details=(await read('users/detail',{login:row.login})).body;assert.equal(details.bio,'Fixture bio');assert.equal(details.playingShared,false);assert(!details.avatar&&!details.h&&!details.pwHash);
 const closes=once(alice.ws,'close');assert.equal((await change('user.block',row.login,row.expectedRevision)).status,200);await closes;
 const blocked=(await read('users/detail',{login:row.login})).body;assert.equal(blocked.blocked,true);assert.equal(blocked.online,false);
 const denied=await socket({t:'auth_token',login:row.login,token:old});assert.equal((await denied.next(m=>m.t==='error')).t,'error');
 assert.equal((await fetch(base+'/live-packs/'+('0'.repeat(32))+'/snapshot',{headers:{authorization:'Bearer '+row.login+':'+old}})).status,401);
 const blockedLogin=await socket({t:'login',login:row.login,password:'fixture-password'});assert.equal((await blockedLogin.next(m=>m.t==='error')).t,'error');
 assert.equal((await change('user.unblock',row.login,blocked.expectedRevision)).status,200);
 const restored=await socket({t:'login',login:row.login,password:'fixture-password'});const rotated=(await restored.next(m=>m.t==='auth_ok')).token;assert.notEqual(rotated,old);
 let f=(await read('flags/list')).body;assert.equal(f.flags.find(x=>x.key==='packWrites').enabled,null);let flag=f.flags.find(x=>x.key==='socialRegistrations');assert.equal((await change('flag.set',flag.key,flag.expectedRevision,{enabled:false})).status,200);
 const registration=await socket({t:'register',login:'admin-fixture-third',password:'fixture-password'});assert.match((await registration.next(m=>m.t==='error')).msg,/FEATURE_DISABLED/);
 f=(await read('flags/list')).body;flag=f.flags.find(x=>x.key==='friendRequests');assert.equal((await change('flag.set',flag.key,flag.expectedRevision,{enabled:false})).status,200);bob.send({t:'add',to:row.login});assert.match((await bob.next(m=>m.t==='error')).msg,/FEATURE_DISABLED/);
 const publicFlags=await (await fetch(base+'/api/features')).json();assert.equal(publicFlags.flags.socialRegistrations,false);assert.equal(publicFlags.flags.packWrites,null);assert.equal(publicFlags.available,false);
 assert.equal((await post(base,'/api/telemetry/launcher-start',{version:'0.6.4'})).status,200);assert.equal((await post(base,'/api/telemetry/launcher-start',{version:'0.6.4',login:'should-not-store'})).status,400);
 const analytics=(await read('analytics')).body;assert.equal(analytics.launcherStarts,1);assert.equal(analytics.launcherVersions[0].version,'0.6.4');assert.equal(analytics.gameSpawns,null);
 const status=(await read('server/status')).body;assert.equal(status.redis.status,'online');assert(Number.isFinite(status.redis.roundTripMs));
 const audit=(await read('audit/list')).body;assert.equal(audit.total,4);assert(!JSON.stringify(audit).includes(old));assert(audit.items.every(e=>e.outcome==='success'&&e.actorKeyId===s.keyId));
 assert.equal(Object.keys(JSON.parse(saved).users).length,2);assert.equal(JSON.parse(saved).admin.audit.length,4);assert(!saved.includes('should-not-store'));
 f=(await read('flags/list')).body;flag=f.flags.find(x=>x.key==='legacyShares');reject=true;const failed=await change('flag.set',flag.key,flag.expectedRevision,{enabled:false});assert.equal(failed.status,503);assert.equal(JSON.parse(saved).admin.audit.length,4);
 const partial=await (await fetch(base+'/api/features')).json();assert.equal(partial.flags.socialRegistrations,null);assert.equal(partial.available,false);
 await stop();await start('second.json');assert.equal((await read('audit/list')).body.total,4);assert.equal((await read('analytics')).body.launcherStarts,1);assert.equal((await read('flags/list')).body.flags.find(x=>x.key==='legacyShares').enabled,true);
});

test('server timestamp, monotonic deadline, wrong signer, one-attempt nonce and raw schema rules',{timeout:15000},async t=>{
 let wall=1760000000000,tick=1;
 const s=signer(),other=signer(),route='/admin/v1/identity';
 const router=createAdminRouter({keyConfig:JSON.stringify([s.config,other.config]),handlers:{},clock:()=>wall,monotonicClock:()=>tick});
 const base=await listen(t,(q,r)=>router.http(q,r));
 async function ticket(raw='{}'){
   const req={keyId:s.keyId,method:'POST',path:route,bodySha256:sha(raw)};
   const c=await post(base,'/admin/v1/challenge',req);assert.equal(c.status,200);
   const item={...req,...c.body};return {raw,item,headers:{'X-PC-Admin-Key':s.keyId,'X-PC-Admin-Nonce':item.nonce,'X-PC-Admin-Signature':s.sign(item)}};
 }
 const run=(i,h)=>post(base,route,i.raw,h||i.headers);
 let i=await ticket();
 assert.equal((await run(i,{...i.headers,'X-PC-Admin-Signature':s.sign({...i.item,expiresAt:i.item.expiresAt+1})})).status,401);
 assert.equal((await run(i)).status,401);
 i=await ticket();assert.equal((await run(i,{...i.headers,'X-PC-Admin-Signature':other.sign(i.item)})).status,401);
 i=await ticket();wall-=1;assert.equal((await run(i)).status,401);wall++;
 i=await ticket();tick+=45000;assert.equal((await run(i)).status,401);
 i=await ticket('{');assert.equal((await run(i)).status,400);assert.equal((await run(i)).status,401);
 i=await ticket('[]');assert.equal((await run(i)).status,400);
 i=await ticket('{"extra":true}');assert.equal((await run(i)).status,400);
 i=await ticket();assert.equal((await run(i,{...i.headers,'Content-Type':'text/plain'})).status,415);
 i=await ticket(' '.repeat(16*1024)+'{}');assert.equal((await run(i)).status,413);
 assert.equal((await post(base,route,'{')).status,401); // No parsing without a valid ticket.
 assert.equal((await fetch(base+route)).status,405);
 assert.equal((await post(base,route+'?x=1',{})).status,404);
 assert.equal((await signed(base,s,'identity')).status,200);
});

test('scopes on every read, disjoint writes, mixed credentials denied, revocation and rollover',{timeout:20000},async t=>{
 const old=signer(),next=signer(),read=signer(['read']),flags=signer(['flags']),moderate=signer(['moderate']);
 const reads=['users/list','users/detail','packs/list','packs/detail','flags/list','server/status','server/logs','analytics','audit/list'];
 const handlers=Object.fromEntries(reads.map(route=>[route,()=>({ok:true})]));
 let writes=0;handlers.previewAction=()=>({requiredText:'CONFIRM FIXTURE',effects:'test'});handlers.commitAction=(_a,_k,id)=>{writes++;return {id}};
 const start=async keys=>{const r=createAdminRouter({keyConfig:JSON.stringify(keys.map(k=>k.config)),handlers});return listen(t,(q,s)=>r.http(q,s))};
 const base=await start([old,next,read,flags,moderate]);
 for(const route of reads){assert.equal((await signed(base,read,route)).status,200,route);assert.equal((await signed(base,flags,route)).status,403,route);assert.equal((await signed(base,moderate,route)).status,403,route);}
 const act={kind:'user.block',target:'fixture',expectedRevision:'social:0',params:{},reason:'Fixture only'};
 const flag={kind:'flag.set',target:'friendRequests',expectedRevision:'social:0',params:{enabled:false},reason:'Fixture only'};
 assert.equal((await signed(base,read,'actions/prepare',act)).status,403);
 assert.equal((await signed(base,flags,'actions/prepare',act)).status,403);
 assert.equal((await signed(base,moderate,'actions/prepare',flag)).status,403);
 const prep=await signed(base,flags,'actions/prepare',flag);assert.equal(prep.status,200);
 const commit={confirmationId:prep.body.confirmationId,confirmationText:prep.body.requiredText};
 assert.equal((await signed(base,next,'actions/commit',commit)).status,409);
 assert.equal((await signed(base,flags,'actions/commit',commit)).status,200);
 assert.equal(writes,1);
 const good=await prepareSigned(base,next,'/admin/v1/identity',{});
 assert.equal((await post(base,'/admin/v1/identity',good.payload,{...good.headers,authorization:'Bearer synthetic'})).status,401);
 const issued=await prepareSigned(base,old,'/admin/v1/identity',{});
 const prepared=await signed(base,old,'actions/prepare',act);assert.equal(prepared.status,200);
 // A replacement process reads the new environment roster. No old challenge,
 // signing key, pending confirmation, cookie or account session can migrate itself.
 const replaced=await start([next]);
 assert.equal((await post(replaced,'/admin/v1/challenge',{keyId:old.keyId,method:'POST',path:'/admin/v1/identity',bodySha256:sha('{}')})).status,401);
 assert.equal((await post(replaced,'/admin/v1/identity',issued.payload,issued.headers)).status,401);
 assert.equal((await signed(replaced,next,'actions/commit',{confirmationId:prepared.body.confirmationId,confirmationText:prepared.body.requiredText})).status,409);
 assert.equal((await signed(replaced,next,'identity')).status,200);
 assert.equal((await post(replaced,'/admin/v1/keys/register',{})).status,404);
 const noKeys=await start([]);assert.equal((await post(noKeys,'/admin/v1/identity',{})).status,503);assert.equal(writes,1);
});

test('bounded outstanding challenges, independent write limit, privacy-safe diagnostics and audit reasons',{timeout:15000},async t=>{
 let wall=1760000000000,tick=0;
 const s=signer(),handlers={previewAction:()=>({requiredText:'TEST',effects:'fixture'}),commitAction:(_a,_k,id)=>({id})};
 const router=createAdminRouter({keyConfig:JSON.stringify([s.config]),handlers,clock:()=>wall,monotonicClock:()=>tick});
 const base=await listen(t,(q,r)=>router.http(q,r));
 const req={keyId:s.keyId,method:'POST',path:'/admin/v1/identity',bodySha256:sha('{}')};
 for(let i=0;i<8;i++)assert.equal((await post(base,'/admin/v1/challenge',req)).status,200);
 assert.equal((await post(base,'/admin/v1/challenge',req)).status,429);
 tick+=61000;wall+=61000;assert.equal((await signed(base,s,'identity')).status,200);
 const action={kind:'user.block',target:'fixture',expectedRevision:'social:0',params:{},reason:'Fixture only'};
 for(let i=0;i<5;i++){
   const r=await signed(base,s,'actions/prepare',action);assert.equal(r.status,200);
   assert.equal((await signed(base,s,'actions/commit',{confirmationId:r.body.confirmationId,confirmationText:'TEST'})).status,200);
 }
 assert.equal((await signed(base,s,'actions/prepare',action)).status,429);
 assert.equal((await signed(base,s,'identity')).status,200); // Read budget independent of write budget.
 const A=require('./admin-state'),D=require('./admin-runtime');
 for(const reason of ['Bearer fixture-only','token=fixture-only','https://invalid.example/path','line\ninjection','\u202enot visible','x'.repeat(48)]){
   assert.throws(()=>A.validateAction({...action,reason}));assert.equal(A.displayReason(reason),'[redacted]');
 }
 assert.equal(A.validateAction(action).reason,action.reason);
 const diag=D.makeDiagnostics(()=>wall);diag.record('warn','admin','ADMIN_AUTH_REQUIRED',{status:401,body:'private-fixture',authorization:'private-fixture',path:'private-fixture'});
 const logs=diag.logs({}).items;assert(logs.some(l=>l.code==='ADMIN_AUTH_REQUIRED'));assert(!JSON.stringify(logs).includes('private-fixture'));
 const admit=D.createFeatureReadBudget(()=>tick);for(let i=0;i<120;i++)assert.equal(admit(),true);assert.equal(admit(),false);tick+=100;assert.equal(admit(),true);assert.equal(admit(),false);
});
