<script setup>
import { computed } from 'vue';
import AnimatedCount from './AnimatedCount.vue';
import { ListChecks } from 'lucide-vue-next';
const p = defineProps({preview:Boolean,summary:{type:Object,required:true}, lang:{type:String,default:'en'}});
defineEmits(['open']);
const ru=computed(()=>p.lang==='ru');
const name=computed(()=>ru.value?'Задачи':'Tasks');
const title=computed(()=>[name.value,`${ru.value?'Операции':'Operations'}: ${p.summary.operations}`,`${ru.value?'Сеансы':'Sessions'}: ${p.summary.sessions}`,...(p.summary.issues?[`${ru.value?'Ошибки':'Errors'}: ${p.summary.issues}`]:[])].join(' · '));
</script>
<template>
  <button type="button" class="task-indicator" data-open-tasks :data-tip="title" :aria-label="title" @click="!preview&&$emit('open')">
    <span class="ti-glyph"><ListChecks :size="14" aria-hidden="true"/></span><span :data-pc-shared="preview?undefined:'tasks:label'">{{name}}</span>
    <span v-if="summary.count" class="ti-count"><template v-if="preview">{{summary.count}}</template><AnimatedCount v-else :value="summary.count" :lang="lang" :reserve-digits="2" :duration="140"/></span>
    <span v-if="summary.percent!=null" class="ti-pct" aria-hidden="true"><template v-if="preview">{{summary.percent}}%</template><AnimatedCount v-else :value="summary.percent" :lang="lang" progress suffix="%" :duration="140"/></span>
    <span v-if="summary.issues" class="ti-issue" aria-hidden="true">!</span>
  </button>
</template>
<style scoped>
.task-indicator {display:inline-flex;align-items:center;gap:5px;min-height:27px;padding:3px 6px;border:0;border-radius:6px;color:var(--pc-muted,var(--color-secondary));background:none;font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.ti-glyph{display:inline-grid;place-items:center;line-height:0}
.task-indicator:hover {background:var(--pc-inset,var(--surface-3));color:var(--color-contrast)}
.task-indicator:focus-visible {outline:2px solid var(--color-brand);outline-offset:1px}
.ti-count,.ti-issue {min-width:16px;line-height:16px;border-radius:4px;text-align:center;background:var(--pc-inset,var(--surface-3));font-size:11px;font-variant-numeric:tabular-nums}
.ti-pct {font-variant-numeric:tabular-nums;font-size:11px}
.ti-issue {color:var(--color-orange,#dcb576)}
</style>
