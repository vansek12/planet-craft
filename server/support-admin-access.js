'use strict';
// Private linkage, inbox admission and queue. These keys never hold Telegram tokens.
// Reservations use the same bounded Redis CAS as tickets, never a second datastore.
const crypto=require('node:crypto');
const {createFairAdmission}=require('./support-admission');
const SLOTS=['owner','helper1','helper2','helper3'];
const peer=v=>typeof v==='string'&&/^[1-9]\d{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const h=s=>crypto.createHash('sha256').update(s).digest('hex');
const tag=()=>crypto.randomBytes(12).toString('hex');
const empty=()=>({roles:{},pending:null});
const activeKinds=new Set(['link_begin','link_confirm','link_revoke']);
function createAccess({key,read,tx,set,dec,keyActive,clock,settings,CFGKEY,AUDKEY,audit,E,owner,tk,KEEP}){
 const R=key('tg:roles'),Q=key('tg:queue'), P=key('tg:pair');
 const session=chat=>key('tg:session:'+owner(chat));
 const block=chat=>key('tg:block:'+owner(chat));
 const fail=(c='LINK_DENIED')=>E(403,c);
 const rev=()=>E(409,'REVISION_CHANGED');
 function state(raw){const r=dec(raw,empty);if(!r||!r.roles||typeof r.roles!=='object'||Array.isArray(r.roles)||Object.keys(r.roles).some(k=>!SLOTS.includes(k)))throw E(503,'UNAVAILABLE');
  for(const [slot,x] of Object.entries(r.roles))if(!x||!peer(x.chatId)||typeof x.actor!=='string'||!/^apanel-[a-f0-9]{24}$/.test(x.actor)||!/^[a-f0-9]{24}$/.test(x.epoch)||x.slot!==slot)throw E(503,'UNAVAILABLE');return r;}
 function live(r,chat){const x=Object.values(r.roles).find(x=>x.chatId===chat);if(!x||!keyActive(x.actor)||r.roles.owner?.actor!==x.actor)return null;return x;}
 // Negative-only roster hint: repeated ordinary-user hits do not read Redis ahead of the durable intake budget. Never grant from memory; candidate IDs are ALWAYS checked against current Redis + signer scopes. Four hashed candidates max.
 let hint=null,hintSerial=0;
 async function grant(chat){if(!peer(chat))return null;const n=clock(),serial=hintSerial,who=owner(chat);
  if(hint&&n>=hint.at&&n-hint.at<60000&&!hint.ids.has(who))return null;
  const [raw]=await read([R]),r=state(raw);if(serial===hintSerial)hint={at:n,ids:new Set(Object.values(r.roles).map(x=>owner(x.chatId)))};return live(r,chat);}
 async function authorizeTx(get,g,ownerOnly=false){if(!g||!peer(g.chatId))throw fail();const [raw]=await get(R),cur=live(state(raw),g.chatId);
  if(!cur||cur.epoch!==g.epoch||cur.slot!==g.slot||cur.actor!==g.actor||ownerOnly&&cur.slot!=='owner')throw fail();return cur;}
 async function check(g,ownerOnly=false){const cur=await grant(g?.chatId);if(!cur||cur.epoch!==g.epoch||ownerOnly&&cur.slot!=='owner')throw fail();return cur;}
 function invitation(raw){const p=dec(raw,()=>null);if(!p||!Number.isSafeInteger(p.until)||clock()>=p.until||clock()<p.issued)return null;return p;}
 async function meta(){const [rr,pp]=await read([R,P]),r=state(rr),p=invitation(pp);
  const info=slot=>({linked:!!r.roles[slot],pairing:p?.slot===slot?(p.peer?'claimed':'pending'):'none',expiresAt:p?.slot===slot?p.until:null});
  return {...info('owner'),helpers:SLOTS.slice(1).map(slot=>({slot,...info(slot)}))};}
 async function pair(a,actor,id,username){if(!activeKinds.has(a.kind)||!SLOTS.includes(a.slot)||!keyActive(actor))throw fail();
  let secret;
  if(a.kind==='link_begin'){if(!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username||''))throw E(409,'WEBHOOK_NOT_READY');secret=crypto.randomBytes(16).toString('hex');}
  const out=await tx(async({get,writes,deletes})=>{const [rr,pp,cc,aa]=await get(R,P,CFGKEY,AUDKEY),r=state(rr),p=invitation(pp),cfg=settings(cc),now=clock();
   if(cfg.revision!==a.expectedRevision)throw rev();
   if(!keyActive(actor))throw fail();const root=r.roles.owner;
   // A rotated, no-longer-active owner key can only be removed by a newly authorized key; no takeover in place.
   if(root&&root.actor!==actor&&!(a.kind==='link_revoke'&&a.slot==='owner'&&!keyActive(root.actor)))throw fail();
   if(a.slot!=='owner'&&(!root||root.actor!==actor))throw fail();
   let extra={};
   if(a.kind==='link_begin'){
    if(r.roles[a.slot])throw E(409,'LINK_ALREADY_EXISTS');
    const until=now+300000;set(writes,P,{slot:a.slot,actor,issued:now,until,digest:h('invite:'+secret),peer:null,attempts:0},300);
    extra={pairUrl:'https://t.me/'+username+'?start=pcadm_'+secret,expiresAt:until};
   }else if(a.kind==='link_confirm'){
    if(!p||p.slot!==a.slot||p.actor!==actor||!peer(p.peer)||r.roles[a.slot]||Object.values(r.roles).some(x=>x.chatId===p.peer))throw fail('LINK_INVALID');
    if(!crypto.timingSafeEqual(Buffer.from(p.code,'hex'),Buffer.from(h(p.salt+':'+a.code),'hex'))){
     p.attempts++;if(p.attempts>=5)deletes.add(P);else set(writes,P,p,Math.max(1,Math.ceil((p.until-now)/1000)));return {bad:true};
    }
    r.roles[a.slot]={slot:a.slot,actor,epoch:tag(),chatId:p.peer,lang:p.lang==='en'?'en':'ru'};set(writes,R,r,null);deletes.add(P);
   }else {
    if(!r.roles[a.slot]&&p?.slot!==a.slot)throw E(409,'LINK_NOT_FOUND');
    for(const slot of a.slot==='owner'?SLOTS:[a.slot]){if(r.roles[slot]){deletes.add(session(r.roles[slot].chatId));delete r.roles[slot];}}
    if(a.slot==='owner'||p?.slot===a.slot)deletes.add(P);
    set(writes,R,r,null);
   }
   set(writes,CFGKEY,{...cfg,revision:cfg.revision+1},null);
   set(writes,AUDKEY,audit(aa,{id,actorKeyId:actor,kind:'support.'+a.kind,target:'support',at:now,outcome:'success'},now));
   return {ok:true,revision:cfg.revision+1,...extra};
  });if(out.bad)throw fail('LINK_CODE_INVALID');hintSerial++;hint=null;return out;}
 const pairingGate=createFairAdmission({peerMinute:3,peerDay:10,globalMinute:12,globalDay:80});
 async function claim(chatId,token,lang='ru',updateId){if(!peer(chatId)||!Number.isSafeInteger(updateId)||updateId<0)return undefined;
  const admitted=pairingGate.enter(owner(chatId),updateId,clock());if(admitted!=='allow')return undefined;
  if(typeof token!=='string'||!/^pcadm_[a-f0-9]{32}$/.test(token)){pairingGate.complete(updateId);return null;}
  const code=String(crypto.randomInt(100000000)).padStart(8,'0'),salt=tag();
  const result=await tx(async({get,writes})=>{const [rr,pp]=await get(R,P),r=state(rr),p=invitation(pp);
   if(!p||p.peer||!keyActive(p.actor)||r.roles[p.slot]||Object.values(r.roles).some(x=>x.chatId===chatId)||p.slot!=='owner'&&r.roles.owner?.actor!==p.actor)return null;
   if(!crypto.timingSafeEqual(Buffer.from(p.digest,'hex'),Buffer.from(h('invite:'+token.slice(6)),'hex')))return null;
   p.peer=chatId;p.lang=lang==='en'?'en':'ru';p.salt=salt;p.code=h(salt+':'+code);delete p.digest;
   set(writes,P,p,Math.max(1,Math.ceil((p.until-clock())/1000)));return code;});pairingGate.complete(updateId);return result;}
 async function setLang(g,lang){return tx(async({get,writes})=>{await authorizeTx(get,g);const [rr]=await get(R),r=state(rr);r.roles[g.slot].lang=lang==='en'?'en':'ru';set(writes,R,r,null);});}
 async function sessionStep(g,fn){return tx(async({get,writes})=>{await authorizeTx(get,g);const k=session(g.chatId),[raw]=await get(k),old=dec(raw,()=>null);
   const v=old&&old.epoch===g.epoch?old:{epoch:g.epoch,mode:false,pending:null,recent:[]};if(!Array.isArray(v.recent))throw E(503,'UNAVAILABLE');
   const out=fn(v);if(out?.write!==false)set(writes,k,v,900);return out?.result;});}
 async function isBlocked(get,chatId){const [raw]=await get(block(chatId));return raw!==null;}
 function authorizePanel(r,id){if(!keyActive(id)||r.roles.owner&&r.roles.owner.actor!==id)throw fail();}
 async function authorizePanelBlock(id){const [raw]=await read([R]);authorizePanel(state(raw),id);}
 async function spam(g,id,expectedRevision,on,op,panel=false){return tx(async({get,writes,deletes})=>{if(!panel)await authorizeTx(get,g,true);const [raw,rr,aa]=await get(tk(id),R,AUDKEY),t=dec(raw,()=>null);if(panel)authorizePanel(state(rr),g.actor);
  if(!t||t.id!==id||t.expiresAt<=clock()||!peer(t.chatId))throw E(404,'NOT_FOUND');if(t.revision!==expectedRevision)throw rev();
  if(Object.values(state(rr).roles).some(x=>x.chatId===t.chatId))throw E(409,'ADMIN_PROTECTED');
  const k=block(t.chatId),[old]=await get(k);if((old!==null)===on)throw E(409,'UNCHANGED');if(on)set(writes,k,1,KEEP);else deletes.add(k);
  set(writes,AUDKEY,audit(aa,{id:op,actorKeyId:g.actor,kind:on?'support.spam_block':'support.spam_unblock',target:id,at:clock(),outcome:'success'},clock()));return {ok:true,id,revision:t.revision};});}
 async function panelBlock(actor,a,op){return spam({actor},a.id,a.expectedRevision,a.kind==='block',op,true);}
 async function isChatBlocked(chatId){if(!peer(chatId))throw E(400,'INVALID_REQUEST');const [raw]=await read([block(chatId)]);return raw!==null;}
 async function blocked(g,t){await check(g,true);return isChatBlocked(t.chatId);}
 function rows(raw){const a=dec(raw,()=>[]);if(!Array.isArray(a)||a.length>768)throw E(503,'UNAVAILABLE');
  return a.filter(x=>x&&x.until>clock()&&SLOTS.includes(x.slot)&&/^PC-\d{6,12}$/.test(x.id));}
 async function enqueue(get,writes,id,until){const [rr,raw]=await get(R,Q),r=state(rr),q=rows(raw);
  for(const x of Object.values(r.roles))if(live(r,x.chatId)&&!q.some(e=>e.id===id&&e.epoch===x.epoch)&&q.length<768)q.push({id,slot:x.slot,epoch:x.epoch,due:clock(),attempt:0,until:Math.min(until,clock()+86400000),status:'queued'});
  if(q.length)set(writes,Q,q,86400);}
 async function next(){return tx(async({get,writes})=>{const [raw,rr]=await get(Q,R),q=rows(raw),r=state(rr);let changed=false,delay=null,checked=0;
  for(const e of q){if(e.status!=='queued')continue;const g=r.roles[e.slot];if(!g||g.epoch!==e.epoch||!live(r,g.chatId)){e.status='cancelled';changed=true;continue;}
   if(e.due>clock()){delay=Math.min(delay??1e12,e.due-clock());continue;}
   if(++checked>8){delay=0;break;}const [tr]=await get(tk(e.id)),t=dec(tr,()=>null);if(!t||t.expiresAt<=clock()){e.status='cancelled';changed=true;continue;}
   e.status='reserved';e.claim=tag();e.attempt++;set(writes,Q,q.filter(x=>x.status!=='cancelled'),86400);return {entry:{...e},grant:g,locale:g.lang==='en'?'en':'ru'};
  }if(changed)set(writes,Q,q.filter(x=>x.status!=='cancelled'),86400);return {delay};});}
 async function result(e,outcome){const delivery=outcome?.delivery??outcome;const retry=outcome?.retryAfter;return tx(async({get,writes})=>{const [raw]=await get(Q),q=rows(raw),i=q.findIndex(x=>x.status==='reserved'&&x.claim===e.claim);
  if(i<0)return;const x=q[i];if(delivery==='failed'&&Number.isSafeInteger(retry)&&retry>=1&&retry<=86400&&x.attempt<3&&clock()+retry*1000<x.until){x.status='queued';x.due=clock()+Math.max(retry*1000,x.attempt===1?15000:120000);delete x.claim;}
  else q.splice(i,1);set(writes,Q,q,86400);});}
 return {grant,check,authorizeTx,meta,pair,claim,setLang,sessionStep,isBlocked,spam,panelBlock,authorizePanelBlock,blocked,isChatBlocked,enqueue,next,result};
}
module.exports={createAccess,SLOTS,activeKinds};
