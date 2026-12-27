<script setup>
import {Play} from 'lucide-vue-next'
</script>
<template>
 <span aria-hidden="true" class="pc-chromatic-play pc-glow-sample"><Play :size="12"/></span>
</template>
<style scoped>
:global(.cc-form-row>.cc-field:has(>.pc-glow-sample)){flex-direction:row;align-items:center;gap:.8rem;flex-shrink:0}
.pc-glow-sample{display:inline-grid;place-items:center;flex:none;width:3.2rem;height:1.55rem;margin:4px 0 7px;pointer-events:none}
.pc-glow-sample::before,.pc-glow-sample::after{animation:none!important}
</style>
