<script setup>
import {computed,ref,nextTick,inject} from 'vue'
import {ArrowDown,ArrowUp,GripVertical,Plus,RotateCcw,Star,X,Search,ChevronRight} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import CommandSurface from './CommandSurface.vue'
import ControlHomeLook from './ControlHomeLook.vue'
import ControlHomeArc from './ControlHomeArc.vue'
import CommandRowIcon from './CommandRowIcon.vue'
import CommandMatchText from './CommandMatchText.vue'
import TaskIndicator from './TaskIndicator.vue'
import SavedWallpaper from './SavedWallpaper.vue'
import KeyboardShortcut from './KeyboardShortcut.vue'
import {resolvedEffectPreset} from './effectPresets.js'
import {savedWallpaper} from './savedWallpaper.js'
import {normalizeHomeLayout,HOME_LAYOUT_DEFAULTS,HOME_COMMANDS,HOME_STARTS,moveHomeItem,insertHomeItem} from './homeLayout.js'
import {matchCommands} from './commandSearch.js'
import {hotkeyContext,hotkeyLabels,chordFor} from './hotkeys.js'
const p=defineProps({settings:{type:Object,required:true},lang:String,t:Function,builds:{type:Array,default:()=>[]},commands:{type:Array,default:()=>[]},logo:String,activity:Object,account:Object,update:Object})
const ru=computed(()=>p.lang==='ru'),tr=(a,b)=>ru.value?a:b
const layout=computed(()=>normalizeHomeLayout(p.settings))
const bindings=inject(hotkeyContext,ref(null)),shortcutFor=id=>hotkeyLabels(chordFor(bindings.value,id))
const text=(id)=>({
 resume:tr('Продолжить игру','Continue playing'),recent:tr('Недавние сборки','Recent instances'),favorites:tr('Закреплённые и избранные сборки','Pinned and favorite instances'),quick:tr('Быстрый доступ и команды','Quick access and commands'),
 friends:tr('Друзья','Friends'),tasks:tr('Задачи','Tasks'),actions:tr('Действия','Actions'),library:tr('Библиотека','Library'),catalog:tr('Поиск контента','Search content'),browse:tr('Поиск контента','Search content'),create:tr('Создать сборку','Create instance'),settings:tr('Настройки','Settings'),operations:tr('Задачи','Tasks'),home:tr('Главный экран','Home')
})[id]||id
const commandMap=computed(()=>new Map(p.commands.filter(c=>HOME_COMMANDS.includes(c?.id)).map(c=>[c.id,c])))
const buildMap=computed(()=>new Map(p.builds.filter(b=>b?.id&&!b.hidden).map(b=>[b.id,b])))
const commandLabel=id=>commandMap.value.get(id)?.title||text(id)
const buildLabel=id=>buildMap.value.get(id)?.name||tr('Недоступная сборка','Unavailable instance')
const groups=computed(()=>[
 {order:'homeSectionOrder',hidden:'homeHiddenSections',label:tr('Расположение главного экрана','Home composition'),labelFor:text},
 {order:'homeQuickOrder',hidden:'homeHiddenQuick',label:tr('Быстрые действия','Quick actions'),labelFor:commandLabel,icon:'command'},
 {order:'homeFooterOrder',hidden:'homeHiddenFooter',label:tr('Нижняя панель','Bottom actions'),labelFor:text,icon:'footer'},
 {order:'homePinnedBuilds',label:tr('Закреплённые сборки','Pinned instances'),labelFor:buildLabel,pin:'build',icon:'build'},
 {order:'homePinnedCommands',label:tr('Закреплённые команды','Pinned commands'),labelFor:commandLabel,pin:'command',icon:'command'}
])
const pinQueries=ref({build:'',command:''}),drag=ref(null),dropTarget=ref(null),announcement=ref('')
const availableBuilds=computed(()=>[...buildMap.value.values()].filter(b=>!layout.value.homePinnedBuilds.includes(b.id)).sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)))
const availableCommands=computed(()=>[...commandMap.value.values()].filter(c=>!layout.value.homePinnedCommands.includes(c.id)))
const buildRecords=computed(()=>availableBuilds.value.map(b=>({id:b.id,title:b.name,detail:b.meta,group:'build',suggested:true,kind:'instance',b})))
const commandRecords=computed(()=>availableCommands.value.map(c=>({...c,group:'command',kind:'command',target:c.id,icon:c.id,suggested:true})))
const matchesFor=kind=>matchCommands((kind==='build'?buildRecords:commandRecords).value,pinQueries.value[kind],1000)
const starts=computed(()=>HOME_STARTS.map(value=>({value,label:text(value)})))
const wallpaper=computed(()=>{const theme=p.settings.theme==='seasonal'?p.settings.seasonalBaseTheme:p.settings.theme;return theme==='oled'||(theme==='liquid-glass'&&p.settings.liquidGlassEnabled!==false&&!p.settings.glassReduceTransparency)?'':savedWallpaper(p.settings.customBg)})
const previewActivity=computed(()=>p.activity||{operations:0,sessions:0,count:0,issues:0,percent:null})
const isVisible=(group,id)=>!group.hidden||!layout.value[group.hidden].includes(id)
const rowIcon=(group,id)=>group.icon==='build'?{kind:'instance',b:buildMap.value.get(id)||{id},icon:'instance'}:{kind:'command',target:id==='tasks'?'operations':id,icon:id==='tasks'?'operations':id}
function toggle(group,id){
 if(!group.hidden)return
 const old=layout.value[group.hidden]
 p.settings[group.hidden]=old.includes(id)?old.filter(x=>x!==id):[...old,id]
}
function changeOrder(group,id,next){
 const old=layout.value[group.order]
 if(!old.some((v,i)=>v!==next[i]))return false
 p.settings[group.order]=next
 announcement.value=tr('Новая позиция: ','New position: ')+group.labelFor(id)+' · '+(next.indexOf(id)+1)+' / '+next.length
 return true
}
function reorder(group,id,index,event){
 if(!changeOrder(group,id,moveHomeItem(layout.value[group.order],id,index)))return
 const row=event?.currentTarget.closest('.ch-item'),direction=event?.currentTarget.dataset.move
 // Reordering a keyed item retains the node, including keyboard focus.
 // At a boundary, move focus to its still-enabled counterpart instead of body.
 nextTick(()=>{
  if(!row?.isConnected||!direction)return
  const control=row.querySelector('[data-move="'+direction+'"]')
  if(control?.disabled)row.querySelector('[data-move]:not(:disabled)')?.focus({preventScroll:true})
 })
}
function clearDrag(){drag.value=null;dropTarget.value=null}
function beginDrag(event,key,id){
 drag.value={key,id};dropTarget.value=null
 if(event.dataTransfer){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',id)}
}
function insertionEdge(event){
 const rect=event.currentTarget.getBoundingClientRect()
 return event.clientY>=rect.top+rect.height/2
}
function dragOver(event,key,id){
 if(drag.value?.key!==key||drag.value.id===id){dropTarget.value=null;return}
 event.preventDefault()
 if(event.dataTransfer)event.dataTransfer.dropEffect='move'
 dropTarget.value={key,id,after:insertionEdge(event)}
}
function leaveTarget(event,key,id){
 if(dropTarget.value?.key===key&&dropTarget.value.id===id&&!event.currentTarget.contains(event.relatedTarget))dropTarget.value=null
}
function finishDrop(event,group,id){
 if(drag.value?.key===group.order&&drag.value.id!==id){
  event.preventDefault()
  const after=insertionEdge(event),source=drag.value.id
  changeOrder(group,source,insertHomeItem(layout.value[group.order],source,id,after))
 }
 clearDrag()
}
function dropClass(group,id){
 const target=dropTarget.value
 return target?.key===group.order&&target.id===id?(target.after?'ch-drop-after':'ch-drop-before'):''
}
function pin(kind,id,event){
 const build=kind==='build',key=build?'homePinnedBuilds':'homePinnedCommands',valid=build?buildMap.value:commandMap.value
 if(!valid.has(id)||layout.value[key].includes(id)||layout.value[key].length>=16)return
 const section=build?'favorites':'quick'
 p.settings[key]=[...layout.value[key],id]
 p.settings.homeHiddenSections=layout.value.homeHiddenSections.filter(x=>x!==section)
 announcement.value=tr('Закреплено: ','Pinned: ')+(build?buildLabel(id):commandLabel(id))
 const input=event.currentTarget.closest('.ch-pin-add')?.querySelector('input')
 nextTick(()=>input?.focus({preventScroll:true}))
}
function remove(group,id,event){
 const row=event.currentTarget.closest('.ch-item'),fallback=row?.parentElement?.nextElementSibling?.querySelector('summary'),neighbor=row?.nextElementSibling||row?.previousElementSibling
 p.settings[group.order]=layout.value[group.order].filter(x=>x!==id)
 announcement.value=tr('Откреплено: ','Unpinned: ')+group.labelFor(id)
 nextTick(()=>{
  const target=neighbor?.querySelector('button[aria-label^="'+tr('Открепить','Unpin')+'"]')||fallback
  target?.focus({preventScroll:true})
 })
}
function reset(){
 for(const [key,value] of Object.entries(HOME_LAYOUT_DEFAULTS))p.settings[key]=Array.isArray(value)?[...value]:value
 p.settings.ditherEnabled=true;p.settings.chromaticGlowEnabled=true
 p.settings.effectsPreset=resolvedEffectPreset(p.settings)
 pinQueries.value={build:'',command:''};clearDrag()
 announcement.value=tr('Стандартное расположение восстановлено.','Default layout restored.')
}
</script>
<template>
 <ControlHomeLook :settings="settings" :lang="lang" :t="t" :build="builds.find(b=>b.lastPlayed&&!b.hidden)"/>
 <SettingsGroup :label="tr('Предпросмотр','Live preview')" show-label>
   <div class="ch-preview" :aria-label="tr('Уменьшенная область предпросмотра; команды не выполняются','Preview area; commands do not execute')">
     <CommandSurface preview :ru="ru" :home-settings="settings" :builds="builds" :commands="commands" :logo="logo" :account="account" :update="update" :activity="activity">
       <template #preview-background><SavedWallpaper v-if="wallpaper" :src="wallpaper" :blur="settings.customBgBlur" :dim="settings.customBgDim" motion="off" paused/></template>
       <template #tasks><TaskIndicator :summary="previewActivity" :lang="lang" preview/></template>
     </CommandSurface>
   </div>
   <p class="ch-help ch-preview-note">{{tr('Изменения видны сразу. Здесь нельзя случайно запустить сборку или команду.','Changes appear immediately. Preview cannot launch an instance or command.')}}</p>
 </SettingsGroup>
 <SettingsGroup :label="tr('Главный экран','Home screen')" show-label :reset-keys="['startScreen','homeRecentCount','homeShowShortcuts']">
   <div class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><label class="cc-caption bold" for="cc-start-screen">{{tr('Стартовый экран','Start screen')}}</label><p class="cc-help">{{tr('Открывается после запуска лаунчера.','Shown after starting the launcher.')}}</p></div><ControlSelect id="cc-start-screen" setting-key="startScreen" :model-value="layout.startScreen" :options="starts" :label="tr('Стартовый экран','Start screen')" @update:model-value="settings.startScreen=$event"/></div>
   <div class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><label class="cc-caption bold" for="cc-home-recent">{{tr('Количество недавних сборок','Recent instances')}}</label><p class="cc-help">{{tr('Не дублирует последнюю или закреплённые сборки.','Does not duplicate the last or pinned instances.')}}</p></div><div class="cc-field ch-count"><input id="cc-home-recent" type="range" min="0" max="8" step="1" :value="layout.homeRecentCount" data-setting-key="homeRecentCount" :aria-valuetext="String(layout.homeRecentCount)" @input="settings.homeRecentCount=Number($event.currentTarget.value)"/><span>{{layout.homeRecentCount}}</span></div></div>
   <div class="settings-toggle-row cc-form-row" data-setting-key="homeShowShortcuts"><div class="cc-caption-stack"><label class="cc-caption bold" for="cc-home-shortcuts">{{tr('Подсказки горячих клавиш','Keyboard shortcut hints')}}</label><p class="cc-help">{{tr('Скрывает подсказки на главном экране, но не отключает сочетания.','Hides key hints on Home without disabling shortcuts.')}}</p></div><button id="cc-home-shortcuts" type="button" class="toggle" role="switch" :class="{on:layout.homeShowShortcuts}" :aria-checked="layout.homeShowShortcuts" :aria-label="tr('Подсказки горячих клавиш','Keyboard shortcut hints')" @click="settings.homeShowShortcuts=!layout.homeShowShortcuts"><ControlSwitchThumb :active="layout.homeShowShortcuts"/></button></div>
 </SettingsGroup>
 <ControlHomeArc :settings="settings" :lang="lang" :t="t"/>
 <SettingsGroup v-for="group in groups" :key="group.order" :label="group.label" show-label :reset-keys="[group.order,...(group.hidden?[group.hidden]:[])]">
   <p class="ch-help">{{group.pin==='build'?tr('Порядок закреплённых сборок. Избранное остаётся отдельным свойством сборки.','Pinned instances in your preferred order. Favorites remain a separate instance property.'):group.pin==='command'?tr('Показываются перед быстрыми действиями без повторов.','Shown before quick actions without duplicates.'):group.order==='homeFooterOrder'?tr('Порядок действует в классическом режиме, а видимость друзей, задач и кнопки действий — также для дуги.','Order applies in classic mode; visibility of Friends, Tasks and Actions also applies to the arc.'):tr('Перетащите за ручку или используйте стрелки. Можно скрыть отдельно.','Drag by the handle or use arrows. Hide items individually.')}}</p>
   <div :data-setting-key="group.order" class="ch-items" role="list" :aria-label="group.label">
    <div v-for="(id,index) in layout[group.order]" :key="id" class="ch-item" role="listitem" :data-home-id="id" :class="[{'ch-hidden':!isVisible(group,id),'ch-dragging':drag?.key===group.order&&drag.id===id},dropClass(group,id)]" @dragover="dragOver($event,group.order,id)" @dragleave="leaveTarget($event,group.order,id)" @drop="finishDrop($event,group,id)">
      <button type="button" class="ch-grip" tabindex="-1" draggable="true" :title="tr('Перетащить','Drag to reorder')+': '+group.labelFor(id)" :aria-label="tr('Перетащить','Drag to reorder')+': '+group.labelFor(id)" @dragstart="beginDrag($event,group.order,id)" @dragend="clearDrag"><GripVertical :size="16"/></button>
      <CommandRowIcon v-if="group.icon" :row="rowIcon(group,id)" preview/>
      <span class="ch-item-name" :title="group.labelFor(id)">{{group.labelFor(id)}}<Star v-if="group.pin==='build'&&buildMap.get(id)?.favorite" :size="12"/></span>
      <KeyboardShortcut v-if="group.pin==='command'" :keys="shortcutFor(id)"/>
      <button type="button" class="ch-btn" data-move="up" :disabled="index===0" :aria-label="tr('Переместить выше','Move up')+': '+group.labelFor(id)" :title="tr('Выше','Up')" @click="reorder(group,id,index-1,$event)"><ArrowUp :size="14"/></button>
      <button type="button" class="ch-btn" data-move="down" :disabled="index===layout[group.order].length-1" :aria-label="tr('Переместить ниже','Move down')+': '+group.labelFor(id)" :title="tr('Ниже','Down')" @click="reorder(group,id,index+1,$event)"><ArrowDown :size="14"/></button>
      <button v-if="group.hidden" type="button" role="switch" class="toggle" :class="{on:isVisible(group,id)}" :aria-label="tr('Показывать','Show')+': '+group.labelFor(id)" :aria-checked="isVisible(group,id)" :data-setting-key="group.hidden" @click="toggle(group,id)"><ControlSwitchThumb :active="isVisible(group,id)"/></button>
      <button v-else type="button" class="ch-btn" :aria-label="tr('Открепить','Unpin')+': '+group.labelFor(id)" :title="tr('Открепить','Unpin')" @click="remove(group,id,$event)"><X :size="14"/></button>
    </div>
   </div>
   <details v-if="group.pin" class="ch-pin-add">
     <summary><Plus :size="15"/>{{group.pin==='build'?tr('Закрепить сборку','Pin an instance'):tr('Закрепить команду','Pin a command')}}<ChevronRight :size="14" class="ch-chevron"/></summary>
     <label class="ch-pin-search"><Search :size="15"/><input :id="'cc-home-pin-'+group.pin" v-model="pinQueries[group.pin]" type="search" autocomplete="off" :aria-label="group.pin==='build'?tr('Поиск сборок для закрепления','Find instances to pin'):tr('Поиск команд для закрепления','Find commands to pin')" :placeholder="group.pin==='build'?tr('Найти сборку…','Find an instance…'):tr('Найти команду…','Find a command…')" @keydown.esc.stop="pinQueries[group.pin]=''"/></label>
     <div v-if="layout[group.order].length>=16" class="ch-help">{{tr('Можно закрепить до 16 элементов.','Pin up to 16 items.')}}</div>
     <div v-else-if="!matchesFor(group.pin).length" class="ch-help">{{pinQueries[group.pin]?tr('Ничего не найдено.','No matches.'):tr('Нет доступных элементов для закрепления.','No available items to pin.')}}</div>
     <div v-else class="ch-pin-results" role="list" :aria-label="group.label">
       <button v-for="record in matchesFor(group.pin)" :key="record.id" type="button" class="ch-pin-result" :data-pin-id="record.id" :aria-label="tr('Закрепить','Pin')+': '+record.title" @click="pin(group.pin,record.id,$event)">
         <CommandRowIcon :row="record" preview/><span class="ch-pin-copy"><span><CommandMatchText :text="record.title" :query="pinQueries[group.pin]"/></span><small v-if="record.detail"><CommandMatchText :text="record.detail" :query="pinQueries[group.pin]"/></small></span><Star v-if="record.b?.favorite" :size="12" class="ch-fav"/><Plus :size="16" class="ch-add"/>
       </button>
     </div>
   </details>
 </SettingsGroup>
 <SettingsGroup :label="tr('Восстановление','Restore')" show-label>
   <p class="ch-help">{{tr('Поиск и горячие клавиши работают даже при скрытых элементах.','Search and keyboard shortcuts work even when their elements are hidden.')}}</p>
   <button type="button" class="ch-btn ch-reset" @click="reset"><RotateCcw :size="15"/>{{tr('Восстановить главный экран по умолчанию','Restore default Home')}}</button>
 </SettingsGroup>
 <span class="ch-live" role="status" aria-live="polite">{{announcement}}</span>
</template>
<style scoped>
.ch-preview{position:relative;margin:.75rem;max-height:min(34rem,65vh);overflow-y:auto;overflow-x:hidden;border-radius:var(--pc-radius-panel,1rem);border:1px solid var(--pc-stroke-edge);background:var(--pc-window-solid,var(--surface-1));scrollbar-width:thin}
.ch-preview-note{margin-top:-.15rem!important}.ch-preview :deep(.cmd-preview){width:100%;height:auto;max-height:none;min-height:0;max-width:none;margin:0;border:0;border-radius:inherit;box-shadow:none;pointer-events:none;grid-template-rows:auto auto auto}
.ch-preview :deep(.cmd-preview .cmd-results){overflow:visible}
.ch-preview :deep(.cmd-preview .pc-chromatic-play::before),.ch-preview :deep(.cmd-preview .pc-chromatic-play::after){animation:none!important;transition:none!important}
.ch-preview :deep(.cmd-preview .spin){animation:none!important}
.ch-help{font:var(--pc-type-description,400 12px/1.45 system-ui);color:var(--pc-ink-muted);margin:.55rem .75rem;line-height:1.45}
.ch-items{padding:0 .45rem .35rem;display:grid;gap:2px}.ch-item{position:relative;display:flex;align-items:center;gap:.3rem;padding:.25rem .25rem;min-width:0;border-radius:var(--pc-radius-control,.4rem);min-height:2.1rem}
.ch-item:hover{background:var(--pc-fill-control)}.ch-item.ch-dragging{opacity:.65}.ch-hidden .ch-item-name{color:var(--pc-ink-muted)}
.ch-drop-before::before,.ch-drop-after::after{content:'';position:absolute;inset-inline:.25rem;height:2px;border-radius:999px;background:var(--pc-focus-visible,var(--color-brand));pointer-events:none;z-index:2}
.ch-drop-before::before{top:-1px}.ch-drop-after::after{bottom:-1px}
.ch-item-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:var(--pc-type-row,500 13px/1.35 system-ui);font-weight:450}.ch-item-name svg{vertical-align:middle;margin-left:.3rem;color:var(--color-brand)}
.ch-items :deep(.cmd-tile),.ch-pin-results :deep(.cmd-tile){width:1.5rem;height:1.5rem;flex:0 0 1.5rem;border-radius:.375rem}
.ch-grip,.ch-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;flex:none;gap:.3rem;background:transparent;border:0;border-radius:var(--pc-radius-control,.35rem);color:var(--pc-ink-muted);padding:.32rem;min-width:1.6rem;min-height:1.6rem}
.ch-grip{cursor:grab}.ch-grip:active{cursor:grabbing}.ch-btn:hover:not(:disabled){background:var(--pc-fill-selected,var(--pc-selected));color:var(--pc-ink)}.ch-btn:disabled{opacity:.35}
.ch-btn:focus-visible,.ch-grip:focus-visible,.ch-pin-result:focus-visible,.ch-pin-add summary:focus-visible,.ch-pin-search:focus-within{outline:2px solid var(--pc-focus-visible,var(--color-brand));outline-offset:1px}
.ch-count{display:flex;gap:.45rem;align-items:center;min-width:0}.ch-count input{width:min(7rem,100%);accent-color:var(--color-brand)}.ch-count span{width:1.4rem;text-align:right;font-variant-numeric:tabular-nums}
.ch-pin-add{margin:.15rem .75rem .65rem;min-width:0}.ch-pin-add summary{display:flex;align-items:center;gap:.35rem;min-height:1.9rem;padding:.25rem .4rem;color:var(--pc-ink);font:var(--pc-type-meta);background:var(--pc-fill-control);border-radius:var(--pc-radius-control);cursor:pointer;list-style:none}.ch-pin-add summary::-webkit-details-marker{display:none}.ch-chevron{margin-left:auto;color:var(--pc-ink-muted)}.ch-pin-add[open] .ch-chevron{rotate:90deg}
.ch-pin-search{display:flex;align-items:center;gap:.4rem;padding:.35rem .5rem;margin:.5rem 0 .25rem;border-radius:var(--pc-radius-control);background:var(--pc-fill-control);border:1px solid var(--pc-stroke-subtle);color:var(--pc-ink-muted)}
.ch-pin-search input{appearance:none;border:0;background:transparent;outline:0;flex:1;min-width:0;color:var(--pc-ink);font:var(--pc-type-row);font-weight:400}.ch-pin-search input::placeholder{color:var(--pc-ink-muted)}
.ch-pin-results{max-height:12rem;overflow:auto;scrollbar-width:thin;display:grid;gap:2px;padding:2px}
.ch-pin-result{display:flex;align-items:center;min-width:0;gap:.5rem;text-align:left;background:transparent;border:0;padding:.3rem .4rem;border-radius:var(--pc-radius-control);color:var(--pc-ink);min-height:2rem;font:var(--pc-type-row);cursor:pointer}
.ch-pin-result:hover{background:var(--pc-fill-hover,var(--pc-fill-control))}.ch-pin-copy{display:grid;flex:1;min-width:0;gap:.1rem}.ch-pin-copy>*{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ch-pin-copy small{color:var(--pc-ink-muted);font:var(--pc-type-meta)}.ch-add,.ch-fav{color:var(--pc-ink-muted);flex:none}.ch-reset{color:var(--pc-ink);background:var(--pc-fill-control);font:var(--pc-type-meta);padding:.35rem .5rem;margin:0 .75rem .65rem;white-space:normal;text-align:left}
.ch-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (max-width:560px){.ch-item{gap:.15rem}.ch-grip,.ch-btn{min-width:1.35rem;padding:.22rem}.ch-items :deep(.pc-shortcut){display:none}}
</style>