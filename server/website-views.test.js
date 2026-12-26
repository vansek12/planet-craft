'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const {createWebsiteViews,redisTransport,ORIGIN,PATH,DAYS,KEY,DAILY_STORAGE_CAP,MAX_CALLS_PER_DAY,MAX_CALLS_PER_MINUTE}=require('./website-views');
const {createAdminHandlers}=require('./admin-runtime');
const NOW=Date.UTC(2026,11,25,12,30,0);
function storeFixture(){
 const values=new Map(),commands=[];
 const redis=async c=>{
   commands.push(c);
   if(c[0]==='MGET') return c.slice(1).map(k=>values.get(k)??null);
   assert.equal(c[0],'EVAL');assert.equal(c[2],'1');const [key,lang,expiry,cap]=c.slice(3);
   assert.match(key,/^pc:website:views:v1:\d{4}-\d{2}-\d{2}$/); assert.ok(['ru','en'].includes(lang));assert.equal(Math.floor(Date.parse(key.slice(-10))/1000)+DAYS*86400,Number(expiry));assert.equal(Number(cap),DAILY_STORAGE_CAP);
   assert.match(c[1],/'EXAT'/); // The stub tests transport/shape; never writes production data.
   let [r,e]=(values.get(key)||'0:0').split(':').map(Number);if(r+e>=DAILY_STORAGE_CAP)return 0;
   lang==='ru'?r++:e++;values.set(key,r+':'+e);return 1;
 };
 return {redis,values,commands};
}
test('new source: observed zero, firstRecorded null; disabled or failed Redis is unavailable, not zero',async()=>{
 const s=storeFixture(),v=createWebsiteViews({redis:s.redis,clock:()=>NOW});
 const read=await v.summary();assert.equal(read.total,0);assert.equal(read.firstRecorded,null);assert.equal(read.byDay.length,0);assert.equal(s.commands[0].length,61);
 for(const redis of [null,async()=>{throw Error()},async()=>['bad']]){
  const w=createWebsiteViews({redis,clock:()=>NOW});const x=await w.summary();assert.equal(x.status,'unavailable');assert.equal(x.total,undefined);
 }
 assert.equal(redisTransport('http://127.0.0.1','fixture'),null);
});
test('RU and EN are durable day totals, no visitor IDs; one bounded summary, fixed expiry and exact language',async()=>{
 const s=storeFixture(),tick=()=>123,v=createWebsiteViews({redis:s.redis,clock:()=>NOW,tick});
 for(const lang of ['ru','en','ru'])assert.equal(await v.record(lang),204);
 for(const bad of ['RU','/en/','website-user','en?test',''])assert.equal(await v.record(bad),400);
 const d=await v.summary();assert.deepEqual([d.total,d.ru,d.en,d.firstRecorded,d.from,d.through],[3,2,1,'2026-12-25','2026-11-26','2026-12-25']);assert.equal(d.byDay.length,1);assert.deepEqual(d.byDay.at(-1),{day:'2026-12-25',ru:2,en:1});
 assert.deepEqual(await v.summary(),d);assert.equal(s.commands.filter(c=>c[0]==='MGET').length,1);
});
test('global outbound limits do not use IP or IDs and also bound failed writes',async()=>{
 const s=storeFixture();let t=0;const v=createWebsiteViews({redis:s.redis,clock:()=>NOW+t,tick:()=>t});
 for(let i=0;i<MAX_CALLS_PER_MINUTE;i++)assert.equal(await v.record('ru'),204);
 assert.equal(await v.record('en'),429);assert.equal(s.commands.length,MAX_CALLS_PER_MINUTE);
 for(let i=MAX_CALLS_PER_MINUTE;i<MAX_CALLS_PER_DAY;i++){if(i%MAX_CALLS_PER_MINUTE===0)t+=61000;assert.equal(await v.record('ru'),204);}
 t+=61000;assert.equal(await v.record('ru'),429);assert.equal(s.commands.length,MAX_CALLS_PER_DAY);
 t+=86400000;assert.equal(await v.record('en'),204);
 const broken=createWebsiteViews({redis:async()=>{throw Error()},clock:()=>NOW,tick:()=>1});
 for(let i=0;i<MAX_CALLS_PER_MINUTE;i++)assert.equal(await broken.record('ru'),503);assert.equal(await broken.record('en'),429);
});
test('earlier TTL/window, empty and corrupt values do not create historical claims',async()=>{
 const s=storeFixture();s.values.set(KEY+'2026-11-25','2:0');s.values.set(KEY+'2026-11-26','1:0');const build=()=>createWebsiteViews({redis:s.redis,clock:()=>NOW});
 const r=await build().summary();assert.equal(r.total,1);assert.equal(r.from,'2026-11-26');
 for(const bad of ['0:0','2:-3','20:04','2:3\n','2050:0','strings',12]){
   s.values.set(KEY+'2026-12-25',bad);assert.equal((await build().summary()).status,'unavailable');
 }
 s.values.set(KEY+'2026-12-25',DAILY_STORAGE_CAP+':0');assert.equal(await build().record('en'),429);
});
test('loopback public write only; origin and DNT/GPC; fixed body, no arbitrary referrer/cookie/query nor stats read',async t=>{
 const s=storeFixture(),v=createWebsiteViews({redis:s.redis,clock:()=>NOW});
 const listener=http.createServer((req,res)=>{void v.http(req,res)});listener.listen(0,'127.0.0.1');await once(listener,'listening');
 t.after(()=>new Promise(r=>{listener.close(r);listener.closeAllConnections()}));const url='http://127.0.0.1:'+listener.address().port+PATH;
 const post=(body,headers={},path='')=>fetch(url+path,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'text/plain;charset=UTF-8',...headers},body});
 const yes=await post('ru');assert.equal(yes.status,204);assert.equal(yes.headers.get('access-control-allow-origin'),ORIGIN);
 for(const hdr of [{Origin:'https://elsewhere.invalid'},{Origin:'null'},{Cookie:'synthetic-fixture'},{Referer:ORIGIN+'/private/path'},{Authorization:'fixture'}]){
   assert.equal((await post('en',hdr)).status,403);
 }
 assert.equal((await post('ru',{DNT:'1'})).status,204);assert.equal((await post('ru',{'Sec-GPC':'1'})).status,204);
 assert.equal((await post('EN')).status,400);assert.equal((await post('xxxxx')).status,400);assert.equal((await post('ru',{'Content-Type':'application/json'})).status,415);
 assert.equal((await post('ru',{},'?q=x')).status,404);assert.equal((await fetch(url)).status,405);assert.equal(s.commands.length,1);
});
test('new analytics selector is signed read-only; does not touch any social/pack data; extra fields refused',async()=>{
 const a=createAdminHandlers({websiteSummary:async()=>({kind:'website-pageviews-v1',status:'available'}),getDb:()=>{throw Error('unexpected social read')},getPackIndex:()=>{throw Error('unexpected pack read')}});
 assert.deepEqual(await a.handlers.analytics({source:'website'}),{kind:'website-pageviews-v1',status:'available'});
 await assert.rejects(a.handlers.analytics({source:'website',id:'other'}));await assert.rejects(a.handlers.analytics({source:'other'}));
});

function eventStore(){
 const values=new Map(),commands=[];
 const mod=require('./website-views');
 const redis=async c=>{
   commands.push(c);
   if(c[0]==='MGET')return c.slice(1).map(k=>values.get(k)??null);
   if(c[3].startsWith(mod.KEY)){
     let [r,e]=(values.get(c[3])||'0:0').split(':').map(Number);c[4]==='ru'?r++:e++;values.set(c[3],r+':'+e);return 1;
   }
   assert.equal(c[0],'EVAL');assert.equal(c[2],'1');const [key,x,cap,a,loc,tag,why,first,limit]=c.slice(3);
   assert.match(key,/^pc:website:events:v2:\d{4}-\d{2}-\d{2}$/);
   assert.equal(Number(x),Date.parse(key.slice(-10))/1000+86400*DAYS);assert.equal(Number(cap),DAILY_STORAGE_CAP);
   assert.ok(c[1].includes("'EXAT'"));assert.equal(Number(limit),mod.MAX_VERSIONS);
   const v=JSON.parse(values.get(key)||'{"v":2,"total":0}'),inc=k=>{v[k]=(v[k]||0)+1;};
   if(v.total>=Number(cap))return 0;inc('total');inc(a);
   if(a==='download_error')inc('why|'+why);
   if(a==='download_click'){
     const saved=new Set(Object.keys(v).filter(k=>k.startsWith('asset|')).map(k=>k.split('|')[1]).filter(x=>!['unknown','other'].includes(x)));
     const version=tag!=='unknown'&&!saved.has(tag)&&saved.size>=Number(limit)?'other':tag;
     inc('asset|'+version+'|'+loc);
     if(first==='1'&&(v.download_sessions||0)<(v.session_start||0))inc('download_sessions');
   }
   values.set(key,JSON.stringify(v));return 1;
 };
 return {values,commands,redis};
}
test('legacy history + opt-in summary: explicit start, joined CTA/asset, first click, errors and exact denominator',async()=>{
 const s=eventStore(),v=createWebsiteViews({redis:s.redis,clock:()=>NOW,tick:()=>1});
 s.values.set(KEY+'2026-12-24','1:1');
 for(const e of ['ru','v2|ru|session_start','v2|ru|download_click|hero|v0.6.4|1','v2|ru|download_click|final|unknown|0','v2|ru|features_click','v2|ru|faq_open','v2|ru|language_change','v2|en|download_error|metadata_unavailable','v2|en|download_error|installer_missing'])assert.equal(await v.record(e),204,e);
 const d=await v.summary();assert.deepEqual([d.total,d.ru,d.en],[3,2,1]);
 assert.equal(d.interactions.kind,'website-interactions-v2');assert.equal(d.interactions.status,'available');
 assert.equal(d.interactions.firstRecorded,'2026-12-25');assert.equal(d.interactions.sessionConversion,1);
 assert.deepEqual(d.interactions.counts,{session_start:1,features_click:1,faq_open:1,language_change:1,download_click:2,download_sessions:1,download_error:2});
 assert.deepEqual(d.interactions.byPlacement,{hero:1,header:0,release:0,footer:0,final:1,other:0});
 assert.deepEqual(d.interactions.byAsset,[{version:'unknown',location:'final',count:1},{version:'v0.6.4',location:'hero',count:1}]);
 assert.deepEqual(d.interactions.errorReasons,{metadata_unavailable:1,installer_missing:1});
 assert.equal(s.commands.filter(c=>c[0]==='MGET').length,1);
});
test('empty interaction store is no denominator, stale/corrupt does not erase historical view totals',async()=>{
 const s=eventStore(),mk=()=>createWebsiteViews({redis:s.redis,clock:()=>NOW,tick:()=>1});
 s.values.set(KEY+'2026-12-25','1:1');const b=await mk().summary();
 assert.equal(b.interactions.firstRecorded,null);assert.equal(b.interactions.sessionConversion,null);
 const ek=require('./website-views').EVENT_KEY+'2026-12-25';
 for(const bad of ['[]','0','{bad',JSON.stringify({v:2,total:1,download_sessions:1,download_click:1,'asset|unknown|hero':1}),JSON.stringify({v:2,total:1,'asset|v0.6.4|hero':1}),JSON.stringify({v:2,total:1,session_start:1,arbitrary:2})]){
   s.values.set(ek,bad);const r=await mk().summary();assert.equal(r.total,2);assert.equal(r.interactions.status,'unavailable');
 }
});
test('reject unbounded event/cardinality/free text/non-canonical version; enforce budgets separate from legacy',async()=>{
 const s=eventStore(),v=createWebsiteViews({redis:s.redis,clock:()=>NOW,tick:()=>1});
 for(const e of ['v2|RU|faq_open','v2|ru|faq_open|arbitrary','v2|ru|download_error|https://example.test/','v2|ru|download_click|hero|v00.6.4|1','v2|ru|download_click|profile|v1.1.1|1','v2|ru|download_click|hero|v1234.1.1|1','v2|ru|download_click|hero|v1.2.3beta|1','v2|ru|download_click|hero|v1.2.3|true','v2|ru|faq_open\n','v2|ru|download_error|metadata_unavailable|','v2|ru|session_end','я'.repeat(60)])assert.equal(await v.record(e),400,e);
 assert.equal(s.commands.length,0);
 const mod=require('./website-views');
 for(let i=0;i<mod.EVENT_MINUTE;i++)assert.equal(await v.record('v2|en|faq_open'),204);
 assert.equal(await v.record('v2|en|session_start'),429);
 for(let i=0;i<mod.MAX_CALLS_PER_MINUTE;i++)assert.equal(await v.record('en'),204);
 assert.equal(await v.record('en'),429);
});
test('daily bounded versions, other bucket preserves totals; aggregate-only fallbacks never over-claim sessions',async()=>{
 const s=eventStore();let time=0;const mod=require('./website-views'),v=createWebsiteViews({redis:s.redis,clock:()=>NOW+time,tick:()=>time});
 assert.equal(await v.record('v2|ru|download_click|header|unknown|1'),204);
 for(let i=0;i<mod.MAX_VERSIONS+4;i++){time+=61001;assert.equal(await v.record('v2|en|download_click|hero|v0.0.'+i+'|1'),204);}
 const i=(await v.summary()).interactions;
 assert.equal(i.counts.download_sessions,0);assert.equal(i.counts.session_start,0);assert.equal(i.sessionConversion,null);
 assert.equal(i.byAsset.length,mod.MAX_VERSIONS+2);assert.equal(i.byAsset.find(x=>x.version==='other').count,4);
 assert.equal(i.byAsset.reduce((s,x)=>s+x.count,0),i.counts.download_click);
});
test('extended HTTP same strict anonymous endpoint, no query/headers; DNT/GPC do zero writes',async t=>{
 const s=eventStore(),v=createWebsiteViews({redis:s.redis,clock:()=>NOW,tick:()=>1});
 const listener=http.createServer((req,res)=>{void v.http(req,res)});listener.listen(0,'127.0.0.1');await once(listener,'listening');
 t.after(()=>new Promise(r=>{listener.close(r);listener.closeAllConnections();}));
 const url='http://127.0.0.1:'+listener.address().port+PATH,body='v2|ru|session_start';
 const post=(body,h={})=>fetch(url,{method:'POST',headers:{Origin:ORIGIN,'Content-Type':'text/plain;charset=UTF-8',...h},body});
 assert.equal((await post(body,{DNT:'1'})).status,204);assert.equal((await post(body,{'Sec-GPC':'1'})).status,204);
 assert.equal((await post(body,{Referer:'https://example.test/'})).status,403);assert.equal((await post('v2|ru|faq_open?secret')).status,400);
 assert.equal((await post('0'.repeat(80))).status,400);assert.equal(s.commands.length,0);
 assert.equal((await post(body)).status,204);assert.equal((await post('v2|ru|download_click|hero|v0.6.4|1')).status,204);
 assert.equal((await v.summary()).interactions.sessionConversion,1);
});

test('slow optional writes reserve at least two of four in-flight slots for legacy views',async()=>{
 const resolve=[],v=createWebsiteViews({redis:()=>new Promise(r=>resolve.push(r)),clock:()=>NOW,tick:()=>1});
 const a=v.record('v2|ru|faq_open'),b=v.record('v2|ru|features_click');
 assert.equal(await v.record('v2|ru|session_start'),429);
 const c=v.record('ru'),d=v.record('en');assert.equal(resolve.length,4);
 assert.equal(await v.record('en'),429);resolve.forEach(r=>r(1));
 assert.deepEqual(await Promise.all([a,b,c,d]),[204,204,204,204]);
});
