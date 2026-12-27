<script setup>
import {ref,onMounted} from 'vue'
import {GlassFilter as WxperiaGlassFilter} from '@wxperia/liquid-glass-vue'
import './liquidGlassControls.css'
import {glassOpticDefaults} from './personalization.js'
import {glassFilterRoles,opticalScale,supportsGlassOptics,fitWxperiaOptics} from './glassOptics.js'
defineProps({shared:Boolean,refraction:{type:Number,default:glassOpticDefaults.glassRefraction}})
const capable=ref(false)
// Refraction zero is an identity lens, not a different material.
onMounted(()=>{
 capable.value=supportsGlassOptics()
 // Native-specific compositor policy can distinguish WebView2 without
 // sniffing Chromium; accessibility and opacity opt-outs remain in CSS.
 if(window.__TAURI__)document.documentElement.dataset.pcNativeWebview='true'
})
</script>
<template>
  <!-- Stable official filter definitions per WebView. Keep them mounted
       across hidden/game, settings and menu changes. No canvas map,
       shader worker, or per-component duplicate definition. -->
  <template v-if="shared&&capable">
    <WxperiaGlassFilter v-for="role in glassFilterRoles" :key="role.id" @vue:mounted="vnode=>fitWxperiaOptics(vnode.el,role)"
      :id="role.id" class="glass-defs wxperia-glass-defs"
      :data-pc-glass-ready="capable?'true':'false'"
      :data-pc-wxperia-ready="capable?'true':'false'"
      :mode="role.mode" :displacement-scale="opticalScale(role.strength,refraction)"
      :aberration-intensity="opticalScale(role.aberration,refraction)" :width="0" :height="0" shader-map-url="" />
  </template>
  <span v-else-if="!shared" class="glass-lens pc-wxperia-plane pc-wxperia-preview-plane" aria-hidden="true">
    <span class="glass__warp pc-wxperia-warp"/>
  </span>
</template>
<style scoped>
:deep(.wxperia-glass-defs){position:absolute;width:0;height:0;pointer-events:none;overflow:hidden}
</style>
