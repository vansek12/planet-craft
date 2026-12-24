<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import {computed,ref,nextTick,onMounted,onBeforeUnmount,watch,useId,inject} from 'vue'
import {Search} from 'lucide-vue-next'
import KeyboardShortcut from './KeyboardShortcut.vue'
import './actionMenuShape.css'
import {hotkeyContext,matchesHotkey,chordFor} from './hotkeys.js'
import EmptyState from './EmptyState.vue'
import {moveSelection,preserveCommandSelection,ignoreCommandKey} from './commandSearch.js'
import {slideSelection,reconcileMotionRows,disposeMotionContainer} from './interactionMotion.js'
const p=defineProps({options:{type:Array,required:true},title:String,ru:Boolean}),emit=defineEmits(['run','dismiss'])
const bindings=inject(hotkeyContext,ref(null))
const prefix='pc-act-'+useId()+'-';
const filter=ref(''),field=ref(null),root=ref(null),selectedKey=ref(null)
const visible=computed(()=>p.options.filter(a=>a.label.toLocaleLowerCase().includes(filter.value.trim().toLocaleLowerCase())))
const groupLabel=id=>({primary:p.ru?'Основное действие':'Primary action',instance:p.ru?'Сборка':'Instance',navigation:p.ru?'Навигация':'Navigation',window:p.ru?'Окно':'Window',default:p.ru?'Действия':'Actions'})[id]
const grouped=computed(()=>{const groups=[];visible.value.forEach((a,i)=>{const id=a.group||'default';let g=groups.at(-1);if(g?.id!==id){g={id,key:id,items:[]};groups.push(g)}g.items.push({a,i})});return groups})
const accessibilityShortcut=a=>a.hotkey?chordFor(bindings.value,a.hotkey)?.replace(/Key([A-Z])/g,'$1').replace(/Digit(\d)/g,'$1'):undefined
const index=computed({get:()=>visible.value.findIndex(a=>a.key===selectedKey.value),set:i=>{selectedKey.value=visible.value[i]?.key??null}})
watch([filter,()=>visible.value.filter(a=>!a.disabled).map(a=>a.key)],([raw,keys],[oldRaw]=[])=>{
 selectedKey.value=preserveCommandSelection(selectedKey.value,keys,raw!==oldRaw)
},{immediate:true,flush:'sync'})
function updateActionSelection(){
 const el=root.value;if(!el)return;
 const target=el.querySelector('[aria-selected=true]:not(:disabled)');
 slideSelection(el,target,target?visible.value[index.value]?.key:null);
}
function updateActionMotion(){if(root.value){reconcileMotionRows(root.value);updateActionSelection()}}
watch(()=>JSON.stringify(visible.value.map(a=>[a.key,!!a.disabled])),updateActionMotion,{flush:'post'})
watch(index,updateActionSelection,{flush:'post'})
function choose(a){
 const current=a&&p.options.find(item=>item.key===a.key)
 if(current&&!current.disabled&&current.intent===a.intent)emit('run',current)
}
function arrows(dir){const entries=visible.value;if(!entries.some(a=>!a.disabled))return;let n=index.value;do{n=moveSelection(n,dir,entries.length)}while(entries[n].disabled);index.value=n;nextTick(()=>root.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))}
function key(e){
 if(ignoreCommandKey(e))return
 // This is a non-modal action popover, not a one-field keyboard trap.
 // Close and let the owner restore the actual opener; a second Tab continues.
 if(e.key==='Tab'){e.preventDefault();e.stopPropagation();emit('dismiss');return}
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();emit('dismiss');return}
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();arrows(e.key==='ArrowDown'?1:-1);return}
 // Control-key chords are local to the panel, not global text accelerators.
 const found=p.options.find(a=>!a.disabled&&(a.hotkey?matchesHotkey(e,bindings.value,a.hotkey):((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&a.code===e.code)))
 if(found){e.stopPropagation();e.preventDefault();if(!e.repeat)choose(found);return}
 if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)choose(visible.value[index.value])}
}
onMounted(()=>{field.value?.focus({preventScroll:true});updateActionMotion()})
onBeforeUnmount(()=>disposeMotionContainer(root.value))
</script>
<template>
 <section class="cmd-action-panel pc-staggered-popup" data-pc-glass-reactive role="dialog" :aria-label="ru?'Действия':'Actions'" @keydown="key"><FloatingGlassPlane/>
   <div class="pc-action-sheets" aria-hidden="true"><i></i><i></i></div>
   <div class="pc-action-face"><i class="pc-action-coat" aria-hidden="true"></i>
   <label class="cmd-action-find"><Search :size="13" aria-hidden="true"/><input ref="field" role="combobox" aria-expanded="true" :aria-controls="prefix+'list'" v-model="filter" :aria-label="ru?'Поиск действий':'Search actions'" :aria-activedescendant="visible[index]?prefix+visible[index].key:undefined" :placeholder="ru?'Найти действие…':'Search for actions…'" autocomplete="off" spellcheck="false" /></label>
   <div class="cmd-actions-caption">{{title || (ru?'Действия':'Actions')}}</div>
   <div ref="root" class="cmd-actions-list" role="listbox" :id="prefix+'list'" :aria-label="ru?'Доступные действия':'Available actions'">
    <div v-for="(group,gi) in grouped" :key="group.key" class="pc-action-group" role="group" :aria-label="groupLabel(group.id)">
     <div v-if="grouped.length>1&&group.id!=='primary'" class="pc-action-group-title" aria-hidden="true">{{groupLabel(group.id)}}</div>
     <button v-for="{a,i} in group.items" :key="a.key" :id="prefix+a.key" type="button" class="cmd-actions-item" tabindex="-1" @mousedown.prevent role="option" :data-motion-key="a.key" data-pc-selection-target :aria-keyshortcuts="accessibilityShortcut(a)" :aria-selected="index===i" :disabled="a.disabled" @pointermove="!a.disabled&&(index=i)" @focus="index=i" @click="choose(a)"><component :is="a.icon" :size="16"/><span class="pc-action-label-line"><span class="pc-action-label">{{a.label}}</span></span><KeyboardShortcut v-if="a.shortcut?.length || (i===index&&!a.disabled)" :keys="a.shortcut?.length?a.shortcut:['↵']"/></button>
    </div>
   <EmptyState v-if="!visible.length" class="cmd-actions-empty" :text="ru?'Действий не найдено':'No matching actions'"/>
   </div>
   </div>
 </section>
</template>

<style scoped>
.pc-action-group+.pc-action-group{border-top:1px solid var(--pc-stroke-subtle);margin-top:.22rem;padding-top:.12rem}
.pc-action-group-title{color:var(--pc-ink-muted);padding:.25rem .52rem .1rem;font:var(--pc-type-group)}
.cmd-actions-item>svg{width:15px;height:15px;flex:none}
.cmd-actions-item :deep(.pc-shortcut){margin-inline-start:auto;flex:none;gap:.12rem;max-width:45%}
</style>
