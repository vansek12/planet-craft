<script>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
// Exactly one active help card per WebView. Closed icons own no global event
// listener, observer, timer or animation frame.
import {shallowRef} from 'vue'
import {reportDiagnostic} from './diagnostics.js'
let activeCloser=null,helpRequest=null
const dictionary=shallowRef(null),loadFailed=shallowRef(false)
function loadHelp(){
 if(dictionary.value)return Promise.resolve(dictionary.value)
 if(!helpRequest){
  loadFailed.value=false
  helpRequest=import('./contextHelp.js').then(value=>{dictionary.value=value;return value},error=>{
   // Explicit local failure, never an unhandled rejection or silent no-op.
   loadFailed.value=true;helpRequest=null
   reportDiagnostic('control',error,{route:'settings',operation:'tooltip'})
   return null
  })
 }
 return helpRequest
}
</script>
<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,useId,watch} from 'vue'
import {Info,ChevronDown,X} from 'lucide-vue-next'
import {helpLabel} from './contextHelpLabels.js'
const p=defineProps({topic:{type:String,required:true},lang:{type:String,default:'en'},variant:{type:String,default:''}})
const label=computed(()=>helpLabel(p.topic,p.lang))
const copy=computed(()=>dictionary.value?.helpText(p.topic,p.lang,p.variant)||(label.value&&loadFailed.value?{
 title:label.value,summary:tx('Справка временно недоступна.','Help is temporarily unavailable.'),
 recommended:tx('Попробуйте открыть её снова.','Try opening it again.'),
 details:tx('Описание не удалось загрузить. Настройка продолжает работать.','The description could not load. The setting is still available.'),
 restart:'none',selected:null
}:null))
const id='pc-help-'+useId(),trigger=ref(null),panel=ref(null),detailsButton=ref(null)
const opened=ref(false),pinned=ref(false),expanded=ref(false),placed=ref(false),position=ref({})
const tx=(ru,en)=>p.lang==='ru'?ru:en
const restartLabel=computed(()=>copy.value?.restart==='game'?tx('При следующем запуске Minecraft.','Applies the next time Minecraft starts.'):copy.value?.restart==='launcher'?tx('После перезапуска лаунчера.','After restarting the launcher.'):tx('Перезапуск не требуется.','No restart required.'))
let events=null,observer=null,closeTimer=0,frame=0,hoverTrigger=false,hoverPanel=false,suppressFocus=false,generation=0,pending=null,alive=true
function cancelDelay(){if(closeTimer){clearTimeout(closeTimer);closeTimer=0}}
function cleanup(){
 cancelDelay();if(frame){cancelAnimationFrame(frame);frame=0}
 events?.abort();events=null;observer?.disconnect();observer=null
}
function belongs(el){return !!el&&(trigger.value?.contains(el)||panel.value?.contains(el))}
function focused(){return belongs(trigger.value?.ownerDocument.activeElement)}
function close(restore=false){
 pending=null
 if(!opened.value)return
 // A leaving Vue portal is visual paint only; never let it intercept input.
 if(panel.value){panel.value.inert=true;panel.value.setAttribute('aria-hidden','true');panel.value.style.pointerEvents='none'}
 ++generation;opened.value=false;pinned.value=false;expanded.value=false;placed.value=false;hoverPanel=false
 cleanup();if(activeCloser===close)activeCloser=null
 if(restore&&trigger.value?.isConnected){suppressFocus=true;trigger.value.focus({preventScroll:true});suppressFocus=false}
}
function delayClose(){
 cancelDelay()
 if(pinned.value||hoverTrigger||hoverPanel||focused())return
 // Bridge the small pointer travel from icon to portal; no recurring timer.
 closeTimer=setTimeout(()=>{closeTimer=0;if(!pinned.value&&!hoverTrigger&&!hoverPanel&&!focused())close()},130)
}
function arrange(){
 const anchor=trigger.value,node=panel.value
 if(!opened.value||!anchor?.isConnected||!node?.isConnected)return
 const doc=anchor.ownerDocument,win=doc.defaultView,rect=anchor.getBoundingClientRect()
 const w=doc.documentElement.clientWidth||win.innerWidth,h=doc.documentElement.clientHeight||win.innerHeight
 if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=h||rect.right<=0||rect.left>=w){close();return}
 // A teleported card must not follow an anchor scrolled out of its pane.
 const port=anchor.closest('[data-pc-immersive-scroll],.cc-pane,.cc-side-scroll,.viewport')
 if(port){const b=port.getBoundingClientRect();if(rect.bottom<=b.top||rect.top>=b.bottom||rect.right<=b.left||rect.left>=b.right){close();return}}
 const pad=10,gap=5,width=Math.min(node.getBoundingClientRect().width,Math.max(1,w-pad*2))
 const left=Math.round(Math.max(pad,Math.min(w-width-pad,rect.left+(rect.width-width)/2)))
 const above=rect.top-pad-gap,below=h-rect.bottom-pad-gap,wanted=node.scrollHeight+2
 const up=below<wanted&&above>below
 const maxHeight=Math.max(42,Math.floor(Math.max(up?above:below,Math.min(96,h-pad*2))))
 const actual=Math.min(wanted,maxHeight)
 const top=Math.max(pad,Math.min(h-pad-actual,up?rect.top-gap-actual:rect.bottom+gap))
 const next={left:left+'px',top:Math.round(top)+'px',maxHeight:maxHeight+'px'}
 if(Object.keys(next).some(key=>position.value[key]!==next[key]))position.value=next
 placed.value=true
}
function queueArrange(){if(!frame&&opened.value)frame=requestAnimationFrame(()=>{frame=0;arrange()})}
function attach(){
 cleanup();const anchor=trigger.value,node=panel.value
 if(!anchor||!node)return
 node.inert=false;node.removeAttribute('aria-hidden');node.style.pointerEvents=''
 const doc=anchor.ownerDocument,win=doc.defaultView;events=new AbortController()
 const capture={capture:true,signal:events.signal}
 doc.addEventListener('pointerdown',e=>{if(!belongs(e.target))close()},capture)
 doc.addEventListener('focusin',e=>{if(!belongs(e.target))close()},capture)
 win.addEventListener('keydown',e=>{if(e.key==='Escape'&&opened.value){e.preventDefault();e.stopImmediatePropagation();close(focused()||pinned.value)}},capture)
 doc.addEventListener('scroll',e=>{if(!node.contains(e.target))queueArrange()},{capture:true,passive:true,signal:events.signal})
 win.addEventListener('resize',queueArrange,{passive:true,signal:events.signal})
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)close()},{signal:events.signal})
 win.addEventListener('blur',()=>close(),{signal:events.signal})
 if(typeof ResizeObserver==='function'){observer=new ResizeObserver(queueArrange);observer.observe(node);observer.observe(anchor)}
 arrange()
}
function show(pin=false,moveFocus=false){
 if(!label.value||suppressFocus||!alive)return
 if(!dictionary.value){
  if(!pending){
   pending={pin,moveFocus}
   loadHelp().then(()=>{
    const request=pending;pending=null
    if(alive&&request&&(request.pin||hoverTrigger||focused())&&copy.value)openCard(request.pin,request.moveFocus)
   })
  }else{pending.pin||=pin;pending.moveFocus||=moveFocus}
  return
 }
 openCard(pin,moveFocus)
}
function openCard(pin=false,moveFocus=false){
 if(!copy.value||suppressFocus||!alive)return
 cancelDelay()
 if(!opened.value){
  if(activeCloser&&activeCloser!==close)activeCloser()
  activeCloser=close;expanded.value=false;placed.value=false;opened.value=true
  const ticket=++generation
  nextTick(()=>{if(ticket===generation&&opened.value)attach()})
 }
 if(pin)pinned.value=true
 if(moveFocus)nextTick(()=>{if(opened.value)detailsButton.value?.focus({preventScroll:true})})
}
function click(e){
 e.preventDefault();e.stopPropagation()
 if(pending?.pin){pending=null;return}
 if(opened.value&&pinned.value){close();return}
 show(true,e.detail===0)
}
function enter(){hoverTrigger=true;show()}
function leave(){hoverTrigger=false;if(pending&&!pending.pin&&!focused())pending=null;delayClose()}
function focus(){if(!suppressFocus)show()}
function focusOut(e){if(!belongs(e.relatedTarget))nextTick(delayClose)}
function panelEnter(){hoverPanel=true;cancelDelay()}
function panelLeave(){hoverPanel=false;delayClose()}
function expand(){expanded.value=!expanded.value;nextTick(arrange)}
function triggerKey(e){
 if(e.key==='Enter'||e.key===' '){e.stopPropagation()}
 if(opened.value&&pinned.value&&e.key==='Tab'&&!e.shiftKey){e.preventDefault();detailsButton.value?.focus({preventScroll:true})}
}
watch([copy,()=>p.topic],()=>{if(opened.value&&!copy.value)close();else queueArrange()})
onMounted(()=>{if(label.value)void loadHelp()})
onBeforeUnmount(()=>{alive=false;close();cleanup();if(activeCloser===close)activeCloser=null})
</script>
<template>
 <button v-if="label" ref="trigger" class="pc-context-help" type="button" :data-help-topic="topic" :aria-label="tx('Справка: ','Help: ')+label" aria-haspopup="dialog" :aria-expanded="opened" :aria-controls="opened?id:undefined" :aria-describedby="opened?id+'-summary':undefined"
  @pointerenter="enter" @pointerleave="leave" @focus="focus" @blur="focusOut" @click="click" @keydown="triggerKey"><Info :size="14" aria-hidden="true"/></button>
 <Teleport to="body">
  <Transition name="pc-context-help">
   <section v-if="opened &amp;&amp; copy" ref="panel" :id="id" class="pc-context-card" data-pc-edge-exempt :data-positioned="placed" :data-help-card="topic" role="dialog" :aria-labelledby="id+'-title'" :style="position" @pointerenter="panelEnter" @pointerleave="panelLeave" @focusout="focusOut" @click.stop><FloatingGlassPlane/>
    <div class="pc-context-header"><strong :id="id+'-title'">{{copy.title}}</strong><button class="pc-context-close" type="button" :aria-label="tx('Закрыть справку','Close help')" @click="close(true)"><X :size="14" aria-hidden="true"/></button></div>
    <p :id="id+'-summary'">{{copy.summary}}</p>
    <p class="pc-context-recommended"><strong>{{tx('Рекомендация','Recommendation')}}:</strong> {{copy.recommended}}</p>
    <p class="pc-context-restart">{{restartLabel}}</p>
    <button ref="detailsButton" class="pc-context-details" type="button" :aria-expanded="expanded" :aria-controls="id+'-details'" @click="expand"><ChevronDown :size="13" aria-hidden="true" :class="{expanded}"/>{{expanded?tx('Скрыть подробности','Hide details'):tx('Подробнее','Learn more')}}</button>
    <div v-if="expanded" :id="id+'-details'" class="pc-context-extra">
      <p>{{copy.details}}</p>
      <template v-if="copy.selected"><strong>{{copy.selected.title}}</strong><p>{{copy.selected.summary}} {{copy.selected.recommended}} {{copy.selected.details}}</p></template>
      <details v-for="entry in copy.related||[]" :key="entry.topic" class="pc-context-related" :data-help-related="entry.topic"><summary>{{entry.title}}</summary><p>{{entry.summary}} {{entry.recommended}}</p><p>{{entry.details}}</p></details>
    </div>
   </section>
  </Transition>
 </Teleport>
</template>
<style>
.pc-help-label{display:flex;align-items:center;gap:.22rem;flex-wrap:wrap;min-width:0}
.pc-context-help{display:inline-grid;place-items:center;vertical-align:middle;flex:none;width:1.28rem;height:1.28rem;padding:0;margin-inline-start:.16rem;border-radius:.42rem;border:1px solid transparent;background:transparent;color:var(--pc-ink-muted,var(--color-base));cursor:pointer;line-height:1}
.pc-context-help>svg{width:.86rem;height:.86rem;stroke-width:1.75;pointer-events:none}
.pc-context-help:is(:hover,[aria-expanded=true]){color:var(--pc-ink,var(--color-base));background:var(--pc-fill-hover)}
.pc-context-help:focus-visible,.pc-context-card button:focus-visible{outline:2px solid var(--color-brand);outline-offset:1px}
.pc-context-card{position:fixed;z-index:1250;width:min(22rem,calc(100vw - 20px));padding:.75rem;box-sizing:border-box;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;background:var(--pc-solid-popover,#2d2e31);color:var(--pc-ink,#f2f2f4);border:1px solid var(--pc-stroke-subtle,rgba(128,128,128,.25));border-radius:var(--pc-radius-popover,.7rem);box-shadow:var(--pc-shadow-popover,0 6px 22px #0005);font:var(--pc-type-meta,400 .8125rem/1.35 'Segoe UI',sans-serif);overflow-wrap:anywhere;line-height:1.42}
.pc-context-card[data-positioned=false]{visibility:hidden}
.pc-context-header{display:flex;align-items:flex-start;justify-content:space-between;gap:.45rem}
.pc-context-header>strong{font-weight:600;min-width:0}
.pc-context-card p{margin:.46rem 0 0}
.pc-context-card .pc-context-recommended,.pc-context-extra{color:var(--pc-ink-muted,var(--pc-ink))}
.pc-context-recommended strong{font-weight:600;color:var(--pc-ink)}
.pc-context-card .pc-context-restart{font-size:.73rem;color:var(--pc-ink-muted,var(--pc-ink))}
.pc-context-close,.pc-context-details{display:inline-flex;align-items:center;gap:.28rem;flex:none;min-height:1.25rem;background:transparent;border:0;color:inherit;padding:.12rem .18rem;border-radius:.3rem;cursor:pointer;font:inherit}
.pc-context-close:hover,.pc-context-details:hover{background:var(--pc-fill-hover)}
.pc-context-details{margin-top:.45rem;font-weight:500;color:var(--pc-ink)}
.pc-context-details svg.expanded{rotate:180deg}
.pc-context-extra{border-top:1px solid var(--pc-stroke-subtle);margin-top:.4rem;padding-top:.12rem}
.pc-context-extra strong{display:block;color:var(--pc-ink);font-weight:600;margin-top:.35rem}
.pc-context-related{margin-top:.35rem;padding:.3rem 0;border-top:1px solid var(--pc-stroke-subtle)}.pc-context-related summary{cursor:pointer;color:var(--pc-ink);font-weight:500;line-height:1.45}.pc-context-related summary:focus-visible{outline:2px solid var(--color-brand);outline-offset:1px;border-radius:.2rem}
@media (prefers-reduced-motion:no-preference){
 html[data-motion=full]:not([data-paused=true]):not([data-effects-paused=true]):not([data-pc-inactive=true]) .pc-context-help-enter-active,
 html[data-motion=full]:not([data-paused=true]):not([data-effects-paused=true]):not([data-pc-inactive=true]) .pc-context-help-leave-active{transition:opacity 115ms ease-out}
 .pc-context-help-enter-from,.pc-context-help-leave-to{opacity:0}
}
@media(forced-colors:active){.pc-context-card{background:Canvas;color:CanvasText;border:1px solid CanvasText;box-shadow:none}.pc-context-help{color:ButtonText}.pc-context-card :is(p,strong,button){color:CanvasText}}
</style>
