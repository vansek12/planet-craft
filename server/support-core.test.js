'use strict';
// Entirely offline: in-memory CAS (with actual per-key expiry), synthetic peers,
// a private fake Telegram transport and no external network calls.
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {createHash}=require('node:crypto');
const {createSupportStore,createSupportAdmin,redisDriver,publicLink,KEEP}=require('./support-core');
const tg=require('./support-telegram');
const identity={keyId:'apanel-'+ 'a'.repeat(24),scopes:['read','moderate']};
const prefix='pc:support:v1:',DAY=86400000;
function rig(){
 let time=Date.UTC(2025,0,1),calls=0,beforeCas=null;const db=new Map();
 function raw(k){const x=db.get(k);if(x&&x.until!==null&&time>=x.until)db.delete(k);return db.get(k)?.value??null;}
 const driver={read:async keys=>keys.map(raw),cas:async(e,w,d)=>{
  calls++;if(beforeCas){const f=beforeCas;beforeCas=null;f();}
  if([...e].some(([k,v])=>raw(k)!==v))return false;
  d.forEach(k=>db.delete(k));w.forEach(({value,ttl},k)=>db.set(k,{value,until:ttl===null?null:time+ttl*1000}));return true;}};
 const store=createSupportStore({driver,clock:()=>time});let seq=200;
 const ingest=(chat,kind,more={})=>store.ingest({updateId:++seq,chatId:chat,kind,...more});
 const seed=async(chat='12345',text='demo')=>{await ingest(chat,'category',{category:'bug'});return (await ingest(chat,'message',{text})).ticketId;};
 return {store,driver,db,raw,ingest,seed,advance:n=>{time+=n;},clock:()=>time,seen:()=>calls,onCas:f=>{beforeCas=f;}};
}
function transport(){
 const s={configured:true,webhookReady:true,setupState:'ready',botUsername:'MockSupportBot'};let count=0;
 const bot={status:()=>({...s}),sendReply:async()=>{count++;return {delivery:'sent'}},setup:async()=>s};
 return {s,bot,calls:()=>count};
}
test('fair intake protects shared minute and daily room; known receipts spend no new slot',()=>{
 const gate=require('./support-admission').createFairAdmission({peerMinute:1,peerDay:2,globalMinute:2,globalDay:4}),n=Date.UTC(2026,1,1);
 assert.equal(gate.enter('fixture-a',401,n),'allow');gate.complete(401);
 assert.equal(gate.enter('fixture-a',401,n),'duplicate');
 assert.equal(gate.enter('fixture-a',402,n),'peer_notice');
 assert.equal(gate.enter('fixture-a',403,n),'peer_silent');
 assert.equal(gate.enter('fixture-b',404,n),'allow');
 assert.equal(gate.enter('fixture-a',405,n+61000),'allow');
 assert.equal(gate.enter('fixture-a',406,n+122000),'peer_notice');
 assert.equal(gate.enter('fixture-c',407,n+122000),'allow');
 assert.equal(gate.enter('fixture-d',408,n+183000),'global');
 assert.equal(gate.enter('fixture-d',408,n+DAY),'allow');
});
test('a session at its personal limit cannot spend the last shared durable slot',async()=>{
 const h=rig(),chat='34567';
 await h.ingest(chat,'session');
 const sid=prefix+'session:'+createHash('sha256').update('pc-support-peer-v1\0'+chat).digest('hex');
 const b=prefix+'budget:'+Math.floor(h.clock()/DAY),row=h.db.get(sid),s=JSON.parse(row.value);s.count=60;
 row.value=JSON.stringify(s);h.db.get(b).value='749';
 const limited=await h.ingest(chat,'session');assert.equal(limited.limitScope,'peer');
 assert.equal(h.raw(b),'749');
 const other=await h.ingest('45678','category',{category:'bug'});assert.equal(other.category,'bug');assert.equal(h.raw(b),'750');
 const later={chatId:'56789',kind:'category',category:'bug',updateId:490};
 assert.equal((await h.store.ingest(later)).limitScope,'global');assert.equal(h.raw(prefix+'seen:490'),null);
 h.advance(DAY);assert.equal((await h.store.ingest(later)).category,'bug');
});
test('self-erasure stays available on full ordinary budgets; restarted store keeps only a short-lived fairness counter',async()=>{
 const h=rig(),chat='25678',id=await h.seed(chat,'reset fixture');
 const day=Math.floor(h.clock()/DAY),digest=createHash('sha256').update('pc-support-peer-v1\0quota:'+day+':'+chat).digest('hex');
 const peer=prefix+'tg:fair:'+digest,b=prefix+'budget:'+day,expiry=h.db.get(peer).until;
 assert.equal(expiry,(day+1)*DAY);h.db.get(peer).value='96';h.db.get(b).value='750';
 await h.ingest(chat,'session',{ui:'forget'});
 const gone=await h.ingest(chat,'session',{ui:'erase:command'});assert.equal(gone.status,'forgotten');await assert.rejects(h.store.getDetail(id));
 const fresh=createSupportStore({driver:h.driver,clock:h.clock});
 assert.equal((await fresh.ingest({chatId:chat,kind:'category',category:'bug',updateId:490})).limitScope,'peer');
 assert.equal(h.raw(b),'750');assert.equal(h.raw(peer),'96');assert.equal(h.db.get(peer).until,expiry);
 h.advance(DAY);assert.equal(h.raw(peer),null);
 assert.equal((await fresh.ingest({chatId:chat,kind:'category',category:'bug',updateId:491})).category,'bug');
});
const request=async(r,action)=>{const a=await r['support/prepare'](action,identity);return {confirmationId:a.confirmationId,confirmationText:a.requiredText};};
test('real storage contract: exact update IDs, out-of-order updates and concurrent CAS',async()=>{
 const h=rig();await h.ingest('54321','category',{category:'feedback',initialLocale:'en'});
 const v={chatId:'54321',updateId:900,kind:'message',text:'visible once'};
 const outs=await Promise.all([h.store.ingest(v),h.store.ingest(v),h.store.ingest(v)]);
 assert.equal(outs.filter(x=>x.duplicate).length,2);
 const second=await h.store.ingest({...v,updateId:899,text:'lower id is not a replay'});
 assert.equal(second.ticketId,'PC-000001');const d=await h.store.publicDetail(second.ticketId);
 assert.equal(d.messages.length,2);assert.equal(d.locale,'en');
 const r=await h.ingest('54321','session',{wantStatus:true});assert.equal(r.status,'new');assert.equal(r.priority,'normal');
 assert.equal((await h.store.stats()).total,1);assert.equal((await h.store.stats()).byCategory.feedback,1);
});
test('absolute content expiry despite late activity and admin updates; sequences never reused',async()=>{
 const h=rig(),id=await h.seed(),due=h.db.get(prefix+'ticket:'+id).until;h.advance(29*DAY);
 const additional=await h.ingest('12345','message',{text:'late addition'});assert.equal(additional.ticketId,id);
 const t=await h.store.getDetail(id);await h.store.reserve({kind:'update',expectedRevision:t.revision,id,status:'in_progress'},'1'.repeat(32),identity.keyId);
 assert.equal(h.db.get(prefix+'ticket:'+id).until,due);assert.equal(h.db.get(prefix+'summary:'+id).until,due);
 const cat=JSON.parse(h.raw(prefix+'catalog'));assert.ok(!('owner' in cat[0])&&!('subject' in cat[0])&&!('chatId' in cat[0]));
 h.advance(DAY+1);assert.equal(h.raw(prefix+'ticket:'+id),null);assert.equal(h.raw(prefix+'summary:'+id),null);
 assert.equal((await h.store.stats()).total,0);assert.equal((await h.ingest('12345','session',{wantStatus:true})).ticketId,null);
 assert.equal(await h.seed(),'PC-000002');
});
test('two private peers: bounded list, filters/stats, scoped erase across tickets and sessions',async()=>{
 const h=rig(),a=await h.seed('41111','first ticket'),b=await h.seed('52222','second ticket'),c=await h.seed('41111','third');
 assert.equal((await h.store.list({query:'first'})).items[0].id,a);
 assert.equal((await h.store.list({priority:'urgent'})).total,0);
 const page=await h.store.list({limit:1});assert.equal(page.total,3);assert.equal(page.nextCursor,'1');assert.equal(page.items[0].id,c);
 await h.ingest('41111','forget');await assert.rejects(h.store.getDetail(a),{code:'SUPPORT_NOT_FOUND'});
 await assert.rejects(h.store.getDetail(c),{code:'SUPPORT_NOT_FOUND'});assert.equal((await h.store.getDetail(b)).chatId,'52222');
 assert.equal((await h.store.stats()).latestId,b);assert.equal((await h.store.list({})).total,1);
 await assert.rejects(h.store.list({cursor:'-2'}),{code:'SUPPORT_INVALID_REQUEST'});
});
test('bounded threads explicitly request a new ticket, no silent eviction and no invented counts',async()=>{
 const h=rig(),id=await h.seed();
 for(let i=1;i<32;i++){h.advance(61000);assert.equal((await h.ingest('12345','message',{text:'m'+i})).ticketId,id);}
 h.advance(61000);const full=await h.ingest('12345','message',{text:'message over limit'});assert.equal(full.reason,'ticket_full');
 assert.equal((await h.store.publicDetail(id)).messages.length,32);
 const offline=createSupportStore({driver:null});await assert.rejects(offline.stats(),{code:'SUPPORT_UNAVAILABLE'});await assert.rejects(offline.list({}),{code:'SUPPORT_UNAVAILABLE'});
});
test('reauthorize delivery on prepare, before reservation, and following reservation; no unverified send',async()=>{
 const h=rig(),id=await h.seed(),t=transport(),admin=createSupportAdmin({store:h.store,bot:t.bot,clock:h.clock});
 const a={kind:'reply',id,expectedRevision:1,text:'hello'};Object.assign(t.s,{webhookReady:false,setupState:'foreign_webhook'});
 await assert.rejects(request(admin,a),{code:'SUPPORT_WEBHOOK_NOT_READY'});Object.assign(t.s,{webhookReady:true,setupState:'ready'});
 const c=await request(admin,a);t.s.setupState='unchecked';await assert.rejects(admin['support/commit'](c,identity),{code:'SUPPORT_WEBHOOK_NOT_READY'});assert.equal((await h.store.publicDetail(id)).messages.length,1);
 t.s.setupState='ready';const next=await request(admin,a);h.onCas(()=>{Object.assign(t.s,{webhookReady:false,setupState:'unavailable'});});
 const r=await admin['support/commit'](next,identity);assert.equal(r.delivery,'failed');assert.equal(t.calls(),0);
 assert.equal((await h.store.adminAudit())[0].outcome,'failed');assert.equal((await h.store.publicDetail(id)).unread,true);
});
test('Redis adapter strictly bounds keys and encodes conditional atomic writes with expiration',async()=>{
 const capture=[];let result={};const driver=redisDriver(async cmd=>{capture.push(cmd);return result;});
 assert.equal(redisDriver(null),null);await assert.rejects(driver.read(['app:private']),{code:'SUPPORT_UNAVAILABLE'});
 const k=prefix+'settings',k2=prefix+'ticket:PC-000001',k3=prefix+'summary:PC-000001',v='{"enabled":true}';
 result=[v,null];assert.deepEqual(await driver.read([k,k2]),[v,null]);assert.deepEqual(capture.at(-1),['MGET',k,k2]);
 result=1;assert.equal(await driver.cas(new Map([[k,v],[k2,null]]),new Map([[k2,{value:'{}',ttl:KEEP}]]),new Set([k3])),true);
 const cmd=capture.at(-1);assert.equal(cmd[0],'EVAL');assert.match(cmd[1],/redis\.call\('SET'/);assert.equal(cmd[2],'3');
 assert.deepEqual(cmd.slice(6),[createHash('sha1').update(v).digest('hex'),'N','0','','!','S',String(KEEP),'{}','-','D','0','']);
 result=0;assert.equal(await driver.cas(new Map([[k,null]]),new Map([[k,{ttl:null,value:'{}'}]]),new Set()),false);
 await assert.rejects(driver.cas(new Map([[k,v]]),new Map([[k,{value:'x',ttl:KEEP+1}]]),new Set()),{code:'SUPPORT_UNAVAILABLE'});
});
test('stable public link reports unavailable, stays fixed to Telegram after verified setup, no query injection',()=>{
 const t=transport();function get(method){const r={writeHead(status,headers){this.status=status;this.headers=headers;},end(text){this.text=text;}};
  publicLink({method},r,t.bot);return r;}
 assert.equal(get('GET').headers.Location,'https://t.me/MockSupportBot');t.s.botUsername='MockSupportBot?start=tracking';
 assert.equal(get('HEAD').status,503);assert.equal(get('HEAD').text,'');assert.equal(get('POST').status,405);
 t.s.botUsername='MockSupportBot';t.s.webhookReady=false;assert.equal(get('GET').status,503);
});
test('complete RU/EN support path using real modules with stubbed Telegram and isolated store; no external messages',async()=>{
 const h=rig(),sent=[],calls=[];let hook='';
 const secret='fixture_'.repeat(6);
 const bot=tg.createSupportTelegram({store:h.store,token:['100009','x'.repeat(35)].join(':'),webhookSecret:secret,clock:h.clock,
   fetchImpl:async(url,opt)=>{const method=new URL(url).pathname.split('/').pop();calls.push(method);
    let value;if(method==='getMe')value={is_bot:true,username:'MockSupportBot'};else if(method==='getWebhookInfo')value={url:hook,allowed_updates:hook?['message','callback_query']:[]};
    else if(method==='setWebhook'){hook=JSON.parse(opt.body).url;value=true;}else if(method==='sendMessage'||method==='editMessageText'){sent.push(JSON.parse(opt.body));value={message_id:sent.length};}else if(method==='answerCallbackQuery')value=true;else if(method==='sendPhoto')value={message_id:75};
    else throw Error('unexpected fixture operation');return new Response(JSON.stringify({ok:true,result:value}));}});
 await bot.start();assert.deepEqual(calls,['getMe','getWebhookInfo']);const admin=createSupportAdmin({store:h.store,bot,clock:h.clock});
 const setup=await request(admin,{kind:'setup',expectedRevision:0});await admin['support/commit'](setup,identity);assert.equal(bot.status().webhookReady,true);
 async function post(uid,text,callback=false){const from={id:12345,is_bot:false,language_code:'en'},chat={id:12345,type:'private'};
  const ctx=callback?{update_id:uid,callback_query:{id:'cb'+uid,from,message:{message_id:32,date:100,from:{id:100009,is_bot:true},chat},data:text}}:{update_id:uid,message:{message_id:uid,from,chat,text}};
  const req=Readable.from([Buffer.from(JSON.stringify(ctx))]);Object.assign(req,{method:'POST',url:tg.PATH,headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':secret}});
  let status=0;const res={writeHead(n){status=n;},end(){}};await bot.http(req,res);assert.equal(status,200);}
 await post(3001,'/start');await post(3002,'/bug');await post(3003,'Demo crash screen');await post(3003,'Demo crash screen');
 const a=(await h.store.list({})).items;assert.equal(a.length,1);const ticket=a[0];assert.equal(ticket.locale,'en');assert.equal(ticket.category,'bug');
 const r=await request(admin,{kind:'reply',expectedRevision:ticket.revision,id:ticket.id,text:'Thanks for the report.'});
 const both=await Promise.all([admin['support/commit'](r,identity),admin['support/commit'](r,identity)]);assert.deepEqual(both[0],both[1]);assert.equal(both[0].delivery,'sent');
 assert.equal(sent.filter(p=>p.text.includes('Thanks for the report.')).length,1);assert.equal((await h.store.publicDetail(ticket.id)).messages.length,2);
 await post(3004,'/status');assert.ok(sent.at(-1).text.includes(ticket.id));assert.match(sent.at(-1).text,/waiting/i);
 await post(3005,'/close');assert.equal((await h.store.publicDetail(ticket.id)).status,'waiting');const confirmClose=sent.at(-1).reply_markup.inline_keyboard.flat().find(b=>b.callback_data?.startsWith('u:yes:'));assert.ok(confirmClose);await post(3050,confirmClose.callback_data,true);assert.equal((await h.store.publicDetail(ticket.id)).status,'closed');
 await post(3006,'/forget');await post(3007,'/forget_confirm');assert.equal((await h.store.stats()).total,0);
});

test('cold public links share one read-only inspection; no webhook write or invented destination',async()=>{
 const state={configured:true,webhookReady:false,setupState:'unchecked',botUsername:null};let reads=0;
 const bot={status:()=>({...state}),start:async()=>{reads++;await Promise.resolve();Object.assign(state,{webhookReady:true,setupState:'ready',botUsername:'MockSupportBot'});return {...state};}};
 function hit(){const res={writeHead(code,h){this.code=code;this.headers=h;},end(){}};return publicLink({method:'GET'},res,bot).then(()=>res);}
 const out=await Promise.all([hit(),hit(),hit()]);assert.equal(reads,1);assert.ok(out.every(r=>r.code===302&&r.headers.Location==='https://t.me/MockSupportBot'));
 assert.equal((await hit()).code,302);assert.equal(reads,1);
});
test('confirmed reply checks live Telegram route even if cache was ready; malformed private preferences never escape',async()=>{
 const h=rig(),id=await h.seed(),t=transport(),admin=createSupportAdmin({store:h.store,bot:t.bot,clock:h.clock});
 let inspections=0;t.bot.start=async()=>{inspections++;Object.assign(t.s,{webhookReady:false,setupState:'foreign_webhook'});};
 const c=await request(admin,{kind:'reply',id,expectedRevision:1,text:'not sent'});
 await assert.rejects(admin['support/commit'](c,identity),{code:'SUPPORT_WEBHOOK_NOT_READY'});assert.equal(inspections,1);assert.equal(t.calls(),0);
 assert.equal((await h.store.publicDetail(id)).messages.length,1);
 const cfg=await h.store.getSettings();h.db.set(prefix+'settings',{value:JSON.stringify({...cfg,unexpectedPrivateField:'not exposed'}),until:null});
 await assert.rejects(admin['support/settings']({},identity),{code:'SUPPORT_UNAVAILABLE'});
});

test('actual unconfigured service on loopback keeps existing health and gates only exact Support paths',async(t)=>{
 const {spawn}=require('node:child_process'),{once}=require('node:events'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-support-http-'));
 const env={PORT:'0',HOST:'127.0.0.1',DATA_FILE:path.join(dir,'fixture.json'),LIVE_PACKS_DIR:path.join(dir,'packs'),
  NODE_PATH:path.dirname(path.dirname(require.resolve('ws'))),SystemRoot:process.env.SystemRoot||''};
 const child=spawn(process.execPath,[path.join(__dirname,'server.js')],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});
 t.after(async()=>{if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited;}
  const resolved=path.resolve(dir);
  if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('pc-support-http-'))await fs.rm(resolved,{recursive:true,force:true,maxRetries:3});});
 const [out]=await once(child.stdout,'data');const base='http://127.0.0.1:'+out.toString().match(/(\d+)\s*$/)[1];
 let r=await fetch(base+'/api/support/link',{redirect:'manual'});assert.equal(r.status,503);assert.equal(r.headers.get('location'),null);assert.match(await r.text(),/Planet Craft Support/);
 r=await fetch(base+'/api/support/link',{method:'HEAD'});assert.equal(r.status,503);assert.equal(await r.text(),'');
 assert.equal((await fetch(base+'/api/support/link?anything',{redirect:'manual'})).status,404);
 assert.equal((await fetch(base+tg.PATH,{method:'GET'})).status,405);assert.equal((await fetch(base+tg.PATH,{method:'POST'})).status,503);
 assert.equal((await fetch(base+'/health')).status,200);
});
