<script setup>
import {computed} from 'vue'
const p=defineProps({variant:{type:String,required:true}})
const layout=computed(()=>{
 const v=p.variant;if(v==='split')return 'split'
 if(v==='compact'||v==='list')return 'list'
 return 'tiles'
})
const count=computed(()=>p.variant==='compact'?5:p.variant==='gallery'||p.variant==='small'?6:p.variant==='large'?2:4)
const columns=computed(()=>p.variant==='gallery'||p.variant==='small'?3:p.variant==='large'?1:2)
</script>
<template>
 <svg class="cw-preview" viewBox="0 0 96 62" aria-hidden="true">
   <rect x="1" y="1" width="94" height="60" rx="8" class="canvas"/>
   <rect x="8" y="8" width="80" height="7" rx="3" class="rail"/>
   <g v-if="layout==='split'">
     <rect x="8" y="20" width="27" height="34" rx="3" class="pane"/>
     <rect x="40" y="20" width="48" height="34" rx="3" class="pane"/>
     <g v-for="(_,i) in 4" :key="i"><rect x="12" :y="25+i*7" width="4" height="4" rx="1" class="accent"/><rect x="19" :y="25+i*7" width="12" height="3" rx="1" class="copy"/></g>
     <rect x="45" y="25" width="12" height="10" rx="2" class="accent"/><rect x="61" y="26" width="20" height="4" rx="1.5" class="strong"/>
     <rect x="45" y="40" width="36" height="3" rx="1.5" class="copy"/><rect x="45" y="47" width="28" height="3" rx="1.5" class="copy"/>
   </g>
   <g v-else-if="layout==='list'">
     <g v-for="(_,i) in count" :key="i" :transform="'translate(8 '+(20+i*(variant==='compact'?7:9))+')'">
       <rect width="80" :height="variant==='compact'?5.8:7.8" rx="2.5" :class="i===0?'selected':'pane'"/>
       <rect x="3" y="1.5" :width="variant==='compact'?3:4.7" :height="variant==='compact'?3:4.7" rx="1.25" class="accent"/>
       <rect x="11" y="2.5" :width="i%2===0?39:28" height="2.4" rx="1.2" class="copy"/>
     </g>
   </g>
   <g v-else>
     <g v-for="(_,i) in count" :key="i" :transform="'translate('+(8+(i%columns)*((83)/columns))+' '+(20+Math.floor(i/columns)*18)+')'">
       <rect :width="83/columns-3" height="16" rx="2.5" :class="variant==='gallery'?'photo':'pane'"/>
       <template v-if="variant==='gallery'"><path d="M1 14 8 6 13 10 18 4 24 11V15H1Z" class="land"/></template>
       <template v-else-if="variant==='grid'"><rect x="15" y="2" width="8" height="8" rx="2" class="accent"/><rect x="9" y="12" width="20" height="2" rx="1" class="copy"/></template>
       <template v-else>
         <rect x="3" y="3" :width="columns===3?5:columns===1?13:8" height="10" rx="2" class="accent"/>
         <rect :x="columns===3?11:columns===1?19:14" y="5" :width="columns===3?10:columns===1?47:19" height="2.5" rx="1.25" class="strong"/>
         <rect :x="columns===3?11:columns===1?19:14" y="10" :width="columns===3?8:columns===1?35:15" height="2" rx="1" class="copy"/>
       </template>
     </g>
   </g>
 </svg>
</template>
<style scoped>
.cw-preview{display:block;width:100%;height:auto;color:var(--pc-ink)}
.canvas{fill:var(--pc-solid-base,var(--pc-stage));stroke:color-mix(in srgb,var(--pc-ink) 12%,transparent);}
.rail{fill:var(--pc-solid-control,var(--pc-inset))}
.pane{fill:var(--pc-solid-panel,var(--pc-solid-control))}
.selected{fill:var(--pc-fill-selected,var(--pc-solid-selected))}
.copy{fill:color-mix(in srgb,var(--pc-ink) 35%,transparent)}
.strong{fill:color-mix(in srgb,var(--pc-ink) 65%,transparent)}
.accent{fill:color-mix(in srgb,var(--pc-accent,var(--color-brand)) 65%,var(--pc-solid-control))}
.photo{fill:color-mix(in srgb,var(--pc-accent,var(--color-brand)) 25%,var(--pc-solid-control))}
.land{fill:color-mix(in srgb,var(--pc-accent,var(--color-brand)) 50%,var(--pc-solid-panel))}
@media(forced-colors:active){.accent,.selected,.land{fill:Highlight}.canvas,.pane{fill:Canvas;stroke:CanvasText}.copy,.strong{fill:CanvasText}}
</style>
