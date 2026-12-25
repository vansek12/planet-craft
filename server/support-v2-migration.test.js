'use strict';
// Entirely offline. The fixture contains hand-written v1 records, never copied
// production tickets. Verify both forward compatibility and safe rollback.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {createSupportStore,createSupportAdmin,KEEP}=require('./support-core');
const K='pc:support:v1:',DAY=86400000;
const PEER1='8012345671',PEER2='8012345672',TICKET='PC-000731';
const IDN={keyId:'apanel-'+ 'c'.repeat(24),scopes:['read','moderate']};
const LEGACY_KEYS=['autoFaq','enabled','notify','quickReplies','revision'];
const ownerKey=id=>createHash('sha256').update('pc-support-peer-v1\0'+id).digest('hex');
function fixture(){
 let now=Date.UTC(2026,0,10,11,30),since=now-28*DAY,expiry=since+KEEP*1000;
 let writes=0; const rows=new Map();
 function put(k,value,until){rows.set(K+k,{value:JSON.stringify(value),until});}
 function raw(k){const row=rows.get(k);if(!row)return null;if(row.until!==null&&row.until<=now){rows.delete(k);return null;}return row.value;}
 const cfg={revision:12,enabled:true,autoFaq:false,notify:false,quickReplies:[{ru:'test RU',en:'test EN'}]};
 const msg={id:'1111222233334444',at:since,direction:'in',text:'Fictional migration fixture',attachments:[]};
 const meta={id:TICKET,category:'question',status:'new',priority:'normal',locale:'en',createdAt:since,updatedAt:since,revision:1,unread:true,expiresAt:expiry};
 put('settings',cfg,null);put('sequence',731,null);put('catalog',[meta],expiry);
 put('ticket:'+TICKET,{...meta,chatId:PEER1,subject:msg.text,messages:[msg]},expiry);
 put('summary:'+TICKET,msg.text,expiry);
 put('session:'+ownerKey(PEER1),{locale:'en',category:null,ticketId:TICKET,tickets:[{id:TICKET,expiresAt:expiry}],day:Math.floor(since/DAY),count:1,minute:Math.floor(since/60000),burst:1},expiry);
 const driver={
   read:async keys=>keys.map(raw),
   cas:async(expected,changes,deletes)=>{
     for(const [k,v] of expected){if(raw(k)!==v)return false;}
     for(const k of deletes)rows.delete(k);
     for(const [k,{value,ttl}] of changes)rows.set(k,{value,until:ttl===null?null:now+ttl*1000});
     writes++;return true;
   }
 };
 const clock=()=>now,make=()=>createSupportStore({driver,clock,keyActive:key=>key===IDN.keyId});
 const store=make(),bot={status:()=>({configured:true,webhookReady:true,callbacksReady:true,setupState:'ready',botUsername:'TestSupportBot'})};
 const panel=createSupportAdmin({store,bot,clock,monotonicClock:clock});
 const doAction=async action=>{const p=await panel['support/prepare'](action,IDN);
   return panel['support/commit']({confirmationId:p.confirmationId,confirmationText:p.requiredText},IDN);};
 return {store,panel,doAction,make,dt:ms=>{now+=ms;},raw:k=>raw(K+k),record:k=>rows.get(K+k),writes:()=>writes,expiry,cfg};
}
function assertLegacyConfig(f){
 const cfg=JSON.parse(f.raw('settings'));
 // This is the exact key allowlist in the original production v1 decoder.
 assert.deepEqual(Object.keys(cfg).sort(),LEGACY_KEYS);
 assert.equal(typeof cfg.notify,'boolean');assert.equal(typeof cfg.enabled,'boolean');assert.equal(typeof cfg.autoFaq,'boolean');
 assert.ok(Number.isSafeInteger(cfg.revision));assert.ok(Array.isArray(cfg.quickReplies));return cfg;
}
test('legacy Redis shape: reading support on upgrade is nonmutating and preserves owner-free DTOs',async()=>{
 const f=fixture(),before=f.raw('ticket:'+TICKET);
 for(const st of [f.store,f.make()]){
  const stats=await st.stats(),list=await st.list({}),detail=await st.publicDetail(TICKET);
  assert.equal(stats.total,1);assert.equal(stats.unread,1);assert.equal(list.items[0].id,TICKET);
  assert.equal(detail.messages.length,1);assert.equal(detail.messages[0].text,'Fictional migration fixture');
  assert.equal(JSON.stringify(detail).includes(PEER1),false);
  assert.equal((await st.getSettings()).revision,12);
 }
 assert.equal(f.writes(),0);assert.equal(f.raw('ticket:'+TICKET),before);
 assert.deepEqual(assertLegacyConfig(f),f.cfg);
});
test('new and old APANEL protocol clients coexist; no private roster or appearance in old settings record',async()=>{
 const f=fixture(),get=async arg=>f.panel['support/settings'](arg,IDN);
 const legacy=await get({});assert.equal(legacy.revision,12);
 assert.ok(!Object.hasOwn(legacy,'adminTelegram'));assert.ok(!Object.hasOwn(legacy,'presentation'));
 const modern=await get({v:2});
 assert.equal(modern.revision,12);assert.ok(modern.presentation);assert.ok(modern.adminTelegram);
 const appearance=structuredClone(modern.presentation);appearance.banner='none';appearance.welcome.en='An offline fixture welcome.';
 const settings={enabled:f.cfg.enabled,autoFaq:f.cfg.autoFaq,notify:f.cfg.notify,quickReplies:f.cfg.quickReplies};
 await f.doAction({kind:'settings',expectedRevision:12,settings:{...settings,presentation:appearance}});
 assert.equal((await get({v:2})).presentation.welcome.en,appearance.welcome.en);
 assert.equal(assertLegacyConfig(f).revision,13);
 // Old binary sends no appearance field; must preserve v2 state on an ordinary edit.
 await f.doAction({kind:'settings',expectedRevision:13,settings:{...settings,autoFaq:true}});
 assert.equal((await get({v:2})).presentation.banner,'none');assert.equal((await get({v:2})).presentation.welcome.en,appearance.welcome.en);
 assert.equal(assertLegacyConfig(f).revision,14);
 assert.equal((await f.store.publicDetail(TICKET)).messages.length,1);
});
test('v1 ticket continues after upgrade, keeps original absolute expiry and non-reused sequence',async()=>{
 const f=fixture();const first=await f.store.ingest({updateId:70441,chatId:PEER1,kind:'message',text:'Synthetic post-upgrade follow-up'});
 assert.equal(first.ticketId,TICKET);assert.notEqual(first.created,true);
 assert.equal((await f.make().publicDetail(TICKET)).messages.length,2);
 assert.equal(f.record('ticket:'+TICKET).until,f.expiry);
 assert.equal(f.record('summary:'+TICKET).until,f.expiry);
 await f.store.ingest({updateId:70442,chatId:PEER2,kind:'category',category:'suggestion',initialLocale:'ru'});
 const second=await f.store.ingest({updateId:70443,chatId:PEER2,kind:'message',text:'Separate synthetic request'});
 assert.equal(second.ticketId,'PC-000732');assert.equal((await f.store.stats()).total,2);
 f.dt(2*DAY+1);
 assert.equal(f.raw('ticket:'+TICKET),null);assert.equal(f.raw('summary:'+TICKET),null);
 assert.equal((await f.make().stats()).total,1);
 assert.equal((await f.make().publicDetail(second.ticketId)).id,second.ticketId);
 assert.equal(f.raw('sequence'),'732');
});
