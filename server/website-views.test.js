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
 const read=await v.summary();assert.equal(read.total,0);assert.equal(read.firstRecorded,null);assert.equal(read.byDay.length,0);assert.equal(s.commands[0].length,31);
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
