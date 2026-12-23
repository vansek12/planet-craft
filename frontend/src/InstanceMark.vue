<script setup>
import {computed,ref,watch} from 'vue'
import {Box} from 'lucide-vue-next'
const p=defineProps({instance:{type:Object,required:true},colorFor:Function,large:Boolean})
const src=computed(()=>p.instance.iconUrl||p.instance.modpack?.iconUrl||'')
const failed=ref(false)
watch(src,()=>{failed.value=false})
const tint=computed(()=>p.colorFor?.(String(p.instance.id))||'currentColor')
</script>
<template>
  <span aria-hidden="true" :data-pc-shared="'instance:'+instance.id+':icon'" class="lib-mark" :class="{'lib-mark-hero':large,'lib-mark-fallback':!src||failed}" :style="{'--instance-tint':tint}">
    <img v-if="src&&!failed" :src="src" alt="" decoding="async" @error="failed=true">
    <Box v-else :size="large?26:16" :stroke-width="1.7" />
  </span>
</template>
