import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc'
import {ref,nextTick} from 'vue'
import {createControlHost} from './controlTransport.js'
import {createControlModel,createSettingsCloseGuard} from './controlClientModel.js'
import {pickControlSettings,validPatch,searchSettings} from './controlSchema.js'

test('settings projection is category-scoped; account credentials are neither projected nor writable',()=>{
 const s={theme:'dark',uiScale:100,lang:'ru',username:'test',pcToken:'private',friendsToken:'private',elyby:{accessToken:'private'},defaultEnvVars:'private',customBg:'wallpaper'}
 const a=pickControlSettings(s,'appearance'),j=pickControlSettings(s,'java')
 assert.equal(a.customBg,'');assert.equal(s.customBg,'wallpaper');assert.equal(validPatch('customBg',''),true);assert.equal(validPatch('customBg','file:///private.jpg'),false);assert.equal(validPatch('compactMode',true),false);assert.ok(!Object.hasOwn(a,'defaultEnvVars'));assert.equal(j.defaultEnvVars,'private')
 for(const k of ['pcToken','friendsToken','elyby','__proto__','constructor']){assert.ok(!Object.hasOwn(a,k));assert.equal(validPatch(k,'private'),false)}
 assert.equal(validPatch('launchOnBoot',true),false);assert.equal(validPatch('memoryMb',65537),false);assert.equal(validPatch('memoryMb',4096),true)
 assert.deepEqual(searchSettings('озу'),[{key:'allocatedMemoryTitle',tab:'java'}])
})
test('real model sends partial changes, keeps last typing, and does not echo fresh host updates',async()=>{
 const bus=new Map(),api={event:{async listen(k,fn,{target}){const id=target.label+k;bus.set(id,fn);return ()=>bus.delete(id)},async emitTo(target,k,payload){const fn=bus.get(target.label+k);if(fn)queueMicrotask(()=>fn({payload}))}}}
 const settings={lang:'ru',theme:'dark',motion:'system',uiScale:100},log=[],errors=[]
 const host=createControlHost(api,{snapshot:()=>({ready:true,category:'appearance',settings:{...settings}}),patch(k,v){log.push(k);settings[k]=v},action(){}})
 const child=createControlModel(api,ref('appearance'),e=>errors.push(e),ref(100),()=>{})
 try{await host.start();await child.start();child.ctx.settings.uiScale=115;child.ctx.settings.uiScale=130;await child.settle();assert.equal(settings.uiScale,130);assert.deepEqual(log,['uiScale'])
 settings.theme='light';await host.publish();await nextTick();assert.equal(child.ctx.settings.theme,'light');assert.deepEqual(log,['uiScale']);assert.deepEqual(errors,[])}finally{child.dispose();host.dispose()}
})
test('both roots and the entire shared form compile; standalone cannot import the main launcher',()=>{
 for(const name of ['App','ControlFields','ControlCenter','ControlWindow']){
  const filename=name+'.vue',src=readFileSync(new URL(filename,import.meta.url),'utf8'),{descriptor,errors}=parse(src,{filename})
  assert.deepEqual(errors,[]);const s=compileScript(descriptor,{id:name})
  const c=compileTemplate({source:descriptor.template.content,id:name,filename,compilerOptions:{bindingMetadata:s.bindings}})
  assert.deepEqual(c.errors,[])
  if(name==='ControlWindow')assert.doesNotMatch(src,/import.*App\.vue|persistToDisk|hydrateFromDisk|update_discord_presence|localStorage\.setItem/)
 }
})

test('system close drains the last settings edit, never silently closes on a rejected write, and detaches before native close',async()=>{
 const bus=new Map(),api={event:{async listen(k,fn,{target}){bus.set(target.label+k,fn);return ()=>bus.delete(target.label+k)},async emitTo(target,k,payload){const fn=bus.get(target.label+k);if(fn)queueMicrotask(()=>fn({payload}))}}};
 const settings={lang:'en',theme:'dark',uiScale:100}; let entered,release,listener,closed=0,prevented=0,failed=true,confirms=0;
 const enteredGate=new Promise(r=>entered=r),delay=new Promise(r=>release=r);
 const host=createControlHost(api,{snapshot:()=>({ready:true,category:'appearance',settings:{...settings}}),
  async patch(k,v){if(k==='theme'){entered();await delay}if(k==='uiScale'&&failed)throw Error('rejected');settings[k]=v},action(){}});
 const child=createControlModel(api,ref('appearance'),()=>{},ref(100),()=>{});
 const win={async onCloseRequested(cb){listener=cb;return async()=>{listener=null}},async close(){assert.equal(listener,null);closed++}};
 const guard=createSettingsCloseGuard(win,child.settleForClose,()=>{confirms++;return false},e=>{throw e});
 try{
  await host.start();await child.start();await guard.start();
  child.ctx.settings.theme='light';await enteredGate;child.ctx.settings.uiScale=115;
  listener({preventDefault(){prevented++}});const closing=guard.close();assert.equal(prevented,1);assert.equal(closed,0);
  release();await closing;assert.equal(settings.theme,'light');assert.equal(settings.uiScale,100);assert.equal(confirms,1);assert.equal(closed,0);
  assert.equal(child.ctx.settings.uiScale,115);assert.equal(typeof listener,'function');
  failed=false;child.ctx.settings.uiScale=130;await guard.close();
  assert.equal(settings.uiScale,130);assert.equal(closed,1);assert.equal(confirms,1);
 }finally{guard.dispose();child.dispose();host.dispose()}
});
