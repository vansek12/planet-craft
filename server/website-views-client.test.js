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
