'use strict';
// Private Support storage. Only this namespace is addressed; no SCAN / KEYS.
// Separate expiring records for messages, summaries, sessions and exact update IDs.
const crypto = require('node:crypto');
const A = require('./admin-state');
const {createFairAdmission}=require('./support-admission');
const deliveryState=require('./support-delivery');
const {createAccess,SLOTS,activeKinds}=require('./support-admin-access');
const DAY = 86400, KEEP = 30*DAY, RETENTION = 30, MAX_FILE = 1024*1024;
const PREFIX = 'pc:support:v1:';
const CAT = ['complaint','bug','suggestion','question','feedback'];
const STATUS = ['new','in_progress','waiting','closed'];
const PRIORITY = ['low','normal','high','urgent'];
const LOCALE = ['ru','en'];
const TID = /^PC-\d{6,12}$/, ID16 = /^[a-f0-9]{16}$/;
const MAX_TICKETS=192, MAX_PER_CHAT=8, MAX_MESSAGES=32, MAX_SESSION_TEXT_BYTES=56*1024;
const E=(status,code)=>new A.AdminError(status,'SUPPORT_'+code);
const invalid=()=>E(400,'INVALID_REQUEST'),missing=()=>E(404,'NOT_FOUND'),conflict=()=>E(409,'REVISION_CHANGED'),busy=()=>E(429,'RATE_LIMIT'),unavailable=()=>E(503,'UNAVAILABLE');
const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const exact=(v,keys)=>{if(!A.dict(v)||Object.keys(v).some(k=>!keys.includes(k)))throw invalid();};
const clean=s=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'').trim();
const redacted=s=>clean(s)
 .replace(/-----BEGIN [^\n-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n-]*PRIVATE KEY-----|$)/gi,'[redacted]')
 .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9_.+/=:-]+/gi,'[redacted]')
 .replace(/(?:github_pat_|gh[pousr]_|glpat-|xox[baprs]-|sk-)[A-Za-z0-9_-]{6,}/gi,'[redacted]')
 .replace(/\b\d{5,16}:[A-Za-z0-9_-]{20,}/g,'[redacted]')
 .replace(/(?:token|secret|password|api[_-]?key|authorization|cookie|session(?:id)?|пароль)\s*[:=]\s*["']?[^"'\s,;]+/gi,'[redacted]');
const str=(v,max,allowEmpty=false)=>{if(typeof v!=='string'||[...v].length>max||(!allowEmpty&&!clean(v)))throw invalid();return redacted(v);};
const id16=()=>crypto.randomBytes(8).toString('hex');
const owner=s=>crypto.createHash('sha256').update('pc-support-peer-v1\0'+s).digest('hex');
const key=(s)=>PREFIX+s;
const isKey=k=>typeof k==='string'&&k.startsWith(PREFIX)&&/^(?:catalog|sequence|settings|audit|ticket:PC-\d{6,12}|summary:PC-\d{6,12}|session:[a-f0-9]{64}|seen:\d{1,16}|budget:\d{1,8}|tg:(?:roles|pair|queue|appearance|(?:block|session|fair):[a-f0-9]{64}))$/.test(k.slice(PREFIX.length));
const CATKEY=key('catalog'),SEQKEY=key('sequence'),CFGKEY=key('settings'),AUDKEY=key('audit');
const tk=id=>key('ticket:'+id),sk=id=>key('summary:'+id);
const defaults=()=>({revision:0,enabled:true,autoFaq:true,notify:true,quickReplies:[
 {ru:'Спасибо за обращение! Мы изучаем ваш вопрос.',en:'Thank you for contacting us. We are looking into your request.'},
 {ru:'Уточните версию лаунчера и шаги, после которых возникла проблема. Не отправляйте пароли или токены.',en:'Please include the launcher version and steps that led to the issue. Do not send passwords or tokens.'}
]});
const script=[
 "local n=#KEYS",
 "for i=1,n do local p=(i-1)*4; local ex=ARGV[p+1]; if ex~='-' then local old=redis.call('GET',KEYS[i]); if ex=='!' then if old then return 0 end elseif not old or redis.sha1hex(old)~=ex then return 0 end end end",
 "for i=1,n do local p=(i-1)*4; local op=ARGV[p+2]; if op=='D' then redis.call('DEL',KEYS[i]) elseif op=='S' then if ARGV[p+3]=='0' then redis.call('SET',KEYS[i],ARGV[p+4]) else redis.call('SET',KEYS[i],ARGV[p+4],'EX',ARGV[p+3]) end end end",
 "return 1"
].join('\n');
function redisDriver(call){
 if(typeof call!=='function')return null;
 return {
  async read(keys){if(!Array.isArray(keys)||keys.length<1||keys.length>MAX_TICKETS||keys.some(k=>!isKey(k)))throw unavailable();
   const v=await call(['MGET',...keys]);if(!Array.isArray(v)||v.length!==keys.length||v.some(x=>x!==null&&typeof x!=='string'))throw unavailable();return v;},
  async cas(expected,writes,deletes){
   const keys=[...new Set([...expected.keys(),...writes.keys(),...deletes])];if(!keys.length||keys.length>2*MAX_PER_CHAT+12||keys.some(k=>!isKey(k)))throw unavailable();
   const args=[];for(const k of keys){const old=expected.get(k),w=writes.get(k);
    if(w&&(typeof w.value!=='string'||Buffer.byteLength(w.value)>180*1024||(!integer(w.ttl,1,KEEP)&&w.ttl!==null)))throw unavailable();
    const ex=!expected.has(k)?'-':old===null?'!':crypto.createHash('sha1').update(old).digest('hex');
    args.push(ex,w?'S':deletes.has(k)?'D':'N',String(w?.ttl||0),w?.value||'');}
   const r=await call(['EVAL',script,String(keys.length),...keys,...args]);if(r!==0&&r!==1)throw unavailable();return r===1;
  }
 };
}
const enc=v=>JSON.stringify(v);
const dec=(raw,fn)=>{if(raw===null)return fn();try{return JSON.parse(raw)}catch{throw unavailable()}};
function settings(raw){
 const s=dec(raw,defaults);if(!A.dict(s)||!integer(s.revision)||typeof s.enabled!=='boolean'||typeof s.autoFaq!=='boolean'||typeof s.notify!=='boolean'||!Array.isArray(s.quickReplies)||s.quickReplies.length>8)throw unavailable();
 if(Object.keys(s).some(k=>!['revision','enabled','autoFaq','notify','quickReplies'].includes(k)))throw unavailable();
 try{const clean=validatedSettings({enabled:s.enabled,autoFaq:s.autoFaq,notify:s.notify,quickReplies:s.quickReplies});
  return {revision:s.revision,...clean};}catch{throw unavailable();}
}
function validatedSettings(v){
 exact(v,['enabled','autoFaq','notify','quickReplies','presentation']);
 if(['enabled','autoFaq','notify'].some(k=>typeof v[k]!=='boolean')||!Array.isArray(v.quickReplies)||v.quickReplies.length>8)throw invalid();
 return {...(v.presentation!==undefined?{presentation:require('./support-user-ux').cleanPresentation(v.presentation,invalid,str)}:{}),enabled:v.enabled,autoFaq:v.autoFaq,notify:v.notify,quickReplies:v.quickReplies.map(q=>{exact(q,['ru','en']);return {ru:str(q.ru,300),en:str(q.en,300)};})};
}
function catalog(raw,now){
 const c=dec(raw,()=>[]);if(!Array.isArray(c)||c.length>MAX_TICKETS||c.some(m=>!A.dict(m)||!TID.test(m.id)||!integer(m.expiresAt)||!integer(m.createdAt)||!integer(m.updatedAt)||!integer(m.revision,1)||
   typeof m.unread!=='boolean'||!CAT.includes(m.category)||!STATUS.includes(m.status)||!PRIORITY.includes(m.priority)||!LOCALE.includes(m.locale)))throw unavailable();
 return c.filter(m=>m.expiresAt>now);
}
function getTicket(raw,id,now){
 if(raw===null)throw missing();const t=dec(raw,()=>null);
 if(!A.dict(t)||t.id!==id||!TID.test(t.id)||!integer(t.revision,1)||!Array.isArray(t.messages)||t.messages.length>MAX_MESSAGES||!integer(t.expiresAt)||!/^[1-9]\d{0,15}$/.test(t.chatId))throw unavailable();
 if(t.expiresAt<=now)throw missing();return t;
}
const fileNames={'image/jpeg':'screenshot.jpg','image/png':'screenshot.png','image/webp':'screenshot.webp','text/plain':'attachment.log'};
function attachment(a){if(!A.dict(a)||!Object.hasOwn(fileNames,a.mime)||!integer(a.size,1,MAX_FILE)||typeof a.fileId!=='string'||!/^[A-Za-z0-9_-]{1,512}$/.test(a.fileId))throw invalid();return {id:id16(),fileId:a.fileId,mime:a.mime,size:a.size,name:fileNames[a.mime]};}
function metadata(t){const {id,expiresAt,category,status,priority,locale,createdAt,updatedAt,revision,unread}=t;return {id,expiresAt,category,status,priority,locale,createdAt,updatedAt,revision,unread};}
function summary(m,subject){const {id,category,status,priority,locale,createdAt,updatedAt,revision,unread}=m;return {id,category,status,priority,locale,subject,createdAt,updatedAt,revision,unread};}
function detail(t,now,v3=false){
 return {...summary(t,t.subject),messages:t.messages.map(m=>({id:m.id,at:m.at,direction:m.direction,text:m.text,
  ...(m.direction==='out'?(v3?{...deliveryState.deliveryFields(m,now),...(t.status==='closed'?{retryAllowed:false,retryAt:null}:{})}:{delivery:deliveryState.deliveryFields(m,now).delivery}):{}),
  attachments:m.attachments.map(({id,name,mime,size})=>({id,name,mime,size}))}))};
}
const set=(writes,k,v,ttl=KEEP)=>writes.set(k,{value:enc(v),ttl});
const firstText=(s,fallback)=>[...(s.replace(/\s+/g,' ').trim()||fallback)].slice(0,96).join('');
const msgBytes=t=>t.messages.reduce((n,m)=>n+Buffer.byteLength(m.text),0);
function audit(raw,event,now){const old=dec(raw,()=>[]);if(!Array.isArray(old))throw unavailable();return [event,...old.filter(a=>A.dict(a)&&integer(a.at)&&a.at>now-KEEP*1000)].slice(0,160);}
function createSupportStore({driver,clock=Date.now,keyActive=()=>false}={}){
 async function read(keys){if(!driver)throw unavailable();try{return await driver.read(keys)}catch{throw unavailable()}}
 const tx=async(builder)=>{for(let i=0;i<4;i++){const expected=new Map(),writes=new Map(),deletes=new Set();
   const get=async(...keys)=>{const todo=[...new Set(keys)].filter(k=>!expected.has(k));if(todo.length){const vs=await read(todo);todo.forEach((k,j)=>expected.set(k,vs[j]));}return keys.map(k=>expected.get(k));};
   const result=await builder({get,writes,deletes});if(!writes.size&&!deletes.size)return result;
   let applied=false;try{applied=await driver.cas(expected,writes,deletes)}catch{throw unavailable()}if(applied)return result;
  }throw conflict();};
 let statsCache=null,statsLoading=null,statsEpoch=0;
 const intake=createFairAdmission({peerMinute:26,peerDay:96,globalMinute:50,globalDay:480});
 const erasure=createFairAdmission({peerMinute:3,peerDay:8,globalMinute:12,globalDay:96});
 const invalidate=()=>{statsCache=null;statsEpoch++;};
 const statCacheMs=5000;
 const access=createAccess({key,read,tx,set,dec,keyActive,clock,settings,CFGKEY,AUDKEY,audit,E,owner,tk,KEEP});
 function saveTicket(t,c,w,now){
  // Absolute lifetime from ticket creation. Admin reads, replies and updates never extend private data.
  if(!t.expiresAt)t.expiresAt=t.createdAt+KEEP*1000;
  const ttl=Math.min(KEEP,Math.ceil((t.expiresAt-now)/1000));if(ttl<1)throw missing();
  const i=c.findIndex(x=>x.id===t.id);if(i<0)c.push(metadata(t));else c[i]=metadata(t);
  set(w,tk(t.id),t,ttl);set(w,sk(t.id),t.subject,ttl);set(w,CATKEY,c);
 }
 async function ingest(v){
  if(!A.dict(v)||!integer(v.updateId,0)||typeof v.chatId!=='string'||!Number.isSafeInteger(Number(v.chatId))||!/^[1-9]\d{0,15}$/.test(v.chatId)||!['session','category','message','close','forget'].includes(v.kind))throw invalid();
  const locale=v.locale,initial=v.initialLocale;
  if((locale!==undefined&&!LOCALE.includes(locale))||(initial!==undefined&&!LOCALE.includes(initial)))throw invalid();
  if(v.kind==='category'&&!CAT.includes(v.category))throw invalid();
  const txt=v.kind==='message'?str(v.text??'',2000,true):'';
  if(v.kind==='message'&&(!Array.isArray(v.attachments??[])||(v.attachments?.length||0)>1))throw invalid();
  const files=v.kind==='message'?(v.attachments||[]).map(attachment):[];
  if(v.kind==='message'&&!txt&&!files.length)throw invalid();
  const now=clock(),d=Math.floor(now/(DAY*1000)), who=owner(v.chatId),sessKey=key('session:'+who),seenKey=key('seen:'+v.updateId),budget=key('budget:'+d);
  const privacy=v.kind==='forget'&&v.ui===undefined||v.kind==='session'&&(v.ui==='forget'||/^erase:(?:[a-f0-9]{12}|command)$/.test(v.ui||''));
  const gate=privacy?erasure:intake,peerBudget=key('tg:fair:'+owner('quota:'+d+':'+v.chatId));
  const admission=gate.enter(who,v.updateId,now);
  if(admission==='duplicate')return {duplicate:true};
  if(admission!=='allow')return {duplicate:admission!=='peer_notice',limited:true,limitScope:admission==='global'?'global':'peer',reason:'too_many',locale:locale||initial||'ru',settings:{enabled:true,notify:false,autoFaq:false,quickReplies:[]}};
  const out=await tx(async({get,writes,deletes})=>{
   const [seen,sRaw,configRaw,quotaRaw,presentationRaw,peerRaw=null]=await get(seenKey,sessKey,CFGKEY,budget,key('tg:appearance'),...(privacy?[]:[peerBudget]));
   const cfg=settings(configRaw);if(presentationRaw!==null)cfg.presentation=require('./support-user-ux').cleanPresentation(dec(presentationRaw,()=>null),invalid,str);const base={duplicate:false,locale:locale||initial||'ru',settings:{enabled:cfg.enabled,autoFaq:cfg.autoFaq,notify:cfg.notify,quickReplies:cfg.quickReplies,...(cfg.presentation?{presentation:cfg.presentation}:{})}};
   if(seen!==null)return {...base,duplicate:true};
   const quota=dec(quotaRaw,()=>0),peerCount=dec(peerRaw,()=>0);if(!integer(quota)||!integer(peerCount))throw unavailable();
   const session=dec(sRaw,()=>({locale:initial||'ru',category:null,ticketId:null,tickets:[],day:d,count:0,minute:Math.floor(now/60000),burst:0}));
   if(!A.dict(session)||!LOCALE.includes(session.locale)||!Array.isArray(session.tickets)||session.tickets.length>MAX_PER_CHAT||
     session.tickets.some(m=>!A.dict(m)||!TID.test(m.id)||!integer(m.expiresAt)))throw unavailable();
   session.tickets=session.tickets.filter(m=>m.expiresAt>now);
   if(!session.tickets.some(m=>m.id===session.ticketId))session.ticketId=null;
   if(locale)session.locale=locale;base.locale=session.locale;
   if(session.day!==d){session.day=d;session.count=0;session.navCount=0;}const minuteId=Math.floor(now/60000);if(session.minute!==minuteId){session.minute=minuteId;session.burst=0;session.navBurst=0;}
   const nav=typeof v.ui==='string'&&['home','hello','list','card','latest','privacy','language','faq','new','cancel'].includes(v.ui.split(':',1)[0])&&v.kind==='session';
   const nc=Number.isSafeInteger(session.navCount)?session.navCount:0,nb=Number.isSafeInteger(session.navBurst)?session.navBurst:0;
   if(!privacy&&(peerCount>=96||(nav?(nc>=30||nb>=12):(session.count>=60||session.burst>=12)))){set(writes,seenKey,1,2*DAY);return {...base,reason:'too_many',limited:true,limitScope:'peer'};}
   // Rejected personal activity and already committed updates must not spend
   // the shared durable budget. Leave a globally deferred update unconsumed.
   if(!privacy&&quota>=750)return {...base,duplicate:true,limited:true,limitScope:'global',reason:'too_many'};
   set(writes,seenKey,1,2*DAY);
   if(!privacy){set(writes,budget,quota+1,2*DAY);
    // Rotating pseudonym + integer only; survives self-erasure and process restarts,
    // with an absolute midnight UTC expiry (never extends past the logical day).
    set(writes,peerBudget,peerCount+1,Math.max(1,Math.ceil(((d+1)*DAY*1000-now)/1000)));
    if(nav){session.navCount=nc+1;session.navBurst=nb+1;}else{session.count++;session.burst++;}}
   set(writes,sessKey,session);
   if((v.kind==='message'||v.kind==='category')&&await access.isBlocked(get,v.chatId))return {...base,reason:'blocked'};
   if(v.ui){const own=await require('./support-user-ux').prepareUserUX({v,session,base,cfg,now,get,writes,set,tk,sk,saveTicket,getTicket,CATKEY,catalog,sessKey,invalid,unavailable});if(own)return own;}
   if(v.kind==='session'){
    if(v.wantStatus===true&&session.ticketId){
     const [tRaw]=await get(tk(session.ticketId));if(tRaw!==null){const t=getTicket(tRaw,session.ticketId,now);if(t.chatId!==v.chatId)throw unavailable();
      return {...base,category:t.category,ticketId:t.id,status:t.status,priority:t.priority};}
     session.ticketId=null;set(writes,sessKey,session);
    }
    return {...base,category:session.category,ticketId:session.ticketId};
   }
   const [cRaw]=await get(CATKEY), c=catalog(cRaw,now);
   if(v.kind==='forget'){
    const own=new Set(session.tickets.map(m=>m.id));for(const id of own){deletes.add(tk(id));deletes.add(sk(id));}
    set(writes,CATKEY,c.filter(m=>!own.has(m.id)));writes.delete(sessKey);deletes.add(sessKey);return {...base,status:'forgotten'};
   }
   if(!cfg.enabled&&v.kind!=='close')return {...base,reason:'disabled'};
   if(v.kind==='category'){session.category=v.category;session.ticketId=null;set(writes,sessKey,session);return {...base,category:v.category};}
   let ticket=null;if(session.ticketId&&c.some(m=>m.id===session.ticketId)){
    const [raw]=await get(tk(session.ticketId));if(raw!==null){ticket=getTicket(raw,session.ticketId,now);if(ticket.chatId!==v.chatId)throw unavailable();}
   }
   if(v.kind==='close'){
    if(!ticket||ticket.status==='closed')return {...base,reason:'closed',ticketId:ticket?.id};
    ticket.status='closed';ticket.revision++;ticket.updatedAt=now;saveTicket(ticket,c,writes,now);return {...base,status:'closed',ticketId:ticket.id};
   }
   if(ticket?.status==='closed')return {...base,reason:'closed',ticketId:ticket.id};
   let created=false;
   if(!ticket){
    if(!CAT.includes(session.category))return {...base,reason:'choose_category'};
    if(c.length>=MAX_TICKETS||session.tickets.length>=MAX_PER_CHAT)return {...base,reason:'too_many'};
    const [seqRaw]=await get(SEQKEY),prior=dec(seqRaw,()=>0);if(!integer(prior,0,999999999998))throw unavailable();
    const id='PC-'+String(prior+1).padStart(6,'0');set(writes,SEQKEY,prior+1,null);
    ticket={id,chatId:v.chatId,locale:session.locale,category:session.category,status:'new',priority:'normal',subject:firstText(txt,files[0]?.name||session.category),
     createdAt:now,updatedAt:now,revision:0,unread:true,expiresAt:0,messages:[]};session.ticketId=id;session.tickets.push({id,expiresAt:now+KEEP*1000});session.category=null;set(writes,sessKey,session);created=true;
   }
   if(ticket.messages.length>=MAX_MESSAGES||msgBytes(ticket)+Buffer.byteLength(txt)>MAX_SESSION_TEXT_BYTES)return {...base,reason:'ticket_full',ticketId:ticket.id};
   ticket.messages.push({id:id16(),at:now,direction:'in',text:txt,attachments:files});
   ticket.unread=true;if(ticket.status==='waiting')ticket.status='in_progress';ticket.updatedAt=now;ticket.revision++;
   saveTicket(ticket,c,writes,now);if(created&&cfg.notify)await access.enqueue(get,writes,ticket.id,ticket.expiresAt);return {...base,created,ticketId:ticket.id,status:ticket.status,category:ticket.category,ticketDate:ticket.createdAt};
  });if(out.limitScope!=='global')gate.complete(v.updateId);invalidate();return out;
 }


 async function getSettings(){const [raw,p]=await read([CFGKEY,key('tg:appearance')]);const cfg=settings(raw);if(p!==null)cfg.presentation=require('./support-user-ux').cleanPresentation(dec(p,()=>null),invalid,str);return cfg;}
 async function getDetail(id){
  if(typeof id!=='string'||!TID.test(id))throw invalid();const [raw]=await read([tk(id)]);return getTicket(raw,id,clock());
 }
 // Optional internal unread filter is never accepted from the public APANEL payload.
 async function list(v,unreadOnly=false){
  exact(v,['cursor','limit','query','category','status','priority']);
  if(v.cursor!==undefined&&(typeof v.cursor!=='string'||!/^\d{1,5}$/.test(v.cursor))||v.limit!==undefined&&!integer(v.limit,1,30)||
   v.query!==undefined&&(typeof v.query!=='string'||[...v.query].length>80)||v.category!==undefined&&!CAT.includes(v.category)||
   v.status!==undefined&&!STATUS.includes(v.status)||v.priority!==undefined&&!PRIORITY.includes(v.priority))throw invalid();
  const [raw]=await read([CATKEY]);let rows=catalog(raw,clock()).filter(m=>(!unreadOnly||m.unread)&&(!v.category||v.category===m.category)&&(!v.status||v.status===m.status)&&(!v.priority||v.priority===m.priority))
   .sort((a,b)=>b.updatedAt-a.updatedAt||b.id.localeCompare(a.id));
  const q=(v.query||'').trim().toLowerCase(),offset=Number(v.cursor||0),limit=v.limit||20;let selected=rows;
  if(!q)selected=rows.slice(offset,offset+limit);
  const subs=selected.length?await read(selected.map(m=>sk(m.id))):[];
  let mapped=selected.flatMap((m,i)=>{if(subs[i]===null)return [];const s=dec(subs[i],()=>null);if(typeof s!=='string')throw unavailable();return [summary(m,s)];});
  if(q)mapped=mapped.filter(x=>x.id.toLowerCase().includes(q)||x.subject.toLowerCase().includes(q));
  const total=q?mapped.length:rows.length;if(q)mapped=mapped.slice(offset,offset+limit);
  return {items:mapped,total,nextCursor:offset+limit<total?String(offset+limit):null};
 }
 async function stats(){
  const n=clock();if(statsCache&&n>=statsCache.asOf&&n-statsCache.asOf<statCacheMs)return statsCache;
  if(statsLoading?.epoch===statsEpoch)return statsLoading.promise;const epoch=statsEpoch,load={epoch,promise:null};statsLoading=load;load.promise=(async()=>{const [r,s]=await read([CATKEY,CFGKEY]),items=catalog(r,n),cfg=settings(s);
   const count=values=>Object.fromEntries(values.map(v=>[v,0]));
   const byStatus=count(STATUS),byCategory=count(CAT),byPriority=count(PRIORITY);let unread=0,latestAt=null,latestId=null;
   for(const m of items){if(!Object.hasOwn(byStatus,m.status)||!Object.hasOwn(byPriority,m.priority)||!Object.hasOwn(byCategory,m.category))throw unavailable();
    byStatus[m.status]++;byPriority[m.priority]++;byCategory[m.category]++;if(m.unread)unread++;
    if(latestAt===null||m.createdAt>latestAt||m.createdAt===latestAt&&m.id>latestId){latestAt=m.createdAt;latestId=m.id;}}
   const result={available:true,asOf:n,total:items.length,unread,byStatus,byPriority,byCategory,latestAt,latestId,notify:cfg.notify,retentionDays:RETENTION};if(statsEpoch===epoch)statsCache=result;return result;
  })().finally(()=>{if(statsLoading===load)statsLoading=null;});return load.promise;
 }
 // Internal only. Called after a successful private Telegram render. The displayed
 // revision must exactly match the latest ticket on EVERY CAS attempt, so a newer
 // inbound message stays unread. Read-state is metadata: don't advance the business
 // revision, reorder tickets, extend the absolute TTL, or disturb in-flight reply CAS.
 async function markRead(grant,id,displayedRevision){
  if(typeof id!=='string'||!TID.test(id)||!integer(displayedRevision,1))throw invalid();
  const changed=await tx(async({get,writes})=>{await access.authorizeTx(get,grant);const now=clock(),[raw,cRaw]=await get(tk(id),CATKEY);if(raw===null)return false;
   const t=getTicket(raw,id,now),c=catalog(cRaw,now);if(!t.unread||t.revision!==displayedRevision||!c.some(m=>m.id===id&&m.revision===displayedRevision))return false;
   t.unread=false;saveTicket(t,c,writes,now);return true;
  });if(changed)invalidate();return changed;
 }
 async function reserve(action,opId,actor,grant){
  const n=clock();const result=await tx(async({get,writes})=>{
   if(grant){if(grant.actor!==actor||!['update','reply','retry'].includes(action.kind))throw E(403,'LINK_DENIED');await access.authorizeTx(get,grant);}
   const [audRaw]=await get(AUDKEY);const item={id:opId,at:n,actorKeyId:actor,kind:'support.'+action.kind,target:action.id||'support',outcome:'success'};
   if(action.kind==='settings'||action.kind==='setup'){
    const [raw]=await get(CFGKEY),curr=settings(raw);if(curr.revision!==action.expectedRevision)throw conflict();
    const {presentation,...fields}=action.settings||{};if(presentation!==undefined){const appearance=key('tg:appearance');await get(appearance);set(writes,appearance,presentation,null);}
    const next={...curr,...fields,revision:curr.revision+1};
    set(writes,CFGKEY,next,null);if(action.kind==='setup')item.outcome='pending';set(writes,AUDKEY,audit(audRaw,item,n));
    return {ok:true,revision:next.revision};
   }
   const [cRaw,tRaw]=await get(CATKEY,tk(action.id)),c=catalog(cRaw,n),t=getTicket(tRaw,action.id,n);
   if(!c.some(x=>x.id===t.id)||t.revision!==action.expectedRevision)throw conflict();
   let data;
   if(action.kind==='reply'||action.kind==='retry'){
    if(t.status==='closed')throw E(409,'TICKET_CLOSED');
    let message;
    if(action.kind==='retry'){
     message=t.messages.find(m=>m.id===action.messageId&&m.direction==='out');const receipt=message&&deliveryState.deliveryFields(message,n);
     if(!receipt?.retryAllowed)throw E(409,'RETRY_NOT_ALLOWED');if(receipt.retryAt!==null&&n<receipt.retryAt)throw E(429,'RETRY_LATER');
    }else{
     if(t.messages.some(m=>m.direction==='out'&&m.text===action.text&&m.delivery!=='sent'))throw E(409,'REPLY_EXISTS');
     if(t.messages.length>=MAX_MESSAGES||msgBytes(t)+Buffer.byteLength(action.text)>MAX_SESSION_TEXT_BYTES)throw E(409,'THREAD_FULL');
     message={id:id16(),at:n,direction:'out',text:action.text,attachments:[]};t.messages.push(message);
    }
    Object.assign(message,{opId,attemptAt:n,delivery:'pending',deliveryError:null,deliveryHttpStatus:null,retryAfter:null,retryAt:null});
    item.outcome='pending';data={chatId:t.chatId,id:t.id,locale:t.locale,messageId:message.id,text:message.text,opId};
   }else{
    if(t.status===(action.status??t.status)&&t.priority===(action.priority??t.priority)&&!t.unread)throw E(409,'UNCHANGED');
    t.status=action.status??t.status;t.priority=action.priority??t.priority;
   }
   if(!data)t.unread=false;t.updatedAt=n;t.revision++;saveTicket(t,c,writes,n);set(writes,AUDKEY,audit(audRaw,item,n));
   return {ok:true,id:t.id,revision:t.revision,...data};
  });invalidate();return result;
 }
 async function checkReserved(r){const t=await getDetail(r.id);return t.status!=='closed'&&t.chatId===r.chatId&&t.messages.some(m=>m.id===r.messageId&&m.opId===r.opId&&m.delivery==='pending'&&m.direction==='out');}
 async function finish(action,opId,outcome){
  const n=clock();const res=await tx(async({get,writes})=>{
   const [audRaw]=await get(AUDKEY);const log=dec(audRaw,()=>[]);if(!Array.isArray(log))throw unavailable();
   const sending=action.kind==='reply'||action.kind==='retry',receipt=sending?deliveryState.normalize(outcome):null;
   const event=log.find(e=>e.id===opId);if(event?.outcome==='pending'){event.outcome=sending?receipt.delivery:outcome;if(sending)Object.assign(event,receipt);set(writes,AUDKEY,log.filter(x=>A.dict(x)&&integer(x.at)&&x.at>n-KEEP*1000));}
   if(!sending)return {};
   const [r,cRaw]=await get(tk(action.id),CATKEY);if(r===null)return {};
   const c=catalog(cRaw,n),t=getTicket(r,action.id,n);const m=t.messages.find(m=>m.opId===opId&&m.direction==='out');
   if(!m||m.delivery!=='pending'||!c.some(x=>x.id===t.id))return {revision:t.revision};
   Object.assign(m,receipt,{retryAt:receipt.retryAfter===null?null:n+receipt.retryAfter*1000});
   if(receipt.delivery==='sent'&&t.revision===action.expectedRevision+1&&t.status!=='closed'){t.status='waiting';t.unread=false;}
   t.revision++;t.updatedAt=n;saveTicket(t,c,writes,n);return {revision:t.revision};
  });invalidate();return res;
 }
 async function findFile({id,attachmentId}){if(!TID.test(id)||!ID16.test(attachmentId))throw invalid();const t=await getDetail(id);
  for(const m of t.messages)for(const a of m.attachments)if(a.id===attachmentId)return a;throw missing();
 }
 async function adminAudit(){
  const [raw]=await read([AUDKEY]),log=dec(raw,()=>[]),n=clock();if(!Array.isArray(log)||log.length>160)throw unavailable();
  return log.filter(x=>A.dict(x)&&integer(x.at)&&x.at>n-KEEP*1000&&A.ACTION_ID.test(x.id)&&A.KEY_ID.test(x.actorKeyId)&&
   ['support.reply','support.retry','support.update','support.settings','support.setup','support.link_begin','support.link_confirm','support.link_revoke','support.spam_block','support.spam_unblock'].includes(x.kind)&&(x.target==='support'||TID.test(x.target))&&
   ['pending','success','sent','failed','unknown'].includes(x.outcome))
   .map(x=>({id:x.id,at:x.at,actorKeyId:x.actorKeyId,kind:x.kind==='support.retry'?'support.reply':x.kind,target:x.target,reason:('Support'+(typeof x.deliveryError==='string'?'; '+deliveryState.normalize(x).deliveryError:'')+(Number.isInteger(x.deliveryHttpStatus)&&x.deliveryHttpStatus>=400&&x.deliveryHttpStatus<=599?'; HTTP '+x.deliveryHttpStatus:'')+(Number.isInteger(x.retryAfter)&&x.retryAfter>=1&&x.retryAfter<=86400?'; retry after '+x.retryAfter+'s':'')).slice(0,120),before:null,after:null,
    outcome:x.outcome==='pending'&&n-x.at>30000?'unknown':x.outcome,store:'support'}));
 }
 return {ingest,getSettings,getDetail,list,stats,markRead,reserve,checkReserved,finish,findFile,adminAudit,adminAccess:access,publicDetail:async(id,v2=false)=>{const t=await getDetail(id),d=detail(t,clock(),v2===3);return v2?{...d,rating:integer(t.rating,1,5)?t.rating:null,blocked:await access.isChatBlocked(t.chatId)}:d;}};
}
function actionBody(v){
 if(!A.dict(v)||!integer(v.expectedRevision))throw invalid();const base={kind:v.kind,expectedRevision:v.expectedRevision};
 if(activeKinds.has(v.kind)){exact(v,v.kind==='link_confirm'?['kind','expectedRevision','slot','code']:['kind','expectedRevision','slot']);const slot=v.slot??'owner';if(!SLOTS.includes(slot)||v.kind==='link_confirm'&&(typeof v.code!=='string'||!/^\d{8}$/.test(v.code)))throw invalid();return {...base,slot,...(v.kind==='link_confirm'?{code:v.code}:{})};}
 if(v.kind==='settings'){exact(v,['kind','expectedRevision','settings']);return {...base,settings:validatedSettings(v.settings)};}
 if(v.kind==='setup'){exact(v,['kind','expectedRevision']);return base;}
 if(typeof v.id!=='string'||!TID.test(v.id))throw invalid();base.id=v.id;
 if(v.kind==='reply'){exact(v,['kind','id','expectedRevision','text']);return {...base,text:str(v.text,2000)};}
 if(v.kind==='retry'){exact(v,['kind','id','expectedRevision','messageId']);if(typeof v.messageId!=='string'||!ID16.test(v.messageId))throw invalid();return {...base,messageId:v.messageId};}
 if(v.kind==='block'||v.kind==='unblock'){exact(v,['kind','id','expectedRevision']);return base;}
 if(v.kind==='update'){exact(v,['kind','id','expectedRevision','status','priority']);
  if(v.status===undefined&&v.priority===undefined||v.status!==undefined&&!STATUS.includes(v.status)||v.priority!==undefined&&!PRIORITY.includes(v.priority))throw invalid();
  return {...base,...(v.status?{status:v.status}:{}),...(v.priority?{priority:v.priority}:{})};
 }throw invalid();
}
function createSupportAdmin({store,bot,clock=Date.now,monotonicClock=()=>performance.now()}){
 const pending=new Map(),lifetime=120000;let fileTimes=[],activeFiles=0;
 function requireDeliveryReady(){const s=bot.status();if(!s?.configured)throw E(503,'BOT_NOT_CONFIGURED');
  if(s.webhookReady!==true||s.setupState!=='ready')throw E(409,'WEBHOOK_NOT_READY');}
 function prune(){const now=clock(),tick=monotonicClock();for(const [id,p] of pending){if(!p.running&&(now<p.at||now>=p.expiresAt||tick<p.tick||tick-p.tick>=lifetime))pending.delete(id);}}
 function requireIdentity(identity,both){if(!identity||!A.KEY_ID.test(identity.keyId)||!Array.isArray(identity.scopes)||!identity.scopes.includes('read')||both&&!identity.scopes.includes('moderate'))throw E(403,'SCOPE_REQUIRED');}
 async function prepare(v,identity){
  const a=actionBody(v);prune();if(pending.size>=32||[...pending.values()].filter(p=>p.actor===identity.keyId&&!p.receipt).length>=8)throw busy();
  const s=bot.status();if((a.kind==='link_begin'||a.kind==='link_confirm')&&(!s.configured||!s.webhookReady||!s.callbacksReady))throw E(409,'WEBHOOK_NOT_READY');if(a.kind==='setup'&&!s.configured)throw E(503,'BOT_NOT_CONFIGURED');
  if(['reply','retry','update','block','unblock'].includes(a.kind)){
   const t=await store.getDetail(a.id);if(t.revision!==a.expectedRevision)throw conflict();if(['reply','retry'].includes(a.kind)&&t.status==='closed')throw E(409,'TICKET_CLOSED');
   if(a.kind==='reply'&&t.messages.some(m=>m.direction==='out'&&m.text===a.text&&m.delivery!=='sent'))throw E(409,'REPLY_EXISTS');
   if(a.kind==='reply'&&(t.messages.length>=MAX_MESSAGES||msgBytes(t)+Buffer.byteLength(a.text)>MAX_SESSION_TEXT_BYTES))throw E(409,'THREAD_FULL');
   if(a.kind==='retry'){const m=t.messages.find(m=>m.id===a.messageId&&m.direction==='out'),f=m&&deliveryState.deliveryFields(m,clock());if(!f?.retryAllowed)throw E(409,'RETRY_NOT_ALLOWED');if(f.retryAt!==null&&clock()<f.retryAt)throw E(429,'RETRY_LATER');}
   if(['block','unblock'].includes(a.kind)){if(!identity.scopes.includes('flags'))throw E(403,'SCOPE_REQUIRED');await store.adminAccess.authorizePanelBlock(identity.keyId);}
  }else if((await store.getSettings()).revision!==a.expectedRevision)throw conflict();
  prune();if(pending.size>=32||[...pending.values()].filter(p=>p.actor===identity.keyId&&!p.receipt).length>=8)throw busy();
  const confirmationId=crypto.randomBytes(16).toString('hex'),requiredText=({reply:'SEND '+a.id,retry:'RETRY '+a.id,block:'BLOCK '+a.id,unblock:'UNBLOCK '+a.id,update:'UPDATE '+a.id,settings:'SAVE SUPPORT',setup:'CONNECT SUPPORT',link_begin:'LINK TELEGRAM',link_confirm:'CONFIRM TELEGRAM',link_revoke:'UNLINK TELEGRAM'})[a.kind];
  const at=clock(),p={actor:identity.keyId,a,at,tick:monotonicClock(),expiresAt:at+lifetime,requiredText,receipt:null,running:null};
  pending.set(confirmationId,p);
  return {confirmationId,expiresAt:p.expiresAt,requiredText,effects:[(activeKinds.has(a.kind)?('Telegram · '+a.slot+' · '+({link_begin:'Создать приглашение на 5 минут',link_confirm:'Подтвердить привязку',link_revoke:a.slot==='owner'?'Отозвать владельца и все три слота помощников':'Отозвать доступ помощника'})[a.kind]):null)||({retry:'Retry only a confirmed non-delivery.',block:'Block incoming messages for 30 days.',unblock:'Allow incoming messages again.',reply:'Отправить ответ только в личный чат автора обращения.',update:'Обновить статус или приоритет и отметить обращение прочитанным.',settings:'Сохранить настройки приёма обращений, уведомлений и ответов.',setup:'Подключить защищённый webhook на существующий сервер без удаления ожидающих сообщений.'})[a.kind]]};
 }
 async function perform(p,id){
  const a=p.a;
  if(activeKinds.has(a.kind)){const s=bot.status();if(a.kind!=='link_revoke'&&(!s.configured||!s.webhookReady||!s.callbacksReady))throw E(409,'WEBHOOK_NOT_READY');return store.adminAccess.pair(a,p.actor,id,s.botUsername);}
  if(a.kind==='block'||a.kind==='unblock')return store.adminAccess.panelBlock(p.actor,a,id);
  const r=await store.reserve(a,id,p.actor); // durable reservation before any call to Telegram
  if(a.kind==='reply'||a.kind==='retry'){
   const receipt=await deliveryState.dispatchReserved({reservation:r,verify:async()=>{if(typeof bot.start==='function')await bot.start();requireDeliveryReady();return true;},beforeSend:()=>store.checkReserved(r),send:(...args)=>bot.sendReply(...args)});
   let result;try{result=await store.finish(a,id,receipt);}catch{throw E(503,'DELIVERY_UNCERTAIN');}
   return {ok:true,id:r.id,revision:result.revision??r.revision,delivery:receipt.delivery};
  }
  if(a.kind==='setup'){
   let ok=false;try{await bot.setup();ok=bot.status().webhookReady===true&&bot.status().callbacksReady!==false;}catch{}
   try{await store.finish(a,id,ok?'success':'failed');}catch{throw E(503,'SETUP_UNCERTAIN');}
   if(!ok)throw E(409,'WEBHOOK_NOT_READY');return {ok:true,revision:r.revision};
  }
  return {ok:true,...(r.id?{id:r.id}:{}),revision:r.revision};
 }
 async function commit(v,identity){
  exact(v,['confirmationId','confirmationText']);if(typeof v.confirmationId!=='string'||!/^[a-f0-9]{32}$/.test(v.confirmationId)||typeof v.confirmationText!=='string'||v.confirmationText.length>100)throw invalid();
  prune();const p=pending.get(v.confirmationId);if(!p||p.actor!==identity.keyId)throw E(409,'CONFIRMATION_EXPIRED');
  if(v.confirmationText!==p.requiredText)throw E(400,'CONFIRMATION_MISMATCH');
  if(p.receipt)return p.receipt;if(p.failure)throw p.failure;if(p.running)return p.running;
  p.running=perform(p,v.confirmationId).then(r=>{p.receipt=r;return r;},e=>{p.failure=e instanceof A.AdminError?e:unavailable();throw p.failure;}).finally(()=>{p.running=null;p.a=null;});
  return p.running;
 }
 const wrap=(both,fn)=>async(v,identity)=>{requireIdentity(identity,both);return fn(v,identity);};
 return {
  'support/list':wrap(true,v=>store.list(v)),
  'support/detail':wrap(true,v=>{exact(v,['id','v']);if(v.v!==undefined&&v.v!==2&&v.v!==3)throw invalid();return store.publicDetail(v.id,v.v===3?3:v.v===2);}),
  'support/stats':wrap(false,v=>{exact(v,[]);return store.stats();}),
  'support/settings':wrap(false,async(v,identity)=>{exact(v,['v']);if(v.v!==undefined&&v.v!==2)throw invalid();const cfg=await store.getSettings(),s=bot.status();const {presentation,...legacy}=cfg;
   const extra=v.v===2?{callbacksReady:s.callbacksReady===true,presentation:presentation??require('./support-user-ux').defaultPresentation(),...(identity.scopes.includes('moderate')?{adminTelegram:await store.adminAccess.meta()}:{})}:{};
   return {...legacy,...extra,configured:s.configured===true,webhookReady:s.webhookReady===true,botUsername:typeof s.botUsername==='string'&&/^[A-Za-z0-9_]{5,32}$/.test(s.botUsername)?s.botUsername:null,setupState:typeof s.setupState==='string'&&/^[a-zA-Z_-]{1,35}$/.test(s.setupState)?s.setupState:'unknown',retentionDays:RETENTION};
  }),
  'support/prepare':wrap(true,prepare),'support/commit':wrap(true,commit),
  'support/attachment':wrap(true,async v=>{exact(v,['id','attachmentId']);if(typeof v.id!=='string'||typeof v.attachmentId!=='string')throw invalid();const n=monotonicClock();fileTimes=fileTimes.filter(t=>n>=t&&n-t<60000);if(activeFiles>=2||fileTimes.length>=10)throw busy();
   fileTimes.push(n);activeFiles++;
   try{const a=await store.findFile(v);
   let buf;try{buf=await bot.fetchAttachment(a.fileId,{mime:a.mime,size:a.size,name:a.name});}catch{throw E(422,'ATTACHMENT_UNAVAILABLE');}
   if(!Buffer.isBuffer(buf)||!buf.length||buf.length>MAX_FILE||!Object.hasOwn(fileNames,a.mime)||a.mime!=='text/plain'&&buf.length!==a.size)throw E(422,'ATTACHMENT_UNAVAILABLE');
   return {name:fileNames[a.mime],mime:a.mime,size:buf.length,dataBase64:buf.toString('base64')};
   }finally{activeFiles--;}
  })
 };
}
// Public callers share one read-only inspection; no timers/keepalive requests on Free.
const linkChecks=new WeakMap();
async function publicLink(req,res,bot){
 const h={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{...h,Allow:'GET, HEAD'});return res.end();}
 let status=bot.status();
 if(status.configured&&typeof bot.start==='function'){
  const n=performance.now();let entry=linkChecks.get(bot);
  if(!entry||n-entry.at>=(status.webhookReady?300000:120000)){
   entry={at:n,reading:Promise.resolve().then(()=>bot.start()).catch(()=>null)};linkChecks.set(bot,entry);
  }
  if(entry.reading){const p=entry.reading;await p;if(entry.reading===p)entry.reading=null;}
  status=bot.status();
 }
 if(res.headersSent||res.destroyed)return;
 const user=status.botUsername;
 if(!status.configured||!status.webhookReady||status.setupState!=='ready'||typeof user!=='string'||!/^[A-Za-z0-9_]{5,32}$/.test(user)){
  res.writeHead(503,{...h,'Content-Type':'text/plain; charset=utf-8','Retry-After':'120'});return res.end(req.method==='HEAD'?'':'Поддержка Planet Craft пока недоступна. Попробуйте позже.\nPlanet Craft Support is not available yet. Please try again later.');
 }
 res.writeHead(302,{...h,Location:'https://t.me/'+user});res.end();
}
module.exports={redisDriver,createSupportStore,createSupportAdmin,publicLink,redacted,validatedSettings,CAT,STATUS,PRIORITY,MAX_FILE,RETENTION,KEEP};
