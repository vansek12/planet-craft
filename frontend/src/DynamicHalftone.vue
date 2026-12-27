<script setup>
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {HALFTONE_MAX_SHIELDS,approach,clamp,mix,effectScalar,halftoneBudget,halftonePolicy,createHalftoneLoop} from './halftoneField.js'
import {createGLHalftone,createStaticHalftone} from './halftoneRenderer.js'

import {reportDiagnostic} from './diagnostics.js'
import {MAX_TRAIL,MAX_RIPPLES,RIPPLE_SECONDS,INTRO_SECONDS} from './ditherShaders.js'

const props=defineProps({phase:{type:String,default:'idle'},visible:{type:Boolean,default:true},still:Boolean,speed:{type:Number,default:1},arcOpen:Boolean})
const layer=ref(null),gpuCanvas=ref(null),staticCanvas=ref(null),inkProbe=ref(null),accentProbe=ref(null)
const rendererKind=ref('none'),mode=ref('hidden')
let host,root,observer,mutation,intersection,rootMutation,loop,glRenderer,staticRenderer
let mediaReduce,mediaContrast,mediaForced,disposed=false,intersecting=true,staticOnly=false,measureDirty=true,paletteDirty=true
let budget=null,lastPaintState=null,lastPaintBudget=null,shields=[],observedShields=new Set(),policy={paint:false,animate:false,fps:60}
let pointerTarget=[0,0,0],pointer=[0,0,0],time=0,reveal=0,palette=null,targetPalette=null
const trail=[],rings=[],trailData=new Float32Array(MAX_TRAIL*3),ringData=new Float32Array(MAX_RIPPLES*4)
let staticFailed=false,hadGL=false,warmup=null,arcHeld=false,holdFailed=false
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
 targetPalette={neutral,accent,light:light?1:0,intensity:effectScalar(root.dataset.pcEffectIntensity),speed:effectScalar(root.dataset.pcEffectSpeed)*props.speed}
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
 // A real optical Play lens needs the current artwork behind it. Keep the
 // image/label shields, and restore the Play shield in solid/reduced modes.
 const d=root.dataset,playLens=d.theme==='liquid-glass'&&d.glass==='full'&&(d.transparency==='on'||d.pcInternalGlass==='true')&&d.pcLiquidGlassEnabled!=='false'&&d.paused!=='true'&&d.effectsPaused!=='true'&&d.pcInactive!=='true'&&CSS.supports('filter','url("#pc-wxperia-capsule")')
 for(const el of marked){
  if(playLens&&el.matches('.resume-play.pc-chromatic-play:enabled:not([aria-busy=true])'))continue
  const children=el.matches('.resume-copy')?[...el.children]:[el]
  for(const node of children){const box=shieldBounds(node,base);if(box)boxes.push(box)}
 }
 shields=boxes.slice(0,HALFTONE_MAX_SHIELDS);measureDirty=false
}
// A settled Arc samples many backdrops. Repainting Dither at up to 60fps
// beneath them invalidates the compositor even while no user is interacting.
// Preserve the exact last rendered GPU field once, not a different static
// wave, and release the GPU buffers. A clear WebGL default buffer must never
// be read after presentation: re-render the last state before drawing it.
function holdArcFrame(){
 const target=staticCanvas.value,source=gpuCanvas.value
 if(!target||!source||!glRenderer||!lastPaintState||!lastPaintBudget)return false
 try{
  staticRenderer?.dispose();staticRenderer=null
  if(!glRenderer.draw(lastPaintBudget,lastPaintState))return false
  target.width=source.width;target.height=source.height
  const context=target.getContext('2d',{alpha:true})
  if(!context)return false
  context.drawImage(source,0,0)
  source.style.display='none'
  target.style.display=''
  rendererKind.value='static'
  glRenderer.suspend()
  return true
 }catch(error){reportDiagnostic('component',error,{view:'command',action:'dither-arc-hold'});return false}
}
function arcWantsHold(){
 const d=root?.dataset
 return props.arcOpen&&policy.animate&&d?.theme==='liquid-glass'&&d.glass==='full'&&(d.transparency==='on'||d.pcInternalGlass==='true')&&d.pcLiquidGlassEnabled!=='false'
}
function readPolicy(){
 if(disposed||!root||!host)return
 const shown=props.visible&&root.dataset.pcStartupArtPending!=='true'&&host.isConnected&&host.getClientRects().length>0
 const enabled=root.dataset.pcDither!=='off',previous=policy
 policy=halftonePolicy({enabled,visible:shown,intersecting,hidden:document.hidden,
  paused:root.dataset.paused==='true',effectsPaused:root.dataset.effectsPaused==='true'||root.dataset.pcInactive==='true',
  motion:root.dataset.motion||'off',
  reduced:!!mediaReduce?.matches,forced:!!mediaForced?.matches||!!mediaContrast?.matches,staticOnly:staticOnly||props.still})
 const wasHeld=arcHeld,wantsHold=arcWantsHold()
 if(!wantsHold)holdFailed=false
 arcHeld=wantsHold&&(wasHeld||(!holdFailed&&rendererKind.value==='gpu'&&!!lastPaintState&&holdArcFrame()))
 if(wantsHold&&!arcHeld&&rendererKind.value==='gpu'&&lastPaintState)holdFailed=true
 if(arcHeld){
  // The actual paint remains visible; only the animation scheduler stops.
  // Keep the last time and pointer trail for a continuous resume.
  policy={...policy,animate:false}
  mode.value='held';pointerTarget=[pointerTarget[0],pointerTarget[1],0]
  cancelWarmup();loop?.setPolicy({...policy,paint:false});return
 }
 mode.value=!policy.paint?'hidden':policy.animate?'animated':'static'
 if(!policy.animate){pointerTarget=[0,0,0];pointer=[0,0,0];trail.length=rings.length=0;if(policy.paint)reveal=1}
 if(previous.animate&&!policy.animate){
  // Stop the optical backing before another renderer is shown. v-show will
  // restore this display when a genuine GPU frame is ready again.
  if(gpuCanvas.value)gpuCanvas.value.style.display='none'
  glRenderer?.suspend()
 }
 if(!policy.paint){
  rendererKind.value='none'
  if(previous.paint){
   if(staticCanvas.value)staticCanvas.value.style.display='none'
   staticRenderer?.dispose();staticRenderer=null
   if(wasHeld&&staticCanvas.value)staticCanvas.value.width=staticCanvas.value.height=1
   lastPaintState=lastPaintBudget=null
  }
 }
 // Disabling drops compiled resources too. Pausing keeps only the tiny warm
 // program; while visible, a single static 2D painting remains for the user.
 if(!enabled){glRenderer?.dispose();glRenderer=null;staticRenderer?.dispose();staticRenderer=null}
 if(policy.animate&&!glRenderer&&!staticOnly){
  // GPU context creation and synchronous driver shader status queries must
  // not run inside Vue's fitReady/post watcher or native startup gate.
  // Leave the ordinary card material (or a previous genuine static frame)
  // visible until the first real GPU frame. No busy RAF while warming.
  loop?.setPolicy({...policy,paint:false,animate:false})
  scheduleWarmup()
 }else{
  cancelWarmup()
  loop?.setPolicy(policy)
 }
}
function cancelWarmup(){
 if(!warmup)return
 const {kind,id}=warmup;warmup=null
 if(kind==='idle')window.cancelIdleCallback(id)
 else window.clearTimeout(id)
}
function scheduleWarmup(){
 if(warmup||disposed||!gpuCanvas.value)return
 const pending={kind:'timer',id:0}
 const initialize=()=>{
  if(warmup!==pending)return
  warmup=null
  if(disposed||!policy.animate||!props.visible||document.hidden||root?.dataset.pcStartupArtPending==='true'||
      root?.dataset.pcInactive==='true'||root?.dataset.paused==='true'||root?.dataset.effectsPaused==='true'||root?.dataset.pcDither==='off'||
      root?.dataset.motion==='off'||root?.dataset.motion==='reduced'||mediaReduce?.matches||mediaContrast?.matches||mediaForced?.matches){
   if(!disposed)readPolicy()
   return
  }
  try{glRenderer=createGLHalftone(gpuCanvas.value);hadGL||=!!glRenderer}
  catch(error){reportDiagnostic('component',error,{view:'command',action:'dither-init'})}
  if(!glRenderer)staticOnly=true
  readPolicy();loop?.invalidate()
 }
 // The application marks the functional/native frame presented before
 // enabling artwork. Use an idle turn where supported; one bounded task,
 // never a permanent timer or a speculative hidden GL context.
 warmup=pending
 if(typeof window.requestIdleCallback==='function'&&typeof window.cancelIdleCallback==='function'){
  pending.kind='idle';pending.id=window.requestIdleCallback(initialize,{timeout:160})
 }else pending.id=window.setTimeout(initialize,0)
}
function invalidate({geometry=false,colors=false}={}){
 if(disposed)return
 if(geometry)measureDirty=true
 if(colors)paletteDirty=true
 readPolicy();loop?.invalidate()
}
function gpuFailure(){
 if(disposed)return
 // WebView2 can display an opaque lost-context placeholder before Vue's
 // next patch. Do not leave a failed GPU canvas present for that frame.
 if(gpuCanvas.value)gpuCanvas.value.style.display='none'
 staticOnly=true
 glRenderer?.dispose();glRenderer=null
 rendererKind.value='none'
 readPolicy();loop?.invalidate()
}
const chase=(value,target,dt,rate)=>Math.abs(value-target)<1e-5?target:approach(value,target,dt,rate)
function draw(dt,animate){
 if(disposed||!policy.paint||!layer.value)return
 if(measureDirty)measure()
 if(!budget)return
 if(paletteDirty||!targetPalette)readPalette()
 if(!palette||!animate){
  palette={neutral:[...targetPalette.neutral],accent:[...targetPalette.accent],light:targetPalette.light,intensity:targetPalette.intensity,speed:targetPalette.speed}
 }else{
  for(let i=0;i<3;i++){
   palette.neutral[i]=chase(palette.neutral[i],targetPalette.neutral[i],dt,8)
   palette.accent[i]=chase(palette.accent[i],targetPalette.accent[i],dt,8)
  }
  palette.light=chase(palette.light,targetPalette.light,dt,8)
  palette.intensity=chase(palette.intensity,targetPalette.intensity,dt,7)
  palette.speed=chase(palette.speed,targetPalette.speed,dt,7)
 }
 if(animate){
  // The Perlin domain naturally repeats after 289 units; only wrap there.
  const effectDt=dt*palette.speed
  time=(time+effectDt)%5780
  reveal=Math.min(1,reveal+effectDt/INTRO_SECONDS)
  pointer[0]=approach(pointer[0],pointerTarget[0],dt,1/.06)
  pointer[1]=approach(pointer[1],pointerTarget[1],dt,1/.06)
  pointer[2]=approach(pointer[2],pointerTarget[2],dt,1/(pointerTarget[2]?.12:.35))
  for(const p of trail)p[2]*=Math.exp(-dt/.43)
  if(pointer[2]>.01){
   const x=(pointer[0]-budget.width/2)/budget.height,y=.5-pointer[1]/budget.height,h=trail[0]
   if(!h||Math.hypot(x-h[0],y-h[1])>.012)trail.unshift([x,y,pointer[2]])
   else{h[0]=x;h[1]=y;h[2]=pointer[2]}
  }
  while(trail.length>MAX_TRAIL||trail.length&&trail.at(-1)[2]<=.01)trail.pop()
  for(let i=rings.length-1;i>=0;i--){rings[i][2]+=effectDt;if(rings[i][2]>=RIPPLE_SECONDS)rings.splice(i,1)}
 }
 trail.forEach((v,i)=>trailData.set(v,i*3));rings.forEach((v,i)=>ringData.set(v,i*4))
 const state={...palette,time,shields,intro:reveal*reveal*(3-2*reveal),trail:trailData,trailCount:trail.length,ripples:ringData,rippleCount:rings.length}
 if(animate&&glRenderer&&!staticOnly){
  try{if(glRenderer.draw(budget,state)){
   lastPaintState=state;lastPaintBudget=budget;rendererKind.value='gpu'
   if(!arcHeld&&!holdFailed&&arcWantsHold())readPolicy()
   // Arc capture uses the disposable still canvas, not the CPU renderer.
   // Return it to its tiny idle backing after the real GPU frame resumes.
   if(!arcHeld&&!staticRenderer&&staticCanvas.value?.width>1){
    staticCanvas.value.style.display='none';staticCanvas.value.width=staticCanvas.value.height=1
   }
   return
  }}
  catch(error){reportDiagnostic('component',error,{view:'command',action:'dither-draw'})}
  gpuFailure()
 }
 if(staticFailed)return
 try{
  staticRenderer??=createStaticHalftone(staticCanvas.value)
  rendererKind.value=staticRenderer?.draw(budget,state)?'static':'none'
  if(rendererKind.value==='static'){lastPaintState=state;lastPaintBudget=budget}
 }catch(error){staticFailed=true;rendererKind.value='none';reportDiagnostic('component',error,{view:'command',action:'dither-static'})}
}
function pointed(event){
 if(!policy.animate||event.pointerType==='touch'||!layer.value)return
 const rect=layer.value.getBoundingClientRect()
 pointerTarget=[clamp(event.clientX-rect.left,0,rect.width),clamp(event.clientY-rect.top,0,rect.height),1]
 if(pointer[2]<.005){pointer[0]=pointerTarget[0];pointer[1]=pointerTarget[1]}
}
function pressed(event){
 if(!policy.animate||!budget||event.button!==0)return
 const r=layer.value.getBoundingClientRect()
 rings.push([(event.clientX-r.left-r.width/2)/r.height,.5-(event.clientY-r.top)/r.height,0,1])
 if(rings.length>MAX_RIPPLES)rings.shift()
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
 loop=createHalftoneLoop({request:cb=>window.requestAnimationFrame(cb),cancel:id=>window.cancelAnimationFrame(id),now:()=>performance.now(),wait:(cb,ms)=>window.setTimeout(cb,ms),clearWait:id=>window.clearTimeout(id),draw})
 // Allocate the single small GPU buffer only for a currently visible,
 // motion-enabled card. Unsupported/slow adapters use generated static art.
 const refresh=(geometry=false,colors=false)=>invalidate({geometry,colors})
 observer=new ResizeObserver(()=>refresh(true));observer.observe(host);observer.observe(layer.value)
 mutation=new MutationObserver(records=>{
  // Only actual copy/CTA changes, not canvas backing dimensions or paint.
  if(records.some(r=>r.type==='characterData'||r.target!==layer.value&&r.target!==gpuCanvas.value&&r.target!==staticCanvas.value))refresh(true)
 })
 mutation.observe(host,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-pc-halftone-shield','hidden']})
 rootMutation=new MutationObserver(records=>refresh(records.some(r=>['data-theme','data-glass','data-pc-liquid-glass-enabled','data-transparency','data-pc-internal-glass','data-paused','data-effects-paused','data-pc-inactive','style'].includes(r.attributeName)),true))
 rootMutation.observe(root,{attributes:true,attributeFilter:['data-theme','data-glass','data-pc-liquid-glass-enabled','style','data-motion','data-pc-dither','data-pc-effect-speed','data-pc-effect-intensity','data-motion-level','data-effects-paused','data-pc-inactive','data-pc-startup-art-pending','data-paused','data-transparency','data-pc-internal-glass']})
 if(typeof IntersectionObserver==='function'){
  intersection=new IntersectionObserver(entries=>{
   intersecting=entries[entries.length-1]?.isIntersecting??false
   refresh(true)
  },{threshold:0});intersection.observe(host)
 }
 listen(window,'resize',()=>refresh(true))
 listen(document,'visibilitychange',()=>refresh(true))
 listen(host,'pointermove',pointed,{passive:true});listen(host,'pointerleave',unpointed,{passive:true})
 listen(host,'pointercancel',unpointed,{passive:true});listen(host,'pointerdown',pressed,{passive:true,capture:true})
 listen(gpuCanvas.value,'webglcontextlost',onContextLost)
 listen(gpuCanvas.value,'webglcontextrestored',()=>{staticOnly=false;invalidate({geometry:true,colors:true})})
 // Font changes affect shield widths, not the glyphs themselves.
 if(document.fonts?.addEventListener)listen(document.fonts,'loadingdone',()=>refresh(true))
 refresh(true,true)
})
watch(()=>props.phase,()=>invalidate({geometry:true}),{flush:'post'})
watch(()=>props.visible,()=>invalidate({geometry:true}),{flush:'post'})
watch([()=>props.still,()=>props.speed],()=>invalidate({colors:true}),{flush:'post'})
watch(()=>props.arcOpen,()=>invalidate(),{flush:'post'})
function retirePaint(){
 // Vue tears down child component effects before removing its outgoing
 // parent. Aperture retains the live Home DOM for paint, never a clone.
 // Explicit WebGL loss while that canvas is still shown produces a white
 // Chromium sad-canvas placeholder. Hide it synchronously, before loss;
 // preserve only actual static art from the same field on the old surface.
 const node=layer.value,gpu=gpuCanvas.value,still=staticCanvas.value
 const shown=!!(node?.isConnected&&props.visible&&policy.paint&&root?.dataset.pcDither!=='off'&&root?.dataset.paused!=='true')
 const outgoing=!!node?.closest('[data-pc-quick-active],.pc-quick-source,.pc-quick-home-paint')
 if(node)node.dataset.halftoneRetired='none'
 if(gpu)gpu.style.setProperty('display','none','important')
 let preserve=!!(shown&&rendererKind.value==='static'&&still?.width>1&&still.height>1)
 if(shown&&outgoing&&rendererKind.value==='gpu'&&still&&lastPaintBudget&&lastPaintState&&!staticFailed){
  try{
   staticRenderer??=createStaticHalftone(still)
   preserve=!!staticRenderer?.draw(lastPaintBudget,lastPaintState)
  }catch(error){reportDiagnostic('component',error,{view:'command',action:'dither-retire-paint'});preserve=false}
 }
 if(still)still.style.display=preserve?'':'none'
 if(node){node.dataset.halftoneRetired=preserve?'static':'none';node.dataset.halftoneRenderer=preserve?'static':'none';node.dataset.halftoneMode=preserve?'static':'hidden'}
 return preserve
}
onBeforeUnmount(()=>{
 disposed=true;cancelWarmup();loop?.dispose();observer?.disconnect();intersection?.disconnect();mutation?.disconnect();rootMutation?.disconnect()
 for(const dispose of disposers.splice(0))dispose()
 const preserveCanvas=retirePaint()
 glRenderer?.dispose();staticRenderer?.dispose({preserveCanvas});observedShields.clear()
 if(hadGL){const gl=gpuCanvas.value?.getContext('webgl2');if(gl&&!gl.isContextLost())gl.getExtension('WEBGL_lose_context')?.loseContext()}
 glRenderer=staticRenderer=lastPaintState=lastPaintBudget=budget=null;host=root=null
})
</script>
<template>
 <div ref="layer" class="pc-dynamic-halftone" data-pc-artwork="react-bits-dither" aria-hidden="true" :data-halftone-renderer="rendererKind" :data-halftone-mode="mode">
  <canvas v-show="rendererKind==='gpu'" ref="gpuCanvas" class="pc-halftone-canvas pc-halftone-gpu" width="1" height="1" aria-hidden="true"/>
  <canvas v-show="rendererKind==='static'" ref="staticCanvas" class="pc-halftone-canvas pc-halftone-still" width="1" height="1" aria-hidden="true"/>
  <span ref="inkProbe" class="pc-halftone-color" style="color:var(--pc-halftone-ink,var(--pc-ink))"/>
  <span ref="accentProbe" class="pc-halftone-color" style="color:var(--pc-halftone-accent,var(--color-brand))"/>
 </div>
</template>
<style scoped>
.pc-dynamic-halftone{position:absolute;inset:0;z-index:0;border-radius:inherit;overflow:hidden;pointer-events:none;user-select:none;contain:strict;}
.pc-halftone-canvas{display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
/* The v-show directive restores original inline display in its own
   beforeUnmount hook. A paint-only retirement marker is deliberately stronger
   and survives that hook until Vue finally removes the retained DOM. */
.pc-dynamic-halftone[data-halftone-retired] .pc-halftone-canvas{display:none!important}
.pc-dynamic-halftone[data-halftone-retired=static] .pc-halftone-still{display:block!important}
.pc-halftone-color{position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;}
@media (forced-colors:active),(prefers-contrast:more){.pc-dynamic-halftone{display:none!important}}
</style>
