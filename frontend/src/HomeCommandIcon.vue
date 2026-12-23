<script setup>
// Compact two-tone symbols stay distinct even without colour: spines, compass, package, sliders.
import {useId} from 'vue'
defineProps({name:{type:String,required:true},color:String})
const paint='pc-home-symbol-'+useId().replace(/[^a-zA-Z0-9-]/g,'')
</script>
<template>
 <span class="cmd-tile home-symbol" :data-symbol="name" :style="color?{'--instance-color':color}:undefined" aria-hidden="true">
  <svg width="26" height="26" viewBox="0 0 28 28" fill="none" focusable="false">
   <defs><linearGradient :id="paint" x1="4" y1="2" x2="24" y2="28" gradientUnits="userSpaceOnUse"><stop stop-color="var(--symbol-hi)"/><stop offset="1" stop-color="var(--symbol-lo)"/></linearGradient></defs>
   <rect x="1" y="1" width="26" height="26" rx="7.5" :fill="'url(#'+paint+')'"/>
   <rect x="1.5" y="1.5" width="25" height="25" rx="7" stroke="white" stroke-opacity=".14"/>
   <g v-if="name==='library'">
    <rect x="6.5" y="7" width="3.3" height="14.2" rx="1.1" fill="#F2F1FF"/><rect x="11.5" y="8.5" width="3.2" height="12.7" rx="1" fill="#CEC9FF"/>
    <path d="m16 8.3 2.4-.7a.8.8 0 0 1 1 .5l3 11.6a.8.8 0 0 1-.5 1l-2.4.6a.8.8 0 0 1-1-.5L15.5 9.3a.8.8 0 0 1 .5-1Z" fill="#F4E3FF"/><path d="M7.1 10.1h2.1M7.1 18.3h2.1m3-6h1.9" stroke="#766FA8" stroke-linecap="round"/>
   </g>
   <g v-else-if="name==='catalog'">
    <circle cx="14" cy="14" r="8" fill="#193D65" fill-opacity=".72" stroke="#D3EFFF" stroke-width="1.45"/><circle cx="14" cy="14" r="6.2" stroke="#C1E5FC" stroke-opacity=".38" stroke-width=".75"/>
    <path d="m18.7 8.6-2.9 7.3-6.5 3.5 2.9-7.3 6.5-3.5Z" fill="#E0F5FF"/><path d="m18.7 8.6-2.9 7.3-3.6-3.8 6.5-3.5Z" fill="#F5B59A"/>
   </g>
   <g v-else-if="name==='create'">
    <path d="m6.8 10.5 6.5-3.6 6.5 3.6-6.5 3.9-6.5-3.9Z" fill="#E4F9CA"/><path d="m6.8 12 5.7 3.3v6.2l-5.7-3.2V12Z" fill="#AEDAC0"/><path d="m14 15.3 5.8-3.3v6.2L14 21.5v-6.2Z" fill="#7AB69D"/><circle cx="20.6" cy="19.3" r="4.3" fill="#246453"/><path d="M20.6 17v4.6m-2.3-2.3h4.6" stroke="#EDFFF4" stroke-width="1.6" stroke-linecap="round"/>
   </g>
   <g v-else-if="name==='instance'"><path d="m6.4 10 7.6-4.1 7.6 4.1-7.6 4.2L6.4 10Z" fill="#F2F1EE"/><path d="m6.4 11.6 6.8 3.8v7l-6.8-3.8v-7Z" fill="#C5CED3"/><path d="m14.8 15.4 6.8-3.8v7l-6.8 3.8v-7Z" fill="#A4B3B7"/><path d="m10.5 8 7.5 4" stroke="#718195" stroke-opacity=".55" stroke-width=".8"/></g>
   <g v-else>
    <path d="M6.7 9h14.6M6.7 14h14.6M6.7 19h14.6" stroke="#F0DBBE" stroke-opacity=".9" stroke-width="1.65" stroke-linecap="round"/><rect x="9.2" y="6.6" width="4.4" height="4.8" rx="1.6" fill="#FFE1AE" stroke="#75553C" stroke-width=".9"/><rect x="15.5" y="11.6" width="4.4" height="4.8" rx="1.6" fill="#FFF2DC" stroke="#75553C" stroke-width=".9"/><rect x="10.6" y="16.6" width="4.4" height="4.8" rx="1.6" fill="#EABF9C" stroke="#75553C" stroke-width=".9"/>
   </g>
  </svg>
 </span>
</template>
<style scoped>
.home-symbol {display:inline-flex;align-items:center;justify-content:center;flex:none;background:none;box-shadow:none;--symbol-hi:#978373;--symbol-lo:#54453D}
.home-symbol[data-symbol=library]{--symbol-hi:#8876CA;--symbol-lo:#4F4886}
.home-symbol[data-symbol=catalog]{--symbol-hi:#5E9CD0;--symbol-lo:#315C85}
.home-symbol[data-symbol=create]{--symbol-hi:#579779;--symbol-lo:#345E50}
.home-symbol[data-symbol=instance]{--symbol-hi:color-mix(in srgb,var(--instance-color,#6A8974) 70%,#ABB5C1);--symbol-lo:color-mix(in srgb,var(--instance-color,#6A8974) 60%,#24232A)}
.home-symbol svg{display:block;width:100%;height:100%;overflow:visible}
@media(forced-colors:active){.home-symbol svg{forced-color-adjust:none}.home-symbol{outline:1px solid CanvasText;border-radius:6px}}
</style>
