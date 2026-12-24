import {createApp,h,reactive,nextTick,ref} from 'vue'
import ContextHelp from '../src/ContextHelp.vue'
import ControlEffects from '../src/ControlEffects.vue'
import {effectPresetPatch} from '../src/effectPresets.js'
import {MESSAGES} from '../src/language.js'
import '../src/designTokens.css'
import '../src/style.css'
import '../src/ControlCenter.css'
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],d=document.documentElement
const delay=ms=>new Promise(r=>setTimeout(r,ms)),checks=[]
const check=(name,ok)=>{if(!ok)throw Error(name);checks.push(name)}
const pointer=(el,type)=>el.dispatchEvent(new PointerEvent(type,{pointerType:'mouse'}))
const key=(el,k)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}))
const click=el=>el.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))
const ready=async topic=>{for(let i=0;i<100;i++){const p=q('[data-help-card="'+topic+'"][data-positioned=true]');if(p)return p;await delay(15)}throw Error('Missing positioned help '+topic)}
const trigger=topic=>q('[data-help-topic="'+topic+'"]')
const within=(p)=>{const r=p.getBoundingClientRect();return r.left>=9&&r.top>=9&&r.right<=innerWidth-9&&r.bottom<=innerHeight-9}
async function run(){
 const lang=ref('en'),settings=reactive({...effectPresetPatch('balanced')}),show=ref(true)
 d.dataset.theme='dark';d.dataset.motion='full';d.style.fontSize='16px'
 const host=q('#app');host.className='cc-frame';host.style.cssText='position:fixed;inset:15px;display:block;overflow:hidden;padding:0;background:var(--pc-solid-base)'
 const t=k=>MESSAGES[lang.value]?.[k]||k
 const app=createApp({render:()=>show.value?h('div',{class:'cc-pane settings-pane','data-pc-immersive-scroll':'',style:{position:'absolute',inset:'0',overflow:'auto',padding:'8px',height:'min(440px,100%)'}},[
   h('div',{style:'position:absolute;inset:0 10px auto;height:38px;z-index:1100;pointer-events:none;background:var(--pc-solid-popover);'},'Floating header'),
   h('div',{style:'height:50px'}),h(ControlEffects,{settings,lang:lang.value,t}),h('div',{style:'margin:20px;display:flex;justify-content:space-between'},[h(ContextHelp,{topic:'gc',lang:lang.value,variant:'generational-zgc'}),h(ContextHelp,{topic:'webview2',lang:lang.value})])
 ]):null})
 app.mount(host);await nextTick()
 const effect=trigger('effectsPreset'),before=settings.effectsPreset
 check('immediate lightweight help label while descriptions load',effect.getAttribute('aria-label')==='Help: Effects preset')
 pointer(effect,'pointerenter');let p=await ready('effectsPreset')
 check('real effect setting hover opens top-level portal above floating panels',p.parentNode===document.body&&+getComputedStyle(p).zIndex>1100&&within(p)&&p.textContent.includes('Recommendation'))
 const {helpText,contextHelpTopics}=await import('../src/contextHelp.js')
 check('all '+contextHelpTopics.length+' central topics have complete bilingual copy and restart rule',contextHelpTopics.every(k=>['ru','en'].every(l=>{const x=helpText(k,l);return x.title&&x.summary&&x.recommended&&x.details&&['game','launcher','none'].includes(x.restart)})))
 check('all GC alternatives are distinct, invalid variants safe',helpText('gc','ru','generational-zgc').selected.title.includes('ZGC')&&helpText('gc','en','constructor').selected===null&&helpText('unknown','en')===null)

 pointer(effect,'pointerleave');pointer(p,'pointerenter');await delay(180)
 check('pointer can travel to portal and read details',p.isConnected)
 click(p.querySelector('.pc-context-details'));await delay(100)
 check('details disclosure opens and remains viewport-clamped',p.querySelector('.pc-context-extra')&&within(p))
 pointer(p,'pointerleave');await delay(320)
 check('unfocused hover dismisses without changing setting',effect.getAttribute('aria-expanded')==='false'&&(!p.isConnected||p.inert)&&settings.effectsPreset===before)
 const motion=trigger('motion');motion.focus();p=await ready('motion')
 check('keyboard focus opens real help and binds accessible description',motion.getAttribute('aria-expanded')==='true'&&motion.getAttribute('aria-describedby')&&p.getAttribute('role')==='dialog')
 motion.click();await nextTick()
 check('keyboard activation pins and moves focus to details',document.activeElement?.classList.contains('pc-context-details'))
 key(document.activeElement,'Escape');await delay(150)
 check('Escape closes help, keeps focus and does not propagate navigation',motion.getAttribute('aria-expanded')==='false'&&document.activeElement===motion)
 const intensity=trigger('effectIntensity');intensity.scrollIntoView({block:'center'});await delay(80)
 click(intensity);p=await ready('effectIntensity')
 pointer(trigger('effectSpeed'),'pointerenter');const p2=await ready('effectSpeed');await delay(140)
 check('only one card stays active across help icons',(!p.isConnected||p.inert)&&p2.isConnected)
 document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await delay(150)
 check('outside click closes without toggling any settings',!all('[data-help-card]').some(x=>!x.inert)&&settings.effectsPreset===before)
 const graphic=trigger('ditherEnabled');graphic.scrollIntoView({block:'center'});await delay(80);const graphState=settings.ditherEnabled
 click(graphic);p=await ready('ditherEnabled')
 check('effect switch label help does not accidentally toggle switch',settings.ditherEnabled===graphState&&p.textContent.includes('Dynamic Halftone'))
 const port=q('.cc-pane');port.scrollTop=0;port.dispatchEvent(new Event('scroll'));await delay(180)
 check('scroll hides help when anchor leaves the pane',graphic.getAttribute('aria-expanded')==='false'&&(!p.isConnected||p.inert))
 lang.value='ru';d.dataset.theme='light';d.dataset.motion='off';d.style.fontSize='20.8px';await nextTick()
 const gc=trigger('gc');gc.scrollIntoView({block:'center'});await delay(80);gc.focus();p=await ready('gc')
 const light=getComputedStyle(p).backgroundColor
 check('Russian 130% theme preview clamped by actual viewport',within(p)&&p.textContent.includes('Рекомендация')&&p.textContent.includes('При следующем запуске Minecraft'))
 click(p.querySelector('.pc-context-details'));await delay(80)
 check('chosen generational collector details and actual release conditions',p.textContent.includes('-XX:+ZGenerational')&&p.textContent.includes('Java 24')&&within(p))
 check('unsupported alternatives are still independently readable as related definitions',p.querySelector('[data-help-related=shenandoah] summary')&&p.querySelector('[data-help-related=g1gc] summary'));
 const related=p.querySelector('[data-help-related=shenandoah]');related.open=true;await delay(80);check('related technical definition opens within clamped help dialog',related.open&&related.textContent.includes('Shenandoah')&&within(p));
 check('reduced mode has no active help animations',p.getAnimations({subtree:true}).length===0)
 const bg=light;d.dataset.theme='oled';await delay(40)
 check('teleported palette follows selected theme',getComputedStyle(p).backgroundColor!==bg)
 show.value=false;await nextTick();await delay(150)
 check('unmount releases portal and active listeners',!all('[data-help-card]').some(x=>!x.inert)&&!q('.pc-context-help'))
 app.unmount();return checks
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack,checks})}))
