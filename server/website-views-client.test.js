'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','docs','website-views.js'),'utf8');
function page(options={}){
 const events=new Map(),calls=[];
 const w={};w.self=w;w.top=options.embed?{}:w;w.addEventListener=(name,fn)=>events.set(name,fn);
 const doc={readyState:options.state??'complete',visibilityState:options.visibility??'visible',prerendering:options.prerender??false,
   addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name)};
 const loc={origin:options.origin??'https://vansek12.github.io',pathname:options.path??'/planet-craft/'};
 Object.defineProperty(loc,'search',{get:()=>{throw Error('must not read or transmit raw query')}});
 const ctx={window:w,document:doc,navigator:options.nav??{},location:loc,fetch:(url,opts)=>{
  calls.push({url,opts});
  return options.fail?Promise.reject(Error('offline')):Promise.resolve({});
 }};
 vm.runInNewContext(source,ctx);return {events,calls,doc};
}
test('real canonical public pages send one anonymous load, fixed path and locale only, never blocks page',async()=>{
 for(const [path,l] of [['/planet-craft/','ru'],['/planet-craft/en/','en'],['/planet-craft/index.html','ru'],['/planet-craft/en/index.html','en']]){
  const p=page({path,fail:true});assert.equal(p.calls.length,1);const c=p.calls[0];
  assert.equal(c.url,'https://planet-craft.onrender.com/api/website/pageview');
  assert.deepEqual(JSON.parse(JSON.stringify(c.opts)),{method:'POST',mode:'cors',body:l,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',keepalive:true});
  p.events.get('visibilitychange')?.();assert.equal(p.calls.length,1);
 }
 await Promise.resolve();
});
test('no tracking on replicas, APANEL preview, other project pages, opt-outs, prerender or hidden documents',()=>{
 for(const opt of [{embed:true},{origin:'http://localhost:5173'},{origin:'https://tauri.localhost'},{path:'/different/'},{path:'/planet-craft/docs/secrets'},{nav:{doNotTrack:'1'}},{nav:{doNotTrack:'yes'}},{nav:{msDoNotTrack:'1'}},{nav:{globalPrivacyControl:true}},{visibility:'hidden'},{prerender:true}]){
  assert.equal(page(opt).calls.length,0);
 }
 const p=page({state:'loading',visibility:'hidden'});assert.equal(p.calls.length,0);p.events.get('load')();assert.equal(p.calls.length,0);p.doc.visibilityState='visible';p.events.get('visibilitychange')();assert.equal(p.calls.length,1);
});

function interactive(options={}){
 const es=()=>{const events=new Map();return {
   addEventListener:(k,fn)=>{if(!events.has(k))events.set(k,new Set);events.get(k).add(fn);},
   removeEventListener:(k,fn)=>events.get(k)?.delete(fn),
   fire:(k,p={})=>{for(const fn of [...(events.get(k)||[])])fn({isTrusted:true,button:0,type:k,...p});}
 }};
 const map=options.storage??new Map(),calls=[],queue=[];
 const mem={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const wrap={hidden:true},hint={hidden:true};
 const box={...es(),checked:false,disabled:false,closest:()=>wrap};
 const win={...es(),sessionStorage:mem};win.self=win;win.top=win;
 const doc={...es(),readyState:'complete',visibilityState:'visible',prerendering:false,querySelector:()=>box,querySelectorAll:()=>[hint]};
 const nav=options.nav??{},l=options.lang??'ru';
 const release={dataset:{download:'exe',ctaLocation:'hero'},href:'https://github.com/vansek12/planet-craft/releases/download/v1.2.3/example-x64.exe',matches:q=>q==='a[data-download]',closest:q=>q==='a,summary'?release:null};
 const ctx={window:win,document:doc,navigator:nav,location:{origin:'https://vansek12.github.io',pathname:'/planet-craft/'+(l==='en'?'en/':'')},Symbol,URL,Date,setTimeout,fetch:(url,opts)=>{
  calls.push(opts.body);assert.equal(url,'https://planet-craft.onrender.com/api/website/pageview');
  if(opts.body.endsWith('|session_start')&&options.hold)return new Promise(r=>queue.push(status=>r({status})));
  return Promise.resolve({status:options.startFails&&opts.body.endsWith('|session_start')?429:204});
 }};
 vm.runInNewContext(source,ctx);if(options.duplicate)vm.runInNewContext(source,ctx);
 const yes=()=>{box.checked=true;box.fire('change');},no=()=>{box.checked=false;box.fire('change');};
 const click=()=>doc.fire('click',{target:release});
 return {calls,win,doc,box,hint,wrap,map,queue,yes,no,click,release,nav};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('explicit tab-only consent, trusted actions, no URL or IDs; duplicate code and repeated clicks cannot double-count a conversion',async()=>{
 const p=interactive({duplicate:true});assert.deepEqual(p.calls,['ru']);assert.equal(p.map.size,0);assert.equal(p.wrap.hidden,false);
 p.click();assert.deepEqual(p.calls,['ru']);p.yes();await settle();p.click();p.click();
 p.doc.fire('click',{target:p.release,isTrusted:false});p.win.fire('planet:download-resolution-error',{detail:'installer_missing'});p.win.fire('planet:download-resolution-error',{detail:'installer_missing'});p.win.fire('planet:download-resolution-error',{detail:'not-an-allowed-reason'});
 assert.deepEqual(p.calls,['ru','v2|ru|session_start','v2|ru|download_click|hero|v1.2.3|1','v2|ru|download_click|hero|v1.2.3|0','v2|ru|download_error|installer_missing']);
 const en=interactive({storage:p.map,lang:'en'});assert.equal(en.box.checked,true);en.click();assert.deepEqual(en.calls,['en','v2|en|download_click|hero|v1.2.3|0']);
 en.no();assert.equal(p.map.size,0);en.click();assert.equal(en.calls.length,2);
});
test('enrollment acknowledgement governs first conversion, not the installer link; failed, leaving and revoked pending cases safe',async()=>{
 const slow=interactive({hold:true});slow.yes();slow.click();assert.equal(slow.calls.length,2);slow.queue.shift()(204);await settle();assert.equal(slow.calls[2],'v2|ru|download_click|hero|v1.2.3|1');
 const leave=interactive({hold:true});leave.yes();leave.click();leave.win.fire('pagehide');leave.queue.shift()(204);await settle();assert.deepEqual(leave.calls,['ru','v2|ru|session_start','v2|ru|download_click|hero|v1.2.3|0']);
 const fail=interactive({startFails:true});fail.yes();await settle();fail.click();assert.equal(fail.calls[2],'v2|ru|download_click|hero|v1.2.3|0');
 const cancel=interactive({hold:true});cancel.yes();cancel.click();cancel.no();cancel.queue.shift()(204);await settle();assert.deepEqual(cancel.calls,['ru','v2|ru|session_start']);
});
test('DNT and GPC supersede remembered consent; errors and disabled UI do not mutate local flags or send a request',()=>{
 for(const nav of [{doNotTrack:'1'},{globalPrivacyControl:true}]){
  const mem=new Map([['pc:site:stats:allow:v2','1']]),p=interactive({nav,storage:mem});
  p.yes();p.click();p.win.fire('planet:download-resolution-error',{detail:'metadata_unavailable'});
  assert.equal(p.hint.hidden,false);assert.equal(p.box.disabled,true);assert.equal(p.box.checked,false);assert.deepEqual(p.calls,[]);assert.equal(mem.size,1);
 }
});
