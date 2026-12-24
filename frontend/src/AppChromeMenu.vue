<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
// A slim native-style application/account menu. The parent owns all actual
// actions and authentication. The existing StaggeredMenu transition handles
// material geometry; this component only positions a real live menu and
// keeps its focus/outside lifecycle local.
import {nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import PopupMotionTransition from './ControlPopupTransition.vue'
import './actionMenuShape.css'
const p=defineProps({open:Boolean,anchor:Object,items:{type:Array,required:true},id:{type:String,required:true},label:{type:String,required:true},header:Object})
const emit=defineEmits(['dismiss','run'])
const panel=ref(null),placement=ref({left:'8px',top:'8px',right:'auto',bottom:'auto',maxHeight:'calc(100% - 16px)'})
const lifetime=new AbortController()
function place(){
 const target=panel.value,anchor=p.anchor,shell=anchor?.closest('.pc-shell')
 if(!p.open||!target||!anchor?.isConnected||!shell)return
 const bounds=shell.getBoundingClientRect(),opener=anchor.getBoundingClientRect(),box=target.getBoundingClientRect()
 if(!bounds.width||!bounds.height||!opener.width)return
 const margin=8,gap=6,below=Math.max(0,bounds.bottom-opener.bottom-gap-margin),above=Math.max(0,opener.top-bounds.top-gap-margin)
 // prefer the side indicated by the real opener; switch only when available
 // height is insufficient. Neither compact nor wide layouts leave the HWND.
 const list=target.querySelector('.pc-chrome-menu-list')
 const natural=Math.max(box.height,box.height-(list?.clientHeight||0)+(list?.scrollHeight||0))
 const preferredBelow=opener.top+bounds.height*.5<bounds.bottom
 const down=preferredBelow?(below>=natural||below>=above):!(above>=natural||above>=below)
 const available=Math.max(32,down?below:above),height=Math.min(natural,available)
 const x=Math.max(margin,Math.min(opener.left-bounds.left,bounds.width-box.width-margin))
 const y=down?opener.bottom-bounds.top+gap:opener.top-bounds.top-gap-height
 placement.value={top:Math.max(margin,y)+'px',left:x+'px',right:'auto',bottom:'auto',maxHeight:available+'px'}
}
function controls(){return [...panel.value?.querySelectorAll('button:not(:disabled)')||[]]}
function dismiss(restore=false){if(p.open)emit('dismiss',restore)}
function key(e){
 if(!p.open||e.defaultPrevented||e.isComposing)return
 if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();dismiss(true);return}
 if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
 const items=controls();if(!items.length)return
 e.preventDefault();e.stopPropagation()
 const i=items.indexOf(document.activeElement)
 items[(e.key==='Home'?0:e.key==='End'?items.length-1:i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus({preventScroll:true})
}
function outside(e){
 if(p.open&&!panel.value?.contains(e.target)&&!p.anchor?.contains?.(e.target))dismiss(false)
}
function focusOut(e){if(p.open&&e.relatedTarget&&!panel.value?.contains(e.relatedTarget)&&!p.anchor?.contains?.(e.relatedTarget))dismiss(false)}
function choose(item){if(p.open&&!item.disabled)emit('run',item.key)}
watch(()=>p.open,async open=>{
 if(!open)return
 await nextTick();if(!p.open)return
 place();controls()[0]?.focus({preventScroll:true})
},{flush:'post'})
onMounted(()=>{
 document.addEventListener('pointerdown',outside,{capture:true,signal:lifetime.signal})
 window.addEventListener('blur',()=>dismiss(false),{signal:lifetime.signal})
 window.addEventListener('resize',place,{passive:true,signal:lifetime.signal})
})
onBeforeUnmount(()=>lifetime.abort())
</script>
<template>
 <PopupMotionTransition stagger :anchor="anchor" :prepare="place">
  <nav v-if="open" ref="panel" :id="id" class="navbar pc-app-menu pc-chrome-menu pc-staggered-popup" :style="placement" data-pc-transition data-pc-glass-reactive role="menu" :aria-label="label" @keydown="key" @focusout="focusOut"><FloatingGlassPlane/>
   <div class="pc-action-sheets" aria-hidden="true"><i></i><i></i></div>
   <div class="pc-action-face">
    <i class="pc-action-coat" aria-hidden="true"></i>
    <div v-if="header" class="pc-chrome-menu-header" role="presentation">
     <strong>{{header.name}}</strong><span>{{header.subtitle}}</span>
    </div>
    <div class="cmd-actions-list pc-chrome-menu-list" role="presentation">
     <button v-for="item in items" :key="item.key" class="nav-btn" role="menuitem" type="button" :disabled="item.disabled" :data-menu-action="item.key" :data-menu-divider="item.divider?'':undefined" @click="choose(item)">
      <component :is="item.icon" :size="15" :stroke-width="1.7" aria-hidden="true"/>
      <span class="pc-action-label-line"><span class="pc-action-label">{{item.label}}</span></span>
     </button>
    </div>
   </div>
  </nav>
 </PopupMotionTransition>
</template>
<style>
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu {
 position:absolute;z-index:45;width:min(230px,calc(100% - 16px));max-width:calc(100% - 16px);
 display:flex;align-items:stretch;overflow:hidden;padding:5px;border:1px solid var(--pc-stroke-edge);gap:0;
 background:var(--pc-fill-popover,var(--pc-solid-popover));color:var(--pc-ink);box-shadow:var(--pc-shadow-popover);border-radius:var(--pc-radius-popover);
}
.pc-chrome-menu .pc-action-face{flex:1;min-width:0;width:100%}
.pc-chrome-menu .pc-chrome-menu-list{padding:0;min-height:0;overflow:auto;scrollbar-width:thin}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn {
 min-height:32px;height:auto;width:100%;margin:0;padding:5px 8px;display:flex;align-items:center;justify-content:flex-start;
 gap:8px;font:var(--pc-type-meta);background:transparent;color:inherit;border:0;border-radius:var(--pc-radius-control);
}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn[data-menu-divider]{margin-top:5px;box-shadow:0 -1px 0 var(--pc-stroke-subtle)}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn svg{flex:none}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn span {position:static;width:auto;height:auto;min-width:0;overflow:hidden;clip-path:none;white-space:nowrap;text-overflow:ellipsis;text-align:start}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn:disabled{opacity:.52}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn:is(:hover,:focus-visible):not(:disabled){background:var(--pc-fill-selected);color:var(--pc-ink)}
.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn:focus-visible{outline:2px solid var(--pc-focus-visible);outline-offset:-2px}
.pc-chrome-menu-header{display:grid;gap:3px;padding:8px 8px 9px;margin:0 2px 3px;border-bottom:1px solid var(--pc-stroke-subtle);min-width:0}
.pc-chrome-menu-header strong{font:var(--pc-type-row);font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pc-chrome-menu-header span{font:var(--pc-type-meta);color:var(--pc-ink-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media(forced-colors:active){.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu{border:1px solid CanvasText;background:Canvas;color:CanvasText}.pc-shell.shell .navbar.pc-app-menu.pc-chrome-menu .nav-btn:focus-visible{outline-color:Highlight}}
</style>
