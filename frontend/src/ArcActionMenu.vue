<script setup>
import {computed,inject,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {Ellipsis,X} from 'lucide-vue-next'
import {motionAllowed} from './interactionMotion.js'
import {sampleSpring} from './springMotion.js'
import {chordFor,hotkeyContext,matchesHotkey} from './hotkeys.js'
import {ignoreCommandKey} from './commandSearch.js'
import {ARC_MORE,ARC_CLOSE,solveActionArc} from './arcMenuGeometry.js'
const p=defineProps({open:Boolean,anchor:Object,items:{type:Array,default:()=>[]},completeCount:Number,blocked:Object,lang:{type:String,default:'en'},radius:{type:Number,default:156},buttonSize:{type:Number,default:46},gap:{type:Number,default:8},opacity:{type:Number,default:.92},labels:{type:String,default:'hover'},preview:Boolean})
const emit=defineEmits(['dismiss','run','classic','preview-run'])
const bindings=inject(hotkeyContext,ref(null)),root=ref(null),shown=ref(false),layout=shallowRef(null),active=ref(null),settled=ref(false),optical=ref(false)
const tx=(ru,en)=>p.lang==='ru'?ru:en
const FAN='__arc-fan__',slots=computed(()=>layout.value?[...layout.value.slots,layout.value.close].filter(Boolean):[]),buttonDiameter=computed(()=>layout.value?.diameter||p.buttonSize),itemRefs=new Map(),paint=new Map()
const moreTitle=()=>tx('Все действия','All actions')
const menuName=()=>tx('Действия','Actions')
const enabled=()=>slots.value.filter(s=>!s.item.disabled)
let dead=false,revision=0,raf=0,observer,flags,cleanupMedia=[],watchedAnchor,watchedBlocked
const mediaQueries=['(prefers-reduced-motion: reduce)','(prefers-reduced-transparency: reduce)','(forced-colors: active)','(prefers-contrast: more)']
const view=()=>root.value?.ownerDocument?.defaultView
const media=q=>!!view()?.matchMedia?.(q)?.matches
function allowed(){const el=root.value,d=el?.ownerDocument.documentElement.dataset;return !!(el&&motionAllowed(el)&&d.effectsPaused!=='true'&&d.pcStaggeredMenuEnabled!=='false'&&!media(mediaQueries[2]))}
function refreshOptics(){const d=root.value?.ownerDocument.documentElement.dataset;optical.value=!!(p.open&&d?.glass==='full'&&(d?.transparency==='on'||d?.pcInternalGlass==='true')&&d?.pcLiquidGlassEnabled!=='false'&&d?.effectsPaused!=='true'&&d?.paused!=='true'&&!media(mediaQueries[0])&&(d?.pcInternalGlass==='true'||!media(mediaQueries[1]))&&!media(mediaQueries[2])&&!media(mediaQueries[3]))}
function rectangle(el){return el?.getBoundingClientRect?.()||el||null}
function measure(){
 const el=root.value,a=rectangle(p.anchor);if(!el||!a||!el.offsetWidth||!el.offsetHeight)return null
 const r=el.getBoundingClientRect(),sx=r.width/el.offsetWidth,sy=r.height/el.offsetHeight;if(!sx||!sy)return null
 const local=q=>q?{left:(q.left-r.left)/sx,top:(q.top-r.top)/sy,right:(q.right-r.left)/sx,bottom:(q.bottom-r.top)/sy}:null
 const w=view(),boundary={left:Math.max(0,-r.left/sx),top:Math.max(0,-r.top/sy),right:Math.min(el.offsetWidth,(w.innerWidth-r.left)/sx),bottom:Math.min(el.offsetHeight,(w.innerHeight-r.top)/sy)}
 const result=solveActionArc({bounds:boundary,anchor:local(a),blocked:local(rectangle(p.blocked)),items:p.items,completeCount:p.completeCount,radius:p.radius,buttonSize:p.buttonSize,gap:p.gap,labels:p.labels,moreLabel:moreTitle(),closeLabel:tx('Закрыть','Close')})
 return result?{...result,viewBox:`0 0 ${el.offsetWidth} ${el.offsetHeight}`}:null
}
function openerCenter(){const r=root.value?.getBoundingClientRect(),a=rectangle(p.anchor);if(!r?.width||!r.height||!a)return layout.value?.origin;return {x:((a.left+a.right)/2-r.left)*root.value.offsetWidth/r.width,y:((a.top+a.bottom)/2-r.top)*root.value.offsetHeight/r.height}}
function elementRef(key,el){if(el)itemRefs.set(key,el);else{itemRefs.delete(key);cancel(key);paint.delete(key)}}
// Use the very same analytic outline as the hit path, translated into
// the full circular lens's local space. Only its top-left quadrant paints.
const sectorPlane=computed(()=>{
 const f=layout.value?.fan;if(!f)return null
 return {left:(f.corner.x-f.radius)+'px',top:(f.corner.y-f.radius)+'px',width:f.radius+'px',height:f.radius+'px','--pc-arc-lens-clip':'path("'+f.lensPath+'")'}
})
const rgba=v=>Math.max(0,Math.min(1,v))
const transform=(v,key)=>key===FAN?`translate(${v.x.toFixed(3)}px,${v.y.toFixed(3)}px) scale(${v.s.toFixed(4)}) translate(${-v.x.toFixed(3)}px,${-v.y.toFixed(3)}px)`:`translate(${v.x.toFixed(3)}px,${v.y.toFixed(3)}px) translate(-50%,-50%) scale(${v.s.toFixed(4)})`
function setPaint(el,v,key){el.style.transform=transform(v,key);el.style.opacity=String(rgba(v.a));if(key===FAN)el.dataset.arcFanPainted='true'}
function cancel(key){const old=paint.get(key);if(old?.animation){old.animation.onfinish=null;old.animation.oncancel=null;try{old.animation.cancel()}catch{} old.animation=null}}
function current(key,initial){const previous=paint.get(key);if(!previous)return {value:initial,velocity:{}}
 const ms=Number(previous.animation?.currentTime);return previous.animation&&previous.model&&Number.isFinite(ms)?previous.model.sample(Math.max(0,ms-previous.delay)):{value:previous.value,velocity:{}}
}
const same=(a,b)=>a&&b&&Object.keys(a).every(k=>Math.abs(a[k]-b[k])<.01)
function idle(){return ![...paint.values()].some(e=>e.animation)}
function retire(){if(!idle())return;if(p.open){settled.value=true;return}shown.value=false;layout.value=null;active.value=null;paint.clear();unlisten()}
function animateSlot(slot,target,initial,i,stagger){
 const key=slot.item.key,el=itemRefs.get(key);if(!el)return
 const old=paint.get(key),canAnimate=allowed()&&typeof el.animate==='function'
 if(old?.animation&&same(old.goal,target)&&canAnimate)return
 const {value:from,velocity}=current(key,initial);cancel(key)
 const entry={value:target,goal:target,animation:null,model:null,delay:0};paint.set(key,entry);setPaint(el,target,key)
 if(!canAnimate||same(from,target))return
 const d=root.value.ownerDocument.documentElement.dataset,speed=Math.max(.5,Math.min(1.5,Number(d.pcEffectSpeed)||1)),energy=Math.max(.5,Math.min(1.5,Number(d.pcEffectIntensity)||1))
 const go=sampleSpring(from,target,velocity,{duration:(p.open?270:235)/speed,frequency:31*speed,damping:.84,overshoot:key===FAN?0:.02*energy,minTravel:.02},v=>({transform:transform(v,key),opacity:rgba(v.a)}))
 const delay=stagger?Math.min(56,i*12)/speed:0;entry.model=go;entry.delay=delay
 try{const a=el.animate(go.frames,{duration:go.duration,delay,easing:'linear',fill:'both'});entry.animation=a
  const finish=()=>{if(paint.get(key)!==entry||entry.animation!==a)return;a.onfinish=null;a.oncancel=null;entry.animation=null;try{a.cancel()}catch{};retire()}
  a.onfinish=finish;a.oncancel=finish;void a.finished.then(finish,finish)
 }catch{entry.animation=null}
}
function move(open,{immediate=false}={}){
 const center=openerCenter()||layout.value?.origin;if(!center){if(!open){shown.value=false;layout.value=null;unlisten()}return}
 const fresh=paint.size===0,initial={x:center.x,y:center.y,s:.62,a:0}
 const fanInitial={x:center.x,y:center.y,s:.012,a:1},fanEnd=open?{...fanInitial,s:1}:fanInitial
 const draw=(s,end,from,i,stagger)=>{
  if(immediate){cancel(s.item.key);const el=itemRefs.get(s.item.key);if(el){setPaint(el,end,s.item.key);paint.set(s.item.key,{value:end,goal:end,animation:null})}}
  else animateSlot(s,end,from,i,stagger)
 }
 if(layout.value?.fan)draw({item:{key:FAN}},fanEnd,fanInitial,0,false)
 const list=open?slots.value:[...slots.value].reverse()
 for(const [i,s] of list.entries())draw(s,open?{x:s.x,y:s.y,s:1,a:1}:initial,initial,i,(open&&fresh)||!open)
 if(open&&!idle())settled.value=false
 retire()
}
function buttonFor(key){return itemRefs.get(key)?.querySelector('button')}
function focusItem(item,focus=true){if(item&&!item.item.disabled){active.value=item.item.key;if(focus)buttonFor(active.value)?.focus({preventScroll:true})}}
async function reflow(focus=false){
 if(!p.open||dead)return
 const seq=++revision;shown.value=true;await nextTick();if(dead||!p.open||seq!==revision)return
 const result=measure();if(!result){shown.value=false;layout.value=null;unlisten();emit('classic');return}
 const keys=new Set([FAN,ARC_CLOSE,...result.slots.map(s=>s.item.key)]);for(const key of paint.keys())if(!keys.has(key)){cancel(key);paint.delete(key)}
 layout.value=result;await nextTick();if(dead||!p.open||seq!==revision)return
 listen();refreshOptics();move(true)
 if(focus||!enabled().some(s=>s.item.key===active.value))focusItem(enabled()[0],focus||!p.preview||root.value.contains(root.value.ownerDocument.activeElement))
}
function schedule(){if(!shown.value||!p.open||raf)return;const w=view();if(w)raf=w.requestAnimationFrame(()=>{raf=0;reflow()})}
function insideEvent(e){const path=e.composedPath?.()||[];return path.includes(root.value)&&path.some(el=>el?.matches?.('.pc-arc-action,.pc-arc-close,.pc-arc-backdrop-path'))||path.includes(p.anchor)}
function inPreviewStage(e){return !p.preview||!!root.value?.parentElement?.contains(e.target)}
function outsidePointer(e){if(p.open&&inPreviewStage(e)&&!insideEvent(e))emit('dismiss',false)}
function outsideFocus(e){if(p.open&&inPreviewStage(e)&&root.value&&!root.value.contains(e.target)&&!p.anchor?.contains?.(e.target))emit('dismiss',false)}
function policy(){refreshOptics();if(shown.value&&!allowed())move(p.open,{immediate:true})}
function listen(){
 const el=root.value,doc=el?.ownerDocument,w=doc?.defaultView;if(!doc||!w)return
 if(!observer){
  observer=new w.ResizeObserver(schedule);observer.observe(el)
  flags=new w.MutationObserver(policy);flags.observe(doc.documentElement,{attributes:true,attributeFilter:['data-motion','data-paused','data-effects-paused','data-pc-staggered-menu-enabled','data-glass','data-transparency','data-pc-internal-glass','data-pc-liquid-glass-enabled']})
  doc.addEventListener('pointerdown',outsidePointer,true);doc.addEventListener('focusin',outsideFocus,true);doc.addEventListener('visibilitychange',policy);w.addEventListener('resize',schedule);w.addEventListener('blur',blur)
  cleanupMedia=mediaQueries.map(q=>{const m=w.matchMedia(q);m.addEventListener('change',policy);return ()=>m.removeEventListener('change',policy)})
 }
 if(watchedAnchor!==p.anchor){if(watchedAnchor instanceof w.Element)observer.unobserve(watchedAnchor);watchedAnchor=p.anchor;if(watchedAnchor instanceof w.Element)observer.observe(watchedAnchor)}
 if(watchedBlocked!==p.blocked){if(watchedBlocked instanceof w.Element)observer.unobserve(watchedBlocked);watchedBlocked=p.blocked;if(watchedBlocked instanceof w.Element)observer.observe(watchedBlocked)}
}
function blur(){if(p.open)emit('dismiss',false)}
function unlisten(){
 const doc=root.value?.ownerDocument,w=doc?.defaultView;if(raf){w?.cancelAnimationFrame(raf);raf=0}
 observer?.disconnect();observer=null;flags?.disconnect();flags=null;watchedAnchor=null;watchedBlocked=null
 doc?.removeEventListener('pointerdown',outsidePointer,true);doc?.removeEventListener('focusin',outsideFocus,true);doc?.removeEventListener('visibilitychange',policy);w?.removeEventListener('resize',schedule);w?.removeEventListener('blur',blur)
 for(const fn of cleanupMedia)fn();cleanupMedia=[]
}
function close(){revision++;settled.value=false;optical.value=false;if(shown.value&&layout.value)move(false);else{shown.value=false;layout.value=null;unlisten()}}
function choose(item){if(!p.open||!item||item.disabled)return;if(item.key===ARC_CLOSE){emit('dismiss',true);return}if(item.key===ARC_MORE){emit('classic');return}
 if(p.preview){emit('preview-run',item.key);return}
 const live=p.items.find(a=>a.key===item.key);if(live&&!live.disabled&&live.intent===item.intent)emit('run',live.key,item.intent)
}
function keyboard(e){
 if(ignoreCommandKey(e)||!p.open)return
 if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();emit('dismiss',true);return}
 const es=enabled();if(!es.length)return
 if(['ArrowRight','ArrowUp','ArrowLeft','ArrowDown','Home','End'].includes(e.key)){
  e.preventDefault();e.stopPropagation();const i=es.findIndex(s=>s.item.key===active.value),dir=['ArrowRight','ArrowUp'].includes(e.key)?1:-1
  focusItem(es[e.key==='Home'?0:e.key==='End'?es.length-1:(Math.max(0,i)+dir+es.length)%es.length]);return
 }
 if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)choose(es.find(s=>s.item.key===active.value)?.item);return}
 const found=p.items.find(a=>!a.disabled&&(a.hotkey?matchesHotkey(e,bindings.value,a.hotkey):a.code&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&a.code===e.code))
 if(found){e.preventDefault();e.stopPropagation();if(!e.repeat)choose(found)}
}
const shortcut=a=>a.hotkey?chordFor(bindings.value,a.hotkey)?.replace(/Key([A-Z])/g,'$1').replace(/Digit(\d)/g,'$1'):undefined
const caption=a=>a.key==='primary'&&a.detail?a.label+' · '+a.detail:a.shortLabel||a.label
function labelStyle(s){const b=s.labelBox,d=s.diameter||buttonDiameter.value;return b?{left:(b.left-s.x+d/2)+'px',top:(b.top-s.y+d/2)+'px',width:s.labelWidth+'px'}:null}
function backgroundClick(){if(p.open)emit('dismiss',true)}
watch(()=>p.open,yes=>{if(yes){settled.value=false;reflow(true)}else close()},{flush:'post'})
watch(()=>[p.anchor,p.blocked,p.radius,p.buttonSize,p.gap,p.labels,p.lang,p.completeCount,JSON.stringify(p.items.map(a=>[a.key,a.disabled,a.label,a.shortLabel,a.detail,a.badge,a.intent]))],()=>{if(p.open)reflow()},{flush:'post'})
onMounted(()=>{if(p.open)reflow(true)})
onBeforeUnmount(()=>{dead=true;revision++;unlisten();for(const key of paint.keys())cancel(key);paint.clear()})
</script>
<template>
 <div v-if="shown" ref="root" class="pc-arc-menu" :data-arc-open="open?'true':'false'" :data-arc-settled="settled?'true':'false'" :data-arc-labels="labels" :aria-hidden="!open||undefined" role="menu" :aria-label="menuName()" :style="{'--arc-size':buttonDiameter+'px','--arc-opacity':Math.round(Math.max(.35,Math.min(1,opacity))*100)+'%'}" @keydown="keyboard">
  <span v-if="open&&settled&&optical&&layout?.fan" aria-hidden="true" class="pc-arc-sector-seat" :style="sectorPlane">
   <span class="pc-wxperia-plane pc-arc-sector-plane"><span class="glass__warp pc-wxperia-warp"/></span>
  </span>
  <svg v-if="layout?.fan" class="pc-arc-backdrop" :viewBox="layout.viewBox" preserveAspectRatio="none" aria-hidden="true" focusable="false">
   <path :ref="el=>elementRef(FAN,el)" class="pc-arc-backdrop-path" :d="layout.fan.path" @pointerdown.stop.prevent @click.stop.prevent="backgroundClick" />
  </svg>
  <div v-for="s in slots" :key="s.item.key" :ref="el=>elementRef(s.item.key,el)" class="pc-arc-position" :style="s.diameter?{'--arc-size':s.diameter+'px'}:null">
   <button type="button" :data-pc-arc-optical="optical||undefined" :class="s.item.close?'pc-arc-close':'pc-arc-action'" role="menuitem" :data-menu-action="s.item.key" :disabled="s.item.disabled||!open" :tabindex="open&&!s.item.disabled&&active===s.item.key?0:-1" :data-tip="labels!=='off'&&(!s.labelBox||s.item.key==='primary')?caption(s.item):undefined" :aria-label="s.item.label+(s.item.detail?' · '+s.item.detail:'')" :aria-keyshortcuts="shortcut(s.item)" @focus="active=s.item.key" @click="choose(s.item)">
    <span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><component :is="s.item.close?X:s.item.overflow?Ellipsis:s.item.icon||Ellipsis" :size="Math.round((s.diameter||buttonDiameter)*.46)" :stroke-width="1.7" aria-hidden="true"/>
    <span v-if="s.item.badge>0" class="pc-arc-badge" aria-hidden="true">{{s.item.badge>9?'9+':s.item.badge}}</span>
   </button>
   <span v-if="labels!=='off'&&s.labelBox" class="pc-arc-label" :style="labelStyle(s)" aria-hidden="true">{{caption(s.item)}}</span>
  </div>
 </div>
</template>
<style scoped>
.pc-arc-sector-seat{display:none;position:absolute;overflow:hidden;pointer-events:none;z-index:0}
.pc-arc-backdrop{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;z-index:0}
.pc-arc-backdrop-path{fill:var(--pc-solid-base,var(--pc-solid-popover));stroke:var(--pc-stroke-subtle);stroke-width:1;vector-effect:non-scaling-stroke;transform-box:view-box;transform-origin:0 0;opacity:0;pointer-events:none}
.pc-arc-backdrop-path[data-arc-fan-painted=true]{pointer-events:visiblePainted;cursor:pointer}
.pc-arc-menu{position:absolute;inset:0;z-index:45;isolation:isolate;pointer-events:none;background:none;border:0;box-shadow:none;backdrop-filter:none}
.pc-arc-position{position:absolute;z-index:1;left:0;top:0;width:var(--arc-size);height:var(--arc-size);opacity:0;transform-origin:center;pointer-events:none}
:is(.pc-arc-action,.pc-arc-close){position:relative;width:100%;height:100%;box-sizing:border-box;display:grid;place-items:center;isolation:isolate;min-width:0;min-height:0;padding:0;border-radius:50%;border:1px solid var(--pc-stroke-edge);color:var(--pc-ink);background:var(--pc-solid-popover);box-shadow:0 2px 6px #0002,0 6px 18px #0003,inset 0 1px 0 color-mix(in srgb,var(--pc-ink) 8%,transparent);pointer-events:auto;cursor:pointer;transform-origin:center;transition:background-color 130ms ease-out,box-shadow 130ms ease-out,transform 150ms cubic-bezier(.2,.8,.2,1)}
:is(.pc-arc-action,.pc-arc-close) :deep(*){pointer-events:none!important}
:is(.pc-arc-action,.pc-arc-close)>svg{position:relative;z-index:2;flex:none;pointer-events:none;transform:none!important}
.pc-arc-badge{position:absolute;z-index:3;top:-2px;right:-2px;display:grid;place-items:center;min-width:14px;height:14px;padding:0 2px;border-radius:20px;background:var(--color-brand);color:var(--color-accent-contrast);border:1px solid var(--pc-solid-popover);font-size:9px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;pointer-events:none}
:is(.pc-arc-action,.pc-arc-close):disabled{opacity:.52;cursor:default}
.pc-arc-menu[data-arc-open=false] :is(.pc-arc-action,.pc-arc-close){pointer-events:none;opacity:1}
:is(.pc-arc-action,.pc-arc-close):focus-visible{outline:2px solid var(--pc-focus-ring,var(--color-brand));outline-offset:2px}
:is(.pc-arc-action,.pc-arc-close):hover:not(:disabled),:is(.pc-arc-action,.pc-arc-close):focus-visible{transform:scale(1.055);border-color:color-mix(in srgb,var(--pc-ink) 26%,var(--pc-stroke-edge));box-shadow:0 3px 8px #0002,0 8px 18px #0004}
:is(.pc-arc-action,.pc-arc-close):active:not(:disabled){transform:scale(.94)}
.pc-arc-label{position:absolute;display:block;height:23px;box-sizing:border-box;padding:3px 6px;border-radius:7px;line-height:15px;font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;background:var(--pc-solid-popover);color:var(--pc-ink);border:1px solid var(--pc-stroke-subtle);box-shadow:0 2px 7px #0002;opacity:0;transition:opacity 100ms ease-out}
.pc-arc-position:has(:is(.pc-arc-action,.pc-arc-close):is(:hover,:focus-visible)) .pc-arc-label,.pc-arc-menu[data-arc-labels=always][data-arc-settled=true] .pc-arc-label{opacity:1}
.pc-arc-menu[data-arc-open=false] .pc-arc-label{opacity:0}
@media (prefers-reduced-transparency:no-preference) and (forced-colors:none) and (prefers-contrast:no-preference){
 :global(html[data-transparency=on]:not([data-paused=true],[data-effects-paused=true]) .pc-arc-menu :is(.pc-arc-action,.pc-arc-close)){background:color-mix(in srgb,var(--pc-solid-popover) var(--arc-opacity),transparent);backdrop-filter:blur(8px)}
}
@media (prefers-reduced-motion:reduce),(forced-colors:active){:is(.pc-arc-action,.pc-arc-close),.pc-arc-label{transition:none!important;transform:none!important}}
:global(html[data-motion]:not([data-motion=full]) .pc-arc-menu :is(.pc-arc-action,.pc-arc-close,.pc-arc-label)),
:global(html:is([data-paused=true],[data-effects-paused=true],[data-pc-staggered-menu-enabled=false]) .pc-arc-menu :is(.pc-arc-action,.pc-arc-close,.pc-arc-label)){transition:none!important;transform:none!important}
@media(forced-colors:active){:is(.pc-arc-action,.pc-arc-close),.pc-arc-label{border:1px solid ButtonText;box-shadow:none;background:ButtonFace;color:ButtonText;backdrop-filter:none}}
</style>
