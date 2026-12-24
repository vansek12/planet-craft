<script setup>
import {Copy} from 'lucide-vue-next'
defineProps({detail:{type:String,required:true},lang:String})
const emit=defineEmits(['copy'])
</script>
<template>
 <details v-if="detail" class="pc-technical-details">
  <summary>{{lang==='ru'?'Технические сведения':'Technical details'}}</summary>
  <pre>{{detail}}</pre>
  <button type="button" class="btn sm" @click.stop="emit('copy',detail)"><Copy :size="13" aria-hidden="true"/>{{lang==='ru'?'Скопировать диагностику':'Copy diagnostics'}}</button>
 </details>
</template>
<style>
.pc-technical-details{min-width:0;max-width:100%;margin-top:.35rem;color:var(--pc-ink-muted);font:var(--pc-type-meta);overflow-wrap:anywhere}
.pc-technical-details>summary{cursor:pointer;line-height:1.55}.pc-technical-details>summary:focus-visible{outline:2px solid var(--pc-focus-visible);outline-offset:1px}
.pc-technical-details>pre{white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal;max-width:100%;max-height:min(9rem,28vh);overflow:auto;background:var(--pc-fill-control);border:1px solid var(--pc-stroke-subtle);border-radius:var(--pc-radius-control);padding:.5rem;margin:.35rem 0;color:var(--pc-ink);font:400 .78rem/1.45 ui-monospace,Consolas,monospace;user-select:text}
.pc-technical-details .btn{font:var(--pc-type-meta);gap:.25rem}
.pc-notification-body{flex:1;min-width:0;overflow-wrap:anywhere}
.pc-shell.shell .toasts .toast.error{align-items:flex-start}
</style>
