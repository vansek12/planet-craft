<script setup>

import {computed,ref,shallowRef,nextTick,watch,onMounted,onBeforeUnmount,inject} from 'vue'
import {Play,Square,Minus,Copy,LibraryBig,Compass,PackagePlus,SlidersHorizontal,UserRound,UsersRound,Activity,CirclePlay,Box,FolderOpen,Star,Boxes,File,CornerDownLeft,Search,X,LoaderCircle,RefreshCw,ListChecks} from 'lucide-vue-next'
import {matchCommands,moveSelection,deferLookup,displayCommand,preserveCommandSelection,ignoreCommandKey,commandIntent,resolveCommandAction} from './commandSearch.js'
import CommandActions from './CommandActions.vue'
import ArcActionMenu from './ArcActionMenu.vue'
import {hotkeyContext,matchesHotkey,chordFor,hotkeyLabels} from './hotkeys.js'
import KeyboardShortcut from './KeyboardShortcut.vue'
import CommandRowIcon from './CommandRowIcon.vue'
import CommandMatchText from './CommandMatchText.vue'
import DynamicHalftone from './DynamicHalftone.vue'
import LaunchMotionMark from './LaunchMotionMark.vue'
import LaunchActionContent from './LaunchActionContent.vue'
import PopupMotionTransition from './ControlPopupTransition.vue'
import EmptyState from './EmptyState.vue'
import './commandSurface.css'
import {launcherHome,homeKeys,launchActionLabel} from './launcherHome.js'
import {homeVisible,homeCommandIds,homeArcActionOrder} from './homeLayout.js'
import {measureQuickAperture} from './quickAperture.js'
import {slideSelection,morphInteraction,cancelInteraction} from './interactionMotion.js'
import {createAnimatedListMotion} from './animatedListMotion.js'
const p=defineProps({preview:Boolean,logoMenuOpen:Boolean,accountMenuOpen:Boolean,updateMenuOpen:Boolean,account:{type:Object,default:null},update:{type:Object,default:null},activity:{type:Object,default:null},homeSettings:{type:Object,default:()=>({})},ru:Boolean,builds:{type:Array,default:()=>[]},commands:{type:Array,default:()=>[]},recent:{type:Array,default:()=>[]},items:{type:Array,default:()=>[]},lookup:{type:Function,default:async()=>[]},overlay:Boolean,fitReady:Boolean,logo:String,resizeLabel:String,windowControls:Boolean,windowMaximized:Boolean,windowActionPending:Boolean})
const emit=defineEmits(['choose','logs','close','command','play','stop','inspect','folder','favorite','resize-window','logo-menu','account-menu','update-menu','minimize-window','toggle-maximize','close-window'])
const actionAnchor=shallowRef(null),brand=ref(null),surface=ref(null),field=ref(null),list=ref(null),q=ref(''),selectionKey=ref(null),actions=ref(false),actionTargetId=ref(null),remote=ref([]),remoteQuery=ref(''),status=ref('')
const keyboardSelecting=ref(false)
const logoTrigger=ref(null),accountTrigger=ref(null),updateTrigger=ref(null)
const actionPresentation=ref('classic'),arcBlocked=shallowRef(null),switchingActions=ref(false)
let openedArcIntents=new Map()
const avatarRevision=ref(0),avatarLoaded=ref(-1),avatarFailed=ref(-1)
const avatarSrc=computed(()=>typeof p.account?.avatar==='string'?p.account.avatar:'')
watch([()=>p.account?.key,()=>p.account?.avatarKind,avatarSrc],()=>{avatarRevision.value++;avatarLoaded.value=avatarFailed.value=-1},{flush:'sync'})
function avatarResult(event,loaded){
 const revision=Number(event.currentTarget.dataset.avatarRevision)
 if(revision!==avatarRevision.value)return
 if(loaded&&event.currentTarget.naturalWidth>0)avatarLoaded.value=revision
 else avatarFailed.value=revision
}
const updatePhase=computed(()=>['available','downloading','ready','installing'].includes(p.update?.phase)?p.update.phase:'')
const updatePercent=computed(()=>Number.isFinite(p.update?.progress)?Math.min(100,Math.max(0,Math.round(p.update.progress))):null)
const updateText=computed(()=>({
 available:tx('Обновить','Update'),
 downloading:p.update?.verifying?tx('Проверка…','Verifying…'):tx('Загрузка','Downloading')+(updatePercent.value==null?'':' '+updatePercent.value+'%'),
 ready:tx('Установить','Install'),installing:tx('Установка…','Installing…')
})[updatePhase.value]||'')
const updateLabel=computed(()=>[updateText.value,p.update?.version?'v'+p.update.version:''].filter(Boolean).join(' · '))
watch(updatePhase,(phase,before)=>{
 if(!phase&&before&&!p.preview&&document.activeElement===updateTrigger.value)nextTick(()=>accountTrigger.value?.focus({preventScroll:true}))
})
function homeControl(kind,event){
 if(p.preview||p.overlay||kind==='update-menu'&&p.update?.disabled)return
 dismissActions(false)
 emit(kind,event.currentTarget)
}
const tx=(a,b)=>p.ru?a:b
const hasCaption=computed(()=>p.windowControls&&!p.preview&&!p.overlay)
const maximizeLabel=computed(()=>p.windowMaximized?tx('Восстановить окно','Restore window'):tx('Развернуть окно','Maximize window'))
function captionAction(kind){
 if(!hasCaption.value||kind==='toggle-maximize'&&p.windowActionPending)return
 dismissActions(false)
 emit(kind)
}
const bindings=inject(hotkeyContext,ref(null)), shortcutFor=id=>hotkeyLabels(chordFor(bindings.value,id))
const homeShortcutIds=new Set([...Object.keys(homeKeys),'import'])
const home=computed(()=>launcherHome(p.builds,p.homeSettings))
const friendStats=computed(()=>{
 const total=Math.max(0,Number(p.account?.friendCount)||0)
 const online=p.account?.friendsHere
 const connected=Number.isInteger(online)
 const split=connected&&home.value.layout.homeFriendCount==='online'&&total>0
 const label=tx('Друзья','Friends')+' · '+total+' · '+(connected?tx('В сети ','Online ')+online:tx('Статус недоступен','Status unavailable'))
 return {total,online,connected,split,label}
})
const idle=computed(()=>p.preview||!p.overlay&&!q.value.trim())
const showShortcuts=computed(()=>!idle.value||home.value.layout.homeShowShortcuts)
const makeBuild=(b,kind,group)=>({id:'b:'+b.id,kind,group,title:b.name,detail:b.meta,b,icon:'instance'})
const commandMap=computed(()=>new Map(p.commands.map(c=>[c.id,c])))
const homeCmds=computed(()=>homeCommandIds(home.value.layout,p.commands))
const homeFooter=computed(()=>homeVisible(home.value.layout.homeFooterOrder,home.value.layout.homeHiddenFooter))
const arcMode=computed(()=>!p.overlay&&home.value.layout.homeActionMenuMode==='arc')
const shownFooter=computed(()=>arcMode.value?homeFooter.value.filter(id=>id==='actions'):homeFooter.value)
const taskCount=computed(()=>Number.isFinite(p.activity?.count)?Math.max(0,Math.floor(p.activity.count)):0)
const taskDetail=computed(()=>{
 if(!p.activity)return ''
 const numeric=(key)=>Number.isFinite(p.activity[key])?Math.max(0,Math.floor(p.activity[key])):0
 const details=[tx('Операции','Operations')+': '+numeric('operations'),tx('Сеансы','Sessions')+': '+numeric('sessions')]
 if(numeric('issues'))details.push(tx('Ошибки','Errors')+': '+numeric('issues'))
 if(Number.isFinite(p.activity.percent))details.push(Math.max(0,Math.min(100,Math.round(p.activity.percent)))+'%')
 return details.join(' · ')
})
const showTaskActivity=computed(()=>arcMode.value&&taskCount.value>0&&!home.value.layout.homeHiddenFooter.includes('tasks')&&!home.value.layout.homeArcHidden.includes('operations'))
const actionLabel=computed(()=>tx('Действия','Actions')+(showTaskActivity.value?' · '+tx('Задачи','Tasks')+': '+taskCount.value+(taskDetail.value?' · '+taskDetail.value:''):''))
watch([()=>p.logoMenuOpen,()=>p.accountMenuOpen,()=>p.updateMenuOpen],values=>{if(values.some(Boolean))dismissActions(false)},{flush:'sync'})
const makeCommand=(id,group)=>({id:'c:'+id,target:id,kind:'command',title:commandMap.value.get(id).title,icon:id,group})
const homeRows=computed(()=>home.value.sections.flatMap(section=>{
 const h=home.value
 if(section==='resume')return h.resume?[makeBuild(h.resume,'resume',tx('Продолжить игру','Continue playing'))]:[]
 if(section==='recent')return h.others.map(b=>makeBuild(b,'launch',Number.isFinite(b.lastPlayed)&&b.lastPlayed>0?tx('Недавние сборки','Recent instances'):tx('Мои сборки','My instances')))
 if(section==='favorites')return h.favorites.map(b=>makeBuild(b,'launch',tx('Закреплённые и избранные сборки','Pinned and favorite instances')))
 if(section==='quick')return [...homeCmds.value.pinned.map(id=>makeCommand(id,tx('Закреплённые команды','Pinned commands'))),...homeCmds.value.quick.map(id=>makeCommand(id,tx('Быстрый доступ','Quick access')))]
 return []
}))
const defaults=computed(()=>[
 ...[...p.builds].sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)).map(b=>({id:'b:'+b.id,kind:'launch',group:b.favorite?tx('Избранное','Favorites'):tx('Быстрый запуск','Quick launch'),title:b.name,detail:b.meta,b,icon:'instance'})),
 ...p.commands.map(c=>({id:'c:'+c.id,kind:'command',target:c.id,title:c.title,group:tx('Быстрый доступ','Quick access'),icon:c.id})),
 ...p.recent.slice(0,4).map(r=>({id:'r:'+r.id,kind:'command',target:'operations',title:r.title,detail:r.subtitle,typeLabel:tx('Операция','Operation'),group:tx('Недавние','Recent'),icon:'operations'}))])
const expandedFiles=ref(false)
const rows=computed(()=>{
 if(p.preview)return homeRows.value
 const term=q.value.trim()
 if(!term)return idle.value?homeRows.value:defaults.value
 const local=matchCommands(p.items,term)
 const related=local.filter(r=>r.kind==='file'&&!matchCommands([{...r,detail:r.file}],term).length)
 const direct=local.filter(r=>!related.includes(r))
 const exact=r=>r.kind==='instance'&&r.title.toLowerCase()===term.toLowerCase()
 direct.sort((a,b)=>Number(exact(b))-Number(exact(a)))
 const group=tx('Контент в этой сборке','Content in this instance')
 if(related.length){
   direct.push({id:'related',kind:'related',title:group,detail:(expandedFiles.value?'− ':'+ ')+related.length,group,icon:'folder'})
   if(expandedFiles.value)direct.push(...related.map(r=>({...r,group})))
 }
 if(/[\p{L}\d]/u.test(term))direct.push({id:'catalog-query',kind:'catalog-query',title:tx('Искать в каталоге','Search catalog'),detail:term,target:term,group:tx('Каталог','Catalog'),icon:'catalog'})
 if(remoteQuery.value===term)direct.push(...remote.value)
 return direct.map(r=>displayCommand(r,{setting:tx('Настройка','Setting'),file:tx('Файл','File'),project:'Modrinth'}))
})
// Rows scroll inside the shared launcher geometry. Do not measure the list
// or write a native window size when results change or Home remounts.
const resultRowsMotion=createAnimatedListMotion()
let disposed=false
watch(()=>p.fitReady,ready=>{if(ready)updateResultsMotion();else resultRowsMotion.suspend()},{flush:'post'})
function morphSearch(){if(p.preview)return;morphInteraction(brand.value,q.value.trim()?'search':'idle',{kind:'search',profile:'compact'})}
watch(()=>!!q.value.trim(),morphSearch,{flush:'post'})
onMounted(morphSearch)
onBeforeUnmount(()=>{disposed=true;actions.value=false;actionTargetId.value=null;selectionKey.value=null;resultRowsMotion.dispose();cancelInteraction(brand.value)})
const idx=computed({
 get:()=>rows.value.findIndex(r=>r.id===selectionKey.value),
 set:i=>{selectionKey.value=rows.value[i]?.id??null}
})
const selected=computed(()=>rows.value[idx.value]), prefix=computed(()=>p.preview?'pc-home-preview':p.overlay?'pc-overlay':'pc-home')
watch([q,()=>rows.value.map(r=>r.id)],([raw,keys],[oldRaw]=[])=>{
 if(disposed)return
 const reset=raw!==oldRaw
 if(actions.value&&(reset||(actionTargetId.value!=null&&!keys.includes(actionTargetId.value))))dismissActions(!reset)
 selectionKey.value=preserveCommandSelection(selectionKey.value,keys,reset)
},{immediate:true,flush:'sync'})
function updateSelectionMotion(){
 const el=list.value;if(p.preview||!el||disposed||(!p.overlay&&!p.fitReady))return;
 const row=el.querySelector('[aria-selected=true]:not(.home-resume)');
 resultRowsMotion.settle(row);slideSelection(el,row,row?selected.value?.id:null);
}
function updateResultsMotion(){if(!p.preview&&list.value&&!disposed){if(!p.overlay&&!p.fitReady){resultRowsMotion.suspend();return;}resultRowsMotion.sync(list.value,{structural:idle.value});updateSelectionMotion()}}
watch(()=>JSON.stringify(rows.value.map(r=>r.id)),updateResultsMotion,{flush:'post'})
watch(()=>selected.value?.id,updateSelectionMotion,{flush:'post'})
const labelFor=r=>r?.b?launchActionLabel(r.b,p.ru):tx('Открыть','Open')
const primaryLabel=computed(()=>labelFor(selected.value))
watch(q,(raw,_,clean)=>{
 if(p.preview)return
 expandedFiles.value=false;remote.value=[];remoteQuery.value='';status.value='';
 if(actions.value)dismissActions(false)
 const search=raw.trim();if(search.length<2)return
 status.value='loading'
 clean(deferLookup(search,p.lookup,(records,next)=>{
  if(disposed||q.value.trim()!==search)return
  remoteQuery.value=search;remote.value=records;status.value=next
 }))
})
let actionOpener=null;
function focusSearch(select=false){
 if(p.preview)return
 // Explicitly returning to Command search closes its anchored action panel.
 // An async focus request cannot jump through a newer modal or hidden route.
 dismissActions(false)
 nextTick(()=>{
  const input=field.value,node=surface.value,doc=node?.ownerDocument
  if(disposed||!input?.isConnected||!node?.isConnected||!input.getClientRects().length||input.closest('[inert]')||!doc)return
  const top=[...doc.querySelectorAll('.modal-back:not(.modal-leave-active):not([inert])')].filter(el=>el.getClientRects().length).at(-1)
  if(top&&!top.contains(node))return
  input.focus({preventScroll:true});if(select)input.select()
 })
}
defineExpose({focusSearch,closeActions:()=>dismissActions(false),logoTrigger,accountTrigger,updateTrigger})
function move(n){keyboardSelecting.value=true;if(actions.value)dismissActions(false);idx.value=moveSelection(idx.value,n,rows.value.length);nextTick(()=>list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))}
function pointerSelect(row){keyboardSelecting.value=false;return selectRow(row)}
function selectRow(row){
 if(p.preview||!row||!rows.value.some(current=>current.id===row.id))return false
 selectionKey.value=row.id;return true
}
function dispatchQuickCommand(code){
 if(p.preview)return
 // Measure before dispatch removes the home view; shortcuts and Enter use
 // exactly the same visible row as a direct pointer activation.
 const anchor=idle.value?measureQuickAperture(surface.value?.closest('.pc-shell'),code):null
 emit('command',code,anchor)
}
function primary(r=selected.value){
 if(p.preview)return
 const current=resolveCommandAction(r,rows.value);if(!current)return
 if(actions.value)dismissActions(false)
 if(current.kind==='related'){expandedFiles.value=!expandedFiles.value;return}
 if(current.b)emit(current.b.running?'stop':'play',current.b.id)
 else if(!q.value.trim()&&current.kind==='command')dispatchQuickCommand(current.target)
 else emit('choose',current)
}
const options=computed(()=>{
 const r=actions.value?rows.value.find(row=>row.id===actionTargetId.value):selected.value,b=r?.b||(r?.kind==='instance'?p.builds.find(x=>x.id===r.target):null)
 const os=r?[{key:'primary',group:'primary',icon:CornerDownLeft,label:labelFor(r),intent:commandIntent(r),disabled:!!r.b?.disabled,run:()=>primary(r)}]:[]
 if(b)os.push({key:'manage',group:'instance',hotkey:'manage',shortcut:shortcutFor('manage'),icon:SlidersHorizontal,label:tx('Управлять сборкой','Manage instance'),run:()=>emit('inspect',b.id)},{key:'fav',group:'instance',hotkey:'favorite',shortcut:shortcutFor('favorite'),icon:Star,label:b.favorite?tx('Убрать из избранного','Unfavorite'):tx('В избранное','Add to favorites'),run:()=>emit('favorite',b.id)},{key:'folder',group:'instance',hotkey:'folder',shortcut:shortcutFor('folder'),icon:FolderOpen,label:tx('Открыть папку','Open folder'),run:()=>emit('folder',b.id)})
 for(const [key,icon,label,code] of [['library',LibraryBig,tx('Библиотека','Library'),'KeyB'],['settings',SlidersHorizontal,tx('Настройки','Settings'),'Comma'],['friends',UserRound,tx('Друзья','Friends')],['operations',Activity,tx('Задачи','Tasks')]])if(r?.target!==key)os.push({key,group:'navigation',icon,label,hotkey:code?key:undefined,shortcut:code?shortcutFor(key):undefined,run:()=>emit('command',key)})
 if(p.resizeLabel)os.push({key:'size',group:'window',icon:Square,label:p.resizeLabel,run:()=>emit('resize-window')})
 return os})
const arcItems=computed(()=>{
 const r=actions.value?rows.value.find(row=>row.id===actionTargetId.value):selected.value
 // Friends/Tasks used to be separate footer controls. If the selected
 // command is itself Friends or Tasks, its real primary action stands in
 // for the semantic Arc entry rather than duplicating the same route.
 const projected=options.value.map(action=>{
  const substitute=action.key==='primary'&&r?.kind==='command'&&['friends','operations'].includes(r.target)?r.target:null
  const key=substitute||action.key,entry={...action,key,originalKey:action.key}
  if(key==='friends'){entry.label=tx('Друзья','Friends');entry.icon=UserRound}
  if(key==='operations'){entry.label=tx('Задачи','Tasks');entry.icon=ListChecks;entry.detail=taskDetail.value;entry.badge=taskCount.value||undefined}
  if(key==='manage')entry.shortLabel=tx('Управление','Manage')
  if(key==='folder')entry.shortLabel=tx('Папка','Folder')
  if(key==='fav')entry.shortLabel=tx('Избранное','Favorite')
  if(key==='primary'&&r?.title){entry.detail=r.title;entry.shortLabel=entry.label}
  return entry
 })
 return homeArcActionOrder(home.value.layout,projected)
})
function openActions(anchor,forceClassic=false){
 if(p.preview||actions.value||p.logoMenuOpen||p.accountMenuOpen||p.updateMenuOpen)return
 actionOpener=document.activeElement
 const trigger=surface.value?.querySelector('.cmd-footer .cmd-action')
 const arcEligible=arcMode.value&&!forceClassic&&trigger?.isConnected&&trigger.getClientRects().length&&(!anchor||anchor===trigger)
 actionTargetId.value=selected.value?.id??null
 actionPresentation.value=arcEligible?'arc':'classic'
 actionAnchor.value=arcEligible?trigger:anchor||trigger||actionOpener
 arcBlocked.value=surface.value?.querySelector('.home-resume')||null
 actions.value=true
 openedArcIntents=new Map(arcItems.value.map(item=>[item.key,item.intent]))
}
function showClassicActions(){
 if(!actions.value||actionPresentation.value!=='arc')return
 switchingActions.value=true;actionPresentation.value='classic'
 nextTick(()=>{switchingActions.value=false})
}
function runArc(key,intent){
 if(!actions.value||actionPresentation.value!=='arc')return
 const item=arcItems.value.find(entry=>entry.key===key)
 if(!item||item.disabled)return
 const action=options.value.find(entry=>entry.key===item.originalKey)
 const observed=intent===undefined?openedArcIntents.get(key):intent
 if(!action||action.intent!==observed){dismissActions();return}
 runAction(action)
}
function actionFocusout(event){
 if(actions.value&&!switchingActions.value&&!event.currentTarget.contains(event.relatedTarget))dismissActions(false)
}
function canRestoreActionFocus(){
 const node=surface.value,doc=node?.ownerDocument
 if(disposed||!node?.isConnected||node.closest('[inert]')||!doc?.hasFocus())return false
 // The global command palette is itself in a modal. It is not a newer
 // destination and must not suppress restoration of its own search field.
 const top=[...doc.querySelectorAll('.modal-back:not(.modal-leave-active):not([inert])')].filter(el=>el.getClientRects().length).at(-1)
 return !top||top.contains(node)
}
function restoreActionFocus(opener){
 if(!canRestoreActionFocus())return
 if(opener?.isConnected&&surface.value.contains(opener)&&opener.getClientRects().length&&!opener.closest('[inert]'))opener.focus({preventScroll:true})
 else field.value?.focus({preventScroll:true})
}
function dismissActions(restore=true){if(!actions.value)return;const opener=actionOpener;actionOpener=null;actions.value=false;actionTargetId.value=null;if(restore)nextTick(()=>restoreActionFocus(opener))}
function runAction(action){
 if(!action||!actions.value)return
 const current=options.value.find(a=>a.key===action.key)
 if(!current||current.disabled||current.intent!==action.intent)return
 if(actionTargetId.value!=null&&!rows.value.some(row=>row.id===actionTargetId.value)){dismissActions();return}
 const opener=actionOpener
 dismissActions(false)
 current.run()
 nextTick(()=>{
  if(!canRestoreActionFocus())return
  const doc=surface.value.ownerDocument,active=doc.activeElement
  // Don't steal focus from a different destination, but do restore within
  // the same palette for non-navigating actions such as Favorite.
  if(!active||active===doc.body||active.closest?.('.cmd-action-panel,.pc-arc-menu'))restoreActionFocus(opener)
 })
}
function toggleActions(e){actions.value?dismissActions():openActions(e?.currentTarget)}
function searchKey(e){
 if(p.preview||ignoreCommandKey(e)||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();move(e.key==='ArrowDown'?1:-1)}
 else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)primary()}
}
function key(e){
 if(p.preview||ignoreCommandKey(e))return
 if(!p.overlay&&!actions.value){const target=[...homeShortcutIds].find(id=>matchesHotkey(e,bindings.value,id));if(target){e.preventDefault();e.stopPropagation();if(!e.repeat)dispatchQuickCommand(target);return}}
 if(matchesHotkey(e,bindings.value,'actions')){e.preventDefault();e.stopPropagation();if(!e.repeat)toggleActions();return}
 if(e.key==='Escape'){if(actions.value){dismissActions()}else if(q.value){q.value='';focusSearch()}else if(p.overlay)emit('close');else return;e.preventDefault();e.stopPropagation()}
}
function rowLeave(el,done){el.inert=true;done()}
onMounted(()=>{if(p.preview)return;updateResultsMotion();if(p.overlay || !document.querySelector('.modal-back,[inert] .cmd-surface'))focusSearch()})
</script>
<template>
 <section ref="surface" class="cmd-surface" :data-pc-immersive-frame="preview?undefined:''" :data-pc-glass-reactive="preview?undefined:''" :inert="preview||undefined" :aria-hidden="preview||undefined" :class="{'cmd-overlay':overlay,'launcher-idle':idle,'cmd-preview':preview}" :role="overlay?'dialog':'region'" :aria-modal="overlay||undefined" :aria-label="tx('Поиск и команды','Search and commands')" @keydown="key" @focusout="actionFocusout">
  <slot v-if="preview" name="preview-background"/>
  <div class="cmd-head" :class="{'cmd-head-with-caption':hasCaption}" :data-pc-immersive-top="preview?undefined:''" :data-pc-shared="overlay||preview?undefined:'workspace-search'" data-pc-shared-kind="text" :data-searching="q.trim()?'true':undefined" :data-tauri-drag-region="preview?undefined:''"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><button v-if="!overlay" type="button" ref="logoTrigger" class="cmd-logo-trigger" :aria-label="tx('Меню Planet Craft','Planet Craft menu')" aria-haspopup="menu" :aria-controls="preview?undefined:'pc-main-nav'" :aria-expanded="!preview&&logoMenuOpen" @click="homeControl('logo-menu',$event)"><img ref="brand" :src="logo||'/logo.png'" alt="" class="cmd-brand"/></button><img v-else ref="brand" :src="logo||'/logo.png'" alt="" class="cmd-brand"/><input ref="field" v-model="q" :readonly="preview" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" :aria-controls="prefix+'-results'" :aria-activedescendant="selected?prefix+'-'+idx:undefined" :aria-label="tx('Поиск сборок и команд','Search instances and commands')" :placeholder="tx('Найти сборку, мод или команду…','Search instances, mods and commands…')" @keydown="searchKey"/><span v-if="!overlay" class="cmd-drag" :data-tauri-drag-region="preview?undefined:''" aria-hidden="true"></span><button v-if="overlay" class="cmd-head-action" :aria-label="tx('Закрыть','Close')" @click="$emit('close')"><X :size="16"/></button><button v-else-if="showShortcuts" class="cmd-head-action" :title="tx('Выбрать поле поиска','Focus search')" @click="focusSearch(true)"><KeyboardShortcut :keys="shortcutFor('palette')"/></button>
   <div v-if="hasCaption" class="cmd-caption" role="group" :aria-label="tx('Управление окном','Window controls')">
    <button type="button" class="cmd-caption-button" data-pc-caption="minimize" :aria-label="tx('Свернуть','Minimize')" :title="tx('Свернуть','Minimize')" @click="captionAction('minimize-window')"><Minus :size="16" :stroke-width="1.7" aria-hidden="true"/></button>
    <button type="button" class="cmd-caption-button" data-pc-caption="maximize" :disabled="windowActionPending" :aria-label="maximizeLabel" :title="maximizeLabel" @click="captionAction('toggle-maximize')"><Copy v-if="windowMaximized" :size="13" :stroke-width="1.65" aria-hidden="true"/><Square v-else :size="13" :stroke-width="1.65" aria-hidden="true"/></button>
    <button type="button" class="cmd-caption-button cmd-caption-close" data-pc-caption="close" :aria-label="tx('Закрыть лаунчер','Close launcher')" :title="tx('Закрыть лаунчер','Close launcher')" @click="captionAction('close-window')"><X :size="16" :stroke-width="1.7" aria-hidden="true"/></button>
   </div>
  </div>
  <div ref="list" class="cmd-results" :data-pc-immersive-scroll="preview?undefined:''" :id="prefix+'-results'" :data-keyboard-select="keyboardSelecting?'true':undefined" role="listbox" :aria-label="tx('Результаты','Results')">
   <div v-if="idle&&home.available===0&&home.sections.some(x=>x!=='quick')" class="cmd-notice home-empty-hint" role="status">{{tx('Сборок пока нет. Создайте или импортируйте первую.','No instances yet. Create or import your first one.')}}</div>
<TransitionGroup :css="false" @leave="rowLeave">
   <template v-for="(r,i) in rows" :key="r.id">
    <div v-if="!i||rows[i-1].group!==r.group" class="cmd-group" role="presentation">{{r.group}}</div>
    <div role="option" :id="prefix+'-'+i" :aria-selected="idx===i" :aria-disabled="r.b?.disabled||undefined" :data-motion-key="r.id" :data-pc-list-static="!preview&&r.kind==='resume'?'':undefined" :data-pc-selection-target="!preview&&r.kind!=='resume'?'':undefined" class="cmd-row" :class="{'home-resume':idle&&r.kind==='resume','home-instance':idle&&r.kind==='launch','home-quick':idle&&r.kind==='command'}" @mousemove="!actions&&pointerSelect(r)" @mousedown.prevent @click="pointerSelect(r)&&(idle&&r.kind==='launch'?emit('inspect',r.b.id):primary(r))" @contextmenu.prevent="pointerSelect(r)&&openActions($event.currentTarget,true)">
     <template v-if="idle&&r.kind==='resume'">
      <div v-if="home.layout.homeCardMode==='tint'&&homeSettings.ditherEnabled!==false" class="pc-resume-wash" aria-hidden="true" :style="{opacity:home.layout.homeCardOpacity/100}"></div>
      <DynamicHalftone v-else-if="home.layout.homeCardMode!=='tint'" :style="{opacity:home.layout.homeCardOpacity/100}" :speed="home.layout.homeCardSpeed/100" :phase="r.b.launchPhase||'idle'" :visible="preview||fitReady&&!overlay" :still="preview||home.layout.homeCardMode==='still'" :arc-open="actions&&actionPresentation==='arc'" />
      <img v-if="r.b.icon" :src="r.b.icon" alt="" class="resume-icon" data-pc-halftone-shield :data-pc-shared="preview?undefined:'instance:'+r.b.id+':icon'"/><span v-else class="resume-icon resume-fallback" data-pc-halftone-shield :data-pc-shared="preview?undefined:'instance:'+r.b.id+':icon'" :style="{'--instance-color':r.b.color}"><Box :size="25" :stroke-width="1.55"/></span>
      <span class="resume-copy" data-pc-halftone-shield><strong :data-pc-shared="preview?undefined:'instance:'+r.b.id+':title'">{{r.title}}</strong><span>{{r.b.meta}}</span><span>{{r.b.phase||tx('Последний запуск: ','Last played: ')+r.b.relative}}</span></span>
      <button type="button" v-if="r.b.running||r.b.ended" class="ux-details" data-pc-halftone-shield @click.stop="!preview&&emit('logs',r.b.id)">{{r.b.running?tx('Подробности','Details'):tx('Журнал','Log')}}</button>
      <button type="button" class="resume-play"  :class="{'pc-chromatic-play':!r.b.running}" data-pc-halftone-shield :data-launch-phase="r.b.launchPhase||'idle'" :aria-busy="['checking','preparing','starting','stopping'].includes(r.b.launchPhase)||undefined" :aria-label="launchActionLabel(r.b,ru)+': '+r.title" :disabled="r.b.disabled"  :data-tip="r.b.phase||(r.b.disabled?tx('Дождитесь завершения текущей операции','Wait for the current operation to finish'):undefined)" @focus="selectRow(r)" @click.stop="primary(r)"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><LaunchActionContent :build="r.b" :ru="ru" :preview="preview"/></button>
     </template><template v-else>
     <CommandRowIcon :row="r" :preview="preview"/>
     <span class="cmd-name" :title="r.title" :data-pc-shared="preview?undefined:r.b?'instance:'+r.b.id+':title':r.kind==='project'?'project:'+r.target+':title':undefined"><CommandMatchText :text="r.title" :query="idle?'':q"/></span><span v-if="r.detail||r.b?.phase" class="cmd-detail"><CommandMatchText :text="[r.detail,r.b?.phase].filter(Boolean).join(' · ')" :query="idle?'':q"/></span><Star v-if="r.b?.favorite" class="cmd-fav" :size="11"/><span v-if="r.typeLabel" class="cmd-type">{{r.typeLabel}}</span><span v-if="idle&&showShortcuts&&r.kind==='command'&&homeShortcutIds.has(r.target)" class="home-key"><KeyboardShortcut :keys="shortcutFor(r.target)"/></span><LaunchMotionMark v-if="r.b&&!(idle&&r.kind==='launch')&&r.b.running" :build="r.b" class="home-run-indicator"  :data-tip="r.b.phase||undefined"/>
      <button v-if="idle&&r.kind==='launch'" class="ux-row-play" :aria-label="labelFor(r)+' · '+r.title" :disabled="r.b.disabled" @click.stop="primary(r)"><LaunchMotionMark :build="r.b" class="home-run-indicator" :data-tip="labelFor(r)+' · '+r.title"/></button>
      <button v-else-if="r.b" class="ux-open" @click.stop="!preview&&emit('inspect',r.b.id)">{{tx('Открыть сборку','Open instance')}}</button>
     </template>
    </div>
   </template>
</TransitionGroup>
   <EmptyState v-if="!rows.length&&status!=='loading'" :text="idle?tx('Главный экран пуст. Все команды доступны через поиск.','Home is empty. All commands are available through search.'):tx('Ничего не найдено. Попробуйте другое название.','No results. Try a different name.')" status/>
   <div v-if="status" role="status" class="cmd-notice" :data-search-status="status"><LoaderCircle v-if="status==='loading'" :size="13" class="spin"/>{{status==='loading'?tx('Поиск в Modrinth…','Searching Modrinth…'):tx('Каталог недоступен. Локальный поиск работает.','Catalog unavailable. Local search still works.')}}</div>
  </div>
  <footer class="cmd-footer" :data-pc-immersive-bottom="preview?undefined:''" :data-tauri-drag-region="preview?undefined:''">
   <div v-if="!overlay" class="home-footer-left">
    <button ref="accountTrigger" type="button" class="home-account-trigger" :aria-label="tx('Аккаунт','Account')+(account?.name?': '+account.name:'')" :data-tip="tx('Аккаунт','Account')+(account?.name?': '+account.name:'')" aria-haspopup="menu" :aria-controls="preview?undefined:'pc-account-menu'" :aria-expanded="!preview&&accountMenuOpen" @click="homeControl('account-menu',$event)">
     <span class="home-avatar-placeholder" aria-hidden="true"><UserRound :size="17" :stroke-width="1.7"/></span>
     <Transition name="home-avatar"><img v-if="avatarSrc&&avatarFailed!==avatarRevision" :key="avatarRevision" class="home-avatar-img" :class="{'home-avatar-ready':avatarLoaded===avatarRevision,'is-skin':account?.avatarKind==='skin'}" :data-avatar-revision="avatarRevision" :src="avatarSrc" alt="" draggable="false" @load="avatarResult($event,true)" @error="avatarResult($event,false)"/></Transition>
    </button>
    <button v-if="home.layout.homeFriendCount!=='hidden'" class="pc-friend-count" type="button" :data-tip="friendStats.label" :aria-label="friendStats.label" @click="dispatchQuickCommand('friends')">
     <span class="pc-people" aria-hidden="true"><UsersRound :size="15" :stroke-width="1.8"/><i v-if="friendStats.connected&&friendStats.online>0"/></span>
     <span class="pc-friend-numbers" aria-hidden="true"><template v-if="friendStats.split"><b>{{friendStats.online}}</b><span>/</span></template>{{friendStats.total}}</span>
    </button>
    <Transition name="home-update"><button v-if="updatePhase" ref="updateTrigger" type="button" class="home-update-pill" :data-update-phase="updatePhase" :aria-label="updateLabel" :data-tip="update?.title||updateLabel" :aria-expanded="!preview&&updateMenuOpen" aria-haspopup="dialog" :aria-busy="['downloading','installing'].includes(updatePhase)||undefined" :disabled="!preview&&!!update?.disabled" @click="homeControl('update-menu',$event)"><RefreshCw :size="14" :stroke-width="1.85" aria-hidden="true"/><span class="home-update-label">{{updateText}}</span></button></Transition>
   </div>
   <div v-if="!idle||shownFooter.length" :class="overlay?'cmd-overlay-actions':'cmd-footer-right'">
   <template v-if="idle"><template v-for="id in shownFooter" :key="id">
    <button v-if="id==='friends'" class="home-friends" :aria-label="tx('Друзья','Friends')" data-home-footer="friends" @click="!preview&&emit('command','friends')"><UserRound :size="14"/>{{tx('Друзья','Friends')}}</button>
    <slot v-else-if="id==='tasks'" name="tasks"/>
    <div v-else-if="id==='actions'" class="cmd-action-dock" data-home-footer="actions"><button v-if="showTaskActivity" :inert="actions" :style="{visibility:actions?'hidden':undefined}" type="button" class="ux-task-count" @click="dispatchQuickCommand('operations')">{{tx('Задачи','Tasks')}} {{taskCount}}</button><button type="button" class="cmd-action" :class="{'home-arc-trigger':arcMode}" :aria-haspopup="arcMode&&(!actions||actionPresentation==='arc')?'menu':'dialog'" :aria-expanded="actions" :aria-label="arcMode?actionLabel:undefined" :data-tip="showTaskActivity?actionLabel:undefined" @click="toggleActions"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{tx('Действия','Actions')}} <KeyboardShortcut v-if="showShortcuts" :keys="shortcutFor('actions')"/><span v-if="showTaskActivity" class="home-actions-activity" aria-hidden="true"/></button></div>
   </template></template>
   <div v-else class="cmd-action-dock"><button :disabled="!selected||selected.b?.disabled" class="cmd-enter" :aria-label="'Enter · '+primaryLabel+' · '+(selected?.title||'')" @click="primary()">{{primaryLabel}} <KeyboardShortcut :keys="['↵']"/></button><span class="cmd-sep" aria-hidden="true"/><button type="button" class="cmd-action" :class="{'home-arc-trigger':arcMode}" :aria-haspopup="arcMode&&(!actions||actionPresentation==='arc')?'menu':'dialog'" :aria-expanded="actions" :aria-label="arcMode?actionLabel:undefined" :data-tip="showTaskActivity?actionLabel:undefined" @click="toggleActions"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{tx('Действия','Actions')}} <KeyboardShortcut v-if="showShortcuts" :keys="shortcutFor('actions')"/><span v-if="showTaskActivity" class="home-actions-activity" aria-hidden="true"/></button></div>
   </div>
  </footer>
  <button v-if="actions&&actionPresentation==='classic'" class="cmd-action-away" type="button" tabindex="-1" aria-hidden="true" @click="dismissActions()"></button>
  <PopupMotionTransition stagger :anchor="actionAnchor"><CommandActions v-if="actions&&actionPresentation==='classic'" data-pc-transition :ru="ru" :options="options" :title="selected?.title" @dismiss="dismissActions()" @run="runAction"/></PopupMotionTransition>
  <ArcActionMenu v-if="!preview&&actionPresentation==='arc'" :open="actions" :anchor="actionAnchor" :blocked="arcBlocked" :items="arcItems" :complete-count="options.length" :lang="ru?'ru':'en'" :radius="home.layout.homeArcRadius" :button-size="home.layout.homeArcButtonSize" :gap="home.layout.homeArcGap" :opacity="home.layout.homeArcOpacity/100" :labels="home.layout.homeArcLabels" @dismiss="dismissActions" @run="runArc" @classic="showClassicActions"/>
 </section>
</template>