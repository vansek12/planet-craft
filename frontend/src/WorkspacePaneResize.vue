<script setup>
import {onBeforeUnmount,ref} from 'vue'
const p=defineProps({width:{type:Number,required:true},min:{type:Number,default:240},max:{type:Number,required:true},label:{type:String,required:true}})
const emit=defineEmits(['preview','commit'])
const handle=ref(null)
let drag=null
const bound=n=>Math.round(Math.max(p.min,Math.min(p.max,n)))
function start(e){
  if(e.button!==0||p.max<=p.min)return
  e.preventDefault();handle.value?.focus({preventScroll:true})
  const el=e.currentTarget,scale=el.getBoundingClientRect().width/Math.max(1,el.offsetWidth)
  drag={id:e.pointerId,x:e.clientX,width:p.width,scale:scale||1,value:p.width}
  el.setPointerCapture?.(e.pointerId)
}
function move(e){
  if(!drag||drag.id!==e.pointerId)return
  drag.value=bound(drag.width+(drag.x-e.clientX)/drag.scale);emit('preview',drag.value)
}
function stop(e,commit){
  if(!drag||e&&drag.id!==e.pointerId)return
  const prior=drag;drag=null
  if(commit)emit('commit',prior.value);else emit('preview',null)
  try{if(handle.value?.hasPointerCapture?.(prior.id))handle.value.releasePointerCapture(prior.id)}catch{}
}
function key(e){
  if(e.ctrlKey||e.altKey||e.metaKey)return
  const step=e.shiftKey?24:8
  const next={ArrowLeft:p.width+step,ArrowRight:p.width-step,Home:p.min,End:p.max}[e.key]
  if(next==null)return
  e.preventDefault();e.stopPropagation();emit('commit',bound(next))
}
onBeforeUnmount(()=>stop(null,false))
</script>
<template>
  <div ref="handle" class="pc-pane-resize" role="separator" aria-orientation="vertical" tabindex="0"
    :aria-label="label" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="width" :aria-valuetext="width+' px'"
    @pointerdown="start" @pointermove="move" @pointerup="stop($event,true)" @pointercancel="stop($event,false)" @lostpointercapture="stop($event,false)" @keydown="key"/>
</template>
<style>
.pc-pane-resize{min-width:8px;width:8px;height:100%;position:relative;cursor:col-resize;touch-action:none;background:transparent;z-index:3;outline:none}
.pc-pane-resize::after{content:"";position:absolute;inset:10% auto 10% 3px;width:1px;border-radius:1px;background:color-mix(in srgb,var(--pc-ink,currentColor) 8%,transparent)}
.pc-pane-resize:hover::after,.pc-pane-resize:focus-visible::after{width:2px;background:var(--pc-focus-visible,var(--color-brand));opacity:.85}
@media(forced-colors:active){.pc-pane-resize:focus-visible::after{background:Highlight}}
</style>
