<script setup>
import {onMounted,onBeforeUnmount,ref,watch} from 'vue'
import {morphInteraction,cancelInteraction} from './interactionMotion.js'
const props=defineProps({active:Boolean})
const knob=ref(null)
function animate(){if(knob.value)morphInteraction(knob.value,props.active,{kind:'state',profile:'control',scale:false})}
onMounted(animate)
watch(()=>props.active,animate,{flush:'post'})
onBeforeUnmount(()=>cancelInteraction(knob.value))
</script>
<template><span ref="knob" class="cc-switch-thumb" data-pc-shared-kind="surface" :class="{active}" aria-hidden="true"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span></span></template>
