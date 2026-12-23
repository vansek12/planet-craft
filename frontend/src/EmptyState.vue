<script setup>
defineProps({text:{type:String,required:true},status:{type:Boolean,default:false}})
</script>
<template><div class="pc-empty-state" :role="status?'status':undefined"><slot name="icon"/><span>{{text}}</span><slot/></div></template>
<style scoped>
.pc-empty-state{display:flex;align-items:center;justify-content:center;gap:8px;min-height:54px;padding:12px 16px;color:var(--pc-ink-muted,var(--pc-muted));font:var(--pc-type-meta,400 13px/1.45 system-ui);text-align:center}
</style>