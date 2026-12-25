'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const t=require('./admin-telemetry');
const ms=d=>Date.parse(d+'T12:00:00Z');
test('empty coverage is unknown; aggregates store no event, identifier, or account',()=>{
 const s={users:{sentinel:{name:'not telemetry'}},schema:2};
 assert.deepEqual(t.telemetrySummary(s,ms('2026-12-25')),{launcherStarts:null,launcherVersions:null,launcherStartsByDay:null,coverage:{kind:'consented-received-launcher-starts',retentionDays:90,since:null,through:null}});
 assert.equal(t.recordTelemetry(s,{version:'0.6.4'},ms('2026-12-25')),true);
 assert.equal(t.recordTelemetry(s,{version:'0.6.4'},ms('2026-12-25')),true);
 assert.equal(t.recordTelemetry(s,{version:'0.6.5'},ms('2026-12-27')),true);
 assert.deepEqual(s.telemetry,{schema:1,since:'2026-12-25',days:{'2026-12-25':{'0.6.4':2},'2026-12-27':{'0.6.5':1}}});
 assert.deepEqual(s.users,{sentinel:{name:'not telemetry'}});
 const before=JSON.stringify(s);
 const result=t.telemetrySummary(s,ms('2026-12-27'));
 assert.equal(result.launcherStarts,3);
 assert.deepEqual(result.launcherVersions,[{version:'0.6.4',count:2},{version:'0.6.5',count:1}]);
 assert.deepEqual(result.launcherStartsByDay,[{day:'2026-12-25',count:2},{day:'2026-12-26',count:0},{day:'2026-12-27',count:1}]);
 assert.equal(JSON.stringify(s),before);
});
test('retention is 90 UTC days inclusive and old counters never become today',()=>{
 const s={};
 t.recordTelemetry(s,{version:'0.6.4'},ms('2026-01-01'));
 t.recordTelemetry(s,{version:'0.6.5'},ms('2026-03-31'));
 assert.equal(t.telemetrySummary(s,ms('2026-03-31')).launcherStarts,2);
 const expired=t.telemetrySummary(s,ms('2026-04-01'));
 assert.equal(expired.launcherStarts,1);
 assert.equal(expired.coverage.since,'2026-01-02');
 assert.equal(expired.launcherStartsByDay.length,90);
 t.recordTelemetry(s,{version:'0.6.6'},ms('2026-04-01'));
 assert.equal(Object.keys(s.telemetry.days).includes('2026-01-01'),false);
 assert.equal(t.telemetrySummary(s,ms('2026-08-01')).launcherStarts,0);
});
test('only version is accepted; malformed state/clock fail without mutation',()=>{
 const s={};
 for(const value of [null,[],{}, {version:'__proto__'}, {version:'0.6.4',ip:'x'}, {version:'0.6.4',id:'x'}, {version:'0.6.4',day:'2026-12-25'}, {version:'0.6.4',user:'x'}, {version:'http://bad'}, {version:'1.2.3\n'}, {version:'99999.0.0'}]){
  assert.throws(()=>t.recordTelemetry(s,value,ms('2026-12-25')),TypeError);
  assert.deepEqual(s,{});
 }
 const corrupt={telemetry:{schema:1,since:'2026-12-25',days:{'2026-12-25':{'0.6.4':-1}}}};
 const prior=JSON.stringify(corrupt);
 assert.throws(()=>t.recordTelemetry(corrupt,{version:'0.6.4'},ms('2026-12-25')),TypeError);
 assert.throws(()=>t.telemetrySummary(corrupt,ms('2026-12-25')),TypeError);
 assert.equal(JSON.stringify(corrupt),prior);
 t.recordTelemetry(s,{version:'0.6.4'},ms('2026-12-25'));
 const recorded=JSON.stringify(s);
 assert.throws(()=>t.recordTelemetry(s,{version:'0.6.4'},ms('2026-12-24')),TypeError);
 assert.equal(JSON.stringify(s),recorded);
});
test('daily total/version/global version quotas cap growth atomically',()=>{
 const day='2026-12-25',now=ms(day);
 let s={telemetry:{schema:1,since:day,days:{[day]:{'0.6.4':t.MAX_DAILY_STARTS}}}};
 let old=JSON.stringify(s);assert.equal(t.recordTelemetry(s,{version:'0.6.4'},now),false);assert.equal(JSON.stringify(s),old);
 const counts={};for(let i=0;i<t.MAX_DAILY_VERSIONS;i++)counts['0.1.'+i]=1;
 s={telemetry:{schema:1,since:day,days:{[day]:counts}}};old=JSON.stringify(s);
 assert.equal(t.recordTelemetry(s,{version:'0.2.0'},now),false);assert.equal(JSON.stringify(s),old);
 assert.equal(t.recordTelemetry(s,{version:'0.1.0'},now),true);
 const days={};let remaining=t.MAX_VERSIONS,ver=0;
 for(let d=20;remaining>0;d++){
  const bucket={};const limit=Math.min(remaining,t.MAX_DAILY_VERSIONS);
  for(let i=0;i<limit;i++)bucket['0.3.'+(ver++)]=1;
  days['2026-12-'+d]=bucket;remaining-=limit;
 }
 s={telemetry:{schema:1,since:'2026-12-20',days}};old=JSON.stringify(s);
 assert.equal(t.recordTelemetry(s,{version:'0.4.0'},now),false);assert.equal(JSON.stringify(s),old);
});
