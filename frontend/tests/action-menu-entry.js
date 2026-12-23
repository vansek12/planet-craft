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
const ownerAnim=el=>el.getAnimations().find(a=>a.effect.getKeyframes().some(k=>k.maskSize))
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
 for(const v of all){v.pause();v.currentTime=112}
 ok(parseFloat(getComputedStyle(el).maskSize)>0 && parseFloat(getComputedStyle(el).maskSize)<100,'real intermediate reveal')
 key(field,'Escape');await flush()
 a=ownerAnim(el);ok(el.inert&&a?.playbackRate<0&&Math.abs(Number(a.currentTime)-112)<15,'reverse at current position')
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
 for(const [name,value] of [['paused','true'],['motion','reduced'],['effectsPaused','true']]){
   root.dataset[name]=value;open.value=true;await flush();el=panel()
   ok(!ownerAnim(el)&&!el.inert,'static accessible fallback: '+name)
   open.value=false;await flush();ok(!panel(),'instant removal: '+name)
   if(name==='motion')root.dataset.motion='full';else delete root.dataset[name]
 }
 open.value=true;await flush();el=panel()
 root.dataset.paused='true';await flush()
 ok(!el.dataset.actionStagger&&!ownerAnim(el),'midflight cancellation on game pause')
 delete root.dataset.paused;open.value=false;await flush()
 app.unmount();await flush()
 ok(!panel()&&!document.querySelector('[data-action-stagger]'),'no remnant on Teleport owner unmount')
 log.textContent='PASS: anchor, real mask, layered stagger, fixed icons, mid-flight reversal/reopen, live search/keyboard/dispatch/focus, three static policies, runtime pause, Teleport teardown.'
} catch(e){log.textContent='FAIL: '+(e.stack||e)}
