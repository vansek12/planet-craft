<script setup>
import {computed,ref,nextTick,watch} from 'vue'
import {ArrowDown,ArrowUp,GripVertical,ChevronRight,UserRound,ListChecks,CornerDownLeft,SlidersHorizontal,Star,FolderOpen,LibraryBig,Square,Play} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import {MESSAGES} from './language.js'
import ArcActionMenu from './ArcActionMenu.vue'
import CommandActions from './CommandActions.vue'
import PopupMotionTransition from './ControlPopupTransition.vue'
import {normalizeHomeLayout,HOME_ARC_DEFAULTS,HOME_ARC_MODES,HOME_ARC_LABELS,HOME_ARC_LIMITS,homeArcActionOrder,moveHomeItem,insertHomeItem} from './homeLayout.js'
const p=defineProps({settings:{type:Object,required:true},lang:String,t:Function})
const ru=computed(()=>p.lang==='ru'),tr=(a,b)=>ru.value?a:b,t=key=>p.t?.(key)||MESSAGES[ru.value?'ru':'en'][key]||key
const layout=computed(()=>normalizeHomeLayout(p.settings))
const detailsOpen=ref(false),previewOpen=ref(false),forceClassic=ref(false),previewAnchor=ref(null),previewBlocked=ref(null),announcement=ref('')
const dragId=ref(null),dropEdge=ref(null)
const keys=Object.keys(HOME_ARC_DEFAULTS)
const modes=computed(()=>HOME_ARC_MODES.map((value,i)=>({value,label:t(i?'homeArcModeClassic':'homeArcModeArc')})))
const labels=computed(()=>HOME_ARC_LABELS.map((value,i)=>({value,label:t(['homeArcLabelHover','homeArcLabelAlways','homeArcLabelOff'][i])})))
// Actual action IDs/icons, representative labels only. No account data, build
// objects, run functions, IPC or navigation callbacks exist in this preview.
const descriptors=computed(()=>[
 {key:'friends',icon:UserRound,label:tr('Друзья','Friends'),group:'navigation'},
 {key:'operations',icon:ListChecks,label:tr('Задачи','Tasks'),group:'navigation'},
 {key:'primary',icon:CornerDownLeft,label:tr('Основное действие','Primary action'),shortLabel:tr('Основное','Primary'),group:'primary'},
 {key:'manage',icon:SlidersHorizontal,label:tr('Управлять сборкой','Manage instance'),shortLabel:tr('Управление','Manage'),group:'instance'},
 {key:'fav',icon:Star,label:tr('В избранное','Add to favorites'),shortLabel:tr('Избранное','Favorite'),group:'instance'},
 {key:'folder',icon:FolderOpen,label:tr('Открыть папку','Open folder'),shortLabel:tr('Папка','Folder'),group:'instance'},
 {key:'library',icon:LibraryBig,label:tr('Библиотека','Library'),group:'navigation'},
 {key:'settings',icon:SlidersHorizontal,label:tr('Настройки','Settings'),group:'navigation'},
 {key:'size',icon:Square,label:tr('Размер окна','Window size'),shortLabel:tr('Размер','Size'),group:'window'},
])
const byId=computed(()=>new Map(descriptors.value.map(a=>[a.key,a])))
const ordered=computed(()=>homeArcActionOrder(layout.value,descriptors.value))
const classic=computed(()=>layout.value.homeActionMenuMode==='classic'||forceClassic.value||!ordered.value.length)
const rangeControls=[['homeArcRadius','cc-home-arc-radius'],['homeArcButtonSize','cc-home-arc-size'],['homeArcGap','cc-home-arc-gap'],['homeArcOpacity','cc-home-arc-opacity']]
const isVisible=id=>!layout.value.homeArcHidden.includes(id)
const footerHidden=id=>id==='friends'&&layout.value.homeHiddenFooter.includes('friends')||id==='operations'&&layout.value.homeHiddenFooter.includes('tasks')
const unit=key=>key==='homeArcOpacity'?'%':tr('пкс','px')
function closePreview(restore=true){
 previewOpen.value=false;forceClassic.value=false;
 if(restore)nextTick(()=>{if(detailsOpen.value)previewAnchor.value?.focus({preventScroll:true})})
}
function togglePreview(){
 if(previewOpen.value)closePreview();else{forceClassic.value=false;previewOpen.value=true;announcement.value=''}
}
function detailsToggle(e){
 detailsOpen.value=e.currentTarget.open
 if(!detailsOpen.value){closePreview(false);dragId.value=null;dropEdge.value=null}
}
function previewRun(value){
 const id=typeof value==='string'?value:value?.key
 if(!byId.value.has(id))return
 announcement.value=tr('Предпросмотр: ','Preview: ')+byId.value.get(id).label+tr(' · Действие не выполнялось.',' · No action was executed.')
 closePreview()
}
function previewClassic(){forceClassic.value=true}
watch(()=>layout.value.homeActionMenuMode,()=>{forceClassic.value=false})
function toggle(id){
 const old=layout.value.homeArcHidden
 p.settings.homeArcHidden=old.includes(id)?old.filter(x=>x!==id):[...old,id]
}
function reorder(id,next,event){
 const old=layout.value.homeArcOrder
 if(!old.some((v,i)=>v!==next[i]))return false
 p.settings.homeArcOrder=next
 announcement.value=tr('Новая позиция: ','New position: ')+byId.value.get(id)?.label+' · '+(next.indexOf(id)+1)+' / '+next.length
 const row=event?.currentTarget.closest('.ch-arc-item'),direction=event?.currentTarget.dataset.move
 nextTick(()=>{if(row?.isConnected&&direction&&row.querySelector('[data-move="'+direction+'"]')?.disabled)row.querySelector('[data-move]:not(:disabled)')?.focus({preventScroll:true})})
 return true
}
function beginDrag(e,id){dragId.value=id;dropEdge.value=null;if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',id)}}
function edge(e){const r=e.currentTarget.getBoundingClientRect();return e.clientY>=r.top+r.height/2}
function dragOver(e,id){if(!dragId.value||dragId.value===id){dropEdge.value=null;return}e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='move';dropEdge.value={id,after:edge(e)}}
function drop(e,id){if(dragId.value&&dragId.value!==id){e.preventDefault();reorder(dragId.value,insertHomeItem(layout.value.homeArcOrder,dragId.value,id,edge(e)))}clearDrag()}
function clearDrag(){dragId.value=null;dropEdge.value=null}
function dropClass(id){return dropEdge.value?.id===id?(dropEdge.value.after?'ch-arc-drop-after':'ch-arc-drop-before'):''}
</script>
<template>
 <SettingsGroup :label="t('homeArcTitle')" show-label :reset-keys="keys">
  <details class="ch-arc-settings" @toggle="detailsToggle">
   <summary><span>{{tr('Настроить меню','Customize menu')}}</span><span class="secondary ch-arc-summary-mode">{{modes.find(m=>m.value===layout.homeActionMenuMode)?.label}}</span><ChevronRight :size="14" aria-hidden="true"/></summary>
   <div class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><div class="pc-help-label"><label class="cc-caption bold" for="cc-home-arc-mode">{{t('homeActionMenuMode')}}</label><ContextHelp topic="arcMenu" :lang="lang"/></div><p class="cc-help">{{t('homeArcModeHelp')}}</p></div><ControlSelect id="cc-home-arc-mode" setting-key="homeActionMenuMode" :model-value="layout.homeActionMenuMode" :options="modes" :label="t('homeActionMenuMode')" @update:model-value="settings.homeActionMenuMode=$event"/></div>
   <p class="ch-arc-help">{{tr('Скрытые команды остаются доступны через поиск и классическое меню. Системное снижение прозрачности имеет приоритет.','Hidden actions remain available through search and the classic menu. System reduced-transparency settings take priority.')}}</p>
   <div v-if="detailsOpen" class="ch-arc-preview-stage" :aria-label="tr('Интерактивный предпросмотр без выполнения команд','Interactive preview without executing commands')">
    <div ref="previewBlocked" class="ch-arc-preview-card" aria-hidden="true"><span>{{tr('Область запуска игры','Game launch area')}}</span><span class="ch-arc-preview-play"><Play :size="13"/>{{tr('Играть','Play')}}</span></div>
    <span class="ch-arc-preview-hint" aria-hidden="true">{{tr('Предпросмотр','Preview')}}</span>
    <div class="ch-arc-preview-dock"><button ref="previewAnchor" type="button" class="cmd-action ch-arc-preview-trigger" :aria-expanded="previewOpen" :aria-haspopup="classic?'dialog':'menu'" @click="togglePreview">{{tr('Действия','Actions')}}</button></div>
    <ArcActionMenu v-if="!classic" :open="previewOpen" :anchor="previewAnchor" :items="ordered" :complete-count="descriptors.length" :blocked="previewBlocked" :lang="lang" :radius="layout.homeArcRadius" :button-size="layout.homeArcButtonSize" :gap="layout.homeArcGap" :opacity="layout.homeArcOpacity/100" :labels="layout.homeArcLabels" preview @dismiss="closePreview" @preview-run="previewRun" @classic="previewClassic"/>
    <PopupMotionTransition stagger :anchor="previewAnchor"><CommandActions v-if="classic&&previewOpen" :options="descriptors" :ru="ru" :title="tr('Предпросмотр','Preview')" @dismiss="closePreview()" @run="previewRun"/></PopupMotionTransition>
   </div>
   <p class="ch-arc-help ch-arc-result" role="status" aria-live="polite">{{announcement||tr('Откройте «Действия» и попробуйте кнопки. Это демонстрация — они ничего не запускают.','Open Actions and try the buttons. This is a demonstration; they do not execute commands.')}}</p>
   <div v-for="[key,id] in rangeControls" :key="key" class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><label class="cc-caption bold" :for="id">{{t(key)}}</label></div><div class="cc-field ch-arc-range"><input :id="id" type="range" :min="HOME_ARC_LIMITS[key][0]" :max="HOME_ARC_LIMITS[key][1]" step="1" :value="layout[key]" :data-setting-key="key" :aria-valuetext="layout[key]+' '+unit(key)" @input="settings[key]=Number($event.currentTarget.value)"/><output :for="id">{{layout[key]}}{{key==='homeArcOpacity'?'%':' '+unit(key)}}</output></div></div>
   <div class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><label class="cc-caption bold" for="cc-home-arc-labels">{{t('homeArcLabels')}}</label></div><ControlSelect id="cc-home-arc-labels" setting-key="homeArcLabels" :model-value="layout.homeArcLabels" :options="labels" :label="t('homeArcLabels')" @update:model-value="settings.homeArcLabels=$event"/></div>
   <p class="ch-arc-help">{{tr('Перетащите действия за ручку или измените порядок стрелками. Действия, недоступные в текущем контексте, не появятся.','Drag actions or use the arrow controls. Actions unavailable in the current context are omitted.')}}</p>
   <div class="ch-items ch-arc-items" data-setting-key="homeArcOrder" role="list" :aria-label="t('homeArcOrder')">
    <div v-for="(id,index) in layout.homeArcOrder" :key="id" class="ch-item ch-arc-item" :class="[{'ch-arc-hidden':!isVisible(id)||footerHidden(id),'ch-arc-dragging':dragId===id},dropClass(id)]" :data-home-id="id" role="listitem" @dragover="dragOver($event,id)" @dragleave="e=>{if(dropEdge?.id===id&&!e.currentTarget.contains(e.relatedTarget))dropEdge=null}" @drop="drop($event,id)">
      <button type="button" class="ch-arc-grip" tabindex="-1" draggable="true" :aria-label="tr('Перетащить','Drag to reorder')+': '+byId.get(id)?.label" @dragstart="beginDrag($event,id)" @dragend="clearDrag"><GripVertical :size="15" aria-hidden="true"/></button>
      <component :is="byId.get(id)?.icon" :size="16" class="ch-arc-icon" aria-hidden="true"/>
      <span class="ch-arc-name" :title="byId.get(id)?.label">{{byId.get(id)?.label}}<small v-if="footerHidden(id)">{{tr('Скрыто на нижней панели','Hidden in bottom bar')}}</small></span>
      <button type="button" class="ch-arc-btn" data-move="up" :disabled="index===0" :aria-label="tr('Переместить выше','Move up')+': '+byId.get(id)?.label" @click="reorder(id,moveHomeItem(layout.homeArcOrder,id,index-1),$event)"><ArrowUp :size="14" aria-hidden="true"/></button>
      <button type="button" class="ch-arc-btn" data-move="down" :disabled="index===layout.homeArcOrder.length-1" :aria-label="tr('Переместить ниже','Move down')+': '+byId.get(id)?.label" @click="reorder(id,moveHomeItem(layout.homeArcOrder,id,index+1),$event)"><ArrowDown :size="14" aria-hidden="true"/></button>
      <button type="button" class="toggle" role="switch" :class="{on:isVisible(id)}" :aria-label="tr('Показывать на дуге','Show on arc')+': '+byId.get(id)?.label" :aria-checked="isVisible(id)" data-setting-key="homeArcHidden" @click="toggle(id)"><ControlSwitchThumb :active="isVisible(id)"/></button>
    </div>
   </div>
  </details>
 </SettingsGroup>
</template>
<style scoped>
.ch-arc-settings{min-width:0;padding:.3rem 0}.ch-arc-settings>summary{min-height:2rem;display:flex;align-items:center;gap:.45rem;cursor:pointer;list-style:none;padding:.25rem .25rem;font:var(--pc-type-row);font-weight:500;min-width:0}.ch-arc-settings>summary::-webkit-details-marker{display:none}.ch-arc-settings>summary>span:first-child{min-width:0;flex:1}.ch-arc-summary-mode{font:var(--pc-type-meta);font-weight:400}.ch-arc-settings>summary svg{flex:none;color:var(--pc-ink-muted)}.ch-arc-settings[open]>summary svg{rotate:90deg}.ch-arc-settings>summary:focus-visible{outline:2px solid var(--pc-focus-visible,var(--color-brand));outline-offset:1px;border-radius:var(--pc-radius-control)}
.ch-arc-help{font:var(--pc-type-description,400 12px/1.45 system-ui);color:var(--pc-ink-muted);margin:.55rem .25rem;line-height:1.45}.ch-arc-result{min-height:1.7em}
.ch-arc-preview-stage{position:relative;isolation:isolate;width:100%;height:15.5rem;min-width:0;border:1px solid var(--pc-stroke-edge);border-radius:var(--pc-radius-panel,1rem);background:var(--pc-window-solid,var(--surface-1));overflow:hidden;padding:.6rem}
.ch-arc-preview-card{height:2.55rem;display:flex;align-items:center;justify-content:space-between;gap:.3rem;padding:0 .55rem;border-radius:var(--pc-radius-control,.5rem);border:1px solid var(--pc-stroke-subtle);background:var(--pc-fill-control);font:var(--pc-type-meta);color:var(--pc-ink-muted);overflow:hidden}.ch-arc-preview-card>span:first-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-arc-preview-play{display:flex;align-items:center;gap:.2rem;border-radius:999px;padding:.3rem .5rem;background:var(--pc-fill-selected);color:var(--pc-ink);white-space:nowrap}.ch-arc-preview-hint{position:absolute;bottom:.78rem;left:.7rem;font:var(--pc-type-meta);color:var(--pc-ink-muted);pointer-events:none}.ch-arc-preview-dock{position:absolute;bottom:.5rem;right:.5rem;z-index:46;pointer-events:none}.ch-arc-preview-dock button{pointer-events:auto}.ch-arc-preview-trigger{min-height:2rem;padding:.3rem .55rem;border-radius:999px;cursor:pointer;color:var(--pc-ink);border:1px solid var(--pc-stroke-subtle);background:var(--pc-fill-control);font:var(--pc-type-meta)}
.ch-arc-preview-stage :deep(.cmd-action-panel){bottom:3rem;right:.5rem;left:auto;max-height:calc(100% - 3.5rem);width:min(17rem,calc(100% - 1rem));overflow:auto}.ch-arc-range{display:flex;align-items:center;gap:.45rem;min-width:0}.ch-arc-range input{width:min(7rem,100%);accent-color:var(--color-brand);min-width:0}.ch-arc-range output{width:3.3rem;flex:none;text-align:right;font:var(--pc-type-meta);font-variant-numeric:tabular-nums;white-space:nowrap}
.ch-arc-items{display:grid;gap:2px;padding:0 .1rem .35rem;min-width:0}.ch-arc-item{position:relative;display:flex;align-items:center;gap:.25rem;min-height:2.2rem;padding:.2rem .12rem;min-width:0;border-radius:var(--pc-radius-control)}.ch-arc-item:hover{background:var(--pc-fill-control)}.ch-arc-name{flex:1;min-width:0;font:var(--pc-type-row);font-weight:450;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.ch-arc-name small{display:block;color:var(--pc-ink-muted);font:var(--pc-type-meta);overflow:hidden;text-overflow:ellipsis}.ch-arc-icon{color:var(--pc-ink-muted);flex:none}.ch-arc-hidden .ch-arc-name{color:var(--pc-ink-muted)}.ch-arc-dragging{opacity:.65}.ch-arc-grip,.ch-arc-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;appearance:none;background:transparent;border:0;border-radius:var(--pc-radius-control);color:var(--pc-ink-muted);min-height:1.6rem;min-width:1.5rem;padding:.2rem}.ch-arc-grip{cursor:grab}.ch-arc-btn:hover:not(:disabled){color:var(--pc-ink);background:var(--pc-fill-selected)}.ch-arc-btn:disabled{opacity:.35}.ch-arc-btn:focus-visible,.ch-arc-preview-trigger:focus-visible{outline:2px solid var(--pc-focus-visible,var(--color-brand));outline-offset:1px}.ch-arc-drop-before::before,.ch-arc-drop-after::after{content:'';position:absolute;inset-inline:.25rem;height:2px;border-radius:999px;background:var(--pc-focus-visible,var(--color-brand));pointer-events:none;z-index:2}.ch-arc-drop-before::before{top:-1px}.ch-arc-drop-after::after{bottom:-1px}
</style>
