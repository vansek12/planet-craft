<script setup>
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {HALFTONE_PERIOD,HALFTONE_MAX_SHIELDS,approach,clamp,mix,halftoneBudget,phaseEnergy,halftonePolicy,createHalftoneLoop} from './halftoneField.js'
import {createGLHalftone,createStaticHalftone} from './halftoneRenderer.js'

const props=defineProps({phase:{type:String,default:'idle'},visible:{type:Boolean,default:true}})
const layer=ref(null),gpuCanvas=ref(null),staticCanvas=ref(null),inkProbe=ref(null),accentProbe=ref(null)
const rendererKind=ref('none'),mode=ref('hidden')
let host,root,observer,mutation,intersection,rootMutation,loop,glRenderer,staticRenderer
let mediaReduce,mediaContrast,mediaForced,disposed=false,intersecting=true,staticOnly=false,measureDirty=true,paletteDirty=true
let budget=null,shields=[],observedShields=new Set(),policy={paint:false,animate:false,fps:24}
let pointerTarget=[0,0,0],pointer=[0,0,0],time=11.4,energy=0,palette=null,targetPalette=null
const disposers=[]
function listen(target,name,handler,options){
 target.addEventListener(name,handler,options);disposers.push(()=>target.removeEventListener(name,handler,options))
}
function parseRGB(value,fallback){
 if(value.startsWith('#')&&/^#[a-f\d]{6}$/i.test(value))return [1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255)
 if(/^rgba?\(/i.test(value)){
  const matches=value.match(/[-.\d]+%?/g)||[]
  if(matches.length>=3)return matches.slice(0,3).map(n=>clamp(parseFloat(n)/(n.endsWith('%')?100:255)))
 }
 if(/^color\(srgb\s/i.test(value)){
  const matches=value.slice(10).match(/[-.\d]+%?/g)||[]
  if(matches.length>=3)return matches.slice(0,3).map(n=>clamp(parseFloat(n)/(n.endsWith('%')?100:1)))
 }
 return fallback
}
function readPalette(){
 const light=root.dataset.theme==='light'
 const neutral=parseRGB(getComputedStyle(inkProbe.value).color,light?[.16,.22,.29]:[.75,.78,.81])
 const accent=parseRGB(getComputedStyle(accentProbe.value).color,[.22,.46,.86])
 // Retain a cold technical tint in light mode, smoothly incorporating the
 // user's real accent instead of claiming the operating-system hue is blue.
 const cold=light?[.13,.37,.77]:[.52,.62,.75]
 const blend=light?.62:.80
 targetPalette={neutral,accent:cold.map((n,i)=>mix(n,accent[i],blend)),light:light?1:0}
 paletteDirty=false
}
function shieldBounds(el,base){
 // Copy spans are flex/grid width but the paint shield must follow the actual
 // glyphs rather than cover the artwork across the whole card. Clamp Range
 // boxes to the real truncated text line (ellipsis/overflow).
 const rect=el.getBoundingClientRect()
 let l=rect.left,r=rect.right,t=rect.top,b=rect.bottom
 if(el.matches('.resume-copy *')){
  const range=document.createRange();range.selectNodeContents(el)
  const text=range.getBoundingClientRect()
  if(text.width>0&&text.height>0){l=Math.max(l,text.left);r=Math.min(r,text.right);t=Math.max(t,text.top);b=Math.min(b,text.bottom)}
 }
 l=Math.max(0,l-base.left-3);r=Math.min(base.width,r-base.left+3)
 t=Math.max(0,t-base.top-3);b=Math.min(base.height,b-base.top+3)
 return r>l&&b>t?[l,t,r,b]:null
}
function measure(){
 if(!layer.value||!host)return
 const base=layer.value.getBoundingClientRect()
 const next=halftoneBudget(base.width,base.height,window.devicePixelRatio)
 if(!next){budget=null;measureDirty=false;return}
 if(!budget||next.width!==budget.width||next.height!==budget.height||next.dpr!==budget.dpr)budget=next
 const marked=[...host.querySelectorAll('[data-pc-halftone-shield]')]
 const current=new Set(marked)
 for(const el of observedShields){if(!current.has(el))observer?.unobserve(el)}
 for(const el of current){if(!observedShields.has(el))observer?.observe(el)}
 observedShields=current
 const boxes=[]
 for(const el of marked){
  const children=el.matches('.resume-copy')?[...el.children]:[el]
  for(const node of children){const box=shieldBounds(node,base);if(box)boxes.push(box)}
 }
 shields=boxes.slice(0,HALFTONE_MAX_SHIELDS);measureDirty=false
}
function readPolicy(){
 if(disposed||!root||!host)return
 const shown=props.visible&&host.isConnected&&host.getClientRects().length>0
 policy=halftonePolicy({visible:shown,intersecting,hidden:document.hidden,
  paused:root.dataset.paused==='true',effectsPaused:root.dataset.effectsPaused==='true',
  motion:root.dataset.motion||'off',level:root.dataset.motionLevel,
  reduced:!!mediaReduce?.matches,forced:!!mediaForced?.matches||!!mediaContrast?.matches,staticOnly})
 mode.value=!policy.paint?'hidden':policy.animate?'animated':'static'
 if(!policy.animate){pointerTarget=[0,0,0];pointer=[0,0,0]}
 if(!policy.paint)rendererKind.value='none'
 loop?.setPolicy(policy)
}
function ensureRenderer(){
 readPolicy()
 if(policy.animate&&!glRenderer&&!staticOnly&&gpuCanvas.value){
  glRenderer=createGLHalftone(gpuCanvas.value)
  if(!glRenderer){staticOnly=true;readPolicy()}
 }
}
function invalidate({geometry=false,colors=false}={}){
 if(disposed)return
 if(geometry)measureDirty=true
 if(colors)paletteDirty=true
 ensureRenderer();loop?.invalidate()
}
function gpuFailure(){
 if(disposed)return
 staticOnly=true
 glRenderer?.dispose();glRenderer=null
 rendererKind.value='none'
 readPolicy();loop?.invalidate()
}
function draw(dt,animate){
 if(disposed||!policy.paint||!layer.value)return
 if(measureDirty)measure()
 if(!budget)return
 if(paletteDirty||!targetPalette)readPalette()
 if(!palette||!animate){
  palette={neutral:[...targetPalette.neutral],accent:[...targetPalette.accent],light:targetPalette.light}
 }else{
  palette.neutral=palette.neutral.map((n,i)=>approach(n,targetPalette.neutral[i],dt,8))
  palette.accent=palette.accent.map((n,i)=>approach(n,targetPalette.accent[i],dt,8))
  palette.light=approach(palette.light,targetPalette.light,dt,8)
 }
 const targetEnergy=phaseEnergy(props.phase)
 energy=animate?approach(energy,targetEnergy,dt,5):targetEnergy
 if(animate){time=(time+dt*(1+.18*energy))%HALFTONE_PERIOD
  pointer=pointer.map((n,i)=>approach(n,pointerTarget[i],dt,i===2?6:11))
 }
 const state={...palette,pointer,time,energy,shields}
 // A static frame is deliberately a separate 2D canvas; normal WebGL
 // doesn't preserve its backbuffer, and no rAF is needed to keep it visible.
 if(animate&&glRenderer&&!staticOnly){
  try{if(glRenderer.draw(budget,state)){rendererKind.value='gpu';return}}catch{/* card remains usable */}
  gpuFailure()
 }
 try{
  staticRenderer??=createStaticHalftone(staticCanvas.value)
  if(staticRenderer?.draw(budget,state))rendererKind.value='static'
  else rendererKind.value='none'
 }catch{rendererKind.value='none'}
}
function pointed(event){
 if(!policy.animate||event.pointerType==='touch'||!layer.value)return
 const rect=layer.value.getBoundingClientRect()
 pointerTarget=[clamp(event.clientX-rect.left,0,rect.width),clamp(event.clientY-rect.top,0,rect.height),1]
 if(pointer[2]<.005){pointer[0]=pointerTarget[0];pointer[1]=pointerTarget[1]}
}
function unpointed(){pointerTarget=[pointerTarget[0],pointerTarget[1],0]}
function onContextLost(event){event.preventDefault();gpuFailure()}
onMounted(()=>{
 host=layer.value?.parentElement;root=document.documentElement
 if(!host)return
 mediaReduce=window.matchMedia('(prefers-reduced-motion: reduce)')
 mediaContrast=window.matchMedia('(prefers-contrast: more)')
 mediaForced=window.matchMedia('(forced-colors: active)')
 for(const media of [mediaReduce,mediaContrast,mediaForced])listen(media,'change',()=>invalidate({colors:true}))
 loop=createHalftoneLoop({request:cb=>window.requestAnimationFrame(cb),cancel:id=>window.cancelAnimationFrame(id),draw})
 // Allocate the single small GPU buffer only for a currently visible,
 // motion-enabled card. Unsupported/slow adapters use generated static art.
 const refresh=(geometry=false,colors=false)=>invalidate({geometry,colors})
 observer=new ResizeObserver(()=>refresh(true));observer.observe(host);observer.observe(layer.value)
 mutation=new MutationObserver(records=>{
  // Only actual copy/CTA changes, not canvas backing dimensions or paint.
  if(records.some(r=>r.type==='characterData'||r.target!==layer.value&&r.target!==gpuCanvas.value&&r.target!==staticCanvas.value))refresh(true)
 })
 mutation.observe(host,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-pc-halftone-shield','hidden']})
 rootMutation=new MutationObserver(()=>refresh(false,true))
 rootMutation.observe(root,{attributes:true,attributeFilter:['data-theme','style','data-motion','data-motion-level','data-effects-paused','data-paused','data-transparency']})
 if(typeof IntersectionObserver==='function'){
  intersection=new IntersectionObserver(entries=>{
   intersecting=entries[entries.length-1]?.isIntersecting??false
   refresh(true)
  },{threshold:0});intersection.observe(host)
 }
 listen(window,'resize',()=>refresh(true))
 listen(document,'visibilitychange',()=>refresh(true))
 listen(host,'pointermove',pointed,{passive:true});listen(host,'pointerleave',unpointed,{passive:true})
 listen(host,'pointercancel',unpointed,{passive:true})
 listen(gpuCanvas.value,'webglcontextlost',onContextLost)
 // Font changes affect shield widths, not the glyphs themselves.
 if(document.fonts?.addEventListener)listen(document.fonts,'loadingdone',()=>refresh(true))
 refresh(true,true)
})
watch(()=>props.phase,()=>invalidate({geometry:true}),{flush:'post'})
watch(()=>props.visible,()=>invalidate({geometry:true}),{flush:'post'})
onBeforeUnmount(()=>{
 disposed=true;loop?.dispose();observer?.disconnect();intersection?.disconnect();mutation?.disconnect();rootMutation?.disconnect()
 for(const dispose of disposers.splice(0))dispose()
 glRenderer?.dispose();staticRenderer?.dispose();observedShields.clear()
 budget=null;host=root=null
})
</script>
<template>
 <div ref="layer" class="pc-dynamic-halftone" aria-hidden="true" :data-halftone-renderer="rendererKind" :data-halftone-mode="mode">
  <canvas v-show="rendererKind==='gpu'" ref="gpuCanvas" class="pc-halftone-canvas" width="1" height="1" aria-hidden="true"/>
  <canvas v-show="rendererKind==='static'" ref="staticCanvas" class="pc-halftone-canvas" width="1" height="1" aria-hidden="true"/>
  <span ref="inkProbe" class="pc-halftone-color" style="color:var(--pc-halftone-ink,var(--pc-ink))"/>
  <span ref="accentProbe" class="pc-halftone-color" style="color:var(--pc-halftone-accent,var(--color-brand))"/>
 </div>
</template>
<style scoped>
.pc-dynamic-halftone{position:absolute;inset:0;z-index:0;border-radius:inherit;overflow:hidden;pointer-events:none;user-select:none;contain:strict;}
.pc-halftone-canvas{display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
.pc-halftone-color{position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;}
@media (forced-colors:active),(prefers-contrast:more){.pc-dynamic-halftone{display:none!important}}
</style>
