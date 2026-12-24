<script setup>
import {ref,watch,nextTick,onMounted,onBeforeUnmount} from 'vue'
import {SHOT_DURATION,shotProgress,canMeltShot,createShotRenderer} from './shotMorph.js'

// Both surfaces share a single on-demand path. The stable frame is an ordinary
// native-resolution image: no disguised placeholder, continuous RAF or autoplay.
const props=defineProps({src:String,alt:{type:String,default:''},fit:{type:String,default:'contain'},motion:{type:String,default:'full'},paused:Boolean,unavailable:{type:String,default:''}})
const viewport=ref(null),canvas=ref(null),photo=ref(null),nextPhoto=ref(null)
const shown=ref(props.src),cross=ref(null),mode=ref('static'),failed=ref(false)
let renderer=null,gpuFailed=false,usedCanvas=false,disposed=false,token=0,frame=0,pendingAnim=null,pendingImage=null
let reduce,forced,contrast,observer,policyObserver,lastBox='',fallbackTimer=0
function allowed(){
 const state=document.documentElement.dataset
 return state.pcMorphImageEnabled!=='false'&&canMeltShot({motion:props.motion,paused:props.paused||state.paused==='true'||state.effectsPaused==='true'||state.pcInactive==='true',hidden:document.hidden,reduce:reduce?.matches,contrast:forced?.matches||contrast?.matches})
}
function abandonDecode(){
 const image=pendingImage;pendingImage=null
 if(image)image.removeAttribute('src')
}
function hideCanvas(){if(canvas.value)canvas.value.style.display='none'}
function stopTime(){if(frame)cancelAnimationFrame(frame);frame=0;clearTimeout(fallbackTimer);fallbackTimer=0;const a=pendingAnim;pendingAnim=null;if(a){a.onfinish=null;a.cancel()}}
function show(target){stopTime();hideCanvas();renderer?.reset();mode.value='static';cross.value=null;failed.value=false;shown.value=target}
function snap(){++token;abandonDecode();show(props.src)}
function policy(){if(!allowed()&&(mode.value!=='static'||pendingImage||shown.value!==props.src))snap()}
function lose(){gpuFailed=true;hideCanvas();renderer?.dispose();renderer=null;snap()}
function contextLost(e){e.preventDefault();if(!disposed)lose()}
async function change(target){
 const version=++token;abandonDecode()
 const speed=Math.max(.5,Math.min(1.5,Number(document.documentElement.dataset.pcEffectSpeed)||1)),duration=SHOT_DURATION/speed
 if(!target||target===shown.value&&mode.value==='static'){show(target);return}
 if(!allowed()||!photo.value?.complete||!photo.value.naturalWidth){show(target);return}
 const incoming=new Image();pendingImage=incoming;incoming.src=target
 try{await incoming.decode()}catch{if(version===token&&!disposed)show(target);return}
 finally{if(pendingImage===incoming)pendingImage=null}
 if(disposed||version!==token)return
 if(!allowed()||!viewport.value){show(target);return}
 const rect=viewport.value.getBoundingClientRect()
 // While loading the next image we keep the current content on screen. An
 // interrupted GPU transition supplies its visible composite as the new start.
 stopTime()
 if(!gpuFailed){
   try{
     renderer??=createShotRenderer(canvas.value);usedCanvas=true
     if(renderer?.begin(photo.value,incoming,rect.width,rect.height,window.devicePixelRatio,props.fit)){
       cross.value=null;mode.value='melt'
       const start=performance.now();let last=start
       const step=now=>{
         frame=0
         if(disposed||!allowed()){if(!disposed)snap();return}
         const elapsed=now-start
         if(elapsed>=duration){show(target);return}
         if(now-last>=1000/45-1){
           if(!renderer?.draw(shotProgress(elapsed*speed))){lose();return}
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
 const a=el.animate([{opacity:0},{opacity:1}],{duration:240/speed,easing:'ease-in-out',fill:'both'})
 pendingAnim=a
 const done=()=>{if(!disposed&&pendingAnim===a)show(target)}
 a.onfinish=done;fallbackTimer=setTimeout(done,320/speed)
}
function contextRestored(){if(!disposed)gpuFailed=false}
watch(()=>props.src,change,{flush:'post'})
watch(()=>[props.motion,props.paused],policy,{flush:'post'})
onMounted(()=>{
 reduce=matchMedia('(prefers-reduced-motion: reduce)');forced=matchMedia('(forced-colors: active)');contrast=matchMedia('(prefers-contrast: more)')
 for(const m of [reduce,forced,contrast])m.addEventListener('change',policy)
 document.addEventListener('visibilitychange',policy)
 policyObserver=new MutationObserver(policy)
 policyObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-pc-morph-image-enabled','data-paused','data-effects-paused','data-pc-inactive']})
 observer=new ResizeObserver(([entry])=>{
   const box=entry?.contentRect;if(!box)return
   const size=Math.round(box.width)+'x'+Math.round(box.height)
   if(lastBox&&lastBox!==size&&mode.value!=='static')snap()
   lastBox=size
 })
 observer.observe(viewport.value)
})
onBeforeUnmount(()=>{
 disposed=true;++token;abandonDecode();stopTime()
 // A modal's outgoing Vue DOM can remain for paint. Hide GPU synchronously
 // before WebGL loss (the v-show teardown must not reveal a sad canvas).
 if(viewport.value)viewport.value.dataset.shotRetired='true'
 hideCanvas();observer?.disconnect();policyObserver?.disconnect()
 for(const m of [reduce,forced,contrast])m?.removeEventListener('change',policy)
 document.removeEventListener('visibilitychange',policy)
 if(renderer){renderer.dispose();renderer=null}
 if(usedCanvas)canvas.value?.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
})
</script>
<template>
 <div ref="viewport" class="pc-morph-image" :data-shot-mode="mode" :data-fit="fit">
   <img ref="photo" :src="shown" :alt="alt" :class="{'gpu-cover':mode==='melt'||failed}" draggable="false" @load="failed=false" @error="failed=true">
   <canvas ref="canvas" v-show="mode==='melt'" aria-hidden="true" width="1" height="1" @webglcontextlost="contextLost" @webglcontextrestored="contextRestored" />
   <img v-if="cross" ref="nextPhoto" class="shot-cross" :src="cross" alt="" aria-hidden="true">
   <span v-if="failed&&mode==='static'&&unavailable" class="shot-no-image" role="status">{{unavailable}}</span>
 </div>
</template>
<style scoped>
.pc-morph-image {position:relative;overflow:hidden;}
.pc-morph-image img,.pc-morph-image canvas {display:block;position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;}
.pc-morph-image[data-fit="cover"] img {object-fit:cover;}
 .pc-morph-image .gpu-cover {opacity:0;}
 .pc-morph-image[data-shot-retired] canvas{display:none!important}
 .pc-morph-image[data-shot-retired][data-shot-mode=melt] img.gpu-cover{opacity:1}
.shot-no-image {position:absolute;inset:0;display:grid;place-items:center;background:var(--surface-1);font-size:13px;}
</style>
