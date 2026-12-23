<script setup>
// Launch visuals are derived from the existing operation and confirmed JVM phase.
// This component never starts work, waits for a tween, or invents completion.
import {computed} from 'vue'
import {CirclePlay,Square,LoaderCircle} from 'lucide-vue-next'
import {launchVisual} from './launcherHome.js'
const p=defineProps({build:{type:Object,required:true},size:{type:Number,default:15}})
const visual=computed(()=>launchVisual(p.build))
const glyph=computed(()=>visual.value==='waiting'?LoaderCircle:visual.value==='idle'?CirclePlay:Square)
</script>
<template>
 <span class="launch-motion-mark" :data-launch-visual="visual" :data-launch-phase="build.launchPhase||'idle'" aria-hidden="true">
  <component :is="glyph" :size="size" :stroke-width="1.8" :class="{'spin':visual==='waiting'}"/>
 </span>
</template>
<style scoped>
.launch-motion-mark{display:inline-grid;place-items:center;flex:none;line-height:0}
.launch-motion-mark[data-launch-phase=running]{color:inherit}
</style>
