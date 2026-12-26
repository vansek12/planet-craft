'use strict';
// Finite, opt-in anonymous aggregates. The only persisted keys are daily totals:
// no session IDs, timestamps of individual actions, source URLs, IPs or cookies.
const DAY_MS=86400000, DAYS=30, DAILY_STORAGE_CAP=2048;
const MAX_CALLS_PER_DAY=384, MAX_CALLS_PER_MINUTE=8; // Existing view budget.
const EVENT_DAY=192, EVENT_MINUTE=12, MAX_BODY=72, MAX_VERSIONS=8;
const ORIGIN='https://vansek12.github.io',PATH='/api/website/pageview';
const KEY='pc:website:views:v1:',EVENT_KEY='pc:website:events:v2:';
const day=t=>new Date(t).toISOString().slice(0,10),start=t=>Math.floor(t/DAY_MS)*DAY_MS;
const unavailable=()=>({kind:'website-pageviews-v1',status:'unavailable'});
const eventsUnavailable=()=>({kind:'website-interactions-v2',status:'unavailable'});
const LOCS=['header','hero','release','footer','final','other'];
const VER=/^v(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})$/;
const SHORT=['session_start','features_click','faq_open','language_change'];
const REASONS=['metadata_unavailable','installer_missing'];
const COUNT=[...SHORT,'download_click','download_sessions','download_error'];
const update=[
  "local v=redis.call('GET',KEYS[1]) or '0:0'",
  "local a,b=string.match(v,'^(%d+):(%d+)$')",
  "if not a or not b then return -1 end",
  "a=tonumber(a); b=tonumber(b)",
  "if a+b>=tonumber(ARGV[3]) then return 0 end",
  "if ARGV[1]=='ru' then a=a+1 elseif ARGV[1]=='en' then b=b+1 else return -1 end",
  "redis.call('SET',KEYS[1],tostring(a)..':'..tostring(b),'EXAT',ARGV[2]); return 1"
].join('\n');
const updateEvent=[
  "local raw=redis.call('GET',KEYS[1]); local m={v=2,total=0}",
  "if raw then if string.len(raw)>16000 then return -1 end; m=cjson.decode(raw) end",
  "if type(m)~='table' or m.v~=2 or type(m.total)~='number' then return -1 end",
  "if m.total>=tonumber(ARGV[2]) then return 0 end",
  "local action=ARGV[3]; local function inc(k) m[k]=(m[k] or 0)+1 end",
  "inc('total'); inc(action)",
  "if action=='download_error' then inc('why|'..ARGV[6]) end",
  "if action=='download_click' then",
  " local tag=ARGV[5]; local tags={}; local n=0",
  " for k in pairs(m) do local t=string.match(k,'^asset|([^|]+)|'); if t and t~='other' and t~='unknown' and not tags[t] then tags[t]=true; n=n+1 end end",
  " if tag~='unknown' and not tags[tag] and n>=tonumber(ARGV[8]) then tag='other' end",
  " inc('asset|'..tag..'|'..ARGV[4]);",
  " if ARGV[7]=='1' and (m.download_sessions or 0)<(m.session_start or 0) then inc('download_sessions') end",
  "end",
  "redis.call('SET',KEYS[1],cjson.encode(m),'EXAT',ARGV[1]); return 1"
].join('\n');

function decode(body) {
  if(typeof body!=='string'||body.length>MAX_BODY||/[^a-z0-9._|]/.test(body))return null;
  const [v,lang,action,...a]=body.split('|');
  if(v!=='v2'||(lang!=='ru'&&lang!=='en'))return null;
  if(SHORT.includes(action)&&!a.length)return {action};
  if(action==='download_error'&&a.length===1&&REASONS.includes(a[0]))return {action,reason:a[0]};
  if(action==='download_click'&&a.length===3&&LOCS.includes(a[0])&&(a[1]==='unknown'||VER.test(a[1]))&&['0','1'].includes(a[2]))return {action,location:a[0],tag:a[1],first:a[2]};
  return null;
}
const zeroes=keys=>Object.fromEntries(keys.map(k=>[k,0]));
function eventsSummary(dates,rows){
 try {
  if(!Array.isArray(rows)||rows.length!==dates.length)throw Error();
  const counts=zeroes(COUNT),byPlacement=zeroes(LOCS),errorReasons=zeroes(REASONS),assets=new Map();let firstRecorded=null;
  for(let i=0;i<rows.length;i++){
   const raw=rows[i];if(raw===null)continue;if(typeof raw!=='string'||raw.length>16000)throw Error();
   const m=JSON.parse(raw);
   if(!m||typeof m!=='object'||Array.isArray(m)||m.v!==2||!Number.isInteger(m.total)||m.total<1||m.total>DAILY_STORAGE_CAP)throw Error();
   let assetSum=0,reasonSum=0;
   const tags=new Set();
   for(const [k,n] of Object.entries(m)){
    if(k==='v'||k==='total')continue;
    if(!Number.isSafeInteger(n)||n<0||n>m.total)throw Error();
    if(COUNT.includes(k)){counts[k]+=n;continue;}
    const bits=k.split('|');
    if(bits.length===2&&bits[0]==='why'&&REASONS.includes(bits[1])){reasonSum+=n;errorReasons[bits[1]]+=n;continue;}
    if(bits.length!==3||bits[0]!=='asset'||!LOCS.includes(bits[2])||(!['unknown','other'].includes(bits[1])&&!VER.test(bits[1])))throw Error();
    tags.add(bits[1]);assetSum+=n;byPlacement[bits[2]]+=n;
    assets.set(k,(assets.get(k)||0)+n);
   }
   if(tags.size>MAX_VERSIONS+2||assetSum!==(m.download_click||0)||reasonSum!==(m.download_error||0)||
      (m.download_sessions||0)>Math.min(m.session_start||0,m.download_click||0)||
      m.total!==COUNT.filter(k=>k!=='download_sessions').reduce((s,k)=>s+(m[k]||0),0))throw Error();
   if(firstRecorded===null)firstRecorded=dates[i];
  }
  // At most eight explicit asset tags per day; bound the 30-day output further.
  const totals=new Map();
  for(const [k,n] of assets){const tag=k.split('|')[1];if(VER.test(tag))totals.set(tag,(totals.get(tag)||0)+n);}
  const keep=new Set([...totals].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,16).map(entry=>entry[0]));
  const folded=new Map();
  for(const [k,n] of assets){const [,tag,loc]=k.split('|');const v=VER.test(tag)&&!keep.has(tag)?'other':tag;const id=v+'|'+loc;folded.set(id,(folded.get(id)||0)+n);}
  const byAsset=[...folded].map(([k,count])=>{const [version,location]=k.split('|');return {version,location,count};}).sort((a,b)=>b.count-a.count||a.version.localeCompare(b.version)||a.location.localeCompare(b.location));
  return {kind:'website-interactions-v2',status:'available',days:DAYS,from:dates[0],through:dates.at(-1),firstRecorded,counts,byPlacement,byAsset,errorReasons,sessionConversion:counts.session_start>0?counts.download_sessions/counts.session_start:null};
 }catch{return eventsUnavailable();}
}

function createWebsiteViews({redis,clock=Date.now,tick=()=>performance.now()}) {
  let readers=0,eventReaders=0,writes=0,eventWrites=0,reads=null,cache=null;
  function limiter(perDay,perMinute){
    let today=null,attempts=0,minute=[];
    return now=>{
      const d=day(now),t=tick();
      if(today===null||d>today){today=d;attempts=0;}
      minute=minute.filter(time=>t>=time&&t-time<60000);
      if(today!==d||attempts>=perDay||minute.length>=perMinute||writes>=4)return false;
      attempts++;minute.push(t);return true;
    };
  }
  const admitView=limiter(MAX_CALLS_PER_DAY,MAX_CALLS_PER_MINUTE),admitEvent=limiter(EVENT_DAY,EVENT_MINUTE);
  async function record(body) {
    const view=body==='ru'||body==='en',e=view?null:decode(body);
    if(!view&&!e)return 400;
    if(!redis)return 503;
    const now=clock();if((!view&&eventWrites>=2)||!(view?admitView:admitEvent)(now))return 429;
    writes++;if(!view)eventWrites++;
    try {
      const expiration=String((start(now)+DAYS*DAY_MS)/1000);
      const cmd=view?['EVAL',update,'1',KEY+day(now),body,expiration,String(DAILY_STORAGE_CAP)]:
        ['EVAL',updateEvent,'1',EVENT_KEY+day(now),expiration,String(DAILY_STORAGE_CAP),e.action,e.location||'',e.tag||'',e.reason||'',e.first||'0',String(MAX_VERSIONS)];
      const result=await redis(cmd);return result===1?204:result===0?429:503;
    } catch {return 503;} finally {writes--;if(!view)eventWrites--;}
  }
  async function summary() {
    if(!redis)return unavailable();
    const t=tick(),now=clock();
    if(cache&&cache.day===day(now)&&t-cache.at>=0&&t-cache.at<cache.ttl)return cache.value;
    if(reads)return reads;
    // One scoped MGET for 30 old view rows + 30 new event rows, no scans.
    reads=(async()=>{
      let result=unavailable();
      try {
        const first=start(now)-(DAYS-1)*DAY_MS;
        const dates=Array.from({length:DAYS},(_,i)=>day(first+i*DAY_MS));
        const values=await redis(['MGET',...dates.map(x=>KEY+x),...dates.map(x=>EVENT_KEY+x)]);
        if(!Array.isArray(values)||values.length!==DAYS*2)throw Error();
        let ru=0,en=0,firstRecorded=null;
        const byDay=values.slice(0,DAYS).map((v,i)=>{
          if(v===null)return {day:dates[i],ru:0,en:0};
          if(typeof v!=='string'||! /^(0|[1-9]\d{0,3}):(0|[1-9]\d{0,3})$/.test(v))throw Error();
          const [a,b]=v.split(':').map(Number);if(a+b<1||a+b>DAILY_STORAGE_CAP)throw Error();
          if(firstRecorded===null)firstRecorded=dates[i];ru+=a;en+=b;return {day:dates[i],ru:a,en:b};
        });
        result={kind:'website-pageviews-v1',status:'available',checkedAt:now,from:dates[0],through:dates.at(-1),firstRecorded,days:DAYS,ru,en,total:ru+en,byDay:firstRecorded?byDay.filter(row=>row.day>=firstRecorded):[],interactions:eventsSummary(dates,values.slice(DAYS))};
      }catch{}
      cache={day:day(now),at:tick(),ttl:result.status==='available'?60000:15000,value:result};return result;
    })().finally(()=>{reads=null;});
    return reads;
  }
  async function http(req,res) {
    const cors=req.headers.origin===ORIGIN;
    const done=status=>{
      if(res.destroyed||res.headersSent)return;
      const headers={'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
      if(cors)headers['Access-Control-Allow-Origin']=ORIGIN;
      if(status===405)headers.Allow='POST';
      res.writeHead(status,headers);res.end();
    };
    if(req.url!==PATH)return done(404);
    if(req.method!=='POST')return done(405);
    // Browser Origin is a cross-origin guard, NOT proof of a person.
    if(!cors||req.headers.cookie||req.headers.authorization||req.headers.referer)return done(403);
    if(req.headers.dnt==='1'||req.headers['sec-gpc']==='1')return done(204);
    if(!/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return done(415);
    const size=req.headers['content-length'];
    if(req.headers['content-encoding']||(size!==undefined&&(!/^[1-9]\d?$/.test(size)||Number(size)>MAX_BODY)))return done(400);
    // A view sent by either old or new browser code has a two-byte body.
    // Reserve capacity for it even if optional events are slow or malformed.
    const eventSized=size!=='2';
    if(readers>=8||(eventSized&&eventReaders>=3))return done(429);
    if(eventSized)eventReaders++;readers++;const timer=setTimeout(()=>req.destroy(),2500);timer.unref();
    try {
      let length=0;const chunks=[];for await(const chunk of req){length+=chunk.length;if(length>MAX_BODY){done(400);return;}chunks.push(chunk);}
      if(length<2||(size!==undefined&&length!==Number(size)))return done(400);
      // UTF-8 keeps high-bit aliases out of the ASCII-only schema.
      const body=Buffer.concat(chunks).toString('utf8');clearTimeout(timer);done(await record(body));
    } catch {done(503);} finally {readers--;if(eventSized)eventReaders--;clearTimeout(timer);}
  }
  return {http,summary,record};
}
function redisTransport(url,token) {
  if(!url||!token)return null;
  try {const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return null;}catch{return null;}
  return async command=>{
    const response=await fetch(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(3000)});
    if(!response.ok)throw Error('Storage unavailable');
    const data=await response.json();if(!data||data.error||!Object.hasOwn(data,'result'))throw Error('Storage unavailable');return data.result;
  };
}
module.exports={createWebsiteViews,redisTransport,PATH,ORIGIN,DAYS,KEY,EVENT_KEY,DAILY_STORAGE_CAP,MAX_CALLS_PER_DAY,MAX_CALLS_PER_MINUTE,MAX_VERSIONS,EVENT_DAY,EVENT_MINUTE};
