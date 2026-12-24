<script setup>
import {computed,ref,onMounted,onBeforeUnmount,watch} from 'vue'
import {launchActionLabel,launchVisual} from './launcherHome.js'
import {morphInteraction,cancelInteraction} from './interactionMotion.js'
import LaunchMotionMark from './LaunchMotionMark.vue'
const p=defineProps({build:{type:Object,required:true},ru:Boolean,preview:Boolean})
const root=ref(null),label=computed(()=>launchActionLabel(p.build,p.ru,true))
const key=computed(()=>[p.build.id,p.build.launchOperation||'',p.build.launchPhase||'idle',launchVisual(p.build),label.value].join(':'))
function update(){if(p.preview)return;morphInteraction(root.value,key.value,{kind:'launch',profile:'compact',scale:true})}
onMounted(update);watch(key,update,{flush:'post'});onBeforeUnmount(()=>cancelInteraction(root.value))
</script>
<template><span ref="root" class="launch-action-copy"><LaunchMotionMark :build="build" :size="16"/><span>{{label}}</span></span></template>
<style scoped>.launch-action-copy{display:inline-flex;align-items:center;justify-content:center;gap:.375rem;min-width:0;white-space:nowrap}</style>
