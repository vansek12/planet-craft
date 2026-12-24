<script setup>
// A standing, paint-only viewport inside the EXISTING popup. The positioned
// seat occupies no document flow; the sticky clip remains fixed when the
// existing menu itself scrolls. No scroll listeners, cloned content, extra
// SVG definitions or animation of optical properties.
import {ref,onMounted,onBeforeUnmount} from 'vue'
defineProps({as:{type:String,default:'span'}})
const seat=ref(null)
let resize,mutations,frame=0,alive=true,host,readyFrame=0
function measure(){
 frame=0;const node=seat.value;if(!alive||!node||!host?.isConnected||host.ownerDocument.hidden)return
 const w=host.clientWidth,h=host.clientHeight
 if(!w||!h)return
 // Discard the previous seat extent before reading natural scrollHeight so
 // a shortened menu is never held open by its previous optical viewport.
 node.style.height='0px'
 node.style.setProperty('--pc-floating-view-height','0px')
 const extent=Math.max(h,host.scrollHeight)
 node.style.width=w+'px';node.style.height=extent+'px'
 node.style.setProperty('--pc-floating-view-height',h+'px')
}
function queue(){if(alive&&!frame)frame=requestAnimationFrame(measure)}
function settle(){
 if(!alive||!host)return
 const animations=host.getAnimations?.()||[]
 const active=animations.filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getTiming().iterations))
 if(active.length){Promise.allSettled(active.map(a=>a.finished)).then(()=>{if(alive)readyFrame=requestAnimationFrame(settle)});return}
 seat.value?.setAttribute('data-pc-floating-ready','true');queue()
}
onMounted(()=>{
 host=seat.value?.parentElement;if(!host)return
 resize=typeof ResizeObserver==='function'?new ResizeObserver(queue):null;resize?.observe(host)
 mutations=typeof MutationObserver==='function'?new MutationObserver(queue):null
 mutations?.observe(host,{childList:true,subtree:true,characterData:true})
 host.ownerDocument.fonts?.ready.then(queue,()=>{})
 queue()
 // A Vue popup begins its WAAPI transition after placement/nextTick. Wait
 // for the original geometrical transition before enabling the optical graph.
 readyFrame=requestAnimationFrame(()=>{if(alive)readyFrame=requestAnimationFrame(settle)})
})
onBeforeUnmount(()=>{alive=false;resize?.disconnect();mutations?.disconnect();cancelAnimationFrame(frame);cancelAnimationFrame(readyFrame)})
</script>
<template>
 <component :is="as" ref="seat" class="pc-wxperia-floating-seat" aria-hidden="true" role="presentation">
  <span class="pc-wxperia-floating-plane"><span class="pc-wxperia-floating-warp"></span></span>
 </component>
</template>
