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
test('persistent social changes acknowledge only durable CAS; concurrent writes, immediate restart, rejection and lost ACK preserve data',{timeout:30000},async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-social-durability-'));
 let saved=JSON.stringify({schema:2,users:{}}),hold=null,reject=null,loseAck=null,child,connections=[],url;
 const remote=http.createServer(async(req,res)=>{
  if(req.method==='GET'){res.end(JSON.stringify({result:saved}));return}
  let body='';for await(const chunk of req)body+=chunk;
  const [cmd,script,count,key,revision,payload]=JSON.parse(body),candidate=JSON.parse(payload);
  assert.deepEqual([cmd,count,key],['EVAL','1','planet_craft_db']);
  if(hold?.match(candidate)){const h=hold;hold=null;h.arrived();await h.wait}
  if(reject?.(candidate)){reject=null;res.writeHead(503);res.end();return}
  const exact=payload===saved,ok=crypto.createHash('sha1').update(saved).digest('hex')===revision;
  if(ok)saved=payload;
  if(loseAck?.(candidate)){loseAck=null;res.writeHead(503);res.end();return}
  res.end(JSON.stringify({result:exact?2:ok?1:0}));
 });
 remote.listen(0,'127.0.0.1');await once(remote,'listening');
 async function stop(){
  for(const socket of connections)socket.terminate();connections=[];
  if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited}
 }
 t.after(async()=>{
  await stop();await new Promise(resolve=>{remote.close(resolve);remote.closeAllConnections()});
  assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-social-durability-/);
  await fs.rm(dir,{recursive:true,force:true,maxRetries:3});
 });
 async function start(name){
  child=spawn(process.execPath,[path.join(__dirname,'server.js')],{windowsHide:true,env:{
   PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,name+'.json'),LIVE_PACKS_DIR:path.join(dir,'packs'),
   UPSTASH_REDIS_REST_TOKEN:'synthetic-fixture',UPSTASH_REDIS_REST_URL:'http://127.0.0.1:'+remote.address().port,SystemRoot:process.env.SystemRoot||''
  },stdio:['ignore','pipe','inherit']});
  const [out]=await once(child.stdout,'data');url='ws://127.0.0.1:'+out.toString().trim().split(' ').pop();
 }
 async function session(login,token){
  const ws=new WebSocket(url),events=[];connections.push(ws);
  let waiter=null;
  ws.on('message',raw=>{const m=JSON.parse(raw);if(waiter?.match(m))waiter.resolve(m);else events.push(m)});
  const send=m=>ws.send(JSON.stringify(m));
  const next=match=>new Promise((resolve,reject)=>{
   const at=events.findIndex(match);if(at>=0){resolve(events.splice(at,1)[0]);return}
   const timer=setTimeout(()=>{waiter=null;reject(Error('Missing synthetic social event'))},5000);
   waiter={match,resolve:m=>{clearTimeout(timer);waiter=null;resolve(m)}};
  });
  await once(ws,'open');
  if(token)send({t:'auth_token',login,token});
  else{send({t:'register',login,password:'synthetic-password'});token=(await next(m=>m.t==='auth_ok')).token}
  const state=await next(m=>m.t==='state');
  return {send,next,events,token,state};
 }
 const friends=m=>m.t==='state'&&m.friends.some(f=>f.name==='alpha'||f.name==='bravo');
 await start('first');let a=await session('alpha'),b=await session('bravo');
 const atoken=a.token,btoken=b.token;
 let release,arrive;const waited=new Promise(resolve=>{release=resolve}),arrived=new Promise(resolve=>{arrive=resolve});
 hold={match:m=>m.pending.bravo?.includes('alpha'),wait:waited,arrived:arrive};
 a.send({t:'add',to:'bravo'});await arrived;
 try{
  await new Promise(resolve=>setTimeout(resolve,70));
  assert.equal(b.events.some(m=>m.t==='state'&&m.requests.includes('alpha')),false);
  assert.ok(!JSON.parse(saved).pending.bravo?.includes('alpha'));
 }finally{release()}
 await b.next(m=>m.t==='state'&&m.requests.includes('alpha'));
 assert.ok(JSON.parse(saved).pending.bravo.includes('alpha'));
 // Rejected acceptance does not erase the request or invent a friendship.
 reject=m=>m.friends.alpha?.includes('bravo');
 b.send({t:'accept',from:'alpha'});
 await b.next(m=>m.t==='error');
 await b.next(m=>m.t==='state'&&m.requests.includes('alpha')&&m.friends.length===0);
 assert.ok(!JSON.parse(saved).friends.alpha?.includes('bravo'));
 b.send({t:'accept',from:'alpha'});
 await b.next(friends);assert.ok(JSON.parse(saved).friends.alpha.includes('bravo'));
 // Kill immediately on the acknowledgement; no 400-ms debounce wait.
 await stop();await start('second');a=await session('alpha',atoken);b=await session('bravo',btoken);
 assert.equal(a.state.friends[0].name,'bravo');assert.equal(b.state.friends[0].name,'alpha');
 // Two concurrent persistent mutations must not overwrite one another.
 a.send({t:'share',to:'bravo',code:'fixture-first'});a.send({t:'share',to:'bravo',code:'fixture-second'});
 await b.next(m=>m.t==='state'&&m.inbox.some(i=>i.code==='fixture-first')&&m.inbox.some(i=>i.code==='fixture-second'));
 assert.equal(JSON.parse(saved).inbox.bravo.length,2);
 // Remote commit succeeded but reply was lost. Exact read-back acknowledges
 // the saved candidate, never sends a duplicate or overwrites other data.
 loseAck=m=>m.inbox.bravo?.some(i=>i.code==='fixture-third');
 a.send({t:'share',to:'bravo',code:'fixture-third'});await b.next(m=>m.t==='state'&&m.inbox.length===3);
 assert.equal(JSON.parse(saved).inbox.bravo.length,3);
 reject=m=>m.friends.alpha?.length===0;
 a.send({t:'remove',name:'bravo'});await a.next(m=>m.t==='error');await a.next(friends);
 assert.ok(JSON.parse(saved).friends.alpha.includes('bravo'));
 await stop();await start('third');b=await session('bravo',btoken);
 assert.equal(b.state.inbox.length,3);assert.equal(b.state.friends[0].name,'alpha');
});
