<script setup>
import {computed,ref,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import {ChevronLeft,ChevronRight,X} from 'lucide-vue-next'
import {SHOT_DURATION,shotNeighbor,shotProgress,canMeltShot,createShotRenderer} from './shotMorph.js'

const props=defineProps({shot:{type:Object,required:true},items:{type:Array,required:true},lang:{type:String,default:'ru'},motion:{type:String,default:'full'},paused:Boolean})
const emit=defineEmits(['select','close'])
const viewport=ref(null),canvas=ref(null),photo=ref(null),nextPhoto=ref(null),dialog=ref(null),close=ref(null)
const shown=ref(props.shot),cross=ref(null),mode=ref('static'),failed=ref(false)
const ru=computed(()=>props.lang!=='en'),index=computed(()=>props.items.findIndex(s=>s===props.shot||s.name===props.shot?.name))
let renderer=null,gpuFailed=false,disposed=false,token=0,frame=0,direction=1,pendingAnim=null,focusOrigin
let reduce,forced,contrast,observer,lastBox='',fallbackTimer=0
function allowed(){return canMeltShot({motion:props.motion,paused:props.paused,hidden:document.hidden,reduce:reduce?.matches,contrast:forced?.matches||contrast?.matches})}
function stopTime(){if(frame)cancelAnimationFrame(frame);frame=0;clearTimeout(fallbackTimer);fallbackTimer=0;const a=pendingAnim;pendingAnim=null;if(a){a.onfinish=null;a.cancel()}}
function show(target){stopTime();renderer?.reset();mode.value='static';cross.value=null;failed.value=false;shown.value=target}
function snap(){++token;show(props.shot)}
function policy(){if(!allowed())snap()}
function choose(step){const item=shotNeighbor(props.items,props.shot,step);if(item){direction=step;emit('select',item)}}
function key(e){
 if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();emit('close');return}
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();e.stopPropagation();choose(e.key==='ArrowRight'?1:-1);return}
 if(e.key==='Tab'){
   const el=[...dialog.value.querySelectorAll('button:not(:disabled)')],n=el.length
   if(!n)return
   if(!e.shiftKey&&document.activeElement===el[n-1]){e.preventDefault();el[0].focus()}
   if(e.shiftKey&&document.activeElement===el[0]){e.preventDefault();el[n-1].focus()}
 }
}
function lose(){gpuFailed=true;renderer?.dispose();renderer=null;snap()}
function contextLost(e){e.preventDefault();if(!disposed)lose()}
async function change(target){
 const version=++token
 if(!target||target.data_url===shown.value?.data_url&&mode.value==='static'){show(target);return}
 if(!allowed()||!photo.value?.complete||!photo.value.naturalWidth){show(target);return}
 const incoming=new Image();incoming.src=target.data_url
 try{await incoming.decode()}catch{if(version===token&&!disposed)show(target);return}
 if(disposed||version!==token)return
 if(!allowed()||!viewport.value){show(target);return}
 const rect=viewport.value.getBoundingClientRect()
 // While loading the next image we keep the current content on screen. An
 // interrupted GPU transition supplies its visible composite as the new start.
 stopTime()
 if(!gpuFailed){
   try{
     renderer??=createShotRenderer(canvas.value)
     if(renderer?.begin(photo.value,incoming,rect.width,rect.height,window.devicePixelRatio,direction)){
       cross.value=null;mode.value='melt'
       const start=performance.now();let last=start
       const step=now=>{
         frame=0
         if(disposed||!allowed()){if(!disposed)snap();return}
         const elapsed=now-start
         if(elapsed>=SHOT_DURATION){show(target);return}
         if(now-last>=1000/45-1){
           if(!renderer?.draw(shotProgress(elapsed))){lose();return}
           last=now
         }
         frame=requestAnimationFrame(step)
       }
       frame=requestAnimationFrame(step);return
     }
   }catch{/* An unavailable GPU texture must never hide the user's screenshot. */}
   gpuFailed=true;renderer?.dispose();renderer=null
 }
 // No GPU: blend two ordinary decoded images once. Motion-off skips even this.
 mode.value='cross';cross.value=target
 await nextTick()
 if(disposed||version!==token)return
 const el=nextPhoto.value
 if(!el?.animate||!allowed()){show(target);return}
 const a=el.animate([{opacity:0},{opacity:1}],{duration:240,easing:'ease-in-out',fill:'both'})
 pendingAnim=a
 const done=()=>{if(!disposed&&pendingAnim===a)show(target)}
 a.onfinish=done;fallbackTimer=setTimeout(done,320)
}
watch(()=>props.shot,change,{flush:'post'})
watch(()=>[props.motion,props.paused],policy,{flush:'post'})
onMounted(()=>{
 focusOrigin=document.activeElement;close.value?.focus({preventScroll:true})
 reduce=matchMedia('(prefers-reduced-motion: reduce)');forced=matchMedia('(forced-colors: active)');contrast=matchMedia('(prefers-contrast: more)')
 for(const m of [reduce,forced,contrast])m.addEventListener('change',policy)
 document.addEventListener('visibilitychange',policy)
 observer=new ResizeObserver(([entry])=>{
   const box=entry?.contentRect;if(!box)return
   const size=Math.round(box.width)+'x'+Math.round(box.height)
   if(lastBox&&lastBox!==size&&mode.value!=='static')snap()
   lastBox=size
 })
 observer.observe(viewport.value)
})
onBeforeUnmount(()=>{
 disposed=true;++token;stopTime();observer?.disconnect()
 for(const m of [reduce,forced,contrast])m?.removeEventListener('change',policy)
 document.removeEventListener('visibilitychange',policy)
 if(renderer){renderer.dispose();canvas.value?.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();renderer=null}
 if(focusOrigin?.isConnected)focusOrigin.focus?.({preventScroll:true})
})
</script>
<template>
 <div ref="dialog" class="modal-back shot-morph-dialog" role="dialog" aria-modal="true" :aria-label="ru?'Просмотр снимков':'Screenshot viewer'" @click.self="emit('close')" @keydown="key">
   <div class="shot-morph-viewer" :data-shot-mode="mode">
     <div ref="viewport" class="shot-morph-image">
       <img ref="photo" :src="shown?.data_url" :alt="shot.name" :class="{'gpu-cover':mode==='melt'}" @load="failed=false" @error="failed=true">
       <canvas ref="canvas" v-show="mode==='melt'" aria-hidden="true" width="1" height="1" @webglcontextlost="contextLost" />
       <img v-if="cross" ref="nextPhoto" class="shot-cross" :src="cross.data_url" alt="" aria-hidden="true">
       <span v-if="failed&&mode==='static'" class="shot-no-image" role="status">{{ru?'Не удалось открыть снимок':'Could not display screenshot'}}</span>
     </div>
     <div class="shot-morph-tools">
       <span class="shot-morph-caption" aria-live="polite">{{shot.name}}</span>
       <template v-if="items.length>1&&index>=0">
         <button type="button" class="btn sm shot-step" :aria-label="ru?'Предыдущий снимок':'Previous screenshot'" @click="choose(-1)"><ChevronLeft :size="15" /></button>
         <small>{{index+1}} / {{items.length}}</small>
         <button type="button" class="btn sm shot-step" :aria-label="ru?'Следующий снимок':'Next screenshot'" @click="choose(1)"><ChevronRight :size="15" /></button>
       </template>
       <button ref="close" type="button" class="btn sm" @click="emit('close')"><X :size="14" /> {{ru?'Закрыть':'Close'}}</button>
     </div>
   </div>
 </div>
</template>
<style scoped>
.shot-morph-viewer {width:min(90vw,1024px);max-width:100%;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-content:center;color:var(--pc-ink);color-scheme:inherit;}
.shot-morph-image {height:min(78vh,calc(100dvh - 74px),720px);min-height:1px;position:relative;overflow:hidden;border-radius:var(--radius-lg,12px);background:var(--pc-fill-panel,var(--surface-1));}
.shot-morph-image img,.shot-morph-image canvas {display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;}
.shot-morph-image .gpu-cover {opacity:0;}
.shot-morph-tools {display:flex;align-items:center;gap:6px;min-width:0;}
.shot-morph-tools .btn {flex:none;}
.shot-morph-caption {min-width:0;margin-inline-end:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;}
.shot-morph-tools small {color:var(--pc-ink-secondary,var(--color-secondary));font-variant-numeric:tabular-nums;white-space:nowrap;}
.shot-no-image {position:absolute;inset:0;display:grid;place-items:center;background:var(--surface-1);font-size:13px;}
</style>
