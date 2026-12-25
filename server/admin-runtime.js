const A=require('./admin-state');
const telemetry=require('./admin-telemetry');
const SUBSYSTEMS=new Set(['http','ws','social','packs','admin','telemetry','storage','startup']);
const LEVELS=new Set(['info','warn','error']);
const safeNumber=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const safeText=(v,max)=>typeof v==='string'?[...v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g,'')].slice(0,max).join(''):'';
function createFeatureReadBudget(clock=()=>performance.now()){
  let budget=120,last=clock();
  // Burst of 120, then 10/sec across the process; no client identifiers.
  return ()=>{const now=clock();budget=Math.min(120,budget+Math.max(0,now-last)/100);last=now;if(budget<1)return false;budget--;return true;};
}
function makeDiagnostics(clock=Date.now){
  const startedAt=clock(),counters={httpRequests:0,httpErrors:0,wsMessages:0,wsErrors:0},samples=[],events=[];let seq=0;
  function record(level,subsystem,code,extra={}){
    if(!LEVELS.has(level)||!SUBSYSTEMS.has(subsystem)||typeof code!=='string'||!/^[A-Z0-9_]{2,64}$/.test(code))return;
    const event={id:String(++seq),at:clock(),level,subsystem,code};
    if(Number.isFinite(extra.durationMs)&&extra.durationMs>=0)event.durationMs=Math.round(extra.durationMs*10)/10;
    if(Number.isSafeInteger(extra.status)&&extra.status>=100&&extra.status<=599)event.status=extra.status;
    events.unshift(event);if(events.length>200)events.pop();
  }
  function observeHttp(req,res){
    const start=performance.now();res.once('finish',()=>{
      counters.httpRequests++;const durationMs=performance.now()-start;samples.push(durationMs);if(samples.length>256)samples.shift();
      if(res.statusCode>=400){counters.httpErrors++;record(res.statusCode>=500?'error':'warn','http','HTTP_REQUEST_REJECTED',{status:res.statusCode,durationMs});}
    });
  }
  function wsMessage(){counters.wsMessages++;}
  function wsError(){counters.wsErrors++;record('warn','ws','WS_REQUEST_REJECTED');}
  function readings(){const values=[...samples].sort((a,b)=>a-b),p=x=>values.length?Math.round(values[Math.ceil(values.length*x)-1]*10)/10:null;return {startedAt,checkedAt:clock(),uptimeSeconds:Math.max(0,Math.floor((clock()-startedAt)/1000)),rssBytes:process.memoryUsage().rss,counters:{...counters},latency:{samples:values.length,p50Ms:p(.5),p95Ms:p(.95)}};}
  function logs(body){
    A.shape(body,['cursor','limit','level','subsystem']);
    if((body.level!==undefined&&!LEVELS.has(body.level))||(body.subsystem!==undefined&&!SUBSYSTEMS.has(body.subsystem)))throw A.invalid();
    return {...A.paginate(events.filter(e=>(!body.level||e.level===body.level)&&(!body.subsystem||e.subsystem===body.subsystem)),body),scope:'current-process'};
  }
  record('info','startup','PROCESS_STARTED');return {record,observeHttp,wsMessage,wsError,readings,logs};
}
function userSummary(db,online,login){
  const u=db.users[login],on=online.get(login);return {login,nick:safeText(u.nick||u.name||login,24),name:safeText(u.name||login,24),accountType:u.accountType==='elyby'?'elyby':'offline',lastSeen:safeNumber(u.lastSeen),online:Boolean(on),blocked:A.moderation(db,'social',login),friendCount:Array.isArray(db.friends[login])?db.friends[login].length:0,pendingCount:Array.isArray(db.pending[login])?db.pending[login].length:0,expectedRevision:A.revision(db,'social')};
}
function packSummary(index,p){return {id:p.id,name:safeText(p.name,48),version:p.version,loader:p.loader,owner:safeText(p.owner,24),memberCount:p.members.length,revision:p.revision,lastSyncedAt:safeNumber(p.history[0]?.timestamp),frozen:A.moderation(index,'pack',p.id),snapshotIndexed:p.revision>0,expectedRevision:A.revision(index,'pack',p.id)};}
function versionCounts(index){const counts=new Map();for(const p of Object.values(index.packs))counts.set(p.version,(counts.get(p.version)||0)+1);return [...counts].map(([version,count])=>({version,count})).sort((a,b)=>b.count-a.count||a.version.localeCompare(b.version));}
function createAdminHandlers({websiteSummary,supportAudit,getDb,getOnline,socialAvailable,getPackIndex,inspectPack,commitSocial,commitPack,redisStatus,healthState,diagnostics,clock=Date.now}){
  const social=()=>{if(!socialAvailable())throw A.unavailable();return getDb()};
  const pack=async()=>{const index=await getPackIndex();if(!index)throw A.unavailable();return index;};
  const maybePack=async()=>{try{return await pack()}catch{return null}};
  async function featureSnapshot(){
    const db=socialAvailable()?getDb():null,index=await maybePack();
    const flags={...Object.fromEntries(A.SOCIAL_FLAGS.map(k=>[k,db?A.flag(db,'social',k):null])),...Object.fromEntries(A.PACK_FLAGS.map(k=>[k,index?A.flag(index,'pack',k):null]))};
    return {flags,available:Boolean(db&&index),revisions:{social:db?A.state(db,'social').revision:null,packs:index?A.state(index,'pack').revision:null}};
  }
  const handlers={
    'users/list':body=>{
      A.shape(body,['search','cursor','limit','filter']);const db=social(),online=getOnline(),search=A.searchTerm(body.search),filter=body.filter??'all';
      if(!['all','online','blocked'].includes(filter))throw A.invalid();
      const users=Object.keys(db.users).filter(login=>A.LOGIN.test(login)).sort().map(login=>userSummary(db,online,login)).filter(u=>(!search||[u.login,u.nick,u.name].some(v=>v.toLowerCase().includes(search)))&&(filter==='all'||(filter==='online'?u.online:u.blocked)));
      return A.paginate(users,body);
    },
    'users/detail':body=>{
      A.shape(body,['login']);const {login}=body;if(typeof login!=='string'||!A.LOGIN.test(login))throw A.invalid();const db=social(),online=getOnline();if(!A.own(db.users,login))throw new A.AdminError(404,'ADMIN_NOT_FOUND');
      const u=db.users[login],on=online.get(login);return {...userSummary(db,online,login),bio:safeText(u.bio,160),inboxCount:db.inbox[login]?.length||0,legacySyncCount:db.syncs[login]?.length||0,playingShared:Boolean(on&&on.sharePlaying!==false&&on.playing)};
    },
    'packs/list':async body=>{
      A.shape(body,['search','cursor','limit']);const index=await pack(),search=A.searchTerm(body.search);
      return A.paginate(Object.values(index.packs).sort((a,b)=>a.id.localeCompare(b.id)).map(p=>packSummary(index,p)).filter(p=>!search||[p.id,p.name,p.version,p.loader,p.owner].some(v=>v.toLowerCase().includes(search))),body);
    },
    'packs/detail':async body=>{
      A.shape(body,['id']);const {id}=body;if(typeof id!=='string'||!A.PACK_ID.test(id))throw A.invalid();const {index,headSnapshotStatus}=await inspectPack(id);const p=index.packs[id];if(!p)throw new A.AdminError(404,'ADMIN_NOT_FOUND');
      return {...packSummary(index,p),members:p.members.map(m=>({login:safeText(m.login,24),role:m.role})),history:p.history.map(h=>({revision:h.revision,author:safeText(h.author,24),timestamp:safeNumber(h.timestamp),bytes:index.objects[h.object]?.bytes??null,rolledBackFrom:safeNumber(h.rolledBackFrom)})),headSnapshotStatus,activeUpload:Object.values(index.objects).some(o=>o.packId===id&&o.state==='reserved'&&o.expires>=clock())};
    },
    'flags/list':async body=>{
      A.shape(body,[]);const data=await featureSnapshot();return {available:data.available,revisions:data.revisions,flags:A.ALL_FLAGS.map(key=>{const store=A.SOCIAL_FLAGS.includes(key)?'social':'pack',rev=store==='social'?data.revisions.social:data.revisions.packs;return {key,enabled:data.flags[key],store,expectedRevision:rev===null?null:`${store}:${rev}`}})};
    },
    'server/status':async body=>{A.shape(body,[]);const health=healthState();return {status:'online',ready:health.ready,persistent:health.persistent,...diagnostics.readings(),onlineNow:getOnline().size,redis:await redisStatus(),blob:health.blob};},
    'server/logs':body=>diagnostics.logs(body),
    'analytics':async body=>{
      // Same signed read scope, fixed payload, no account/pack reads on this branch.
      if(body?.source==='website'){
        A.shape(body,['source']);
        return websiteSummary ? websiteSummary() : {kind:'website-pageviews-v1',status:'unavailable'};
      }
      A.shape(body,[]);const db=socialAvailable()?getDb():null,index=await maybePack(),online=getOnline(),now=clock();
      const users=db?Object.entries(db.users):[],active=(period)=>db?users.filter(([login,u])=>online.has(login)||(safeNumber(u.lastSeen)!==null&&u.lastSeen>=now-period)).length:null;
      const accountTypes=db?{offline:users.filter(([,u])=>u.accountType!=='elyby').length,elyby:users.filter(([,u])=>u.accountType==='elyby').length}:null;
      const t=telemetry.telemetrySummary(db||{},now);
      return {registered:db?users.length:null,onlineNow:online.size,active24h:active(86400000),active7d:active(7*86400000),accountTypes,sharedPackVersions:index?versionCounts(index):null,...t,gameSpawns:null};
    },
    'audit/list':async body=>{
      A.shape(body,['cursor','limit','kind']);if(body.kind!==undefined&&!['user.block','user.unblock','pack.freeze','pack.unfreeze','flag.set','support.reply','support.update','support.settings','support.setup'].includes(body.kind))throw A.invalid();
      const db=socialAvailable()?getDb():null,index=await maybePack();let support=null;
      if(supportAudit){try{support=await supportAudit();}catch{}}
      const entries=[...(db?A.state(db,'social').audit:[]),...(index?A.state(index,'pack').audit:[]),...(support||[])].filter(x=>!body.kind||x.kind===body.kind).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
      const safe=entries.map(e=>({id:e.id,at:e.at,actorKeyId:e.actorKeyId,kind:e.kind,target:e.target,reason:A.displayReason(e.reason),before:e.before,after:e.after,outcome:e.outcome,store:e.store}));
      return {...A.paginate(safe,body),available:{social:Boolean(db),packs:Boolean(index),...(supportAudit?{support:Array.isArray(support)}:{})}};
    },
    previewAction:async action=>A.previewAction(action.store==='social'?social():await pack(),action),
    commitAction:async(action,keyId,id,now)=>action.store==='social'?commitSocial(action,keyId,id,now):commitPack(action,keyId,id,now),
  };
  return {handlers,featureSnapshot};
}
module.exports={createFeatureReadBudget,makeDiagnostics,createAdminHandlers,userSummary,packSummary};
