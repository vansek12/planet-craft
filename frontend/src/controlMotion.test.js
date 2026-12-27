import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileScript,compileTemplate,parse} from '@vue/compiler-sfc'
import {createRenderer,createSSRApp,defineComponent,h,nextTick,reactive,Teleport} from 'vue'
import {renderToString} from 'vue/server-renderer'

function compile(name){
 const filename=name+'.vue',src=readFileSync(new URL(filename,import.meta.url),'utf8')
 const {descriptor,errors}=parse(src,{filename});assert.deepEqual(errors,[])
 const s=compileScript(descriptor,{id:name})
 assert.deepEqual(compileTemplate({source:descriptor.template.content,filename,id:name,compilerOptions:{bindingMetadata:s.bindings}}).errors,[])
 return s
}
test('real compiled popup hooks preserve immediate accessibility and discard stale animation completions',async()=>{
 const log=[];let animates=true
 const pending=[]
 globalThis.__testControlPopupMotion={
  capture:anchor=>anchor&&{x:22,y:40,w:24,h:24},cancel:el=>log.push(['cancel',el]),
  morph(el,box,opts){log.push(['morph',el,opts]);if(!animates)return
   let finish,reject;const finished=new Promise((yes,no)=>{finish=yes;reject=no});pending.push({finish,reject});return {finished}}
 }
 const helper='data:text/javascript;base64,'+Buffer.from("const m=globalThis.__testControlPopupMotion;export const captureMotionBox=m.capture,cancelInteraction=m.cancel,morphInteraction=m.morph;").toString('base64')
 const source=compile('ControlPopupTransition').content.replace(/from (['"])(vue|\.\/(?:interactionMotion|actionMenuMotion)\.js)\1/g,(_,q,spec)=>'from '+JSON.stringify(spec==='./interactionMotion.js'?helper:import.meta.resolve(spec)))
 const {default:cmp}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
 let api,prepared=0
 const props=reactive({anchor:{},prepare:()=>prepared++})
 await renderToString(createSSRApp({setup(){api=cmp.setup(props,{emit(){},expose(){}});return ()=>h('div')}}))
 const el={inert:true,setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},contains(){return false}}
 let entered=0,left=0
 try{
  api.present(el);assert.equal(el.inert,false);assert.equal(el['aria-hidden'],undefined)
  await api.enter(el,()=>entered++);assert.equal(prepared,1);assert.equal(log.at(-1)[2].reverse,false)
  api.aborted();api.dismiss(el);assert.equal(el.inert,true);assert.equal(el['aria-hidden'],'true')
  api.leave(el,()=>left++);assert.equal(log.at(-1)[2].reverse,true)
  pending[0].reject(new Error('interrupted'));await nextTick();assert.equal(entered,0)
  api.aborted();api.present(el);await api.enter(el,()=>entered++)
  pending[1].finish();await nextTick();assert.equal(left,0)
  pending[2].finish();await nextTick();assert.equal(entered,1)
  animates=false;api.dismiss(el);api.leave(el,()=>left++);assert.equal(left,1)
 }finally{delete globalThis.__testControlPopupMotion}
})
test('all switch thumbs and popups compile without altering preference event handlers',()=>{
 for(const n of ['ControlCenter','ControlFields','ControlSwitchThumb','ControlSelect','ControlColorPicker'])compile(n)
 // The form is now split across real subpanels. Verify each reachable
 // switch in each panel rather than a count from the retired monolithic form.
 for(const name of ['ControlFields','ControlAppearanceAdvanced','ControlEffects','ControlHome','ControlHomeArc','ControlPerformance','ControlWorkspace']){
  const src=readFileSync(new URL(name+'.vue',import.meta.url),'utf8')
  const switches=src.match(/<button\b[^>]*role="switch"[^>]*>[\s\S]*?<\/button>/g)||[]
  assert.ok(switches.length>0,name)
  for(const tag of switches)assert.ok(tag.includes('<ControlSwitchThumb :active="')&&tag.includes(':aria-checked=')&&tag.includes('@click'),name)
 }
})

test('actual Vue Teleport removes an already-leaving popup when its Settings owner unmounts',async()=>{
 const log=[],animations=[]
 globalThis.__testControlPopupUnmount={
  capture:()=>({x:20,y:30,w:80,h:20}),cancel:el=>log.push(['cancel',el]),
  morph(el,box,opts){let finish;const finished=new Promise(resolve=>{finish=resolve});animations.push({el,opts,finish});return {finished}}
 }
 const helper='data:text/javascript;base64,'+Buffer.from("const m=globalThis.__testControlPopupUnmount;export const captureMotionBox=m.capture,cancelInteraction=m.cancel,morphInteraction=m.morph;").toString('base64')
 const name='ControlPopupTransition',filename=name+'.vue',raw=readFileSync(new URL(filename,import.meta.url),'utf8'),{descriptor}=parse(raw,{filename})
 const script=compile(name)
 const scriptCode=script.content.replace(/from (['"])(vue|\.\/(?:interactionMotion|actionMenuMotion)\.js)\1/g,(_,q,spec)=>'from '+JSON.stringify(spec==='./interactionMotion.js'?helper:import.meta.resolve(spec)))
 const {default:cmp}=await import('data:text/javascript;base64,'+Buffer.from(scriptCode).toString('base64'))
 const template=compileTemplate({source:descriptor.template.content,filename,id:name,compilerOptions:{bindingMetadata:script.bindings}})
 const renderCode=template.code.replace(/from (['"])vue\1/g,'from '+JSON.stringify(import.meta.resolve('vue')))
 cmp.render=(await import('data:text/javascript;base64,'+Buffer.from(renderCode).toString('base64'))).render
 const make=tag=>({tag,children:[],parent:null,inert:false,attributes:{},setAttribute(k,v){this.attributes[k]=v},removeAttribute(k){delete this.attributes[k]},contains(){return false}})
 const portal=make('portal'),mount=make('root')
 function remove(n){if(n.parent)n.parent.children=n.parent.children.filter(x=>x!==n);n.parent=null}
 const renderer=createRenderer({
  createElement:make,createText:()=>make('#text'),createComment:()=>make('#comment'),
  setText(){},setElementText(){},patchProp(n,k,_,v){n.attributes[k]=v},
  parentNode:n=>n?.parent||null,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]||null,
  querySelector:q=>q==='#portal'?portal:null,remove,
  insert(n,p,a=null){remove(n);const i=a?p.children.indexOf(a):-1;p.children.splice(i<0?p.children.length:i,0,n);n.parent=p}
 })
 const state=reactive({settings:true,open:true}),app=renderer.createApp(defineComponent({setup(){return ()=>h('main',null,[state.settings?h(Teleport,{to:'#portal'},[h(cmp,{anchor:{}},{default:()=>state.open?h('section',{id:'settings-popup'},'options'):null})]):h('div','Home')])}}))
 app.mount(mount)
 const node=()=>portal.children.find(n=>n.tag==='section')
 try{
  assert.ok(node(),'popup should be present before close')
  state.open=false;await nextTick()
  const leaving=node();assert.ok(leaving&&leaving.inert,'leave animation has not completed; node is inert')
  assert.equal(animations.length,1);assert.equal(animations[0].opts.reverse,true)
  state.settings=false;await nextTick()
  assert.equal(node(),undefined,'route unmount must synchronously complete the prior Teleport removal')
  animations[0].finish();await nextTick();assert.equal(node(),undefined,'stale completion cannot recreate/remove a new popup')
  // An animation which never resolves also receives a bounded removal callback.
  state.open=true;state.settings=true;await nextTick();assert.ok(node())
  state.open=false;await nextTick();assert.ok(node())
  await new Promise(resolve=>setTimeout(resolve,650));assert.equal(node(),undefined)
 }finally{app.unmount();delete globalThis.__testControlPopupUnmount}
})
