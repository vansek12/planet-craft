'use strict';
// In-memory contract tests for our support dispatcher. No sockets, account,
// Telegram API, real credentials or production store are used by these tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const { createAdminRouter, signatureMessage } = require('./admin');

const ROUTES = ['support/list','support/detail','support/stats','support/settings','support/attachment','support/prepare','support/commit'];
const base = '/admin/v1/';
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex');
function fixtureKey(scopes) {
  const {publicKey, privateKey} = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({format:'der',type:'spki'}).subarray(-32);
  return { privateKey, config:{keyId:'apanel-'+hash(raw).slice(0,24),publicKey:raw.toString('base64'),scopes} };
}
function dispatcher(keys, handlers) {
  return createAdminRouter({keyConfig:JSON.stringify(keys.map(k => k.config)),handlers});
}
async function post(router, path, body, extra={}) {
  const wire = Buffer.from(JSON.stringify(body),'utf8');
  const req = Readable.from([wire]);
  Object.assign(req,{method:'POST',url:path,headers:{'content-type':'application/json','content-length':String(wire.length),...extra}});
  const result={};
  const res={headersSent:false,destroyed:false,
    writeHead(status,headers){result.status=status;result.headers=headers;this.headersSent=true;},
    end(raw){result.body=JSON.parse(String(raw));}
  };
  await router.http(req,res);
  assert.ok(Number.isInteger(result.status),'dispatcher completed');
  return result;
}
async function signed(router,key,route,body={}) {
  const path=base+route,keyId=key.config.keyId;
  const request={keyId,method:'POST',path,bodySha256:hash(JSON.stringify(body))};
  const challenge=await post(router,base+'challenge',request);
  assert.equal(challenge.status,200,'registered support route has a challenge');
  const {nonce,expiresAt}=challenge.body;
  const sig=crypto.sign(null,signatureMessage({...request,nonce,expiresAt}),key.privateKey).toString('base64');
  return post(router,path,body,{'x-pc-admin-key':keyId,'x-pc-admin-nonce':nonce,'x-pc-admin-signature':sig});
}
function fakeHandlers() {
  const calls=[];
  return {calls,handlers:Object.fromEntries(ROUTES.map(route=>[route,async(_body,identity)=>{calls.push({route,key:identity?.keyId});return {testOnly:true};}]))};
}

test('all seven support operations deny unsigned requests without consulting a handler',async()=>{
  const owner=fixtureKey(['read','moderate']);const {calls,handlers}=fakeHandlers();const router=dispatcher([owner],handlers);
  for(const route of ROUTES){const r=await post(router,base+route,{});assert.equal(r.status,401,route);assert.equal(r.headers['Cache-Control'],'no-store');assert.deepEqual(r.body,{error:'ADMIN_AUTH_REQUIRED'});}
  assert.deepEqual(calls,[]);
});

test('read-only diagnostics can see aggregates but not private cases, attachments or mutations',async()=>{
  const reader=fixtureKey(['read']);const {calls,handlers}=fakeHandlers();const router=dispatcher([reader],handlers);
  for(const route of ['support/stats','support/settings']){const r=await signed(router,reader,route);assert.equal(r.status,200,route);}
  for(const route of ['support/list','support/detail','support/attachment','support/prepare','support/commit']){const r=await signed(router,reader,route);assert.equal(r.status,403,route);}
  assert.deepEqual(calls.map(x=>x.route),['support/stats','support/settings']);
});

test('moderator calls pass through the fixed signed support routes without substituting identity or scope',async()=>{
  const owner=fixtureKey(['read','moderate']);const {calls,handlers}=fakeHandlers();const router=dispatcher([owner],handlers);
  for(const route of ROUTES){const r=await signed(router,owner,route);assert.equal(r.status,200,route);assert.equal(r.headers['Cache-Control'],'no-store');}
  assert.deepEqual(calls.map(x=>x.route),ROUTES);
  for(const call of calls.filter(x=>['support/prepare','support/commit'].includes(x.route))){assert.equal(call.key,owner.config.keyId);}
});

// Storage fixture implements the narrow compare-and-set contract, including
// expiration so the privacy checks can run without Redis or time delays.
function memoryDriver(clock) {
  const rows=new Map();
  const get=(k)=>{const entry=rows.get(k);if(!entry)return null;if(entry.expiresAt!==null&&entry.expiresAt<=clock()){rows.delete(k);return null;}return entry.value;};
  return {
    async read(keys){return keys.map(get);},
    async cas(expected,writes,deletes){
      for(const [k,v] of expected){if(get(k)!==v)return false;}
      for(const k of deletes)rows.delete(k);
      for(const [k,v] of writes){rows.set(k,{value:v.value,expiresAt:v.ttl==null?null:clock()+v.ttl*1000});}
      return true;
    },
    live(){return [...rows.keys()].map(k=>[k,get(k)]).filter(x=>x[1]!==null);}
  };
}
function supportFixture(){
  const {createSupportStore,createSupportAdmin}=require('./support-core');
  let now=Date.UTC(2026,11,25,12),sends=0,sendOutcome='sent',readiness='ready',fixtureFile=Buffer.from('test','utf8');const destinations=[];
  const clock=()=>now,driver=memoryDriver(clock),store=createSupportStore({driver,clock});
  const bot={status:()=>({configured:true,webhookReady:readiness==='ready',botUsername:'FixtureSupportBot',setupState:readiness,lastWebhookAt:now,pendingUpdates:0}),
    sendReply:async(chatId,text)=>{sends++;destinations.push({chatId,text});if(sendOutcome==='transportException')throw new Error('test transport unavailable');return {delivery:sendOutcome};},
    fetchAttachment:async()=>fixtureFile,
    setup:async()=>({configured:true,webhookReady:true})};
  const handlers=createSupportAdmin({store,bot,clock,monotonicClock:clock});
  const owner=fixtureKey(['read','moderate']),reader=fixtureKey(['read']);
  const router=dispatcher([owner,reader],handlers);
  return {store,driver,router,owner,reader,sends:()=>sends,destinations,setReadiness(s){readiness=s;},setFile(b){fixtureFile=Buffer.from(b);},setOutcome(s){sendOutcome=s;},advance(ms){now+=ms;}};
}
async function seed(f) {
  const chatId='101101101',fileId='FictionalFileIdABCDEF012345',sample='Synthetic issue for support checks';
  await f.store.ingest({updateId:15,chatId,kind:'category',category:'bug',initialLocale:'en'});
  const inbound={updateId:16,chatId,kind:'message',initialLocale:'en',text:sample,attachments:[{fileId,name:'ticket.log',mime:'text/plain',size:4}]};
  const created=await f.store.ingest(inbound);
  assert.match(created.ticketId,/^PC-[0-9]{6,12}$/);
  return {id:created.ticketId,chatId,fileId,sample,inbound};
}

test('real support DTOs expose case content only in its thread; Telegram routing and retrieval IDs stay private',async()=>{
  const f=supportFixture(),caseInfo=await seed(f);
  const list=await signed(f.router,f.owner,'support/list',{});
  const detail=await signed(f.router,f.owner,'support/detail',{id:caseInfo.id});
  const stats=await signed(f.router,f.reader,'support/stats',{});
  assert.equal(list.status,200);assert.equal(detail.status,200);assert.equal(stats.status,200);
  assert.ok(list.body.items.some(x=>x.id===caseInfo.id));assert.equal(detail.body.id,caseInfo.id);
  const message=detail.body.messages.find(x=>x.text===caseInfo.sample);assert.ok(message);
  assert.equal(message.attachments.length,1);assert.equal(message.attachments[0].mime,'text/plain');
  for(const response of [list,detail,stats]){
    const basic=JSON.stringify(response.body);
    assert.equal(basic.includes(caseInfo.chatId),false,'chat IDs stay in server storage');
    assert.equal(basic.includes(caseInfo.fileId),false,'opaque Telegram file IDs stay in server storage');
    assert.equal(basic.includes('api.telegram.org'),false,'no Telegram API URLs leave server');
    assert.equal(response.headers['Cache-Control'],'no-store');
  }
  assert.equal(JSON.stringify(stats.body).includes(caseInfo.sample),false,'aggregate read has no message text');
  assert.equal(f.sends(),0);
});

test('Telegram retry preserves one ticket and one inbound message; stored PII expires without maintenance traffic',async()=>{
  const f=supportFixture(),c=await seed(f);
  await f.store.ingest(c.inbound);
  const detail=await signed(f.router,f.owner,'support/detail',{id:c.id});assert.equal(detail.status,200);
  assert.equal(detail.body.messages.filter(x=>x.text===c.sample).length,1);
  const stats=await signed(f.router,f.owner,'support/stats',{});assert.equal(stats.body.total,1);
  f.advance(91*86400000);
  // Read only from the simulated TTL store itself: no sweeper has run here.
  const stored=JSON.stringify(f.driver.live());
  for(const privateValue of [c.sample,c.chatId,c.fileId])assert.equal(stored.includes(privateValue),false);
  const result=await signed(f.router,f.owner,'support/detail',{id:c.id});assert.notEqual(result.status,200);
  assert.equal(f.sends(),0);
});

// Fixed Telegram API responses only; no fetch to any real host occurs.
function telegramFixture({ownHook=false, token=true, secret}={}) {
  const {createSupportTelegram}=require('./support-telegram');
  const fixtureToken=['101010101',Buffer.alloc(26,0x6a).toString('base64url')].join(':');
  const trace=[],ownerChatId='937173817';
  const hook=ownHook?'https://planet-craft.onrender.com/api/support/telegram/webhook':'https://example.invalid/independent-existing-bot';
  const fakeFetch=async(url,init)=>{
    const parsed=new URL(url);assert.equal(parsed.origin,'https://api.telegram.org');
    const method=parsed.pathname.split('/').pop();trace.push(method);
    const response=method==='getMe'?{id:101010101,is_bot:true,first_name:'Fixture',username:'FixtureSupportBot'}:method==='getWebhookInfo'?{url:hook,pending_update_count:0}:true;
    return new Response(JSON.stringify({ok:true,result:response}),{headers:{'content-type':'application/json'}});
  };
  const bot=createSupportTelegram({token:token?fixtureToken:undefined,webhookSecret:secret,store:{},fetchImpl:fakeFetch,ownerChatId});
  return {bot,trace,fixtureToken,ownerChatId,hook};
}

test('an absent support token does not contact Telegram or expose a fictitious configured bot',async()=>{
  const t=telegramFixture({token:false});await t.bot.start();
  const result=await t.bot.status();assert.equal(result.configured,false);assert.equal(result.webhookReady,false);assert.deepEqual(t.trace,[]);
});

test('status checks are read-only and setup does not replace a webhook owned by a different service',async()=>{
  const t=telegramFixture();await t.bot.start();
  const status=await t.bot.status();assert.equal(status.webhookReady,false);
  await Promise.resolve().then(()=>t.bot.setup()).catch(()=>null);
  const publicStatus=JSON.stringify(await t.bot.status());
  assert.ok(t.trace.includes('getWebhookInfo'),'existing webhook was inspected');
  assert.equal(t.trace.some(m=>!['getMe','getWebhookInfo'].includes(m)),false,'no Telegram state mutation');
  for(const s of [t.fixtureToken,t.ownerChatId,t.hook,'api.telegram.org/bot'])assert.equal(publicStatus.includes(s),false,'no secrets, private IDs or unrelated URLs in returned diagnostics');
});

for(const outcome of ['sent','transportException']){
  test('a review is not a send; confirmed '+outcome+' is not automatically repeated',async()=>{
    const f=supportFixture(),c=await seed(f);f.setOutcome(outcome);
    const text='Thank you for the synthetic report.';
    const current=await signed(f.router,f.owner,'support/detail',{id:c.id});
    assert.equal(current.status,200);
    const prepared=await signed(f.router,f.owner,'support/prepare',{kind:'reply',id:c.id,expectedRevision:current.body.revision,text});
    assert.equal(prepared.status,200,JSON.stringify(prepared.body));
    const {confirmationId,requiredText}=prepared.body;
    assert.equal(typeof requiredText,'string');assert.ok(requiredText.length>0);assert.equal(f.sends(),0);
    const decision={confirmationId,confirmationText:requiredText};
    const done=await signed(f.router,f.owner,'support/commit',decision);
    assert.equal(done.status,200,JSON.stringify(done.body));
    assert.deepEqual(f.destinations,[{chatId:c.chatId,text}]);
    const after=await signed(f.router,f.owner,'support/detail',{id:c.id});
    assert.equal(after.status,200);
    const replies=after.body.messages.filter(m=>m.direction==='out'&&m.text===text);
    assert.equal(replies.length,1);assert.equal(replies[0].delivery,outcome==='sent'?'sent':'unknown');
    const again=await signed(f.router,f.owner,'support/commit',decision);
    if(again.status===200)assert.deepEqual(again.body,done.body,'same stored receipt');else assert.ok(again.status>=400);assert.equal(f.sends(),1);
  });
}

test('moderator explicitly requests a stored attachment, without exposing routing IDs or retrieval links',async()=>{
  const f=supportFixture(),c=await seed(f);
  const detail=await signed(f.router,f.owner,'support/detail',{id:c.id});
  const meta=detail.body.messages.find(m=>m.attachments?.length).attachments[0];
  const result=await signed(f.router,f.owner,'support/attachment',{id:c.id,attachmentId:meta.id});
  assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal(result.body.mime,'text/plain');assert.equal(result.body.size,4);
  assert.equal(Buffer.from(result.body.dataBase64,'base64').toString('utf8'),'test');
  const serialized=JSON.stringify(result.body);
  for(const s of [c.fileId,c.chatId,'api.telegram.org'])assert.equal(serialized.includes(s),false);
  assert.equal(f.sends(),0);
});
test('readiness must still hold on a reviewed reply; an unrelated or unconfirmed webhook is never a route for support replies',async()=>{
  const f=supportFixture(),c=await seed(f);
  const d=await signed(f.router,f.owner,'support/detail',{id:c.id});
  const body={kind:'reply',expectedRevision:d.body.revision,id:c.id,text:'Synthetic readiness check.'};
  f.setReadiness('foreign_webhook');
  const foreign=await signed(f.router,f.owner,'support/prepare',body);assert.equal(foreign.status,200);
  f.setReadiness('not_registered');
  const stopped=await signed(f.router,f.owner,'support/commit',{confirmationId:foreign.body.confirmationId,confirmationText:foreign.body.requiredText});
  assert.equal(stopped.status,200);assert.equal(stopped.body.delivery,'failed');assert.equal(f.sends(),0);
  const stored=await signed(f.router,f.owner,'support/detail',{id:c.id,v:3});assert.equal(stored.body.messages.at(-1).deliveryError,'not_ready');assert.equal(stored.body.messages.at(-1).retryAllowed,true);
});

test('the signed file response declares the real size after redaction, not the original Telegram log size',async()=>{
  const f=supportFixture(),c=await seed(f);const sanitized=Buffer.from('[redacted]','utf8');f.setFile(sanitized);
  const detail=await signed(f.router,f.owner,'support/detail',{id:c.id});const meta=detail.body.messages.find(m=>m.attachments?.length).attachments[0];
  assert.notEqual(meta.size,sanitized.length);
  const file=await signed(f.router,f.owner,'support/attachment',{id:c.id,attachmentId:meta.id});assert.equal(file.status,200);
  assert.equal(file.body.size,sanitized.length);assert.deepEqual(Buffer.from(file.body.dataBase64,'base64'),sanitized);
});
test('English conversation reports a live status and never returns a forgotten or expired ticket',async()=>{
  const {createSupportTelegram}=require('./support-telegram');const f=supportFixture();const answers=[];
  const chat=937173818,placeholderSecret='fixtureOnly_'.repeat(4);
  const adapter=createSupportTelegram({store:f.store,token:['101010100',Buffer.alloc(26,0x6a).toString('base64url')].join(':'),webhookSecret:placeholderSecret,fetchImpl:async(url,init)=>{
    const u=new URL(url);assert.equal(u.origin,'https://api.telegram.org');assert.equal(u.pathname.split('/').pop(),'sendMessage');
    const envelope=JSON.parse(init.body);assert.equal(String(envelope.chat_id),String(chat));answers.push(envelope.text);
    return new Response(JSON.stringify({ok:true,result:{message_id:answers.length}}),{headers:{'content-type':'application/json'}});
  }});
  let updateId=100;
  async function message(text){const raw=Buffer.from(JSON.stringify({update_id:++updateId,message:{message_id:updateId,date:1700000000,chat:{type:'private',id:chat},from:{is_bot:false,id:chat,language_code:'en'},text}}));
    const req=Readable.from([raw]);Object.assign(req,{method:'POST',url:'/api/support/telegram/webhook',headers:{'content-type':'application/json','content-length':String(raw.length),'x-telegram-bot-api-secret-token':placeholderSecret}});
    let status=0;const res={headersSent:false,destroyed:false,writeHead(code){status=code;this.headersSent=true;},end(){}};
    await adapter.http(req,res);assert.equal(status,200);return answers.at(-1);
  }
  await message('/bug');const receipt=await message('Synthetic report for /status.');
  const id=receipt.match(/PC-\d{6,12}/)?.[0];assert.ok(id);
  const first=await message('/status');assert.ok(first.includes(id));assert.match(first,/\bnew\b/i);
  const detail=await signed(f.router,f.owner,'support/detail',{id});const prepared=await signed(f.router,f.owner,'support/prepare',{kind:'update',expectedRevision:detail.body.revision,id,status:'in_progress'});
  assert.equal(prepared.status,200);const changed=await signed(f.router,f.owner,'support/commit',{confirmationId:prepared.body.confirmationId,confirmationText:prepared.body.requiredText});assert.equal(changed.status,200);
  const changedStatus=await message('/status');assert.ok(changedStatus.includes(id));assert.match(changedStatus,/in progress/i);
  await message('/forget');await message('/forget_confirm');const disappeared=await message('/status');assert.equal(disappeared.includes(id),false);
  const after=await signed(f.router,f.owner,'support/detail',{id});assert.equal(after.status,404);
});