<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import {leaveAnimatedRow} from './interactionMotion.js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {createAnimatedListMotion} from './animatedListMotion.js';
import { recallView, rememberView } from './instanceViewState.js';
import {contentDisplayName} from './workspaceModel.js';
import {contentStem,contentKinds,stableContentRows,visibleContentGroups,selectedContent,bulkEligible} from './installedContentView.js';
import { Box, ExternalLink, FileText, RefreshCw, ArrowUpCircle, Trash2, ChevronDown, ChevronRight, Check } from 'lucide-vue-next';
const props = defineProps({
  items: { type:Array, required:true }, updates: { type:Array, default:()=>[] }, incompatible:{ type:Array, default:()=>[] },
  controlsHost:{type:Object,default:null}, viewKey:String, version:String, lang:String, t:{ type:Function, required:true }, iconFor:Function, slugFor:Function,titleForFile:Function,sizeLabel:Function,
  diffLabel:Function, pctFor:Function, updating:{type:Array,default:()=>[]},mutating:{type:Array,default:()=>[]},group:{type:String,default:'none'},bulkBusy:Boolean,refreshing:Boolean,searchActive:Boolean, locked:Boolean
});
const emit=defineEmits(['open','changelog','update','toggle','remove','bulk','update:group','clearSearch']);
const initial = recallView(props.viewKey);
const state=ref(initial.state||'all'),order=ref(initial.order||'source');
const groupMode=computed(()=>contentKinds.includes(props.group)?props.group:'none');
const collapsed=ref(new Set(Array.isArray(initial.collapsed)?initial.collapsed:[]));
const selected=ref(new Set(Array.isArray(initial.selected)?initial.selected:[]));
const controls=ref(null),bulkTrigger=ref(null),bulkOpen=ref(false),events=new AbortController();
const txt=(ru,en)=>props.lang==='ru'?ru:en;
const tableBody=ref(null),fileRowsMotion=createAnimatedListMotion();
const rowMotionKey=file=>JSON.stringify([props.viewKey||'',file]);
let pendingActionFocus=null;
onMounted(()=>{
 document.addEventListener('pointerdown',e=>{
  if(bulkOpen.value&&!controls.value?.contains(e.target))closeBulk(false);
  if(pendingActionFocus&&e.target!==pendingActionFocus.element&&!pendingActionFocus.element.contains(e.target))pendingActionFocus=null;
 },{capture:true,signal:events.signal});
 document.addEventListener('focusin',e=>{if(pendingActionFocus&&e.target!==pendingActionFocus.element&&e.target!==document.body)pendingActionFocus=null},{capture:true,signal:events.signal});
});
function rememberActionFocus(e){
 const element=e.currentTarget;
 if(document.activeElement===element)pendingActionFocus={element,index:[...tableBody.value.querySelectorAll('tr[data-motion-key]')].indexOf(element.closest('tr')),selector:element.matches('.toggle')?'.toggle':element.matches('.ict-update')?'.ict-update':'.ict-actions button:last-child'};
}
watch(()=>props.locked||props.bulkBusy,locked=>{
 if(locked||!pendingActionFocus)return;
 const recent=pendingActionFocus;pendingActionFocus=null;
 nextTick(()=>{
  if(document.activeElement!==document.body&&document.activeElement!==recent.element)return;
  const rows=[...tableBody.value?.querySelectorAll('tr[data-motion-key]')||[]];
  const control=recent.element.isConnected?recent.element:rows[Math.max(0,Math.min(rows.length-1,recent.index))]?.querySelector(recent.selector);
  if(control&&!control.disabled)control.focus({preventScroll:true});
  else if(!control&&controls.value)controls.value.querySelector('select')?.focus({preventScroll:true});
 });
},{flush:'post'});
onBeforeUnmount(()=>{events.abort();fileRowsMotion.dispose();rememberView(props.viewKey,{state:state.value,order:order.value,collapsed:[...collapsed.value],selected:[...selected.value]});});
const m = computed(() => props.lang === 'ru'
  ? { item:'Контент', status:'Состояние', size:'Размер', actions:'Действия', all:'Все файлы', enabled:'Включены', disabled:'Отключены', updates:'С обновлениями', conflicts:'Несовместимые', state:'Фильтр по состоянию', order:'Сортировка файлов', source:'Порядок списка', name:'Имя файла', title:'Название', large:'Сначала крупные', empty:'Нет файлов с таким состоянием', reset:'Сбросить фильтр', off:'Отключён', nothing:'—' }
  : { item:'Content', status:'Status', size:'Size', actions:'Actions', all:'All files', enabled:'Enabled', disabled:'Disabled', updates:'Updatable', conflicts:'Incompatible', state:'Filter by state', order:'File order', source:'List order', name:'File name', title:'Title', large:'Largest first', empty:'No files with this status', reset:'Reset filter', off:'Disabled', nothing:'—' });
const decorated = computed(() => {
  const updateMap = new Map(props.updates.map(u=>[u.old_file,u]));
  const incompatMap = new Map(props.incompatible.map(u=>[u.file_name,u]));
  return stableContentRows(props.items.map(c=>{
    const fileName=c.file_name,slug=props.slugFor?.(fileName)||'',update=updateMap.get(fileName),incompatible=incompatMap.get(fileName);
    const title=contentDisplayName(update?.title||incompatible?.title||props.titleForFile?.(fileName),slug,fileName);
    return {file:c,name:contentStem(fileName),title,slug,update,incompatible,label:title+' · '+fileName};
  }));
});
const titleCollator=computed(()=>new Intl.Collator(props.lang,{numeric:true,sensitivity:'base'}));
const fileCollator=computed(()=>new Intl.Collator(props.lang,{numeric:true}));
const sortedRows = computed(() => {
  const result = decorated.value.filter(({file, update, incompatible}) =>
    state.value === 'all' || (state.value === 'enabled' && file.enabled) || (state.value === 'disabled' && !file.enabled) ||
    (state.value === 'updates' && update) || (state.value === 'conflicts' && incompatible));
  if (order.value === 'title') result.sort((a,b)=>titleCollator.value.compare(a.title,b.title));
  if (order.value === 'name') result.sort((a,b)=>fileCollator.value.compare(a.name,b.name));
  if (order.value === 'size') result.sort((a,b)=>b.file.size-a.file.size);
  return result;
});
// Text formatting depends on catalog/file data and language, not on row
// selection or per-frame progress. Resolve labels once with the row model.
// This keeps TransitionGroup's real keyed rows and focus behavior intact.
const rowLabels=computed(()=>({
 select:txt('Выбрать','Select'),open:props.t('openModPageHint'),change:props.t('whatsNew'),
 update:props.t('updateBtn'),remove:props.t('delete'),enable:props.t('enable'),disable:props.t('disable')
}));
function updateButtonLabel(r){
 const progress=r.busy?props.pctFor(r.file.file_name):0;
 return progress?progress+'%':rowLabels.value.update;
}
const rows=computed(()=>{
  const mutations=new Set(props.mutating.map(name=>contentStem(name).toLowerCase())),updatingNames=new Set(props.updating);
  return sortedRows.value.map(r=>{
    const updating=updatingNames.has(r.file.file_name),mutating=mutations.has(contentStem(r.file.file_name).toLowerCase());
    const row={...r,icon:props.iconFor?.(r.file.file_name),updating,mutating,busy:updating||mutating};
    const labels=rowLabels.value,actionLabel=row.file.enabled?labels.disable:labels.enable,updateText=row.update?props.diffLabel(row.update,props.version):'';
    return {...row,statusText:rowState(row),sizeText:props.sizeLabel(row.file.size),updateText,actionLabel,
      selectLabel:labels.select+' · '+row.label,openLabel:labels.open+' · '+row.label,changeLabel:labels.change+' · '+row.label,
      updateLabel:labels.update+' · '+row.label,updateTitle:labels.update+' '+updateText,removeLabel:labels.remove+' · '+row.label,toggleLabel:actionLabel+' · '+row.label};
  });
});
const entries=computed(()=>visibleContentGroups(rows.value,groupMode.value,collapsed.value));
const visibleItems=computed(()=>entries.value.filter(row=>!row.heading));
const picked=computed(()=>selectedContent(entries.value,selected.value));
const allPicked=computed(()=>visibleItems.value.length>0&&visibleItems.value.every(row=>selected.value.has(row.identity)));
const somePicked=computed(()=>picked.value.length>0&&!allPicked.value);
const bulkActions=computed(()=>[
 {key:'enable',label:txt('Включить выбранные','Enable selected')},
 {key:'disable',label:txt('Отключить выбранные','Disable selected')},
 {key:'update',label:txt('Обновить выбранные','Update selected')}
].map(action=>({...action,count:bulkEligible(picked.value,action.key).length})));
const visibleIdentities=computed(previous=>{
 const next=visibleItems.value.map(r=>r.identity);
 return previous?.length===next.length&&next.every((key,i)=>key===previous[i])?previous:next;
});
watch(visibleIdentities,(ids)=>{
 const allowed=new Set(ids),next=new Set([...selected.value].filter(key=>allowed.has(key)));
 if(next.size!==selected.value.size)selected.value=next;
 if(!next.size)bulkOpen.value=false;
},{flush:'post',immediate:true});
function groupLabel(key){return ({jar:'JAR',zip:'ZIP',mrpack:'MRPACK',other:txt('Другие файлы','Other files'),enabled:m.value.enabled,disabled:m.value.disabled,updates:m.value.updates,current:txt('Без обновлений','Up to date')})[key]||key}
function toggleGroup(key){const next=new Set(collapsed.value);next.has(key)?next.delete(key):next.add(key);collapsed.value=next;}
function chooseRow(id,checked){const next=new Set(selected.value);checked?next.add(id):next.delete(id);selected.value=next}
function chooseAll(checked){selected.value=checked?new Set(visibleItems.value.map(r=>r.identity)):new Set()}
function closeBulk(restore=true){bulkOpen.value=false;if(restore)nextTick(()=>bulkTrigger.value?.focus({preventScroll:true}))}
function bulkKey(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeBulk(true)}}
function runBulk(action){
 const files=bulkEligible(picked.value,action).map(row=>row.file.file_name);
 if(!files.length||props.locked||props.bulkBusy)return;
 closeBulk(true);emit('bulk',action,files,props.viewKey);
}
function rowState(r){
 if(r.updating)return txt('Обновление…','Updating…')
 if(r.mutating)return txt('Изменение…','Changing…')
 if(r.incompatible)return props.t('incompatibleBadge',{ver:props.version})+(r.file.enabled?'':' · '+m.value.off)
 return r.file.enabled?txt('Включён','Enabled'):m.value.off
}
let pointerIntent=null;
function armToggle(e,r){pointerIntent={id:r.identity,x:e.clientX,y:e.clientY,port:e.currentTarget.closest('.viewport'),scroll:e.currentTarget.closest('.viewport')?.scrollTop||0}}
function cancelToggle(){pointerIntent=null}
function toggleRow(e,r){
 const intent=pointerIntent;pointerIntent=null;
 if(e.detail&&intent&&(intent.id!==r.identity||Math.hypot(e.clientX-intent.x,e.clientY-intent.y)>8||Math.abs((intent.port?.scrollTop||0)-intent.scroll)>3))return;
 if(!props.locked&&!props.bulkBusy&&!r.busy){rememberActionFocus(e);emit('toggle',r.file,props.viewKey)}
}
let priorTotal=null,priorView=null;
watch([tableBody,visibleIdentities,()=>props.items.length,()=>props.viewKey],([el,_,total])=>{
  const structural=priorView===props.viewKey&&priorTotal!=null&&priorTotal!==total;
  priorView=props.viewKey;priorTotal=total;
  // The actual Instance viewport can scroll outside the horizontal table
  // wrapper; its visible bounds are authoritative for reorder feedback.
  fileRowsMotion.sync(el,{structural,clipRoot:el?.closest('.viewport')||el});
},{flush:'post',immediate:true});
</script>

<template>
  <div class="ict" :aria-busy="refreshing||bulkBusy">
    <Teleport :to="controlsHost || 'body'" :disabled="!controlsHost">
    <div ref="controls" class="ict-controls" @keydown="bulkKey">
      <select v-model="state" class="input" :aria-label="m.state">
        <option v-for="k in ['all','enabled','disabled','updates','conflicts']" :key="k" :value="k">{{ m[k] }}</option>
      </select>
      <select v-model="order" class="input" :aria-label="m.order"><option value="source">{{ m.source }}</option><option value="title">{{ m.title }}</option><option value="name">{{ m.name }}</option><option value="size">{{ m.large }}</option></select>
      <select :value="groupMode" class="input ict-group-select" :aria-label="txt('Группировка файлов','Installed content grouping')" @change="emit('update:group',$event.target.value)">
        <option value="none">{{txt('Без групп','No grouping')}}</option><option value="type">{{txt('По типу файла','By file type')}}</option>
        <option value="state">{{txt('По состоянию','By state')}}</option><option value="updates">{{txt('По обновлениям','By updates')}}</option>
      </select>
      <span v-if="refreshing" class="ict-refresh" role="status"><RefreshCw :size="13" class="spin"/><span>{{txt('Обновление списка','Refreshing files')}}</span></span>
      <button v-if="picked.length" ref="bulkTrigger" type="button" class="btn sm ict-bulk-trigger" :aria-expanded="bulkOpen" @click="bulkOpen=!bulkOpen">{{txt('Выбрано','Selected')}}: {{picked.length}}<ChevronDown :size="13"/></button>
      <span v-else class="ict-count">{{ rows.length }} / {{ items.length }}</span>
      <Transition name="fade"><div v-if="bulkOpen&&picked.length" class="ict-bulk-panel" role="dialog" :aria-label="txt('Массовые действия','Bulk actions')" data-pc-edge-exempt @keydown="bulkKey"><FloatingGlassPlane/>
        <button v-for="action in bulkActions" :key="action.key" type="button" :disabled="locked||bulkBusy||!action.count" @click="runBulk(action.key)">{{action.label}} <span>{{action.count}}</span></button>
        <button type="button" @click="chooseAll(false);closeBulk(false)">{{txt('Снять выделение','Clear selection')}}</button>
      </div></Transition>
    </div>
    </Teleport>
    <div v-if="!rows.length" class="ict-empty"><span>{{searchActive&&!items.length?t('nothingFound'):m.empty}}</span><button v-if="searchActive&&!items.length" type="button" class="btn sm" @click="emit('clearSearch')">{{txt('Очистить поиск','Clear search')}}</button><button v-else type="button" class="btn sm" @click="state='all'">{{ m.reset }}</button></div>
    <div v-else class="ict-scroll">
      <table class="ict-grid" :aria-label="t('tabContent')">
        <thead><tr><th scope="col" class="ict-select-cell"><input type="checkbox" :checked="allPicked" :indeterminate.prop="somePicked" :aria-label="txt('Выбрать видимые файлы','Select visible files')" @change="chooseAll($event.target.checked)"/></th><th scope="col">{{ m.item }}</th><th scope="col" class="ict-status">{{ m.status }}</th><th scope="col" class="ict-size">{{ m.size }}</th><th scope="col" class="ict-act">{{ m.actions }}</th></tr></thead>
        <tbody ref="tableBody">
<TransitionGroup :css="false" @leave="leaveAnimatedRow">
          <template v-for="r in entries" :key="r.key">
          <tr v-if="r.heading" class="ict-group-row">
            <th colspan="5"><button type="button" class="ict-group-toggle" :aria-expanded="!collapsed.has(r.group)" @click="toggleGroup(r.group)">
              <ChevronRight v-if="collapsed.has(r.group)" :size="14"/><ChevronDown v-else :size="14"/>{{groupLabel(r.group)}}<span>{{r.count}}</span>
            </button></th>
          </tr>
          <tr v-else :data-motion-key="rowMotionKey(r.identity)" :class="{ 'ict-disabled': !r.file.enabled,'ict-selected':selected.has(r.identity),'ict-working':r.busy }">
            <td class="ict-select-cell"><input type="checkbox" :checked="selected.has(r.identity)" :aria-label="r.selectLabel" @change="chooseRow(r.identity,$event.target.checked)"/></td>
            <td><div class="ict-entry">
              <img v-if="r.icon" class="ict-ico" :src="r.icon" alt="" loading="lazy" decoding="async" /><Box v-else class="ict-ico ict-ph" :size="20" />
              <div class="ict-meta">
                <button v-if="r.slug" type="button" class="ict-file-link" :title="r.label" :aria-label="r.openLabel" @click="$emit('open',r.slug,viewKey)"><span>{{ r.title }}</span><ExternalLink :size="11" aria-hidden="true" /></button>
                <span v-else class="ict-file selectable" :title="r.title">{{ r.title }}</span>
                <small class="ict-filename selectable" :title="r.file.file_name">{{ r.file.file_name }}</small>
                <small v-if="r.update" class="ict-version" :title="r.updateText">{{r.updateText}}</small>
                <small class="ict-narrow"><span :class="{'ict-conflict':r.incompatible}">{{r.statusText}}</span> · {{ r.sizeText }}</small>
              </div>
            </div></td>
            <td class="ict-status"><span :class="{'ict-conflict':r.incompatible}">{{r.statusText}}</span></td>
            <td class="ict-size">{{ r.sizeText }}</td>
            <td><div class="ict-actions">
              <template v-if="r.update">
                <button type="button" class="btn icon quiet sm" :title="rowLabels.change" :aria-label="r.changeLabel" @click="$emit('changelog',r.update,viewKey)"><FileText :size="14" /></button>
                <button type="button" class="btn sm ict-update" :disabled="locked || bulkBusy || r.busy" :aria-label="r.updateLabel" :title="r.updateTitle" @click="rememberActionFocus($event);$emit('update',r.update,viewKey)">
                  <RefreshCw v-if="r.busy" class="spin" :size="14" /><ArrowUpCircle v-else :size="14" />
                  <span>{{updateButtonLabel(r)}}</span>
                </button>
              </template>
              <button type="button" class="toggle" role="switch" :aria-disabled="locked || bulkBusy || r.busy" :aria-checked="r.file.enabled" :aria-label="r.toggleLabel" :class="{on:r.file.enabled}" :title="r.actionLabel" @pointerdown="armToggle($event,r)" @pointercancel="cancelToggle" @click="toggleRow($event,r)"></button>
              <button type="button" class="btn icon quiet sm" :disabled="locked || bulkBusy || r.busy" :title="rowLabels.remove" :aria-label="r.removeLabel" @click="rememberActionFocus($event);$emit('remove',r.file,viewKey)"><Trash2 :size="14" /></button>
            </div></td>
          </tr>
          </template>
</TransitionGroup>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.ict {container:instance-files / inline-size;min-width:0;color:var(--pc-ink,var(--color-base));background:var(--pc-solid-work-base,var(--pc-solid-base,var(--ip-canvas)));border-radius:7px}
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

<style scoped>
.ict-controls{position:relative;min-width:0;gap:6px;flex-wrap:wrap}
.ict-controls .input{max-width:100%}
.ict-actions .toggle[aria-disabled=true]{opacity:.52;cursor:not-allowed}
.ict-group-select{max-width:11rem}
.ict-refresh{display:inline-flex;align-items:center;gap:4px;color:var(--pc-ink-muted);font-size:.72rem}
.ict-bulk-trigger{margin-inline-start:auto;gap:5px}
.ict-bulk-panel{position:absolute;right:4px;top:calc(100% + 4px);z-index:22;min-width:min(230px,80vw);padding:5px;max-height:calc(100dvh - 120px);overflow:auto;border:1px solid var(--pc-stroke-edge,var(--ip-line));border-radius:10px;background:var(--pc-solid-popover,var(--pc-solid-panel));box-shadow:var(--pc-shadow-popover,0 8px 26px rgb(0 0 0/.2))}
.ict-bulk-panel button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:9px;padding:8px 9px;border-radius:6px;font-size:.81rem;text-align:start;color:var(--pc-ink)}
.ict-bulk-panel button:hover:not(:disabled),.ict-bulk-panel button:focus-visible{background:var(--pc-fill-hover,var(--ip-inset))}
.ict-bulk-panel button:disabled{opacity:.5}
.ict-bulk-panel button span{font-variant-numeric:tabular-nums;color:var(--pc-ink-muted)}
.ict-grid .ict-select-cell{width:32px;text-align:center;padding:5px 3px}
.ict-select-cell input{width:14px;height:14px;accent-color:var(--pc-accent,var(--color-brand));cursor:pointer;vertical-align:middle}
.ict-select-cell input:focus-visible{outline:2px solid var(--pc-focus-visible,var(--color-brand));outline-offset:2px}
.ict-group-row th{padding:2px 6px!important}
.ict-group-toggle{min-height:29px;display:flex;align-items:center;gap:6px;width:100%;text-align:start;font:550 .77rem/1.2 var(--pc-font-ui,system-ui);color:var(--pc-ink);padding:4px 6px;border-radius:6px}
.ict-group-toggle:hover{background:var(--ip-inset)}
.ict-group-toggle span{color:var(--pc-ink-muted);font-weight:400;font-variant-numeric:tabular-nums;margin-inline-start:auto}
.ict-grid tbody tr.ict-selected{background:var(--pc-fill-selected,var(--ip-selected))}
.ict-grid tbody tr.ict-working{background:color-mix(in srgb,var(--pc-accent,var(--color-brand)) 6%,transparent)}
.ict-grid tbody tr:not(.ict-group-row){height:48px}
.ict-grid tbody tr:not(:last-child){border-bottom-color:color-mix(in srgb,var(--pc-ink) 8%,transparent)}
.ict-status{line-height:1.3}
.ict-entry{min-width:0}
.ict-meta .ict-version{font-size:.72rem;color:var(--pc-ink-muted)}
.ict-meta .ict-filename{font-size:.72rem}
.ict-meta .ict-narrow{font-size:.71rem}
@container instance-files (max-width:790px){.ict-refresh span{display:none}.ict-grid tbody tr:not(.ict-group-row){height:60px}}
@container instance-files (max-width:530px){.ict-grid .ict-select-cell{width:25px}.ict-meta .ict-version{display:none}.ict-act{width:7.8rem}}
@media(forced-colors:active){.ict-grid tbody tr.ict-selected{outline:1px solid Highlight}.ict-bulk-panel{background:Canvas}.ict-select-cell input{accent-color:Highlight}}
</style>
