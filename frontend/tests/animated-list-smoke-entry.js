// Actual launcher components, synthetic records only. Native browser
// IntersectionObserver decides which real rows enter the viewport.
import {createApp,h,nextTick,reactive} from 'vue'
import Library from '/src/WorkspaceLibrary.vue'
import Command from '/src/CommandSurface.vue'
import Catalog from '/src/WorkspaceCatalogResults.vue'
import Files from '/src/InstanceContentTable.vue'
import {warmMotionFonts} from '/src/interactionMotion.js'

const doc=document,host=doc.getElementById('test'),summary=doc.getElementById('summary')
host.style.cssText='width:960px;height:370px;position:relative'
doc.body.style.margin='0'
Object.assign(doc.documentElement.dataset,{motion:'full',motionLevel:'max',effectsPaused:'false',paused:'false'})
let app,checks=0,stage='startup'
const observed=[],base=Element.prototype.animate
Element.prototype.animate=function(frames,options){
 if(options?.id==='pc-row-visibility'||options?.id==='pc-row-move')observed.push({key:this.getAttribute('data-motion-key'),frames,id:options.id})
 return base.call(this,frames,options)
}
const expect=(v,m)=>{++checks;if(!v)throw Error(stage+': '+m)}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(fn,m){
 for(let i=0;i<120;i++){await nextTick();const v=fn();if(v)return v;await sleep(20)}
 throw Error(stage+': '+m+'; effects='+observed.map(x=>x.key).join(','))
}
const shared={lang:'en',t:s=>s,loaderName:s=>s,fmtRel:String,fmtPlaytime:String,colorFor:()=>'gray'}
const keys=()=>observed.filter(x=>x.id==='pc-row-visibility').map(x=>x.key)
function mount(Component,props,wrapper=null){
 app?.unmount();observed.length=0
 app=createApp({render:()=>wrapper?h(wrapper.tag,wrapper.props,[h(Component,props)]):h(Component,props)})
 app.mount(host)
}
async function scroll(el,end){el.scrollTop=end?el.scrollHeight-el.clientHeight:0;el.dispatchEvent(new Event('scroll'));await nextTick()}
const many=Array.from({length:42},(_,i)=>({id:'i'+i,name:'Fixture Build '+(41-i),loader:'fabric',version:'1.20.1',created:1,lastPlayed:1000-i,meta:'Fabric · 1.20.1'}))
try{
 await doc.fonts.ready;warmMotionFonts(doc);await Promise.resolve();warmMotionFonts(doc)
 stage='Library'
 let played='',managed=''
 const lib=reactive({...shared,defaults:{memoryMb:4096,javaPath:''},items:many,total:many.length,query:'',loader:'',running:()=>false,stopping:()=>false,phase:()=>'',onLaunch:i=>played=i.id,onOpen:i=>managed=i.id})
 mount(Library,lib)
 await wait(()=>keys().some(k=>k?.startsWith('i')),'visible first Library rows reveal')
 expect(!keys().includes('i41'),'offscreen Library row not animated')
 const master=host.querySelector('.lib-master')
 expect(master.scrollHeight>master.clientHeight,'actual Library scroll')
 await scroll(master,true);await wait(()=>keys().includes('i41'),'newly scrolled Library row revealed')
 const target=host.querySelector('[data-lib-row="i41"]');target.click();await nextTick()
 target.focus();target.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))
 expect(played==='i41','keyboard launch retains exact selected build')
 const n=keys().length;await scroll(master,false);await sleep(120)
 expect(keys().length===n,'returning already exposed stable rows not replayed')
 stage='Command search'
 const builds=many.map(i=>({...i,phase:'',running:false,disabled:false,color:'#458888',relative:'Never'}))
 const command={ru:false,overlay:true,fitReady:true,builds,commands:[],items:builds.map((b,index)=>({id:'i:'+b.id,kind:'instance',target:b.id,b,group:'Instances '+Math.floor(index/12),title:b.name,detail:b.meta,alias:'fabric'})),lookup:async()=>[],recent:[]}
 mount(Command,command)
 const input=host.querySelector('.cmd-head input');input.value='Fixture';input.dispatchEvent(new Event('input',{bubbles:true}))
 await wait(()=>host.querySelectorAll('.cmd-row').length===42,'actual command query')
 await wait(()=>keys().some(k=>k?.startsWith('i:')),'visible command search results revealed')
 const commandScroll=host.querySelector('.cmd-results')
 expect(commandScroll.scrollHeight>commandScroll.clientHeight,'command results really scroll')
 await scroll(commandScroll,true);await wait(()=>keys().includes('i:i41'),'new command result exposed')
 expect(input===doc.activeElement&&input.getAttribute('aria-activedescendant'),'search remains keyboard owner')
 stage='Catalog'
 const hits=many.map((i,n)=>({slug:'fixture'+n,title:'Catalog '+n,description:'Fixture',project_type:'mod',downloads:n,author:'Fixture'}))
 const config={hits,total:hits.length,type:'mod',lang:'en',target:{id:'instance',loader:'fabric',version:'1.20.1'},installing:[],installed:new Set(),canInstall:true,serverMeta:{},ui:{...shared,fmtCount:String,env:()=>'',tags:()=>[],tagLabel:s=>s,pct:()=>0},invoke:async()=>[{id:'v',version_number:'1.0',loaders:['fabric'],game_versions:['1.20.1']}]}
 mount(Catalog,config,{tag:'section',props:{class:'cat-surface',style:'display:flex;flex-direction:column;height:100%'}})
 await wait(()=>keys().some(k=>k?.startsWith('mod:')),'first actual catalog rows')
 const cat=host.querySelector('.ws-master')
 expect(cat.scrollHeight>cat.clientHeight,'catalog results really scroll')
 await scroll(cat,true);await wait(()=>keys().some(k=>k?.startsWith('mod:fixture')&&Number(k.slice(11))>=20),'catalog scroll reveals previously unseen result within bounded group')
 const catTarget=host.querySelector('[data-motion-key="mod:fixture41"] .ws-row-main');catTarget.click();await nextTick()
 expect(catTarget.getAttribute('aria-pressed')==='true','catalog selection stable')
 stage='Installed content'
 let removed=''
 const files={...shared,viewKey:'files:fixture-a:mods',items:many.map((_,n)=>({file_name:'fixture'+n+'.jar',enabled:true,size:n})),updates:[],incompatible:[],sizeLabel:String,slugFor:()=>'',titleForFile:f=>f,iconFor:()=>'',diffLabel:()=>'',pctFor:()=>0,updating:[],locked:false,onRemove:(f,owner)=>removed=f.file_name+':'+owner}
 mount(Files,files,{tag:'div',props:{class:'viewport',style:'height:300px;overflow:auto'}})
 const firstKey=JSON.stringify(['files:fixture-a:mods','fixture0.jar']),lastKey=JSON.stringify(['files:fixture-a:mods','fixture41.jar'])
 await wait(()=>keys().includes(firstKey),'installed file visible in ancestor viewport')
 expect(!keys().includes(lastKey),'unseen installed file not animated')
 const fileScroll=host.querySelector('.viewport')
 expect(fileScroll.scrollHeight>fileScroll.clientHeight,'installed list scrolls through outer viewport')
 const baseline=keys().length;doc.documentElement.dataset.motion='off';await scroll(fileScroll,true);await sleep(150)
 expect(keys().length===baseline,'motion off suppresses newly exposed installed rows')
 const last=[...host.querySelectorAll('tbody tr')].at(-1);last.querySelector('.ict-actions button[aria-label^="delete"]').click()
 expect(removed==='fixture41.jar:files:fixture-a:mods','actual file action carries original owner and name')
 expect(observed.every(x=>x.frames.every(f=>!('scale'in f)&&!('transform'in f)&&!('translate'in f))),'no text/icon transform in list effects')
 app.unmount();app=null
 doc.body.dataset.result='pass';summary.textContent=checks+' actual DOM assertions passed (native IntersectionObserver and shared paint-only row animations)'
}catch(e){doc.body.dataset.result='fail';summary.textContent=e.stack||e.message}
finally{app?.unmount();Element.prototype.animate=base}
