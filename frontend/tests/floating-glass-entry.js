// Actual Vue popup paths: the application/account menu and Control Center select
// Teleport. A local patterned backdrop makes subpixel optical differences
// measurable; no saved preference, native window or account is touched.
import {createApp,h,ref,nextTick} from 'vue'
import {Folder,Settings} from 'lucide-vue-next'
import GlassLens from '../src/GlassLens.vue'
import AppMenu from '../src/AppChromeMenu.vue'
import CommandActions from '../src/CommandActions.vue'
import ControlSelect from '../src/ControlSelect.vue'
import '../src/style.css'
import '../src/designTokens.css'
import '../src/shell.css'
import '../src/desktopMaterial.css'
import '../src/compactChrome.css'
const root=document.documentElement,d=root.dataset
Object.assign(d,{theme:'liquid-glass',material:'acrylic',glass:'full',transparency:'on',motion:'full',pcStaggeredMenuEnabled:'false'})
const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const selected=ref('a'),trigger=ref(null),open=ref(false),contextOpen=ref(false),contextTrigger=ref(null),calls=[]
function closeContext(){contextOpen.value=false;nextTick(()=>contextTrigger.value?.focus())}
const app=createApp({setup(){return()=>h('main',{class:'pc-shell shell in-stage',style:'position:fixed;inset:0'},[
 h('div',{'aria-hidden':'true',style:'position:absolute;inset:0;pointer-events:none;background:repeating-conic-gradient(#f9fffa 0 25%,#152326 0 50%) 0 0/36px 36px'}),
 h(GlassLens,{shared:true}),
 h('button',{id:'opener',ref:trigger,style:'position:absolute;left:40px;top:80px',onClick:()=>open.value=!open.value},'Account'),
 h(AppMenu,{open:open.value,id:'account-menu',label:'Account',anchor:trigger.value,items:[{key:'folder',label:'Folder',icon:Folder},{key:'settings',label:'Preferences',icon:Settings}],onRun:key=>{calls.push(key);open.value=false},onDismiss:restore=>{open.value=false;if(restore)nextTick(()=>trigger.value.focus())}}),
 h('button',{id:'context-opener',ref:contextTrigger,style:'position:absolute;right:24px;bottom:12px',onClick:()=>contextOpen.value=!contextOpen.value},'Library actions'),
 contextOpen.value?h(CommandActions,{options:[{key:'inspect',label:'Inspect build',icon:Folder},{key:'configure',label:'Configure',icon:Settings}],title:'Fabric 1.21.4',style:'right:24px;bottom:52px',onRun:item=>{calls.push(item.key);closeContext()},onDismiss:closeContext}):null,
 h('div',{style:'position:absolute;top:80px;left:345px'},[h(ControlSelect,{id:'popup-trigger',modelValue:selected.value,options:['Alpha','Bravo','Charlie','Delta',...Array.from({length:24},(_,i)=>'Option '+(i+5))].map((label,i)=>({label,value:i<4?'abcd'[i]:String(i)})),label:'Options','onUpdate:modelValue':v=>{selected.value=v}})])
])}})
app.mount('#app')
const q=s=>document.querySelector(s)
function alpha(value){const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3]/255}
const waitForLens=async s=>{for(let i=0;i<60;i++){const el=q(s+' .pc-wxperia-floating-seat');if(el?.dataset.pcFloatingReady==='true'&&getComputedStyle(el).display!=='none')return;for(const a of document.getAnimations())if(Number.isFinite(a.effect?.getTiming().iterations)&&a.playState!=='finished')try{a.finish()}catch{}await frame()}}
const press=(el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
window.popupProbe={
 async select(){const t=q('#popup-trigger');t.focus();t.click();await frame();await waitForLens('.cc-select-menu');return this.state('.cc-select-menu')},
 state(s){
  const el=q(s);if(!el)return null
  const c=getComputedStyle(el),b=el.getBoundingClientRect(),child=el.querySelector('[role=option],[role=menuitem]'),p=child.getBoundingClientRect(),warp=el.querySelector('.pc-wxperia-floating-warp'),plane=warp.parentElement,seat=plane.parentElement,cs=getComputedStyle(warp)
  return {style:cs.filter,blur:cs.backdropFilter,filter:getComputedStyle(child).filter,hostFilter:c.filter,hostBackdrop:c.backdropFilter,bg:c.backgroundColor,alpha:alpha(getComputedStyle(plane,'::after').backgroundColor),rim:c.borderTopColor,shadow:c.boxShadow,rect:[b.left,b.top,b.right,b.bottom].map(Math.round),hit:child.contains(document.elementFromPoint(p.x+p.width/2,p.y+p.height/2)),portal:el.parentNode===document.body,defs:document.querySelectorAll('svg.wxperia-glass-defs[data-pc-wxperia-ready=true] filter').length,visible:getComputedStyle(seat).display!=='none'}
 },
 async set(key,val){d[key]=val;await frame();return this.state('.cc-select-menu')},
 async noRim(s='.cc-select-menu'){const el=q(s+' .pc-wxperia-floating-warp');el.style.filter='none';await frame();return this.state(s)},
 async scroll(){
  const el=q('.cc-select-menu'),seat=el.querySelector('.pc-wxperia-floating-seat'),plane=seat.firstElementChild
  const before=plane.getBoundingClientRect().toJSON();const h=el.clientHeight,extent=el.scrollHeight
  el.scrollTop=Math.min(180,extent-h);await frame()
  const after=plane.getBoundingClientRect().toJSON(),top=el.scrollTop
  const item=[...el.querySelectorAll('[role=option]')].find(x=>{const r=x.getBoundingClientRect();return r.top>after.top+12&&r.bottom<after.bottom-12})
  const r=item?.getBoundingClientRect(),hit=!!r&&item.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  el.scrollTop=0;await frame()
  return {before,after,top,hit,h,extent}
 },
 async interact(){const select=q('#popup-trigger');press(select,'ArrowDown');press(select,'Enter');await frame();const v=selected.value;const closed=select.getAttribute('aria-expanded')==='false'&&document.activeElement===select
 trigger.value.click();await frame();await waitForLens('.pc-app-menu');const menu=this.state('.pc-app-menu');const buttons=q('.pc-app-menu').querySelectorAll('[role=menuitem]');press(buttons[0],'End');const focused=document.activeElement===buttons[1];buttons[1].click();await frame();return {v,closed,menu,focused,calls:[...calls]}},
 async context(){contextTrigger.value.click();await frame();await waitForLens('.cmd-action-panel');return this.state('.cmd-action-panel')},
 async contextRun(){const panel=q('.cmd-action-panel'),field=panel.querySelector('input');press(field,'ArrowDown');press(field,'Enter');await frame();return {calls:[...calls],closed:!q('.cmd-action-panel'),focus:document.activeElement===contextTrigger.value}},
 stop(){app.unmount()}
}
document.body.dataset.ready='true'
