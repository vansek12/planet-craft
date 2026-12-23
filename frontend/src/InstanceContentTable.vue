<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {createAnimatedListMotion} from './animatedListMotion.js';
import { recallView, rememberView } from './instanceViewState.js';
import {contentDisplayName} from './workspaceModel.js';
import { Box, ExternalLink, FileText, RefreshCw, ArrowUpCircle, Trash2 } from 'lucide-vue-next';
const props = defineProps({
  items: { type:Array, required:true }, updates: { type:Array, default:()=>[] }, incompatible:{ type:Array, default:()=>[] },
  viewKey:String, version:String, lang:String, t:{ type:Function, required:true }, iconFor:Function, slugFor:Function,titleForFile:Function,sizeLabel:Function,
  diffLabel:Function, pctFor:Function, updating:{type:Array,default:()=>[]}, locked:Boolean
});
defineEmits(['open','changelog','update','toggle','remove']);
const initial = recallView(props.viewKey);
const state = ref(initial.state || 'all'), order = ref(initial.order || 'source');
const tableBody=ref(null),fileRowsMotion=createAnimatedListMotion();
const rowMotionKey=file=>JSON.stringify([props.viewKey||'',file]);
onBeforeUnmount(() => {fileRowsMotion.dispose();rememberView(props.viewKey, { state:state.value, order:order.value });});
const m = computed(() => props.lang === 'ru'
  ? { item:'Контент', status:'Состояние', size:'Размер', actions:'Действия', all:'Все файлы', enabled:'Включены', disabled:'Отключены', updates:'С обновлениями', conflicts:'Несовместимые', state:'Фильтр по состоянию', order:'Сортировка файлов', source:'Порядок списка', name:'Имя файла', title:'Название', large:'Сначала крупные', empty:'Нет файлов с таким состоянием', reset:'Сбросить фильтр', off:'Отключён', nothing:'—' }
  : { item:'Content', status:'Status', size:'Size', actions:'Actions', all:'All files', enabled:'Enabled', disabled:'Disabled', updates:'Updatable', conflicts:'Incompatible', state:'Filter by state', order:'File order', source:'List order', name:'File name', title:'Title', large:'Largest first', empty:'No files with this status', reset:'Reset filter', off:'Disabled', nothing:'—' });
const decorated = computed(() => {
  const updateMap = new Map(props.updates.map(u=>[u.old_file,u]));
  const incompatMap = new Map(props.incompatible.map(u=>[u.file_name,u]));
  return props.items.map(c=>{
    const fileName=c.file_name,slug=props.slugFor?.(fileName)||'',update=updateMap.get(fileName),incompatible=incompatMap.get(fileName);
    const title=contentDisplayName(update?.title||incompatible?.title||props.titleForFile?.(fileName),slug,fileName);
    return {file:c,name:fileName.replace(/\.disabled$/,''),title,slug,update,incompatible,label:title+' · '+fileName};
  });
});
const rows = computed(() => {
  const result = decorated.value.filter(({file, update, incompatible}) =>
    state.value === 'all' || (state.value === 'enabled' && file.enabled) || (state.value === 'disabled' && !file.enabled) ||
    (state.value === 'updates' && update) || (state.value === 'conflicts' && incompatible));
  if (order.value === 'title') result.sort((a,b)=>a.title.localeCompare(b.title,props.lang,{numeric:true,sensitivity:'base'}));
  if (order.value === 'name') result.sort((a,b)=>a.name.localeCompare(b.name, props.lang, {numeric:true}));
  if (order.value === 'size') result.sort((a,b)=>b.file.size-a.file.size);
  return result.map(r=>({...r, icon:props.iconFor?.(r.file.file_name), busy:props.updating.includes(r.file.file_name)}));
});
let priorTotal=null,priorView=null;
watch([tableBody,()=>JSON.stringify([props.viewKey,rows.value.map(r=>r.file.file_name)]),()=>props.items.length],([el,_,total])=>{
  const structural=priorView===props.viewKey&&priorTotal!=null&&priorTotal!==total;
  priorView=props.viewKey;priorTotal=total;
  // The actual Instance viewport can scroll outside the horizontal table
  // wrapper; its visible bounds are authoritative for reorder feedback.
  fileRowsMotion.sync(el,{structural,clipRoot:el?.closest('.viewport')||el});
},{flush:'post',immediate:true});
</script>

<template>
  <div class="ict">
    <div class="ict-controls">
      <select v-model="state" class="input" :aria-label="m.state">
        <option v-for="k in ['all','enabled','disabled','updates','conflicts']" :key="k" :value="k">{{ m[k] }}</option>
      </select>
      <select v-model="order" class="input" :aria-label="m.order"><option value="source">{{ m.source }}</option><option value="title">{{ m.title }}</option><option value="name">{{ m.name }}</option><option value="size">{{ m.large }}</option></select>
      <span class="ict-count">{{ rows.length }} / {{ items.length }}</span>
    </div>
    <div v-if="!rows.length" class="ict-empty"><span>{{ m.empty }}</span><button type="button" class="btn sm" @click="state='all'">{{ m.reset }}</button></div>
    <div v-else class="ict-scroll">
      <table class="ict-grid" :aria-label="t('tabContent')">
        <thead><tr><th scope="col">{{ m.item }}</th><th scope="col" class="ict-status">{{ m.status }}</th><th scope="col" class="ict-size">{{ m.size }}</th><th scope="col" class="ict-act">{{ m.actions }}</th></tr></thead>
        <tbody ref="tableBody">
          <tr v-for="r in rows" :key="r.file.file_name" :data-motion-key="rowMotionKey(r.file.file_name)" :class="{ 'ict-disabled': !r.file.enabled }">
            <td><div class="ict-entry">
              <img v-if="r.icon" class="ict-ico" :src="r.icon" alt="" loading="lazy" decoding="async" /><Box v-else class="ict-ico ict-ph" :size="20" />
              <div class="ict-meta">
                <button v-if="r.slug" type="button" class="ict-file-link" :title="r.label" :aria-label="t('openModPageHint')+' · '+r.label" @click="$emit('open',r.slug,viewKey)"><span>{{ r.title }}</span><ExternalLink :size="11" aria-hidden="true" /></button>
                <span v-else class="ict-file selectable" :title="r.title">{{ r.title }}</span>
                <small class="ict-filename selectable" :title="r.file.file_name">{{ r.file.file_name }}</small>
                <small class="ict-narrow"><span v-if="r.incompatible" class="ict-conflict">{{ t('incompatibleBadge', { ver: version }) }} · </span>{{ sizeLabel(r.file.size) }}</small>
              </div>
            </div></td>
            <td class="ict-status"><span v-if="r.incompatible" class="ict-conflict">{{ t('incompatibleBadge', { ver: version }) }}</span><span v-else-if="!r.file.enabled">{{ m.off }}</span><span v-else>{{ m.nothing }}</span></td>
            <td class="ict-size">{{ sizeLabel(r.file.size) }}</td>
            <td><div class="ict-actions">
              <template v-if="r.update">
                <button type="button" class="btn icon quiet sm" :title="t('whatsNew')" :aria-label="t('whatsNew')+' · '+r.label" @click="$emit('changelog',r.update,viewKey)"><FileText :size="14" /></button>
                <button type="button" class="btn sm ict-update" :disabled="locked || r.busy" :aria-label="t('updateBtn')+' · '+r.label" :title="t('updateBtn')+' '+diffLabel(r.update,version)" @click="$emit('update',r.update,viewKey)">
                  <RefreshCw v-if="r.busy" class="spin" :size="14" /><ArrowUpCircle v-else :size="14" />
                  <span>{{ r.busy && pctFor(r.file.file_name) ? pctFor(r.file.file_name)+'%' : t('updateBtn') }}</span>
                </button>
              </template>
              <button type="button" class="toggle" role="switch" :disabled="locked || r.busy" :aria-checked="r.file.enabled" :aria-label="(r.file.enabled?t('disable'):t('enable'))+' · '+r.label" :class="{on:r.file.enabled}" :title="r.file.enabled?t('disable'):t('enable')" @click="$emit('toggle',r.file,viewKey)"></button>
              <button type="button" class="btn icon quiet sm" :disabled="locked || r.busy" :title="t('delete')" :aria-label="t('delete')+' · '+r.label" @click="$emit('remove',r.file,viewKey)"><Trash2 :size="14" /></button>
            </div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.ict {container:instance-files / inline-size;min-width:0;color:var(--pc-ink,var(--color-base));background:var(--ip-pane);border-radius:7px}
.ict-controls,.ict-empty {display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.ict-controls {padding:6px 9px;color:var(--ip-muted);border-bottom:1px solid var(--ip-line)}
.ict-controls .input {width:auto;background:transparent;min-height:25px;padding:2px 6px;font-size:12px}
.ict-controls .input:hover {background:var(--ip-inset)}
.ict-count,.ict-empty {font-size:12px;color:var(--ip-muted)}.ict-count{margin-inline-start:auto;font-variant-numeric:tabular-nums}
.ict-empty {justify-content:center;padding:35px 10px}
.ict-scroll {overflow:auto}
.ict-grid {width:100%;table-layout:fixed;border-collapse:collapse;text-align:left;font-size:13px}
.ict-grid th {font-size:11px;font-weight:500;color:var(--ip-muted);padding:5px 9px}
.ict-grid td {padding:6px 9px}
.ict-grid thead tr,.ict-grid tbody tr:not(:last-child) {border-bottom:1px solid var(--ip-line)}
.ict-grid tbody tr:focus-within,.ict-grid tbody tr:hover {background:var(--ip-inset)}
.ict-status {width:16%;overflow-wrap:anywhere}
.ict-size {width:5.4rem;white-space:nowrap;font-variant-numeric:tabular-nums}
.ict-status,.ict-size {color:var(--ip-muted);font-size:12px}
.ict-act {width:12.5rem;text-align:right}
.ict-actions,.ict-entry {display:flex;align-items:center;gap:8px;min-width:0}
.ict-actions {justify-content:flex-end;gap:4px}.ict-actions .btn {flex:none}
.ict-ico {width:24px;height:24px;flex:none;object-fit:cover;border-radius:5px}
.ict-ph {padding:4px;color:var(--ip-muted);background:var(--ip-inset)}
.ict-meta {flex:1;min-width:0;overflow:hidden;}
.ict-file,.ict-file-link {max-width:100%;color:var(--pc-ink,var(--color-contrast));font-weight:500;font-size:13px}
.ict-file-link {display:flex;align-items:center;gap:5px;padding:0;border:0;background:none;text-align:left;font-family:inherit;cursor:pointer}
.ict-file-link:hover span {text-decoration:underline}
.ict-file-link svg {flex:none}
.ict-file-link span,.ict-file,.ict-meta small {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ict-file-link:focus-visible {outline:2px solid var(--pc-focus-ring,var(--color-brand));outline-offset:2px}
.ict-meta small {font:var(--pc-type-technical,400 12px/1.35 var(--pc-font-ui,system-ui));color:var(--ip-muted)}
.ict-disabled .ict-file,.ict-disabled .ict-file-link {color:var(--ip-muted)}.ict-disabled .ict-ico {opacity:.72}
.ict-conflict {font-weight:550;color:var(--pc-warning-ink,var(--color-orange))}
.ict-meta .ict-narrow {display:none}.ict-filename{margin-top:2px;}
.ict-controls .input option {color:var(--pc-ink,var(--color-contrast));background:var(--pc-solid-popover,var(--ip-pane));}
@container instance-files (max-width:790px){.ict-size,.ict-status{display:none}.ict-meta .ict-narrow{display:block}.ict-act{width:10.5rem}}
@container instance-files (max-width:600px){.ict-act{width:9rem}.ict-update span{display:none}.ict-grid :is(th,td){padding:5px 4px}.ict-actions{gap:2px}.ict-entry{gap:5px}}
</style>
