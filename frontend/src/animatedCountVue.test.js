// Real compiled Vue component with a deterministic renderer/clock; no browser,
// network, app profile, or global frontend build required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc';
import {createRenderer,h,ref,nextTick,markRaw} from 'vue';

async function loadCount(){
  const url=new URL('./AnimatedCount.vue',import.meta.url);
  const {descriptor,errors}=parse(readFileSync(url,'utf8'),{filename:'AnimatedCount.vue'});
  assert.deepEqual(errors,[]);
  let {content}=compileScript(descriptor,{id:'count-fixture',inlineTemplate:true});
  const vue=import.meta.resolve('vue'), helper=new URL('./animatedCount.js',url).href;
  content=content.replace(/from\s+['"]vue['"]/g,'from '+JSON.stringify(vue))
    .replace(/from\s+['"]\.\/animatedCount\.js['"]/g,'from '+JSON.stringify(helper))
    .replace(/from\s+['"]\.\/countReels\.js['"]/g,'from '+JSON.stringify(new URL('./countReels.js',url).href));
  return (await import('data:text/javascript;base64,'+Buffer.from(content).toString('base64'))).default;
}
function fixture(){
  let now=0,id=0,frames=new Map(),intersect=null,mutate=null,watchers=0;
  const doc={hidden:false,documentElement:{dataset:{motion:'full',paused:'false',effectsPaused:'false'}},
    addEventListener(){watchers++},removeEventListener(){watchers--},
    defaultView:{
      performance:{now:()=>now},requestAnimationFrame(fn){frames.set(++id,fn);return id;},
      cancelAnimationFrame(key){frames.delete(key)},
      matchMedia(){return {matches:false,addEventListener(){watchers++},removeEventListener(){watchers--}}},
      MutationObserver:class {constructor(fn){mutate=fn}observe(){}disconnect(){mutate=null}},
      IntersectionObserver:class {constructor(fn){intersect=fn}observe(){}disconnect(){intersect=null}}
    }};
  const node=(tag,text='')=>markRaw({tag,text,children:[],attrs:{},parent:null,ownerDocument:doc,isConnected:true});
  const root=node('root');
  const renderer=createRenderer({
    createElement:tag=>node(tag),createText:s=>node('#text',s),createComment:s=>node('#comment',s),
    setText(n,s){n.text=s},setElementText(n,s){n.text=s;n.children=[]},
    parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,
    insert(n,parent,anchor=null){
      if(n.parent){const i=n.parent.children.indexOf(n);if(i>=0)n.parent.children.splice(i,1);}
      n.parent=parent;n.isConnected=true;
      const i=anchor?parent.children.indexOf(anchor):-1;
      if(i>=0)parent.children.splice(i,0,n);else parent.children.push(n);
    },
    remove(n){const p=n.parent;if(p){const i=p.children.indexOf(n);if(i>=0)p.children.splice(i,1);}
      n.parent=null;n.isConnected=false;},
    patchProp(n,key,_prev,value){if(value==null)delete n.attrs[key];else n.attrs[key]=value;}
  });
  const flush=async(ms)=>{now+=ms;const batch=[...frames];frames.clear();for(const [,f]of batch)f(now);await nextTick()};
  const text=n=>n.text+(n.children||[]).map(text).join('');
  const count=()=>root.children[0];
  const visible=()=>text(count().children.find(c=>c.attrs['aria-hidden']==='true'));
  const accessible=()=>text(count().children.find(c=>String(c.attrs.class).includes('pc-count-readable')));
  return {renderer,root,doc,flush,count,visible,accessible,show:()=>intersect?.([{target:count(),isIntersecting:true}]),
    hide:()=>intersect?.([{target:count(),isIntersecting:false}]),changeFlags:()=>mutate?.(),frames:()=>frames.size,watchers:()=>watchers};
}
test('real Vue progress animates only between confirmed values; exact accessibility text never lags',async()=>{
  const Count=await loadCount(),f=fixture(),value=ref(10),resetKey=ref('a'),disabled=ref(false);
  const app=f.renderer.createApp({setup(){return ()=>h(Count,{value:value.value,progress:true,suffix:'%',duration:160,resetKey:resetKey.value,disabled:disabled.value})}});
  app.mount(f.root);await nextTick();f.show();await nextTick();
  assert.equal(f.visible(),'10%');assert.equal(f.accessible(),'10%');
  value.value=80;await nextTick();
  assert.equal(f.accessible(),'80%');assert.equal(f.count().attrs['data-count-exact'],'80%');
  assert.equal(f.visible(),'10%');
  await f.flush(48);
  assert.ok(Number.parseInt(f.visible())>10&&Number.parseInt(f.visible())<80);
  value.value=5;await nextTick();assert.equal(f.visible(),'5%');assert.equal(f.accessible(),'5%');
  value.value=20;await nextTick();await f.flush(40);disabled.value=true;await nextTick();
  assert.equal(f.visible(),'20%');assert.equal(f.frames(),0);
  disabled.value=false;value.value=100;await nextTick();await f.flush(50);
  f.doc.documentElement.dataset.effectsPaused='true';f.changeFlags();await nextTick();
  assert.equal(f.visible(),'100%');assert.equal(f.accessible(),'100%');assert.equal(f.frames(),0);
  f.doc.documentElement.dataset.effectsPaused='false';value.value=30;resetKey.value='new';await nextTick();
  assert.equal(f.visible(),'30%');
  app.unmount();assert.equal(f.frames(),0);assert.equal(f.watchers(),0);
});
test('one-time real read-only reveal stays within value and never replays on remount',async()=>{
  const Count=await loadCount(),f=fixture();
  const mount=()=>f.renderer.createApp({setup(){return ()=>h(Count,{value:100,appear:true,onceKey:'stat:fixture',duration:240})}});
  let app=mount();app.mount(f.root);await nextTick();f.show();await nextTick();
  assert.equal(f.visible(),'0');assert.equal(f.accessible(),'100');
  await f.flush(120);assert.ok(Number(f.visible())>0&&Number(f.visible())<100);
  await f.flush(130);assert.equal(f.visible(),'100');
  app.unmount();app=mount();app.mount(f.root);await nextTick();f.show();await nextTick();
  assert.equal(f.visible(),'100');assert.equal(f.frames(),0);
  app.unmount();assert.equal(f.watchers(),0);
});
test('updated integration SFC scripts and templates compile without a global build',()=>{
  for(const name of ['AnimatedCount','ControlFields','TasksSurface','WorkspaceLibrary','WorkspaceCatalogResults']){
    const filename=name+'.vue';
    const {descriptor,errors}=parse(readFileSync(new URL('./'+filename,import.meta.url),'utf8'),{filename});
    assert.deepEqual(errors,[],filename);
    const script=compileScript(descriptor,{id:'qa-'+name});
    const result=compileTemplate({source:descriptor.template.content,filename,id:'qa-'+name,compilerOptions:{bindingMetadata:script.bindings}});
    assert.deepEqual(result.errors,[],filename);
  }
});
