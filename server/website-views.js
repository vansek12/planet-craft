'use strict';
// Cookieless pageview counts. This store has its own expiring keys. It never
// reads or modifies launcher accounts, uploads, Redis snapshots or moderation.
const DAY_MS = 86400000;
const DAYS = 30;
const DAILY_STORAGE_CAP = 2048;
const MAX_CALLS_PER_DAY = 384;
const MAX_CALLS_PER_MINUTE = 8;
const ORIGIN = 'https://vansek12.github.io';
const PATH = '/api/website/pageview';
const KEY = 'pc:website:views:v1:';
const day = t => new Date(t).toISOString().slice(0, 10);
const start = t => Math.floor(t / DAY_MS) * DAY_MS;
const unavailable = () => ({kind:'website-pageviews-v1',status:'unavailable'});

// One atomic operation per *accepted* pageview. Only the server chooses a
// date key and absolute TTL. GET/SET affect one short aggregate (ru:en).
const update = [
  "local v=redis.call('GET',KEYS[1]) or '0:0'",
  "local a,b=string.match(v,'^(%d+):(%d+)$')",
  "if not a or not b then return -1 end",
  "a=tonumber(a); b=tonumber(b)",
  "if a+b>=tonumber(ARGV[3]) then return 0 end",
  "if ARGV[1]=='ru' then a=a+1 elseif ARGV[1]=='en' then b=b+1 else return -1 end",
  "redis.call('SET',KEYS[1],tostring(a)..':'..tostring(b),'EXAT',ARGV[2]); return 1"
].join('\n');

function createWebsiteViews({redis,clock=Date.now,tick=()=>performance.now()}) {
  let today=null, attempts=0, minute=[], readers=0, writes=0, reads=null, cache=null;
  function admit(now) {
    const d=day(now), t=tick();
    if (today===null || d>today) {today=d;attempts=0;}
    minute=minute.filter(time=>t-time<60000);
    if (today!==d || attempts>=MAX_CALLS_PER_DAY || minute.length>=MAX_CALLS_PER_MINUTE || writes>=4) return false;
    attempts++;minute.push(t);return true;
  }
  async function record(lang) {
    if(lang!=='ru'&&lang!=='en') return 400;
    if(!redis) return 503;
    const now=clock();
    if(!admit(now)) return 429;
    writes++;
    try {
      const expiration=(start(now)+DAYS*DAY_MS)/1000;
      const result=await redis(['EVAL',update,'1',KEY+day(now),lang,String(expiration),String(DAILY_STORAGE_CAP)]);
      return result===1?204:result===0?429:503;
    } catch {return 503;} finally {writes--;}
  }
  async function summary() {
    if(!redis) return unavailable();
    const t=tick(), now=clock();
    if(cache && cache.day===day(now) && t-cache.at>=0 && t-cache.at<cache.ttl) return cache.value;
    if(reads) return reads;
    // One MGET for 30 small daily values, no SCAN or access to other keys.
    // Errors are cached briefly; website metrics never impair other admin APIs.
    reads=(async()=>{
      let result=unavailable();
      try {
        const first=start(now)-(DAYS-1)*DAY_MS;
        const dates=Array.from({length:DAYS},(_,i)=>day(first+i*DAY_MS));
        const values=await redis(['MGET',...dates.map(x=>KEY+x)]);
        if(!Array.isArray(values)||values.length!==DAYS) throw Error();
        let ru=0,en=0,firstRecorded=null;
        const byDay=values.map((v,i)=>{
          if(v===null) return {day:dates[i],ru:0,en:0};
          if(typeof v!=='string'||! /^(0|[1-9]\d{0,3}):(0|[1-9]\d{0,3})$/.test(v)) throw Error();
          const [a,b]=v.split(':').map(Number);
          if(a+b<1||a+b>DAILY_STORAGE_CAP) throw Error();
          if(firstRecorded===null) firstRecorded=dates[i];
          ru+=a;en+=b;return {day:dates[i],ru:a,en:b};
        });
        result={kind:'website-pageviews-v1',status:'available',checkedAt:now,from:dates[0],through:dates.at(-1),firstRecorded,days:DAYS,ru,en,total:ru+en,byDay:firstRecorded?byDay.filter(row=>row.day>=firstRecorded):[]};
      }catch{}
      cache={day:day(now),at:tick(),ttl:result.status==='available'?60000:15000,value:result};
      return result;
    })().finally(()=>{reads=null;});
    return reads;
  }
  async function http(req,res) {
    const cors=req.headers.origin===ORIGIN;
    const done=status=>{
      if(res.destroyed||res.headersSent) return;
      const headers={'Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
      if(cors) headers['Access-Control-Allow-Origin']=ORIGIN;
      if(status===405) headers.Allow='POST';
      res.writeHead(status,headers);res.end();
    };
    if(req.url!==PATH) return done(404);
    if(req.method!=='POST')return done(405);
    // Browser Origin does not contain a path; it is a cross-origin guard,
    // NOT a person ID nor proof the request came from a genuine visitor.
    if(!cors||req.headers.cookie||req.headers.authorization||req.headers.referer) return done(403);
    if(req.headers.dnt==='1'||req.headers['sec-gpc']==='1') return done(204);
    if(!/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')) return done(415);
    if(req.headers['content-encoding']|| (req.headers['content-length']!==undefined&&req.headers['content-length']!=='2')) return done(400);
    if(readers>=8) return done(429);
    readers++;
    const timer=setTimeout(()=>req.destroy(),2500);timer.unref();
    try {
      let length=0;const bytes=[];
      for await(const chunk of req){length+=chunk.length;if(length>2){done(400);return;}bytes.push(chunk);}
      if(length!==2) return done(400);
      // Do not decode as ASCII: high bits would be lost and aliases accepted.
      const lang=Buffer.concat(bytes).toString('utf8');
      clearTimeout(timer);
      done(await record(lang));
    } catch {done(503);} finally {readers--;clearTimeout(timer);}
  }
  return {http,summary,record};
}
function redisTransport(url,token) {
  if(!url||!token) return null;
  try {const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash) return null;}catch{return null;}
  return async command=>{
    const response=await fetch(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(3000)});
    if(!response.ok)throw Error('Storage unavailable');
    const data=await response.json();
    if(!data||data.error||!Object.hasOwn(data,'result'))throw Error('Storage unavailable');
    return data.result;
  };
}
module.exports={createWebsiteViews,redisTransport,PATH,ORIGIN,DAYS,KEY,DAILY_STORAGE_CAP,MAX_CALLS_PER_DAY,MAX_CALLS_PER_MINUTE};
