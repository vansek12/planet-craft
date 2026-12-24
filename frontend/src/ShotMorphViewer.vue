<script setup>
import {computed,ref,onMounted,onBeforeUnmount} from 'vue'
import {ChevronLeft,ChevronRight,X} from 'lucide-vue-next'
import {shotNeighbor} from './shotMorph.js'
import MorphImage from './MorphImage.vue'

const props=defineProps({shot:{type:Object,required:true},items:{type:Array,required:true},lang:{type:String,default:'ru'},motion:{type:String,default:'full'},paused:Boolean})
const emit=defineEmits(['select','close'])
const dialog=ref(null),close=ref(null)
let focusOrigin
const ru=computed(()=>props.lang!=='en'),index=computed(()=>props.items.findIndex(s=>s===props.shot||s.name===props.shot?.name))
function choose(step){const item=shotNeighbor(props.items,props.shot,step);if(item){emit('select',item)}}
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
onMounted(()=>{focusOrigin=document.activeElement;close.value?.focus({preventScroll:true})})
onBeforeUnmount(()=>{if(focusOrigin?.isConnected)focusOrigin.focus?.({preventScroll:true})})
</script>
<template>
 <div ref="dialog" class="modal-back shot-morph-dialog" role="dialog" aria-modal="true" :aria-label="ru?'Просмотр снимков':'Screenshot viewer'" @click.self="emit('close')" @keydown="key">
   <div class="shot-morph-viewer">
     <MorphImage class="shot-morph-image" :src="shot.data_url" :alt="shot.name" :motion="motion" :paused="paused" :unavailable="ru?'Не удалось открыть снимок':'Could not display screenshot'" />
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
.shot-morph-tools {display:flex;align-items:center;gap:6px;min-width:0;}
.shot-morph-tools .btn {flex:none;}
.shot-morph-caption {min-width:0;margin-inline-end:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;}
.shot-morph-tools small {color:var(--pc-ink-secondary,var(--color-secondary));font-variant-numeric:tabular-nums;white-space:nowrap;}
</style>
