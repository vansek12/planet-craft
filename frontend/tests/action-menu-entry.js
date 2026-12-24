// Live Vue/Chromium fixture. Only the real Actions popup + local stock icons.
import { createApp, h, nextTick, ref, Teleport } from 'vue'
import { Library } from 'lucide-vue-next'
import Popup from '../src/ControlPopupTransition.vue'
import Actions from '../src/CommandActions.vue'
import '../src/designTokens.css'
import '../src/desktopMaterial.css'

const log = document.querySelector('#result')
const ok = (v, msg) => { if (!v) throw Error(msg) }
const flush = async () => { for(let i=0;i<5;i++) await nextTick() }
const options = ['One','Two','Three','Four'].map((label,i)=>({key:String(i),label,icon:Library}))
const open=ref(false), anchor=ref(null), chosen=[]
const app=createApp({setup(){
 function close(){open.value=false;nextTick(()=>anchor.value?.focus())}
 return ()=>h('section',{class:'pc-shell shell'},[
   h('button',{ref:anchor,style:'position:absolute;right:5px;bottom:2px',onClick:()=>open.value=!open.value},'Actions'),
   h(Teleport,{to:'#portal'},[h(Popup,{stagger:true,anchor:anchor.value},{default:()=>open.value?h(Actions,{options,title:'Context',onDismiss:close,onRun:v=>{chosen.push(v.key);close()}}):null})])
 ])
}})
const root=document.documentElement, panel=()=>document.querySelector('.cmd-action-panel')
const ownerAnim=el=>el.getAnimations().find(a=>a.effect.getKeyframes().some(k=>k.clipPath))
const dx=node=>new DOMMatrixReadOnly(getComputedStyle(node).transform).m41
const pose=(el,t)=>{for(const a of el.getAnimations({subtree:true})){a.pause();a.currentTime=t}}
const key=(el,value)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:value,bubbles:true,cancelable:true}))
const finish=async(el)=>{for(const a of el.getAnimations({subtree:true})) {if(Number.isFinite(a.effect.getTiming().iterations))a.finish()}await flush()}
try {
 root.dataset.motion='full';app.mount('#app');await flush();await document.fonts.ready
 anchor.value.click();await flush()
 let el=panel(), field=el.querySelector('input'), a=ownerAnim(el)
 ok(a && el.dataset.actionStagger==='right','anchored paint reveal: '+JSON.stringify({side:el.dataset.actionStagger, rect:el.getBoundingClientRect().toJSON(), modes:root.dataset,hidden:document.hidden,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,forced:matchMedia('(forced-colors: active)').matches,fonts:document.fonts.status,frames:el.getAnimations().map(v=>v.effect.getKeyframes()[0])}))
 ok(document.activeElement===field && !el.inert,'live search focused on entry')
 const all=el.getAnimations({subtree:true})
 ok(all.filter(v=>v.effect.target?.matches('.pc-action-sheets > i')).length===2,'two material fronts')
 ok(all.filter(v=>v.effect.target?.matches('.pc-action-label')).length===4,'staggered labels')
 ok(el.querySelectorAll('svg').length>=4 && [...el.querySelectorAll('svg')].every(n=>!n.getAnimations().length),'stationary icons')
 const face=el.querySelector('.pc-action-face'),sheets=el.querySelectorAll('.pc-action-sheets > i')
 pose(el,34)
 ok(dx(sheets[0])<dx(sheets[1])&&dx(sheets[1])<dx(face)&&dx(face)>el.offsetWidth*.5,'two distinct travelling prelayers precede the live face')
 ok(getComputedStyle(el).maskImage==='none'&&getComputedStyle(el).clipPath.includes('inset'),'real geometric clip with no stock mask')
 const labels=[...el.querySelectorAll('.pc-action-label')]
 pose(el,69)
 ok(labels[0].getBoundingClientRect().top<labels[0].parentNode.getBoundingClientRect().bottom+4 && getComputedStyle(labels[0]).transform!==getComputedStyle(labels[2]).transform,'staggered labels rise through their line clips')
 const xBefore=dx(face)
 // Reverse at an early frame where discontinuity would be visible.
 const timeBefore=69
 key(field,'Escape');await flush()
 a=ownerAnim(el);ok(el.inert&&a?.playbackRate<0&&Math.abs(Number(a.currentTime)-timeBefore)<15,'reverse at current position')
 ok(Math.abs(dx(face)-xBefore)<3,'interrupted real face does not jump on Escape')
 open.value=true;await flush()
 el=panel();field=el.querySelector('input');a=ownerAnim(el)
 ok(a?.playbackRate>0&&Number(a.currentTime)>40,'reattach preserves interrupted sweep')
 key(field,'ArrowDown');await flush()
 ok(!el.hasAttribute('data-action-stagger')&&el.querySelector('[aria-selected=true]')?.textContent.includes('Two'),'nav settles without swallowing arrow')
 field.value='Three';field.dispatchEvent(new Event('input',{bubbles:true}));await flush()
 key(field,'Enter');await flush()
 ok(chosen.join()==='2','filtered Enter executes original action once')
 if(el.isConnected)await finish(el)
 ok(!panel()&&document.activeElement===anchor.value,'removal + focus restoration')
 // Fully open -> reference close moves the complete panel together, with
 // no replay of the item roll. Reopening on the way out retains this pose.
 open.value=true;await flush();el=panel();await finish(el)
 ok(!el.dataset.actionStagger && getComputedStyle(el.querySelector('.pc-action-face')).transform==='none','resting menu releases compositor layers')
 key(el.querySelector('input'),'Escape');await flush();a=ownerAnim(el)
 ok(el.dataset.actionSequence==='exit'&&a.playbackRate===-1,'settled close uses compact whole-panel gathering pass')
 pose(el,55);const closingX=dx(el.querySelector('.pc-action-face'))
 ok(closingX>1 && el.querySelectorAll('.pc-action-label').length===4&&el.querySelectorAll('.pc-action-label')[0].getAnimations().length===0,'close carries actual labels in one geometry')
 open.value=true;await flush();el=panel();a=ownerAnim(el)
 ok(a.playbackRate>0 && Math.abs(closingX-dx(el.querySelector('.pc-action-face')))<4,'reopen a settled-close track without restarting from edge')
 const option=el.querySelectorAll('[role=option]')[1]
 option.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));option.click();await flush()
 ok(chosen.join()==='2,1','mid-transition click runs exactly once')
 if(el.isConnected)await finish(el)
 for(const [name,value] of [['paused','true'],['motion','reduced'],['effectsPaused','true'],['pcStaggeredMenuEnabled','false']]){
   root.dataset[name]=value;open.value=true;await flush();el=panel()
   ok(!ownerAnim(el)&&!el.inert,'static accessible fallback: '+name)
   open.value=false;await flush();ok(!panel(),'instant removal: '+name)
   if(name==='motion')root.dataset.motion='full';else delete root.dataset[name]
 }
 open.value=true;await flush();el=panel()
 root.dataset.paused='true';await flush()
 ok(!el.dataset.actionStagger&&!ownerAnim(el),'midflight cancellation on game pause')
 delete root.dataset.paused;open.value=false;await flush()
 if(el.isConnected)await finish(el)
 open.value=true;await flush();el=panel()
 ok(!!ownerAnim(el),'re-enabled StaggeredMenu runs')
 pose(el,75);root.dataset.pcStaggeredMenuEnabled='false';await flush()
 ok(!ownerAnim(el)&&!el.inert&&document.activeElement===el.querySelector('input'),'live disabling settles the opening without losing focus')
 root.dataset.pcStaggeredMenuEnabled='true';open.value=false;await flush()
 ok(panel()?.inert,'closing menu grants no input during paint')
 root.dataset.pcStaggeredMenuEnabled='false';await flush()
 ok(!panel(),'live disabling completes Vue leave immediately')
 delete root.dataset.pcStaggeredMenuEnabled
 app.unmount();await flush()
 ok(!panel()&&!document.querySelector('[data-action-stagger]'),'no remnant on Teleport owner unmount')
 log.textContent='PASS: three real travelling planes, anchored geometry, clipped label stagger, fixed glyphs, entry/exit interruption and continuity, search, keyboard, pointer dispatch, focus, static policies, pause and Teleport teardown.'
} catch(e){log.textContent='FAIL: '+(e.stack||e)}
