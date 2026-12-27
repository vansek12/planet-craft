<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import {leaveAnimatedRow} from './interactionMotion.js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, inject } from 'vue';
import { ArrowLeft, ArrowUpRight, Clock3, Coffee, FolderInput, Library as LibraryIcon, ListFilter, MemoryStick, MoreHorizontal, Play, Plus, Search, Square, X } from 'lucide-vue-next';
import { sortInstances, contentDisplayName, workspaceSession } from './workspaceModel.js';
import { useWorkspaceMotion } from './useWorkspaceMotion.js';
import {useWorkspacePane,capturePaneAnchor,recoverPaneAnchor} from './useWorkspacePane.js';
import WorkspacePaneResize from './WorkspacePaneResize.vue';
import InstanceMark from './InstanceMark.vue';
import AnimatedCount from './AnimatedCount.vue';
import {formatMemoryCount,exactRam} from './animatedCount.js';
import CommandActions from './CommandActions.vue';
import KeyboardShortcut from './KeyboardShortcut.vue';
import {hotkeyContext,matchesHotkey,chordFor,hotkeyLabels} from './hotkeys.js';
import PopupMotionTransition from './ControlPopupTransition.vue';
import {ignoreCommandKey} from './commandSearch.js';
import './librarySurface.css';

const props = defineProps({
  items: { type:Array, required:true }, total:Number, selectedId:String,
  query:{ type:String, default:'' }, loader:{ type:String, default:'' }, versionFilter:{type:String,default:''},availableVersions:{type:Array,default:()=>[]},titleForSlug:Function,lang:String, compact:Boolean,mode:String,cardSize:{type:String,default:'medium'},paneWidth:{type:Number,default:520},paneVisible:{type:Boolean,default:true},panePinned:{type:Boolean,default:true},launchLocked:Boolean,
  showPlaytime:Boolean, running:Function, stopping:Function, phase:Function,launchOperation:Function, fmtRel:Function,
  fmtPlaytime:Function, loaderName:Function, colorFor:Function, t:Function, defaults:Object, syncView:Function, localSummary:Function
});
const emit = defineEmits(['inspect-local','update:query','update:loader','update:versionFilter','preview-content','create','import','open','launch','stop','back','update:mode','update:cardSize','update:paneWidth','update:paneVisible','update:panePinned']);
const txt = (ru,en) => props.lang === 'ru' ? ru : en;
const order = ref(workspaceSession.librarySort);
watch(order, value => { workspaceSession.librarySort=value; });
const list = computed(() => sortInstances(props.items,order.value,props.lang,props.loaderName));
const choice = ref(workspaceSession.libraryId || props.selectedId);
const picked = computed(() => list.value.find(x => x.id === choice.value) || list.value[0]);
// This is the existing launcher catalog index; it is not a scan of all files on disk.
watch(()=>picked.value?.id,()=>{if(picked.value?.livePack)emit('inspect-local',picked.value)},{immediate:true});
const catalogEntries = computed(() => Object.entries(picked.value?.installedFiles || {}));
const fileName = value => String(value || '').split(/[\\\\/]/).pop();
const memoryMb = computed(() => {
  const mb=Number(picked.value?.memoryMb || props.defaults?.memoryMb);
  return Number.isFinite(mb)&&mb>0?mb:null;
});
const memory = computed(() => {
  const mb=memoryMb.value;
  if(!Number.isFinite(mb)||mb<=0)return null;
  const gib=Number.isInteger(mb/1024);
  return new Intl.NumberFormat(props.lang).format(gib?mb/1024:mb)+' '+(gib?txt('ГБ','GB'):txt('МБ','MB'));
});
const java = computed(() => picked.value?.javaPath || props.defaults?.javaPath || '');
const syncNote = computed(() => {
  const i=picked.value;if(!i)return '';
  if(i.livePack&&i.sharedEnabled===false)return txt('Локальная сборка · синхронизация выключена','Local instance · sync off');
  if(!i.livePack)return i.syncFrom?.sid ? txt('Связанная сборка','Linked instance')+(i.syncFrom.owner?' · '+i.syncFrom.owner:'') : '';
  const view=props.syncView?.(i)||{},local=i.livePack.revision,remote=view.remote;
  const source=local!=null?txt('Совместная сборка · ревизия ','Shared instance · revision ')+local:txt('Совместная сборка','Shared instance');
  if(i.liveReviewRequired)return source+' · '+txt('требуется сверка','review required');
  if(view.error)return txt('Синхронизация','Sync')+' · '+(typeof view.error==='string'?view.error:txt('ошибка синхронизации','sync error'));
  if(i.livePack.dirty&&remote!=null&&remote>local)return source+' · '+txt('локальные и удалённые изменения','local and remote changes');
  if(i.livePack.dirty)return source+' · '+txt('есть локальные изменения','local changes');
  if(remote!=null&&remote>local)return source+' · '+txt('доступна ревизия ','revision available: ')+remote;
  return source;
});
const actionTarget=ref(null),actionSelection=computed(()=>list.value.find(i=>i.id===actionTarget.value));
const intentFor=item=>item?{id:item.id,running:!!props.running(item.id),operation:props.launchOperation?.(item.id)||''}:null;
const intentKey=intent=>intent?JSON.stringify([intent.id,intent.running,intent.operation]):'';
const actionIntent=computed(()=>intentFor(actionSelection.value));
let openedIntent='',pressedPrimary=null;
const actionItems=computed(()=>{
  const item=actionSelection.value,intent=actionIntent.value;
  return [
    ...(item?[{key:'primary:'+intentKey(intent),intent,command:'primary',label:intent.running?props.t('stop'):props.t('play'),icon:intent.running?Square:Play,disabled:disabled(item),shortcut:['↵']},
      {key:'open',label:txt('Управление сборкой','Manage instance'),icon:ArrowUpRight,shortcut:shortcutFor('libraryManage'),hotkey:'libraryManage'}]:[]),
    {key:'create',label:props.t('createShort'),icon:Plus,shortcut:shortcutFor('create'),hotkey:'create'},{key:'import',label:txt('Импорт сборки','Import instance'),icon:FolderInput,shortcut:shortcutFor('import'),hotkey:'import'}
  ];
});
const INITIAL_CONTENT=4,CONTENT_STEP=24;
const inventoryLimit=ref(INITIAL_CONTENT),detailScroll=ref(null),moreButton=ref(null),lessButton=ref(null);
const shownContent=computed(()=>catalogEntries.value.slice(0,inventoryLimit.value).map(([slug,file])=>({
  slug,file:String(file||''),title:contentDisplayName(props.titleForSlug?.(slug),slug,file)
})));
const remainingContent=computed(()=>Math.max(0,catalogEntries.value.length-shownContent.value.length));
const filterLabel=computed(()=>[props.loader?props.loaderName(props.loader):'',props.versionFilter].filter(Boolean).join(' · '));
function clearFilters(){emit('update:loader','');emit('update:versionFilter','');}
function moreContent(){inventoryLimit.value+=CONTENT_STEP;if(!remainingContent.value)nextTick(()=>lessButton.value?.focus({preventScroll:true}));}
function lessContent(){inventoryLimit.value=INITIAL_CONTENT;nextTick(()=>{moreButton.value?.focus({preventScroll:true});moreButton.value?.scrollIntoView({block:'nearest'});});}
watch(()=>picked.value?.id,()=>{inventoryLimit.value=INITIAL_CONTENT;if(detailScroll.value)detailScroll.value.scrollTop=0;});
watch(()=>JSON.stringify([picked.value?.id,shownContent.value.map(row=>row.slug)]),()=>{
  const keys=shownContent.value.map(row=>row.slug);
  if(keys.length)emit('preview-content',keys);
},{immediate:true});
const mobileInspect=ref(false), pop=ref(''), root=ref(), master=ref(), pane=ref(), search=ref(), filterButton=ref(), actionButton=ref();
const rowRefs=new Map();
const displayMode=computed(()=>['list','grid','compact'].includes(props.mode)?props.mode:props.compact?'compact':'list');
const infoPane=useWorkspacePane(root,{width:()=>props.paneWidth,commit:n=>emit('update:paneWidth',n),fallback:520});
const splitPossible=computed(()=>props.paneVisible!==false&&!infoPane.narrow.value);
const splitShowing=computed(()=>splitPossible.value&&(props.panePinned!==false||mobileInspect.value));
const fullInspect=computed(()=>mobileInspect.value&&!splitShowing.value);
const detailShowing=computed(()=>!!picked.value&&(splitShowing.value||fullInspect.value));
const libraryPositions=workspaceSession.libraryPositions||(workspaceSession.libraryPositions=new Map());
let modeTicket=0,changingMode=false;
function rememberPosition(port,mode=displayMode.value){
  if(!port||port.clientWidth<=0)return;
  libraryPositions.set(mode,port.scrollTop);
  workspaceSession.libraryScroll=port.scrollTop;
}
function restorePosition(port,alignSelected=false){
  if(!port)return;
  if(libraryPositions.has(displayMode.value)){port.scrollTop=libraryPositions.get(displayMode.value);return}
  if(alignSelected&&picked.value){const row=rowRefs.get(picked.value.id);if(row){port.scrollTop+=row.getBoundingClientRect().top-libraryTop(port);return}}
  port.scrollTop=workspaceSession.libraryScroll||0;
}
function libraryTop(port){return port.getBoundingClientRect().top+(Number.parseFloat(port.ownerDocument.defaultView.getComputedStyle(port).scrollPaddingTop)||0);}
watch(displayMode,async(next,prior)=>{
  const ticket=++modeTicket,port=master.value;if(!port||port.clientWidth===0)return;
  const atTop=port.scrollTop<=1,edge=libraryTop(port);
  const row=atTop?null:[...port.querySelectorAll('.lib-item:not([data-pc-list-leaving])')].find(el=>el.getBoundingClientRect().bottom>edge+1);
  const offset=row?row.getBoundingClientRect().top-edge:0;
  rememberPosition(port,prior);changingMode=true;
  await nextTick();if(ticket!==modeTicket)return;
  if(master.value===port&&port.clientWidth>0&&displayMode.value===next){
    if(atTop)port.scrollTop=0;
    else if(row?.isConnected)port.scrollTop+=row.getBoundingClientRect().top-libraryTop(port)-offset;
    else restorePosition(port);
    rememberPosition(port,next);motion.syncLayout?.();
  }
  changingMode=false;
},{flush:'pre'});

const motionKeys=computed(()=>list.value.map(i=>String(i.id)));
const motion=useWorkspaceMotion({master,pane,keys:motionKeys,selection:()=>picked.value?.id??null,
  selectedRow:()=>rowRefs.get(picked.value?.id),singlePane:narrow,inspecting:mobileInspect,heading:'.lib-detail-head',body:'.lib-summary',total:()=>props.total});
let paneLayoutTicket=0;
watch(()=>infoPane.actual.value,async()=>{
  const ticket=++paneLayoutTicket,anchor=capturePaneAnchor(master.value,'.lib-item:not([data-pc-list-leaving])');
  await nextTick();if(ticket!==paneLayoutTicket)return;
  recoverPaneAnchor(anchor);
  if(!infoPane.dragging.value)motion.syncLayout?.();
},{flush:'pre'});

const bindings=inject(hotkeyContext,ref(null)), shortcutFor=id=>hotkeyLabels(chordFor(bindings.value,id));
const shortDate=computed(()=>new Intl.DateTimeFormat(props.lang,{day:'numeric',month:'short'}));
const fullDate=computed(()=>new Intl.DateTimeFormat(props.lang,{day:'numeric',month:'long',year:'numeric'}));
const dateById=computed(()=>new Map(list.value.map(item=>{
  const value=item.lastPlayed||item.created,date=new Date(value);
  return [item.id,!value||!Number.isFinite(date.getTime())?null:{
    display:shortDate.value.format(date),full:(item.lastPlayed?txt('Последний запуск: ','Last played: '):txt('Создана: ','Created: '))+fullDate.value.format(date),
    datetime:date.toISOString()
  }];
})));
function narrow(){return !splitPossible.value;}
watch([()=>props.query,()=>props.loader,()=>props.versionFilter],()=>{
  if(mobileInspect.value)mobileInspect.value=false;
});
function select(item, inspect=true) {
  if(inspect&&master.value?.clientWidth)rememberPosition(master.value);
  motion.beforeSelect(item.id,rowRefs.get(item.id),inspect);
  workspaceSession.libraryId=choice.value=item.id;
  mobileInspect.value=(inspect&&(narrow()||props.panePinned===false))||(!inspect&&splitPossible.value&&mobileInspect.value);
  if(fullInspect.value)nextTick(()=>{if(detailScroll.value)detailScroll.value.scrollTop=0;pane.value?.focus({preventScroll:true})});
}
function enableMenu(el){el.inert=false;}
function inertMenu(el){el.inert=true;}
let popOpener=null;
function restorePopFocus(prior,opener){
  nextTick(()=>{
    if(!root.value?.isConnected||document.querySelector('.modal-back,[aria-modal=true]'))return;
    if(opener?.isConnected&&root.value.contains(opener)&&opener.getClientRects().length)opener.focus({preventScroll:true});
    else (prior==='filter'?filterButton.value:actionButton.value||search.value)?.focus({preventScroll:true});
  });
}
function closePop(restore=true) {
  const prior=pop.value,opener=popOpener;pop.value='';popOpener=null;actionTarget.value=null;openedIntent='';
  if(restore&&prior)restorePopFocus(prior,opener);
}
watch(()=>intentKey(actionIntent.value),key=>{if(pop.value==='actions'&&openedIntent&&key!==openedIntent)closePop();});
function togglePop(kind){
  if (pop.value===kind) {closePop();return;}
  const focused=document.activeElement;
  popOpener=focused&&root.value?.contains(focused)&&!focused.closest('[data-lib-pop]')?focused:null;
  actionTarget.value=kind==='actions'?picked.value?.id??null:null;
  openedIntent=kind==='actions'?intentKey(intentFor(picked.value)):'';
  pop.value=kind;
  if(kind==='filter')nextTick(() => root.value?.querySelector('.lib-filter-pop select')?.focus({preventScroll:true}));
}
function back() {
  if (pop.value) {closePop();return;}
  if (mobileInspect.value) { motion.beforeBack();const wasFull=fullInspect.value;mobileInspect.value=false;nextTick(()=>{if(wasFull)restorePosition(master.value,true);rowRefs.get(picked.value?.id)?.focus({preventScroll:true})});return; }
  emit('back');
}
function disabled(item){return !item || (props.running(item.id) ? props.stopping(item.id) : !!item.installing||props.launchLocked);}
function primary(item=picked.value,intent=intentFor(item)){
  if(!intent||disabled(item)||intentKey(intent)!==intentKey(intentFor(item)))return;
  emit(intent.running?'stop':'launch',item);
}
function capturePrimary(e){
  if(e?.type==='keydown' && (ignoreCommandKey(e)||!['Enter',' '].includes(e.key)||e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey))return;
  pressedPrimary=intentFor(picked.value);
}
function clickPrimary(e){
  const intent=pressedPrimary||(!e.detail?intentFor(picked.value):null);
  pressedPrimary=null;
  if(intent&&picked.value?.id===intent.id)primary(picked.value,intent);
}
function menuAction(action){
  if(pop.value!=='actions'||!action)return;
  const target=actionSelection.value,name=action.command||action.key;
  if(name==='primary'&&(!target||intentKey(action.intent)!==openedIntent||intentKey(intentFor(target))!==openedIntent)){closePop();return;}
  closePop(name==='primary');
  if(name==='primary'){if(target)primary(target,action.intent);}
  else if(name==='open'){if(target)emit('open',target);}
  else if(name==='create'||name==='import')emit(name);
}
function moveBy(delta, origin=picked.value){
  if(!list.value.length)return;
  const from=list.value.findIndex(x=>x.id===origin?.id);
  const item=list.value[Math.max(0,Math.min(list.value.length-1,from+delta))];
  select(item,false);nextTick(()=>{const row=rowRefs.get(item.id);row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});});
}
function key(e){
  if(ignoreCommandKey(e))return;
  if(e.key==='Escape'){
    e.preventDefault();e.stopPropagation();if(e.repeat)return;
    if(!pop.value&&!mobileInspect.value&&props.query){emit('update:query','');nextTick(()=>search.value?.focus());}else back();return;
  }
  const row=e.target.closest?.('[data-lib-row]');
  if(matchesHotkey(e,bindings.value,'workspaceActions')){
    e.preventDefault();e.stopPropagation();if(e.repeat)return;
    if(!pop.value && row){
      const target=list.value.find(item=>String(item.id)===row.dataset.libRow);
      if(!target)return;
      select(target,false);
    }
    togglePop('actions');return;
  }
  if(pop.value||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  const inSearch=e.target===search.value;
  if(row || inSearch){
    // Keyboard focus can move by Tab without changing the inspector selection.
    // Never use the previously selected instance for a command on a focused row.
    const target=row ? list.value.find(item=>String(item.id)===row.dataset.libRow) : picked.value;
    if(!target){if(e.key==='Enter')e.preventDefault();return;}
    if(row && ['Home','End'].includes(e.key)){e.preventDefault();moveBy(e.key==='Home'?-list.value.length:list.value.length,target);return;}
    if(['ArrowDown','ArrowUp'].includes(e.key)){
      const grid=master.value?.querySelector('.lib-items'),cols=row&&displayMode.value==='grid'?(grid?.ownerDocument.defaultView.getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length||1):1;
      e.preventDefault();moveBy(e.key==='ArrowDown'?cols:-cols,target);return;
    }
    if(row&&displayMode.value==='grid'&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();moveBy(e.key==='ArrowRight'?1:-1,target);return;}
    if(e.key==='Enter'){e.preventDefault();if(!e.repeat){if(row)select(target,false);primary(target);}return;}
    if(row && e.key==='ArrowRight'){e.preventDefault(); select(target);if(!narrow())nextTick(()=>pane.value?.focus({preventScroll:true}));}
  } else if(e.target===pane.value && e.key==='Enter'){e.preventDefault();if(!e.repeat)primary();}
}
function outside(e){if(pop.value && !e.target.closest?.('[data-lib-menu]'))closePop(false);}
function rememberScroll(e){if(!changingMode&&!fullInspect.value)rememberPosition(e.currentTarget);}
onMounted(()=>{document.addEventListener('pointerdown',outside);if(master.value)restorePosition(master.value);
  if(document.activeElement===document.body&&!document.querySelector('.modal-back,[aria-modal=true]'))search.value?.focus({preventScroll:true});
});
onBeforeUnmount(()=>document.removeEventListener('pointerdown',outside));
</script>

<template>
  <div ref="root" class="lib-frame" :data-pc-library-view="displayMode" :data-pc-card-size="cardSize" @keydown="key">
    <section class="lib-surface" data-pc-immersive-frame :aria-label="t('navLibrary')">
      <header class="lib-top" data-pc-immersive-top data-tauri-drag-region>
        <button class="lib-back" type="button" :aria-label="txt('Назад','Back')" :title="txt('Назад','Back')" @click="back"><ArrowLeft :size="17"/></button>
        <input ref="search" class="lib-search" type="search" :value="query" :placeholder="t('searchInstances')" :aria-label="t('searchInstances')" @input="emit('update:query',$event.target.value)">
        <span v-if="filterLabel" class="lib-chip" data-pc-immersive-secondary :title="filterLabel"><span>{{ filterLabel }}</span><button type="button" :aria-label="t('reset')" :title="t('reset')" @click="clearFilters"><X :size="12"/></button></span>
        <div class="lib-anchor" data-lib-menu>
          <button ref="filterButton" class="lib-icon-button" type="button" :class="{ 'is-on': !!filterLabel || order!=='recent' }" :aria-label="t('filters')" :title="t('filters')" :aria-expanded="pop==='filter'" @click="togglePop('filter')"><ListFilter :size="16"/></button>
          <Transition name="pc-menu" @before-enter="enableMenu" @before-leave="inertMenu"><div v-if="pop==='filter'" data-lib-pop data-pc-edge-exempt data-pc-transition class="lib-pop lib-filter-pop" :aria-label="t('filters')"><FloatingGlassPlane/>
            <label>{{ txt('Отображение','View mode') }}<select :value="displayMode" :aria-label="txt('Отображение библиотеки','Library view mode')" @change="emit('update:mode',$event.target.value)"><option value="list">{{txt('Список','List')}}</option><option value="grid">{{txt('Сетка','Grid')}}</option><option value="compact">{{txt('Компактный список','Compact list')}}</option></select></label>
            <label v-if="displayMode==='grid'">{{ txt('Размер карточек','Card size') }}<select :value="cardSize" :aria-label="txt('Размер карточек библиотеки','Library card size')" @change="emit('update:cardSize',$event.target.value)"><option value="small">{{txt('Малый','Small')}}</option><option value="medium">{{txt('Средний','Medium')}}</option><option value="large">{{txt('Большой','Large')}}</option></select></label>
            <label class="lib-pane-option">{{ txt('Показывать панель','Show details pane') }}<input type="checkbox" :checked="paneVisible!==false" @change="emit('update:paneVisible',$event.target.checked)"/></label>
            <label class="lib-pane-option">{{ txt('Закрепить панель','Pin pane') }}<input type="checkbox" :checked="panePinned!==false" @change="emit('update:panePinned',$event.target.checked)"/></label>
            <label>{{ t('loader') }}<select :value="loader" @change="emit('update:loader',$event.target.value)"><option value="">{{ t('allLoaders') }}</option><option v-for="l in ['fabric','forge','neoforge','forgeoptifine','optifine','quilt','vanilla']" :key="l" :value="l">{{ loaderName(l) }}</option></select></label>
            <label>{{ txt('Версия Minecraft','Minecraft version') }}<select :value="versionFilter" @change="emit('update:versionFilter',$event.target.value)"><option value="">{{ txt('Все версии','All versions') }}</option><option v-for="v in availableVersions" :key="v" :value="v">{{ v }}</option></select></label>
            <label>{{ t('sortLabel') }}<select v-model="order"><option value="recent">{{ txt('Последний запуск','Last played') }}</option><option value="name">{{ txt('По названию','Name') }}</option><option value="version">{{ txt('Версия Minecraft','Minecraft version') }}</option><option value="loader">{{ txt('Загрузчик','Loader') }}</option><option value="created">{{ txt('Новые','Recently created') }}</option></select></label>
          </div></Transition>
        </div>
      </header>

      <div v-if="list.length" class="lib-panes" :class="{inspecting:fullInspect,'has-info-pane':splitShowing}" :style="{'--pc-info-pane-width':infoPane.actual.value+'px'}">
        <div v-show="!fullInspect" ref="master" class="lib-master" data-pc-immersive-scroll :class="{dense:displayMode==='compact'}" :aria-label="txt('Список сборок','Instances')" @scroll="rememberScroll">
<TransitionGroup tag="div" class="lib-items" :css="false" @leave="leaveAnimatedRow">
          <button v-for="inst in list" :key="inst.id" :ref="el=>el?rowRefs.set(inst.id,el):rowRefs.delete(inst.id)" :data-lib-row="inst.id" :data-motion-key="String(inst.id)" data-pc-selection-target type="button" class="lib-item"
            :aria-pressed="picked?.id===inst.id" :title="inst.name" @click="select(inst)">
            <InstanceMark :instance="inst" :color-for="colorFor"/>
            <span class="lib-item-copy"><span class="lib-item-name"><strong :data-pc-shared="'instance:'+inst.id+':title'">{{ inst.name }}</strong><span v-if="running(inst.id)" class="lib-row-status" role="img" :aria-label="phase(inst.id)||txt('Активный запуск','Launch active')" :title="phase(inst.id)||txt('Активный запуск','Launch active')"></span></span><span class="lib-item-meta"><small :title="loaderName(inst.loader)+' · '+inst.version">{{ inst.version }} · {{ loaderName(inst.loader) }}</small>
              <time v-if="dateById.get(inst.id)" class="lib-date" :datetime="dateById.get(inst.id).datetime" :title="dateById.get(inst.id).full" :aria-label="dateById.get(inst.id).full">{{ dateById.get(inst.id).display }}</time></span></span>
          </button>
</TransitionGroup>
        </div>
        <WorkspacePaneResize v-if="splitShowing" :width="infoPane.actual.value" :max="infoPane.max.value" :label="txt('Ширина панели подробностей','Details pane width')" @preview="infoPane.preview" @commit="infoPane.save"/>
        <article v-if="detailShowing" ref="pane" tabindex="-1" class="lib-detail" :aria-label="picked.name">
          <div ref="detailScroll" class="lib-detail-scroll" data-pc-immersive-scroll tabindex="0" role="region" :aria-label="txt('Параметры и контент','Settings and content')">
          <header class="lib-detail-head">
            <button v-if="mobileInspect" class="lib-icon-button" type="button" :aria-label="txt('Скрыть подробности','Close details')" :title="txt('Скрыть подробности','Close details')" @click="back"><ArrowLeft :size="17"/></button>
            <InstanceMark :instance="picked" :color-for="colorFor" large/>
            <div class="lib-identity"><h2 :data-pc-shared="'instance:'+picked.id+':title'" :title="picked.name">{{ picked.name }}</h2><p>Minecraft {{ picked.version }} <span aria-hidden="true">·</span> {{ loaderName(picked.loader) }}</p></div>
            <button type="button" class="lib-manage" :aria-label="txt('Управление сборкой: ','Manage instance: ')+picked.name" @click="emit('open',picked)">{{ txt('Открыть сборку','Open instance') }}<ArrowUpRight :size="14" aria-hidden="true"/></button>
          </header>
          <div class="lib-summary">
            <p class="lib-recency"><Clock3 :size="14" aria-hidden="true"/>{{ picked.lastPlayed ? txt('Последний запуск: ','Last played: ')+fmtRel(picked.lastPlayed) : t('neverPlayed') }}<span v-if="showPlaytime && picked.playtimeMs"> · <AnimatedCount :value="picked.playtimeMs" :formatter="fmtPlaytime" :lang="lang" :reset-key="picked.id" :format-key="picked.playtimeMs<3600000?'minutes':'hours'"/> {{ txt('в игре','played') }}</span></p>
            <p v-if="phase(picked.id)" role="status">{{ phase(picked.id) }}</p>
            <p v-if="picked.modpack?.title">{{ txt('Модпак','Modpack') }}: {{ picked.modpack.title }}</p>
            <p v-if="picked.livePack">{{txt('Локальная копия','Local copy')}} · r{{picked.livePack.revision??'—'}} · {{localSummary?.(picked)}}</p>
            <p v-if="syncNote"  :class="{'lib-sync-error':!!syncView?.(picked)?.error}">{{ syncNote }}</p>
          </div>
          <section class="lib-runtime">
            <h3>{{ txt('Среда запуска','Runtime') }}</h3>
            <ul>
              <li><span class="lib-runtime-key"><Coffee :size="15" aria-hidden="true"/>Java</span><strong :title="java||undefined">{{ java?fileName(java):txt('Автоматически','Automatic') }}</strong><small v-if="!picked.javaPath && java">{{ t('inherited') }}</small><small v-else-if="java">{{ txt('Путь сборки','Instance path') }}</small></li>
              <li><span class="lib-runtime-key"><MemoryStick :size="15" aria-hidden="true"/>{{ txt('Память','Memory') }}</span><strong><AnimatedCount roll :duration="420" :exact-formatter="exactRam" v-if="memory" :value="memoryMb" :lang="lang" :formatter="(value,target)=>formatMemoryCount(value,target,lang)" :reset-key="picked.id" appear :once-key="'library:memory:'+picked.id"/><template v-else>{{t('inherited')}}</template></strong><small v-if="!picked.memoryMb && memory">{{ t('inherited') }}</small><small v-else-if="memory">{{ txt('Для этой сборки','For this instance') }}</small></li>
            </ul>
            <p v-if="picked.winWidth && picked.winHeight">{{ txt('Окно игры','Game window') }}: {{ picked.winWidth }} × {{ picked.winHeight }}</p>
            <p v-if="picked.serverAddress">{{ txt('Сервер при старте','Quick-connect') }}: {{ picked.serverAddress }}</p>
          </section>
          <section class="lib-inventory">
            <h3>{{ txt('Все типы контента из каталога','All catalog content types') }} <span>{{ catalogEntries.length }}</span></h3>
            <p v-if="catalogEntries.length">{{txt('Моды','Mods')}} · {{catalogEntries.filter(([key])=>picked.installedTypes?.[key]==='mod').length}} · {{txt('Остальное и без категории','Other and unclassified')}} · {{catalogEntries.filter(([key])=>picked.installedTypes?.[key]!=='mod').length}}</p>
            <ul v-if="shownContent.length" id="lib-content-files"><li v-for="entry in shownContent" :key="entry.slug">
              <strong :title="entry.title">{{ entry.title }}</strong><small class="selectable" :title="entry.file">{{ entry.file }}</small>
            </li></ul>
            <p v-else>{{ txt('Для этой сборки пока нет записей каталога. Локальные файлы доступны в управлении.','No catalog entries yet. Local files are available in Manage.') }}</p>
            <div v-if="catalogEntries.length>INITIAL_CONTENT" class="lib-inventory-disclosure">
              <button v-if="remainingContent" ref="moreButton" type="button" class="lib-inventory-more" aria-controls="lib-content-files" :aria-expanded="inventoryLimit>INITIAL_CONTENT" @click="moreContent">{{ txt('Показать ещё','Show more') }} {{ Math.min(remainingContent,CONTENT_STEP) }}<span v-if="remainingContent>CONTENT_STEP"> {{txt('из','of')}} {{remainingContent}}</span></button>
              <button v-if="inventoryLimit>INITIAL_CONTENT" ref="lessButton" type="button" class="lib-inventory-more" aria-controls="lib-content-files" @click="lessContent">{{ txt('Свернуть','Show less') }}</button>
            </div>
          </section></div>
        </article>
      </div>
      <div v-else class="lib-empty">
        <Search v-if="query || filterLabel" :size="19"/><LibraryIcon v-else :size="19"/>
        <h2>{{ t('noInstancesFound') }}</h2>
        <button v-if="query || filterLabel" type="button" class="lib-manage" @click="emit('update:query','');clearFilters()">{{ t('reset') }}</button>
        <button v-else type="button" class="lib-manage" @click="emit('create')">{{ t('createInstanceBtn') }}<Plus :size="13"/></button>
        <button v-if="!query&&!filterLabel" class="lib-manage" type="button" @click="emit('import')">{{ t('importBtn') }}</button>
      </div>

      <footer class="lib-foot" data-pc-immersive-bottom data-tauri-drag-region>
        <div class="lib-context" data-pc-immersive-secondary data-tauri-drag-region><span>{{ t('navLibrary') }}</span><span class="lib-count">{{ list.length }}<template v-if="total>list.length"> / {{ total }}</template></span></div>
        <div class="lib-foot-actions">
          <button v-if="picked" type="button" class="lib-primary" :class="{'is-stop':running(picked.id),'pc-chromatic-play':!running(picked.id)}" :disabled="disabled(picked)" @pointerdown="capturePrimary" @pointercancel="pressedPrimary=null" @keydown="capturePrimary" @blur="pressedPrimary=null" @click="clickPrimary"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><Square v-if="running(picked.id)" :size="13" aria-hidden="true"/><Play v-else :size="13" aria-hidden="true"/>{{ running(picked.id)?t('stop'):t('play') }}<kbd class="pc-keycap" aria-hidden="true">↵</kbd></button>
          <span v-if="picked" class="lib-pipe"></span>
          <div class="lib-anchor" data-lib-menu>
            <button ref="actionButton" class="lib-actions-toggle" type="button" :aria-label="txt('Действия','Actions')" :aria-expanded="pop==='actions'" @click="togglePop('actions')"><span>{{ txt('Действия','Actions') }}</span><KeyboardShortcut :keys="shortcutFor('workspaceActions')"/><MoreHorizontal class="lib-more-icon" :size="17"/></button>
            <PopupMotionTransition stagger :anchor="actionButton">
              <CommandActions v-if="pop==='actions'" data-lib-pop data-pc-edge-exempt data-pc-transition class="lib-action-pop" :options="actionItems" :title="actionSelection?.name || t('navLibrary')" :ru="lang==='ru'" @run="menuAction" @dismiss="closePop()"/>
            </PopupMotionTransition>
          </div>
        </div>
      </footer>
    </section>
  </div>
</template>
