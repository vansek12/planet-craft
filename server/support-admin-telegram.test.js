'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {createSupportStore,createSupportAdmin}=require('./support-core');
const {createTelegramAdmin,context}=require('./support-admin-telegram');
const {defaultPresentation}=require('./support-user-ux');
const keyId='apanel-'+ 'a'.repeat(24),key2='apanel-'+ 'b'.repeat(24);
const identity={keyId,scopes:['read','moderate','flags']};
const prefix='pc:support:v1:';
function rig(){
 let n=Date.UTC(2026,1,1),seq=100,sendOutcome={delivery:'sent'},revoking=null;const db=new Map(),active=new Set([keyId]),events=[],out=[];
 const clock=()=>n;
 function raw(k){const x=db.get(k);if(x&&x.until!==null&&n>=x.until)db.delete(k);return db.get(k)?.value??null;}
 const driver={read:async keys=>keys.map(raw),cas:async(e,w,d)=>{assert.ok(new Set([...e.keys(),...w.keys(),...d]).size<=28,'Redis adapter CAS bound');
   if(revoking){const fn=revoking;revoking=null;await fn();}
   if([...e].some(([k,v])=>raw(k)!==v))return false;
   d.forEach(k=>db.delete(k));w.forEach(({value,ttl},k)=>db.set(k,{value,until:ttl===null?null:n+ttl*1000}));return true;}};
 const store=createSupportStore({driver,clock,keyActive:id=>active.has(id)});
 const transport={sendText:async(chat,text,kb)=>{events.push({channel:chat,text,kb,mode:'send'});return sendOutcome;},
 editText:async(chat,mid,text,kb)=>{events.push({channel:chat,text,kb,mode:'edit',mid});return {delivery:'sent'};},ack:async()=>{},
 sendReply:async(chat,text,meta)=>{out.push({chat,text,meta});return {delivery:'sent'};},
 sendAttachment:async(chat,_f,meta,pre)=>{await pre();events.push({channel:chat,mode:'file',type:meta.mime});return {delivery:'sent'};}};
 const tg=createTelegramAdmin({store,transport,clock}),bot={status:()=>({configured:true,webhookReady:true,callbacksReady:true,botUsername:'DemoSupportBot'}),sendReply:transport.sendReply};
 const ap=createSupportAdmin({store,bot,clock,monotonicClock:clock});
 const pairInfo=async()=>ap['support/settings']({v:2},identity);
 const act=async(a,ident=identity)=>{const p=await ap['support/prepare'](a,ident);return ap['support/commit']({confirmationId:p.confirmationId,confirmationText:p.requiredText},ident);};
 const pairing=async(kind,slot='owner',code,ident=identity)=>act({kind,expectedRevision:(await store.getSettings()).revision,slot,...(code?{code}:{})},ident);
 const msg=(chat,text,id=++seq)=>({update_id:id,message:{message_id:id,chat:{id:chat,type:'private'},from:{id:chat,is_bot:false,language_code:'en'},text}});
 const callback=(chat,data,id=++seq)=>({update_id:id,callback_query:{id:'cb'+id,from:{id:chat,is_bot:false,language_code:'en'},message:{message_id:123,date:100,from:{id:99,is_bot:true},chat:{id:chat,type:'private'}},data}});
 async function link(chat,slot='owner'){const r=await pairing('link_begin',slot);const p=new URL(r.pairUrl).searchParams.get('start');assert.match(p,/^pcadm_[a-f0-9]{32}$/);
  assert.equal(await tg.handle(msg(chat,'/start '+p)),true);const code=events.at(-1).text.match(/^\d{8}$/m)[0];await pairing('link_confirm',slot,code);return {p,code};}
 async function click(chat,prefix){const data=events.at(-1).kb?.inline_keyboard.flat().map(b=>b.callback_data).find(d=>d.startsWith('a2:'+prefix+':'));assert.ok(data,'button: '+prefix);
  const c=callback(chat,data);assert.equal(await tg.handle(c),true);return c;}
 async function seed(chat='455555',file=false){await store.ingest({chatId:chat,updateId:++seq,kind:'category',category:'bug',initialLocale:'en'});
  return (await store.ingest({chatId:chat,updateId:++seq,kind:'message',text:'My issue',attachments:file?[{fileId:'fixture_42',mime:'text/plain',size:10}]:[]})).ticketId;}
 return {db,active,events,out,raw,clock,advance:ms=>{n+=ms;},store,ap,pairInfo,act,pairing,link,msg,callback,click,tg,seed,transport,
 setOutcome:x=>{sendOutcome=x;},onCas:f=>{revoking=f;},id:()=>++seq};
}
test('successful card display marks only that ticket read, not notifications/lists or failed render; APANEL counters share state',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111'),other=await h.seed('211112');const initial=await h.store.publicDetail(id,3),expiry=h.db.get(prefix+'ticket:'+id).until;
 await h.tg.notifyCreated(id);assert.equal((await h.store.stats()).unread,2);
 await h.tg.handle(h.callback(111111,'a2:home'));assert.equal((await h.store.stats()).unread,2);await h.click(111111,'list:0:unread');assert.equal((await h.store.stats()).unread,2);
 const g=await h.store.adminAccess.grant('111111'),cb='a2:ticket:'+id+':'+g.epoch.slice(0,12),edit=h.transport.editText;
 h.transport.editText=async()=>({delivery:'unknown'});await h.tg.handle(h.callback(111111,cb));assert.equal((await h.store.publicDetail(id,3)).unread,true);
 h.transport.editText=edit;await h.tg.handle(h.callback(111111,cb));
 const d=await h.ap['support/detail']({id,v:3},identity);assert.equal(d.unread,false);assert.equal(d.revision,initial.revision);assert.equal(d.updatedAt,initial.updatedAt);assert.equal(h.db.get(prefix+'ticket:'+id).until,expiry);
 assert.match(h.events.at(-1).text,/Latest message/);assert.match(h.events.at(-1).text,/My issue/);
 assert.equal((await h.ap['support/stats']({},identity)).unread,1);assert.equal((await h.store.publicDetail(other,3)).unread,true);
 await h.click(111111,'list:0:back');const visible=h.events.at(-1).kb.inline_keyboard.flat().filter(b=>b.callback_data.startsWith('a2:ticket:')).map(b=>b.text);assert.equal(visible.length,1);assert.ok(visible[0].includes(other));
});
test('new inbound reopens unread; older history cannot clear newer unread; newest history may',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111');const g=await h.store.adminAccess.grant('111111'),cb=command=>'a2:'+command+':'+g.epoch.slice(0,12);
 await h.tg.handle(h.callback(111111,cb('ticket:'+id)));assert.equal((await h.store.publicDetail(id,3)).unread,false);
 await h.store.ingest({chatId:'211111',updateId:h.id(),kind:'message',text:'latest fixture'});const newer=await h.store.publicDetail(id,3);assert.equal(newer.unread,true);assert.equal((await h.store.stats()).unread,1);
 await h.tg.handle(h.callback(111111,cb('history:'+id+':1')));assert.match(h.events.at(-1).text,/My issue/);assert.equal((await h.store.publicDetail(id,3)).unread,true);
 await h.tg.handle(h.callback(111111,cb('history:'+id+':0')));assert.match(h.events.at(-1).text,/latest fixture/);assert.equal((await h.store.publicDetail(id,3)).unread,false);assert.equal((await h.store.publicDetail(id,3)).revision,newer.revision);
});
test('read CAS does not clear a newly arrived message after render or during CAS; revoked helper cannot mark read',async()=>{
 const h=rig();await h.link(111111);await h.link(222222,'helper1');const id=await h.seed('211111'),g=await h.store.adminAccess.grant('222222'),cb='a2:ticket:'+id+':'+g.epoch.slice(0,12),edit=h.transport.editText;
 h.transport.editText=async(...args)=>{const rendered=await edit(...args);await h.store.ingest({chatId:'211111',updateId:h.id(),kind:'message',text:'arrived during display'});return rendered;};
 await h.tg.handle(h.callback(222222,cb));assert.equal((await h.store.publicDetail(id,3)).unread,true);
 h.transport.editText=async(...args)=>{const rendered=await edit(...args);h.onCas(()=>h.store.ingest({chatId:'211111',updateId:h.id(),kind:'message',text:'arrived during CAS'}));return rendered;};
 await h.tg.handle(h.callback(222222,cb));assert.equal((await h.store.publicDetail(id,3)).unread,true);
 h.transport.editText=async(...args)=>{const rendered=await edit(...args);await h.pairing('link_revoke','helper1');return rendered;};
 await h.tg.handle(h.callback(222222,cb));assert.equal((await h.store.publicDetail(id,3)).unread,true);
 await assert.rejects(h.store.markRead(g,id,(await h.store.publicDetail(id,3)).revision),{code:'SUPPORT_LINK_DENIED'});
 const own=await h.store.adminAccess.grant('111111');h.transport.editText=edit;await h.tg.handle(h.callback(111111,'a2:ticket:'+id+':'+own.epoch.slice(0,12)));assert.equal((await h.store.publicDetail(id,3)).unread,false);
});
test('read flag does not advance action revision or disturb pending reply delivery status',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111'),g=await h.store.adminAccess.grant('111111'),a={kind:'reply',id,expectedRevision:1,text:'fixture'},op='d'.repeat(32);
 const r=await h.store.reserve(a,op,g.actor,g),before=await h.store.publicDetail(id,3);assert.equal(r.revision,before.revision);assert.equal(before.unread,true);
 await h.tg.handle(h.callback(111111,'a2:ticket:'+id+':'+g.epoch.slice(0,12)));const read=await h.store.publicDetail(id,3);assert.equal(read.unread,false);assert.equal(read.revision,before.revision);assert.equal(read.updatedAt,before.updatedAt);
 await h.store.finish(a,op,'sent');assert.equal((await h.store.publicDetail(id,3)).status,'waiting');
});
test('admin dashboard filters and counters distinguish unread, workflow status and all, in both languages',async()=>{
 const h=rig();await h.link(111111);const fresh=await h.seed('211111'),work=await h.seed('211112'),waiting=await h.seed('211113'),closed=await h.seed('211114'),g=await h.store.adminAccess.grant('111111');
 for(const [id,status] of [[work,'in_progress'],[waiting,'waiting'],[closed,'closed']])await h.store.reserve({kind:'update',id,expectedRevision:1,status},randomBytes(16).toString('hex'),g.actor,g);
 await h.tg.handle(h.callback(111111,'a2:home'));const home=h.events.at(-1).kb.inline_keyboard.flat().map(b=>b.text).join(' | ');assert.match(home,/Unread · 1/);assert.match(home,/All · 4/);assert.match(home,/New · 1/);
 for(const [k,id] of [['new',fresh],['unread',fresh],['in_progress',work],['waiting',waiting],['closed',closed]]){await h.click(111111,'list:0:'+k);const visible=h.events.at(-1).kb.inline_keyboard.flat().filter(b=>b.callback_data.startsWith('a2:ticket:')).map(b=>b.text);assert.equal(visible.length,1);assert.ok(visible[0].includes(id));}
 await h.click(111111,'list:0:all');assert.equal(h.events.at(-1).kb.inline_keyboard.flat().filter(b=>b.callback_data.startsWith('a2:ticket:')).length,4);assert.equal((await h.store.stats()).unread,1);
 await h.tg.handle(h.callback(111111,'a2:home'));await h.click(111111,'lang');const ru=h.events.at(-1).kb.inline_keyboard.flat().map(b=>b.text).join(' | ');assert.match(ru,/Непрочитанные · 1/);assert.match(ru,/Все · 4/);assert.match(ru,/В работе · 1/);assert.match(ru,/Ждём ответа · 1/);assert.match(ru,/Закрытые · 1/);
});
test('old admin list/card callbacks and /admin still work; generated callbacks fit the Telegram 64-byte limit',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111',true),g=await h.store.adminAccess.grant('111111'),cb=cmd=>'a2:'+cmd+':'+g.epoch.slice(0,12);
 await h.tg.handle(h.msg(111111,'/admin'));await h.tg.handle(h.callback(111111,cb('list:0')));assert.ok(h.events.at(-1).kb.inline_keyboard.flat().some(b=>b.callback_data.includes('ticket:'+id)));
 await h.tg.handle(h.callback(111111,cb('card:'+id)));assert.match(h.events.at(-1).text,/Latest message/);assert.equal((await h.store.publicDetail(id,3)).unread,false);
 await h.click(111111,'history');await h.click(111111,'file');assert.equal(h.events.at(-1).mode,'file');
 await h.tg.handle(h.callback(111111,cb('ticket:'+id)));await h.click(111111,'priority');
 assert.ok(h.events.flatMap(e=>e.kb?.inline_keyboard.flat()||[]).every(b=>Buffer.byteLength(b.callback_data,'utf8')<=64));
 // Maximum-length supported ticket and attachment IDs still fit.
 assert.ok(Buffer.byteLength(cb('file:PC-123456789012:'+('a'.repeat(16))))<=64);
 assert.ok(Buffer.byteLength(cb('retry:PC-123456789012:'+('a'.repeat(16))))<=64);
});
test('pairing requires same authorized APANEL signer + one-time Telegram proof, hides identifiers',async()=>{
 const h=rig(),begin=await h.pairing('link_begin');const token=new URL(begin.pairUrl).searchParams.get('start');
 assert.equal((await h.pairInfo()).adminTelegram.pairing,'pending');assert.ok(!h.raw(prefix+'tg:pair').includes(token.slice(6)));
 await h.tg.handle(h.msg(555555,'/start '+token));const code=h.events.at(-1).text.match(/^\d{8}$/m)[0];
 assert.ok(!h.raw(prefix+'tg:pair').includes('"code":"'+code+'"'));assert.equal(await h.tg.isAdmin('555555'),false);
 h.active.add(key2);await assert.rejects(h.pairing('link_confirm','owner',code,{...identity,keyId:key2}),{code:'SUPPORT_LINK_INVALID'});
 await h.tg.handle(h.msg(666666,'/start '+token));assert.doesNotMatch(h.events.at(-1).text,/^\d{8}$/m);
 await h.pairing('link_confirm','owner',code);assert.equal(await h.tg.isAdmin('555555'),true);assert.equal(await h.tg.isAdmin('666666'),false);
 const meta=(await h.pairInfo()).adminTelegram;assert.equal(meta.linked,true);assert.equal(meta.pairing,'none');assert.equal(meta.helpers.length,3);assert.ok(!JSON.stringify(meta).includes('555555'));
 assert.equal(h.raw(prefix+'tg:pair'),null);await assert.rejects(h.pairing('link_confirm','owner',code),{code:'SUPPORT_LINK_INVALID'});
 const audit=JSON.stringify(await h.store.adminAudit());assert.ok(!audit.includes('555555')&&!audit.includes(token)&&!audit.includes(code));
});
test('an unrelated peer at its local pairing quota does not block the genuine one-time owner flow',async()=>{
 const h=rig(),invalid='/start pcadm_'+'0'.repeat(32);
 for(let i=0;i<3;i++)await h.tg.handle(h.msg(555555,invalid));
 const delivered=h.events.length;await h.tg.handle(h.msg(555555,invalid));assert.equal(h.events.length,delivered);
 await h.link(666666);assert.equal(await h.tg.isAdmin('666666'),true);assert.equal(await h.tg.isAdmin('555555'),false);
});
test('bounded attempts, just-expired invitation, duplicate chat across slots and scope denial',async()=>{
 const h=rig();await assert.rejects(h.pairing('link_begin','helper1'),{code:'SUPPORT_LINK_DENIED'});const b=await h.pairing('link_begin');const p=new URL(b.pairUrl).searchParams.get('start');
 await h.tg.handle(h.msg(123456,'/start '+p));const trueCode=h.events.at(-1).text.match(/^\d{8}$/m)[0],bad=trueCode==='00000000'?'11111111':'00000000';
 for(let i=0;i<5;i++)await assert.rejects(h.pairing('link_confirm','owner',bad),{code:'SUPPORT_LINK_CODE_INVALID'});assert.equal(h.raw(prefix+'tg:pair'),null);
 h.advance(121000);const b2=await h.pairing('link_begin');h.advance(300001);await h.tg.handle(h.msg(123456,'/start '+new URL(b2.pairUrl).searchParams.get('start')));assert.doesNotMatch(h.events.at(-1).text,/^\d{8}$/m);
 await h.link(123456);const b3=await h.pairing('link_begin','helper1');await h.tg.handle(h.msg(123456,'/start '+new URL(b3.pairUrl).searchParams.get('start')));assert.doesNotMatch(h.events.at(-1).text,/^\d{8}$/m);
 await assert.rejects(h.pairing('link_revoke','owner',null,{keyId,scopes:['read']}),{code:'SUPPORT_SCOPE_REQUIRED'});
 assert.equal((await h.ap['support/settings']({v:2},{keyId,scopes:['read']})).adminTelegram,undefined);
});
test('private identity only: forged/cross-chat, forwarded and revoked actions reveal no ticket',async()=>{
 const h=rig();await h.link(123456);await h.tg.handle(h.callback(123456,'a2:home'));const btn=h.events.at(-1).kb.inline_keyboard[0][0].callback_data;
 const initial=h.events.length;const forged=h.callback(333333,btn);forged.callback_query.message.chat.id=123456;await h.tg.handle(forged);
 await h.tg.handle(h.callback(333333,btn));const forwarded=h.callback(123456,btn);forwarded.callback_query.message.forward_origin={type:'user'};await h.tg.handle(forwarded);
 const group=h.callback(123456,btn);group.callback_query.message.chat.type='group';await h.tg.handle(group);assert.equal(h.events.length,initial);
 const p=h.msg(123456,'/admin');p.message.via_bot={id:123};assert.equal(context(p),null);h.active.delete(keyId);
 assert.equal(await h.tg.isAdmin('123456'),false);await h.tg.handle(h.callback(123456,btn));assert.equal(h.events.length,initial);
 h.active.add(key2);await h.pairing('link_revoke','owner',null,{...identity,keyId:key2});assert.equal((await h.pairInfo()).adminTelegram.linked,false);
});
test('notification → open → reply draft → confirm once → history → close/reopen, shared with APANEL',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111',true);await h.tg.notifyCreated(id);
 assert.equal(h.events.at(-1).channel,'111111');assert.ok(h.events.at(-1).text.includes(id));
 await h.click(111111,'ticket');await h.click(111111,'reply');await h.tg.handle(h.msg(111111,'Here is the fix.'));
 const yes=await h.click(111111,'yes');await h.tg.handle(yes);
 const d=await h.ap['support/detail']({id,v:2},identity);assert.equal(d.status,'waiting');assert.equal(d.rating,null);assert.equal(d.blocked,false);assert.equal(d.messages.at(-1).delivery,'sent');assert.equal(h.out.length,1);assert.equal(h.out[0].chat,'211111');assert.equal(h.out[0].meta.id,id);
 assert.ok(!JSON.stringify(h.out[0]).includes('111111')||h.out[0].chat==='211111');assert.deepEqual(Object.keys(h.out[0].meta).sort(),['id','locale']);
 await h.click(111111,'history');await h.click(111111,'history');await h.click(111111,'file');assert.equal(h.events.at(-1).mode,'file');
 await h.tg.handle(h.callback(111111,'a2:home'));await h.click(111111,'list:0:all');await h.click(111111,'ticket');await h.click(111111,'close');assert.equal((await h.store.publicDetail(id)).status,'waiting');await h.click(111111,'yes');
 assert.equal((await h.store.publicDetail(id)).status,'closed');await h.click(111111,'reopen');await h.click(111111,'yes');assert.equal((await h.store.publicDetail(id)).status,'in_progress');
 await h.click(111111,'priority');await h.click(111111,'set:'+id+':priority:urgent');await h.click(111111,'yes');assert.equal((await h.store.publicDetail(id)).priority,'urgent');
 await h.click(111111,'block');await h.click(111111,'yes');assert.equal((await h.store.publicDetail(id,true)).blocked,true);
 await h.click(111111,'unblock');await h.click(111111,'yes');assert.equal((await h.store.publicDetail(id,true)).blocked,false);
 await h.click(111111,'block');await h.click(111111,'yes');
 const blocked=await h.store.ingest({chatId:'211111',updateId:h.id(),kind:'message',text:'spam'});assert.equal(blocked.reason,'blocked');
 const forgot=await h.store.ingest({chatId:'211111',updateId:h.id(),kind:'forget'});assert.equal(forgot.status,'forgotten');await assert.rejects(h.store.getDetail(id));
});
test('same-chat owner reply routes to the saved user chat exactly once and stays safe after a confirmed rate rejection',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('111111');await h.tg.notifyCreated(id);
 const seen=[];h.transport.sendReply=async(chat,text,meta)=>{seen.push({chat,text,meta});return seen.length===1?{delivery:'failed',deliveryError:'rate_limited',deliveryHttpStatus:429,retryAfter:3}:{delivery:'sent'};};
 await h.click(111111,'ticket');await h.click(111111,'reply');await h.tg.handle(h.msg(111111,'<fixture> & test'));
 assert.match(h.events.at(-1).text,/&lt;fixture&gt; &amp; test/);assert.match(h.events.at(-1).text,/<b>/);assert.equal(seen.length,0);
 const yes=await h.click(111111,'yes');await h.tg.handle(yes);
 let d=await h.store.publicDetail(id,3),m=d.messages.at(-1);assert.equal(seen.length,1);assert.equal(seen[0].chat,'111111');assert.equal(d.status,'new');assert.equal(m.deliveryError,'rate_limited');
 h.advance(3000);await h.tg.handle(h.callback(111111,'a2:ticket:'+id+':'+(await h.store.adminAccess.grant('111111')).epoch.slice(0,12)));
 await h.click(111111,'retry');const again=await h.click(111111,'yes');await h.tg.handle(again);
 d=await h.store.publicDetail(id,3);assert.equal(seen.length,2);assert.equal(d.messages.length,2);assert.equal(d.messages.at(-1).id,m.id);assert.equal(d.status,'waiting');assert.equal(d.messages.at(-1).delivery,'sent');
 assert.equal(await h.tg.handle(h.callback(111111,'u:card:'+id)),false);assert.equal(await h.tg.handle(h.msg(111111,'user-side input')),false);
});
test('owner-authorized APANEL block and unblock are individually confirmed and helpers cannot use signed shortcut',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('222333'),revision=(await h.store.publicDetail(id)).revision;
 await assert.rejects(h.act({kind:'block',id,expectedRevision:revision},{keyId,scopes:['read','moderate']}),{code:'SUPPORT_SCOPE_REQUIRED'});
 await h.act({kind:'block',id,expectedRevision:revision});assert.equal((await h.store.publicDetail(id,3)).blocked,true);
 await h.act({kind:'unblock',id,expectedRevision:revision});assert.equal((await h.store.publicDetail(id,3)).blocked,false);
});
test('stale or uncertain reservation preserves a reviewable draft, never sends until fresh confirmation',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111');await h.tg.notifyCreated(id);await h.click(111111,'ticket');await h.click(111111,'reply');await h.tg.handle(h.msg(111111,'preserve fixture'));
 await h.store.ingest({chatId:'211111',updateId:h.id(),kind:'message',text:'new incoming'});
 await h.click(111111,'yes');assert.equal(h.out.length,0);assert.ok(h.events.at(-1).kb.inline_keyboard.flat().some(b=>b.callback_data.startsWith('a2:recover:')));
 await h.click(111111,'recover');assert.match(h.events.at(-1).text,/preserve fixture/);assert.equal(h.out.length,0);
 await h.click(111111,'yes');assert.equal(h.out.length,1);assert.equal((await h.store.publicDetail(id,3)).messages.filter(m=>m.direction==='out').length,1);
});
test('lost reserve acknowledgement is checked, not automatically recreated or sent',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed('211111');await h.tg.notifyCreated(id);await h.click(111111,'ticket');await h.click(111111,'reply');await h.tg.handle(h.msg(111111,'lost ACK fixture'));
 const original=h.store.reserve;h.store.reserve=async(...args)=>{await original(...args);throw Error('synthetic lost ACK');};
 await h.click(111111,'yes');assert.equal(h.out.length,0);
 h.store.reserve=original;await h.click(111111,'recover');assert.equal(h.out.length,0);
 const d=await h.store.publicDetail(id,3);assert.equal(d.messages.filter(m=>m.direction==='out').length,1);assert.equal(d.messages.at(-1).delivery,'pending');assert.equal(d.messages.at(-1).retryAllowed,false);
 assert.match(h.events.at(-1).text,/already in the history/);
});
test('helper permissions, owner self-ticket + explicit return to user mode cancels an admin draft',async()=>{
 const h=rig();await h.link(111111);await h.link(222222,'helper1');const id=await h.seed('111111');await h.tg.notifyCreated(id);
 assert.deepEqual(h.events.filter(e=>e.text.includes('New support ticket')).map(e=>e.channel).sort(),['111111','222222']);
 await h.tg.handle(h.callback(222222,'a2:home'));assert.ok(!h.events.at(-1).kb.inline_keyboard.flat().some(b=>b.callback_data.includes('stats')));
 const helper=await h.store.adminAccess.grant('222222');await h.tg.handle(h.callback(222222,'a2:spam:'+id+':'+helper.epoch.slice(0,12)));
 assert.ok(!h.events.at(-1).kb.inline_keyboard.flat().some(b=>b.callback_data.includes('yes:')));assert.equal((await h.store.publicDetail(id,true)).blocked,false);
 await h.tg.handle(h.callback(111111,'a2:home'));await h.click(111111,'list:0:all');await h.click(111111,'ticket');await h.click(111111,'reply');
 assert.equal(await h.tg.handle(h.callback(111111,'u:home')),false);assert.equal(await h.tg.handle(h.msg(111111,'user message')),false);assert.equal(h.out.length,0);
 const admin=await h.store.adminAccess.grant('111111');await assert.rejects(h.store.adminAccess.spam(admin,id,1,true,randomBytes(16).toString('hex')),{code:'SUPPORT_ADMIN_PROTECTED'});
 await h.pairing('link_revoke','owner');assert.equal(await h.tg.isAdmin('222222'),false);assert.equal(await h.tg.isAdmin('111111'),false);
});
test('race: revoke during CAS prevents ticket mutation; expired draft and stale slot buttons are unusable',async()=>{
 const h=rig();await h.link(111111);const id=await h.seed(),g=await h.store.adminAccess.grant('111111');
 const row=await h.store.publicDetail(id);h.onCas(async()=>{await h.pairing('link_revoke','owner');});
 await assert.rejects(h.store.reserve({kind:'update',expectedRevision:row.revision,id,status:'closed'},randomBytes(16).toString('hex'),g.actor,g),{code:'SUPPORT_LINK_DENIED'});
 assert.equal((await h.store.publicDetail(id)).status,'new');h.advance(121000);await h.link(111111);const n=h.events.length;
 await h.tg.handle(h.callback(111111,'a2:ticket:'+id+':'+g.epoch.slice(0,12)));assert.equal(h.events.length,n);
 await h.tg.handle(h.callback(111111,'a2:home'));await h.click(111111,'list:0:all');await h.click(111111,'ticket');await h.click(111111,'close');h.advance(120001);await h.click(111111,'yes');assert.equal((await h.store.publicDetail(id)).status,'new');
});
test('durable outbox: retry only confirmed 429 following Retry-After; no ambiguous or concurrent duplicate',async()=>{
 const h=rig();await h.link(111111);h.setOutcome({delivery:'failed',retryAfter:90});let id=await h.seed();
 await Promise.all([h.tg.notifyCreated(id),h.tg.notifyCreated(id)]);const count=()=>h.events.filter(x=>x.text?.includes('New support ticket')).length;assert.equal(count(),1);
 h.advance(89999);await h.tg.startDrain();assert.equal(count(),1);h.advance(2);h.setOutcome({delivery:'sent'});await h.tg.startDrain();assert.equal(count(),2);
 const second=await h.seed('444444');h.setOutcome({delivery:'unknown'});await h.tg.notifyCreated(second);await h.tg.notifyCreated(second);assert.equal(count(),3);
 const third=await h.seed('333333');const lost=await h.store.adminAccess.next();assert.equal(lost.entry.id,third);assert.equal((await h.store.adminAccess.next()).entry,undefined); // crash after reservation = never send twice
});
test('old APANEL write/read codec survives v2 appearance; second namespace never replaces tickets or quick replies',async()=>{
 const h=rig(),id=await h.seed();const v=defaultPresentation();v.welcome.en='Welcome in';let cfg=await h.store.getSettings();
 const {revision,...settings}=cfg;await h.act({kind:'settings',expectedRevision:revision,settings:{...settings,presentation:v}});
 const persisted=JSON.parse(h.raw(prefix+'settings'));assert.deepEqual(Object.keys(persisted).sort(),['revision','enabled','autoFaq','notify','quickReplies'].sort());
 const legacy=await h.ap['support/settings']({},identity);assert.equal(legacy.presentation,undefined);assert.equal(legacy.adminTelegram,undefined);
 const legacyDetail=await h.ap['support/detail']({id},identity);assert.equal(legacyDetail.blocked,undefined);assert.equal(legacyDetail.rating,undefined);
 await h.act({kind:'settings',expectedRevision:legacy.revision,settings:{...settings,autoFaq:false}});
 assert.equal((await h.pairInfo()).presentation.welcome.en,'Welcome in');assert.equal((await h.store.publicDetail(id)).messages.length,1);
});
test('separate read navigation budget permits >12 mixed-step full flow, content-write limits stay bounded',async()=>{
 const h=rig();for(let i=0;i<12;i++){const a=await h.store.ingest({chatId:'111',updateId:h.id(),kind:'session',ui:'home'});assert.equal(a.screen,'home');}
 const leg=await h.store.ingest({chatId:'111',updateId:h.id(),kind:'category',category:'bug',ui:'choose:bug'});assert.equal(leg.screen,'compose');
 const t=await h.store.ingest({chatId:'111',updateId:h.id(),kind:'message',text:'issue',ui:'write'});assert.equal(t.created,true);
 assert.equal((await h.store.ingest({chatId:'111',updateId:h.id(),kind:'session',ui:'home'})).limited,true);
 for(let i=0;i<10;i++)await h.store.ingest({chatId:'111',updateId:h.id(),kind:'message',text:'detail'});assert.equal((await h.store.ingest({chatId:'111',updateId:h.id(),kind:'message',text:'limit'})).limited,true);
});
