<script setup>
import {ref,onMounted,computed} from 'vue'
import {GlassFilter as WxperiaGlassFilter} from '@wxperia/liquid-glass-vue'
import './liquidGlassControls.css'
import {glassOpticDefaults} from './personalization.js'
import {glassFilterRoles,opticalScale,supportsGlassOptics} from './glassOptics.js'
const p=defineProps({shared:Boolean,refraction:{type:Number,default:glassOpticDefaults.glassRefraction}})
const capable=ref(false)
const ready=computed(()=>capable.value&&opticalScale(1,p.refraction)>0)
onMounted(()=>{
 capable.value=supportsGlassOptics()
 // The external Windows overlay hook can fail on animated nested optical
 // compositor surfaces. Native arc remains a simple translucent material.
 if(window.__TAURI__)document.documentElement.dataset.pcNativeWebview='true'
})
</script>
<template>
  <!-- Four stable official filter definitions per WebView. Keep them mounted
       across theme, hidden/game, settings and menu changes. No canvas map,
       shader worker, or per-component duplicate definition. -->
  <template v-if="shared&&capable">
    <WxperiaGlassFilter v-for="role in glassFilterRoles" :key="role.id"
      :id="role.id" class="glass-defs wxperia-glass-defs"
      :data-pc-glass-ready="ready?'true':'false'"
      :data-pc-wxperia-ready="ready?'true':'false'"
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
