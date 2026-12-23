<script setup>
import {computed,ref,shallowRef,nextTick,watch,onMounted,onBeforeUnmount} from 'vue'
import {Play,Square,LibraryBig,Compass,PackagePlus,SlidersHorizontal,UserRound,Activity,CirclePlay,Box,FolderOpen,Star,Boxes,File,CornerDownLeft,Search,X,LoaderCircle} from 'lucide-vue-next'
import {matchCommands,moveSelection,deferLookup,displayCommand,preserveCommandSelection,ignoreCommandKey,commandIntent,resolveCommandAction} from './commandSearch.js'
import CommandActions from './CommandActions.vue'
import KeyboardShortcut from './KeyboardShortcut.vue'
import HomeCommandIcon from './HomeCommandIcon.vue'
import DynamicHalftone from './DynamicHalftone.vue'
import LaunchMotionMark from './LaunchMotionMark.vue'
import LaunchActionContent from './LaunchActionContent.vue'
import PopupMotionTransition from './ControlPopupTransition.vue'
import EmptyState from './EmptyState.vue'
import './commandSurface.css'
import {launcherHome,homeKeys,launchActionLabel} from './launcherHome.js'
import {measureQuickAperture} from './quickAperture.js'
import {slideSelection,morphInteraction,cancelInteraction} from './interactionMotion.js'
import {createAnimatedListMotion} from './animatedListMotion.js'
const p=defineProps({ru:Boolean,builds:{type:Array,default:()=>[]},commands:{type:Array,default:()=>[]},recent:{type:Array,default:()=>[]},items:{type:Array,default:()=>[]},lookup:{type:Function,required:true},overlay:Boolean,fitReady:Boolean,logo:String,resizeLabel:String})
const emit=defineEmits(['choose','close','command','play','stop','inspect','folder','favorite','resize-window','content-height'])
const actionAnchor=shallowRef(null),brand=ref(null),surface=ref(null),field=ref(null),list=ref(null),q=ref(''),selectionKey=ref(null),actions=ref(false),actionTargetId=ref(null),remote=ref([]),remoteQuery=ref(''),status=ref('')
const tx=(a,b)=>p.ru?a:b
const icons={create:PackagePlus,library:LibraryBig,catalog:Compass,settings:SlidersHorizontal,friends:UserRound,operations:Activity,instance:Boxes,project:Boxes,setting:SlidersHorizontal,file:File}
const colors={create:'#238968',library:'#4574ad',catalog:'#b37536',settings:'#69697b',friends:'#8463a0',operations:'#438395',instance:'#547368',project:'#3b7c61',file:'#667c94',setting:'#706a85'}
const home=computed(()=>launcherHome(p.builds))
const idle=computed(()=>!p.overlay&&!q.value.trim())
const makeBuild=(b,kind,group)=>({id:'b:'+b.id,kind,group,title:b.name,detail:b.meta,b,icon:'instance'})
const homeRows=computed(()=>[
 ...(home.value.resume?[makeBuild(home.value.resume,'resume',tx('Продолжить игру','Continue playing'))]:[]),
 ...home.value.others.map(b=>makeBuild(b,'launch',Number.isFinite(b.lastPlayed)&&b.lastPlayed>0?tx('Недавние сборки','Recent instances'):tx('Мои сборки','My instances'))),
 ...Object.keys(homeKeys).map(id=>p.commands.find(c=>c.id===id)).filter(Boolean).map(c=>({id:'c:'+c.id,target:c.id,kind:'command',title:c.title,icon:c.id,group:tx('Быстрый доступ','Quick access')}))])
const defaults=computed(()=>[
 ...[...p.builds].sort((a,b)=>Number(!!b.favorite)-Number(!!a.favorite)).map(b=>({id:'b:'+b.id,kind:'launch',group:b.favorite?tx('Избранное','Favorites'):tx('Быстрый запуск','Quick launch'),title:b.name,detail:b.meta,b,icon:'instance'})),
 ...p.commands.map(c=>({id:'c:'+c.id,kind:'command',target:c.id,title:c.title,group:tx('Быстрый доступ','Quick access'),icon:c.id})),
 ...p.recent.slice(0,4).map(r=>({id:'r:'+r.id,kind:'command',target:'operations',title:r.title,detail:r.subtitle,typeLabel:tx('Операция','Operation'),group:tx('Недавние','Recent'),icon:'operations'}))])
const rows=computed(()=>q.value.trim() ? [...matchCommands(p.items,q.value),...(remoteQuery.value===q.value.trim()?remote.value:[])].map(r=>displayCommand(r,{setting:tx('Настройка','Setting'),file:tx('Файл','File'),project:'Modrinth'})):(idle.value?homeRows.value:defaults.value))
// Measure committed natural rows/empty state, never the transient animation overlay,
// viewport fill, or a keystroke. Native policy owns bounds and manual-size preservation.
const resultRowsMotion=createAnimatedListMotion()
let disposed=false,frame=0,measureTimer,lastWanted=null,measureGeneration=0,suspendedLayout=null,skipResumeLayout=null
function measureHome(){
 const seq=++measureGeneration
 clearTimeout(measureTimer);cancelAnimationFrame(frame)
 if(disposed||p.overlay||!p.fitReady||status.value==='loading'||actions.value)return
 measureTimer=setTimeout(()=>{
  void nextTick().then(()=>document.fonts?.ready).then(()=>{
   if(disposed||seq!==measureGeneration)return
   frame=requestAnimationFrame(()=>{
    const root=surface.value,body=list.value
    if(disposed||seq!==measureGeneration||!root?.isConnected||!body||!p.fitReady||status.value==='loading'||actions.value)return
    const els=[...body.querySelectorAll(':scope > .cmd-group,:scope > .cmd-row,:scope > .pc-empty-state,:scope > .cmd-notice')].filter(e=>e.getClientRects().length>0)
    if(!els.length)return
    const style=getComputedStyle(body),chrome=root.offsetHeight-body.offsetHeight
    const last=els.at(-1),content=last.offsetTop+last.offsetHeight-els[0].offsetTop
    const wanted=Math.ceil(chrome+content+(parseFloat(style.paddingTop)||0)+(parseFloat(style.paddingBottom)||0))
    if(wanted>0&&Number.isFinite(wanted)){const restoring=skipResumeLayout!==null&&skipResumeLayout===layoutIdentity();skipResumeLayout=null;if(restoring){lastWanted=wanted;return;}if(wanted!==lastWanted){lastWanted=wanted;emit('content-height',wanted)}}
   })
  })
 },idle.value?0:145)
}
const layoutSignature=computed(()=>rows.value.map(r=>r.kind+':'+r.group).join('|'))
const layoutIdentity=()=>JSON.stringify([idle.value,layoutSignature.value,status.value]);
watch(()=>p.fitReady,(ready,wasReady)=>{
 if(!ready&&wasReady){if(lastWanted!==null)suspendedLayout=layoutIdentity();resultRowsMotion.suspend()}
 if(ready){if(suspendedLayout!==null){skipResumeLayout=suspendedLayout===layoutIdentity()?suspendedLayout:null;suspendedLayout=null}updateResultsMotion()}
 measureHome();
},{flush:'post'});
watch([idle,layoutSignature,status,actions],()=>{if(skipResumeLayout!==null&&skipResumeLayout!==layoutIdentity())skipResumeLayout=null;measureHome()},{flush:'post'})
function morphSearch(){morphInteraction(brand.value,q.value.trim()?'search':'idle',{kind:'search',profile:'compact'})}
watch(()=>!!q.value.trim(),morphSearch,{flush:'post'})
onMounted(()=>{measureHome();morphSearch()})
onBeforeUnmount(()=>{disposed=true;actions.value=false;actionTargetId.value=null;selectionKey.value=null;++measureGeneration;clearTimeout(measureTimer);cancelAnimationFrame(frame);resultRowsMotion.dispose();cancelInteraction(brand.value)})
const idx=computed({
 get:()=>rows.value.findIndex(r=>r.id===selectionKey.value),
 set:i=>{selectionKey.value=rows.value[i]?.id??null}
})
const selected=computed(()=>rows.value[idx.value]), prefix=computed(()=>p.overlay?'pc-overlay':'pc-home')
watch([q,()=>rows.value.map(r=>r.id)],([raw,keys],[oldRaw]=[])=>{
 if(disposed)return
 const reset=raw!==oldRaw
 if(actions.value&&(reset||(actionTargetId.value!=null&&!keys.includes(actionTargetId.value))))dismissActions(!reset)
 selectionKey.value=preserveCommandSelection(selectionKey.value,keys,reset)
},{immediate:true,flush:'sync'})
function updateSelectionMotion(){
 const el=list.value;if(!el||disposed||(!p.overlay&&!p.fitReady))return;
 const row=el.querySelector('[aria-selected=true]:not(.home-resume)');
 resultRowsMotion.settle(row);slideSelection(el,row,row?selected.value?.id:null);
}
function updateResultsMotion(){if(list.value&&!disposed){if(!p.overlay&&!p.fitReady){resultRowsMotion.suspend();return;}resultRowsMotion.sync(list.value,{structural:idle.value});updateSelectionMotion()}}
watch(()=>JSON.stringify(rows.value.map(r=>r.id)),updateResultsMotion,{flush:'post'})
watch(()=>selected.value?.id,updateSelectionMotion,{flush:'post'})
const labelFor=r=>r?.b?launchActionLabel(r.b,p.ru):tx('Открыть','Open')
const primaryLabel=computed(()=>labelFor(selected.value))
watch(q,(raw,_,clean)=>{
 remote.value=[];remoteQuery.value='';status.value='';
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
defineExpose({focusSearch})
function move(n){if(actions.value)dismissActions(false);idx.value=moveSelection(idx.value,n,rows.value.length);nextTick(()=>list.value?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'}))}
function selectRow(row){
 if(!row||!rows.value.some(current=>current.id===row.id))return false
 selectionKey.value=row.id;return true
}
function dispatchQuickCommand(code){
 // Measure before dispatch removes the home view; shortcuts and Enter use
 // exactly the same visible row as a direct pointer activation.
 const anchor=idle.value?measureQuickAperture(surface.value?.closest('.pc-shell'),code):null
 emit('command',code,anchor)
}
function primary(r=selected.value){
 const current=resolveCommandAction(r,rows.value);if(!current)return
 if(actions.value)dismissActions(false)
 if(current.b)emit(current.b.running?'stop':'play',current.b.id)
 else if(!q.value.trim()&&current.kind==='command')dispatchQuickCommand(current.target)
 else emit('choose',current)
}
const options=computed(()=>{
 const r=actions.value?rows.value.find(row=>row.id===actionTargetId.value):selected.value,b=r?.b||(r?.kind==='instance'?p.builds.find(x=>x.id===r.target):null)
 const os=r?[{key:'primary',icon:CornerDownLeft,label:labelFor(r),intent:commandIntent(r),disabled:!!r.b?.disabled,run:()=>primary(r)}]:[]
 if(b)os.push({key:'manage',code:'KeyE',shortcut:['Ctrl','E'],icon:SlidersHorizontal,label:tx('Управлять сборкой','Manage instance'),run:()=>emit('inspect',b.id)},{key:'fav',code:'KeyD',shortcut:['Ctrl','D'],icon:Star,label:b.favorite?tx('Убрать из избранного','Unfavorite'):tx('В избранное','Add to favorites'),run:()=>emit('favorite',b.id)},{key:'folder',code:'KeyO',shortcut:['Ctrl','O'],icon:FolderOpen,label:tx('Открыть папку','Open folder'),run:()=>emit('folder',b.id)})
 for(const [key,icon,label,code] of [['library',LibraryBig,tx('Библиотека','Library'),'KeyB'],['settings',SlidersHorizontal,tx('Настройки','Settings'),'Comma'],['friends',UserRound,tx('Друзья','Friends')],['operations',Activity,tx('Задачи','Tasks')]])if(r?.target!==key)os.push({key,icon,label,code,shortcut:code?['Ctrl',homeKeys[key]]:undefined,run:()=>emit('command',key)})
 if(p.resizeLabel)os.push({key:'size',icon:Square,label:p.resizeLabel,run:()=>emit('resize-window')})
 return os})
function openActions(anchor){if(actions.value)return;actionOpener=document.activeElement;actionAnchor.value=anchor||surface.value?.querySelector('.cmd-action')||actionOpener;actionTargetId.value=selected.value?.id??null;actions.value=true}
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
  if(!active||active===doc.body||active.closest?.('.cmd-action-panel'))restoreActionFocus(opener)
 })
}
function toggleActions(e){actions.value?dismissActions():openActions(e?.currentTarget)}
function searchKey(e){
 if(ignoreCommandKey(e)||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();move(e.key==='ArrowDown'?1:-1)}
 else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)primary()}
}
function key(e){
 if(ignoreCommandKey(e))return
 if(!p.overlay&&!actions.value&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){const target=({KeyB:'library',KeyF:'catalog',KeyN:'create',Comma:'settings'})[e.code];if(target){e.preventDefault();e.stopPropagation();if(!e.repeat)dispatchQuickCommand(target);return}}
 if(e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&e.code==='KeyA'){e.preventDefault();e.stopPropagation();if(!e.repeat)toggleActions();return}
 if(e.key==='Escape'){if(actions.value){dismissActions()}else if(q.value){q.value='';focusSearch()}else if(p.overlay)emit('close');else return;e.preventDefault();e.stopPropagation()}
}
onMounted(()=>{updateResultsMotion();if(p.overlay || !document.querySelector('.modal-back,[inert] .cmd-surface'))focusSearch()})
</script>
<template>
 <section ref="surface" class="cmd-surface" data-pc-glass-reactive :class="{'cmd-overlay':overlay,'launcher-idle':idle}" :role="overlay?'dialog':'region'" :aria-modal="overlay||undefined" :aria-label="tx('Поиск и команды','Search and commands')" @keydown="key" @focusout="e=>{if(actions&&!e.currentTarget.contains(e.relatedTarget))dismissActions(false)}">
  <div class="cmd-head" :data-pc-shared="overlay?undefined:'workspace-search'" data-pc-shared-kind="text" :data-searching="q.trim()?'true':undefined" data-tauri-drag-region><img ref="brand" :src="logo||'/logo.png'" alt="" class="cmd-brand"/><input ref="field" v-model="q" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" :aria-controls="prefix+'-results'" :aria-activedescendant="selected?prefix+'-'+idx:undefined" :aria-label="tx('Поиск сборок и команд','Search instances and commands')" :placeholder="tx('Найти сборку, мод или команду…','Search instances, mods and commands…')" @keydown="searchKey"/><span v-if="!overlay" class="cmd-drag" data-tauri-drag-region aria-hidden="true"></span><button v-if="overlay" class="cmd-head-action" :aria-label="tx('Закрыть','Close')" @click="$emit('close')"><X :size="16"/></button><button v-else class="cmd-head-action" :title="tx('Выбрать поле поиска','Focus search')" @click="focusSearch(true)"><KeyboardShortcut :keys="['Ctrl','K']"/></button></div>
  <div ref="list" class="cmd-results" :id="prefix+'-results'" role="listbox" :aria-label="tx('Результаты','Results')">
   <div v-if="idle&&!home.resume&&!home.others.length" class="cmd-notice home-empty-hint" role="status">{{tx('Сборок пока нет. Создайте или импортируйте первую.','No instances yet. Create or import your first one.')}}</div>
   <template v-for="(r,i) in rows" :key="r.id">
    <div v-if="!i||rows[i-1].group!==r.group" class="cmd-group" role="presentation">{{r.group}}</div>
    <div role="option" :id="prefix+'-'+i" :aria-selected="idx===i" :aria-disabled="r.b?.disabled||undefined" :data-motion-key="r.id" :data-pc-list-static="r.kind==='resume'?'':undefined" :data-pc-selection-target="r.kind!=='resume'?'':undefined" class="cmd-row" :class="{'home-resume':idle&&r.kind==='resume','home-instance':idle&&r.kind==='launch','home-quick':idle&&r.kind==='command'}" @mousemove="!actions&&selectRow(r)" @mousedown.prevent @click="selectRow(r)&&primary(r)" @contextmenu.prevent="selectRow(r)&&openActions($event.currentTarget)">
     <template v-if="idle&&r.kind==='resume'">
      <DynamicHalftone :phase="r.b.launchPhase||'idle'" :visible="fitReady&&!overlay" />
      <img v-if="r.b.icon" :src="r.b.icon" alt="" class="resume-icon" data-pc-halftone-shield :data-pc-shared="'instance:'+r.b.id+':icon'"/><span v-else class="resume-icon resume-fallback" data-pc-halftone-shield :data-pc-shared="'instance:'+r.b.id+':icon'" :style="{'--instance-color':r.b.color}"><Box :size="25" :stroke-width="1.55"/></span>
      <span class="resume-copy" data-pc-halftone-shield><strong :data-pc-shared="'instance:'+r.b.id+':title'">{{r.title}}</strong><span>{{r.b.meta}}</span><span>{{r.b.phase||tx('Последний запуск: ','Last played: ')+r.b.relative}}</span></span>
      <button type="button" class="resume-play" :class="{'pc-chromatic-play':!r.b.running}" data-pc-halftone-shield :data-launch-phase="r.b.launchPhase||'idle'" :aria-busy="['checking','preparing','starting','stopping'].includes(r.b.launchPhase)||undefined" :aria-label="launchActionLabel(r.b,ru)+': '+r.title" :disabled="r.b.disabled"  :data-tip="r.b.phase||(r.b.disabled?tx('Дождитесь завершения текущей операции','Wait for the current operation to finish'):undefined)" @focus="selectRow(r)" @click.stop="primary(r)"><LaunchActionContent :build="r.b" :ru="ru"/></button>
     </template><template v-else>
     <HomeCommandIcon v-if="r.kind==='command'&&homeKeys[r.target]" :name="r.target"/><img v-else-if="r.b?.icon" :src="r.b.icon" alt="" class="cmd-tile" :data-pc-shared="'instance:'+r.b.id+':icon'"/><HomeCommandIcon v-else-if="r.b" name="instance" :color="r.b.color" :data-pc-shared="'instance:'+r.b.id+':icon'"/><span v-else class="cmd-tile cmd-glyph" :style="{'--tile':r.b?.color||colors[r.icon]||'#768594'}"><component :is="icons[r.icon]||Search" :size="15" :stroke-width="1.85"/></span>
     <span class="cmd-name" :title="r.title" :data-pc-shared="r.b?'instance:'+r.b.id+':title':r.kind==='project'?'project:'+r.target+':title':undefined">{{r.title}}</span><span v-if="r.detail||r.b?.phase" class="cmd-detail">{{[r.detail,r.b?.phase].filter(Boolean).join(' · ')}}</span><Star v-if="r.b?.favorite" class="cmd-fav" :size="11"/><span v-if="r.typeLabel" class="cmd-type">{{r.typeLabel}}</span><span v-if="idle&&r.kind==='command'" class="home-key"><KeyboardShortcut :keys="['Ctrl',homeKeys[r.target]]"/></span><LaunchMotionMark v-if="r.b&&(idle&&r.kind==='launch'||r.b.running)" :build="r.b" class="home-run-indicator"  :data-tip="r.b.phase||undefined"/>
     </template>
    </div>
   </template>
   <EmptyState v-if="!rows.length&&status!=='loading'" :text="tx('Ничего не найдено','No results')" status/>
   <div v-if="status" role="status" class="cmd-notice" :data-search-status="status"><LoaderCircle v-if="status==='loading'" :size="13" class="spin"/>{{status==='loading'?tx('Поиск в Modrinth…','Searching Modrinth…'):tx('Каталог недоступен. Локальный поиск работает.','Catalog unavailable. Local search still works.')}}</div>
  </div>
  <footer class="cmd-footer" data-tauri-drag-region><template v-if="idle"><button class="home-friends" @click="emit('command','friends')"><UserRound :size="14"/>{{tx('Друзья','Friends')}}</button><slot name="tasks"/></template><div class="cmd-action-dock"><button v-if="!idle" :disabled="!selected||selected.b?.disabled" class="cmd-enter" @click="primary()">{{primaryLabel}} <KeyboardShortcut :keys="['↵']"/></button><span v-if="!idle" class="cmd-sep" aria-hidden="true"/><button class="cmd-action" aria-haspopup="dialog" :aria-expanded="actions" @click="toggleActions">{{tx('Действия','Actions')}} <KeyboardShortcut :keys="['Alt','A']"/></button></div></footer>
  <button v-if="actions" class="cmd-action-away" type="button" tabindex="-1" aria-hidden="true" @click="dismissActions()"></button>
  <PopupMotionTransition stagger :anchor="actionAnchor"><CommandActions v-if="actions" data-pc-transition :ru="ru" :options="options" :title="selected?.title" @dismiss="dismissActions()" @run="runAction"/></PopupMotionTransition>
 </section>
</template>