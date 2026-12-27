<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import {computed,nextTick,onBeforeUnmount,onMounted,ref} from 'vue'
import {Check,ChevronsUpDown} from 'lucide-vue-next'
import ControlPopupTransition from './ControlPopupTransition.vue'
import {plainControlKey} from './controlFieldUtils.js'
const props=defineProps({id:{type:String,required:true},modelValue:{type:[String,Number],required:true},options:{type:Array,required:true},label:{type:String,required:true},settingKey:String})
const emit=defineEmits(['update:modelValue'])
const trigger=ref(null),list=ref(null),open=ref(false),idx=ref(0),css=ref({})
const valueLabel=computed(()=>props.options.find(o=>o.value===props.modelValue)?.label||'')
const events=new AbortController()
function arrange(){
 const r=trigger.value?.getBoundingClientRect();if(!r)return
 const gap=4,pad=8,preferred=Math.min(250,110+r.width*.6),width=Math.min(innerWidth-2*pad,Math.max(r.width,preferred))
 const left=Math.max(pad,Math.min(innerWidth-width-pad,r.right-width)),below=innerHeight-r.bottom-gap-pad,above=r.top-gap-pad
 const up=below<Math.min(props.options.length*31+12,130)&&above>below
 css.value={'--pc-menu-origin':up?'bottom right':'top right','--pc-menu-offset':up?'4px':'-4px',position:'fixed',width:width+'px',left:left+'px',top:up?'auto':(r.bottom+gap)+'px',bottom:up?(innerHeight-r.top+gap)+'px':'auto',maxHeight:Math.min(290,Math.max(52,up?above:below))+'px'}
}
function show(){if(open.value)return;idx.value=Math.max(0,props.options.findIndex(o=>o.value===props.modelValue));arrange();open.value=true
 nextTick(()=>list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))
}
function close(focus=false){open.value=false;if(focus)nextTick(()=>trigger.value?.focus({preventScroll:true}))}
function choose(i){const o=props.options[i];if(!o)return;emit('update:modelValue',o.value);close(true)}
function key(e){
 const n=props.options.length;if(!n||!plainControlKey(e))return
 if(e.key==='Escape'){if(open.value){e.preventDefault();e.stopPropagation();close(true)}return}
 if(e.key==='Tab'){if(open.value)close();return}
 if(e.key===' '||e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)open.value?choose(idx.value):show();return}
 const d=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0
 if(d||e.key==='Home'||e.key==='End'){e.preventDefault();if(!open.value){show();if(d)return}
 idx.value=d?(idx.value+d+n)%n:e.key==='Home'?0:n-1;nextTick(()=>list.value?.querySelectorAll('[role=option]')[idx.value]?.scrollIntoView({block:'nearest'}));return}
 if(!e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.length===1){const i=props.options.findIndex(o=>o.label.toLocaleLowerCase().startsWith(e.key.toLocaleLowerCase()));if(i>=0){e.preventDefault();if(open.value)idx.value=i;else choose(i)}}
}
function outside(e){if(open.value&&!trigger.value?.contains(e.target)&&!list.value?.contains(e.target))close()}
onMounted(()=>{document.addEventListener('pointerdown',outside,{signal:events.signal});document.addEventListener('focusin',outside,{signal:events.signal});window.addEventListener('resize',()=>{if(open.value)arrange()},{signal:events.signal});document.addEventListener('scroll',e=>{if(open.value&&!list.value?.contains(e.target))arrange()},{capture:true,signal:events.signal})})
onBeforeUnmount(()=>events.abort())
</script>
<template>
 <button ref="trigger" :id="id" class="cc-select-trigger" :data-setting-key="settingKey" data-pc-feedback type="button" role="combobox" aria-haspopup="listbox" :aria-label="label" :aria-expanded="open" :aria-controls="open?id+'-menu':undefined" :aria-activedescendant="open?id+'-opt-'+idx:undefined" @keydown="key" @click="open?close():show()"><span>{{valueLabel}}</span><ChevronsUpDown :size="13" aria-hidden="true"/></button>
 <Teleport to="body"><ControlPopupTransition :anchor="trigger">
  <ul v-if="open" ref="list" :id="id+'-menu'" class="cc-select-menu" data-pc-transition role="listbox" :aria-label="label" :style="css">
   <li v-for="(opt,i) of options" :id="id+'-opt-'+i" :key="opt.value" role="option" :aria-selected="opt.value===modelValue" :class="{pointed:idx===i}" @mousedown.prevent @mouseenter="idx=i" @click="choose(i)"><Check v-if="opt.value===modelValue" :size="13"/><span>{{opt.label}}</span></li>
   <FloatingGlassPlane as="li"/>
  </ul>
 </ControlPopupTransition></Teleport>
</template>
<style>
.cc-select-trigger{display:inline-flex;align-items:center;justify-content:space-between;gap:.65rem;min-height:1.82rem;min-width:min(4.65rem,100%);max-width:100%;padding:.2rem .4rem .2rem .58rem;border:1px solid transparent;border-radius:var(--pc-radius-control,.38rem);background:var(--cc-face);color:var(--cc-fg);text-align:left;font:var(--pc-type-meta,400 .8125rem/1.35 'Segoe UI',sans-serif)}
.cc-select-trigger:is(:hover,[aria-expanded=true]){background:color-mix(in srgb,var(--cc-face) 88%,var(--cc-fg) 12%)}.cc-select-trigger>svg{flex:none;color:var(--cc-soft);stroke-width:1.8}.cc-select-trigger>span{min-width:0;overflow-wrap:anywhere}
.cc-select-menu{z-index:1100;box-sizing:border-box;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;list-style:none;padding:.25rem;margin:0;scrollbar-width:thin;color:var(--pc-ink,var(--color-contrast));background:var(--pc-solid-popover,var(--pc-fill-popover,#303135));border:1px solid var(--pc-stroke-subtle,var(--pc-work-rule));border-radius:var(--pc-radius-popover,.72rem);box-shadow:var(--pc-shadow-popover,0 6px 22px #0005);font:var(--pc-type-meta,400 .8125rem/1.35 'Segoe UI',sans-serif)}
.cc-select-menu > [role=option]{display:grid;grid-template-columns:14px minmax(0,1fr);align-items:center;gap:.36rem;min-height:1.8rem;padding:.24rem .4rem;border-radius:.32rem;cursor:pointer}.cc-select-menu > [role=option].pointed{background:var(--pc-fill-selected,var(--pc-work-select))}.cc-select-menu > [role=option] span{grid-column:2;min-width:0;overflow-wrap:anywhere}.cc-select-menu > [role=option] svg{grid-column:1;grid-row:1;color:var(--color-brand)}
@media(prefers-reduced-motion:no-preference){
 html[data-motion=full]:not([data-paused=true]) .cc-select-menu > [role=option]{transition:background-color var(--pc-motion-hover,120ms) var(--pc-motion-ease,ease-out)}
}
@media(forced-colors:active){.cc-select-menu > [role=option].pointed{outline:1px solid Highlight}.cc-select-menu,.cc-select-trigger{border:1px solid ButtonText}}
</style>
