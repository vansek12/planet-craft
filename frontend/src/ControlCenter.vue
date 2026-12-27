<script>
// Window-session history only; controls are never persisted between launcher runs.
const scrollPositions = new Map()
let sidebarScrollPosition=0
</script>
<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch,inject} from 'vue'
import {ChevronLeft,ChevronRight,CircleUserRound,Coffee,FolderClosed,Globe2,Paintbrush,Search,Settings2,X,Home,LayoutGrid,Navigation,Film,Keyboard,Layers,PanelLeftClose,PanelLeftOpen} from 'lucide-vue-next'
import {slideSelection,disposeMotionContainer,revealInteraction,cancelInteraction,installInteractiveFeedback} from './interactionMotion.js'
import {composingKey,plainControlKey} from './controlFieldUtils.js'
import {hotkeyContext,matchesHotkey} from './hotkeys.js'
import './ControlCenter.css'
import './controlMaterials.css'
import './controlForm.css'
import {installControlRanges} from './controlRangePolish.js'
const props=defineProps({active:{type:String,required:true},query:{type:String,default:''},results:{type:Array,default:()=>[]},t:{type:Function,required:true},lang:{type:String,default:'en'},version:{type:String,default:''},opaque:Boolean,logo:String,nativeCaption:Boolean,embeddedWindow:Boolean,contentReady:{type:Boolean,default:true},sidebarWidth:{type:Number,default:232},sidebarCompact:Boolean,settings:Object})
const emit=defineEmits(['update:active','update:query','reveal','close','changelog','update:sidebarWidth','update:sidebarCompact'])
// A categorized view of the same routes. The flattened order remains the
// authority for keyboard arrows/history/motion direction and search labels.
const groups=[
 {id:'basic',ru:'Основные',en:'Basic',items:[
  {id:'behavior',ru:'Поведение',en:'Behavior',icon:Settings2,color:'#686c76'},
  {id:'language',ru:'Язык',en:'Language',icon:Globe2,color:'#128f8b'},
  {id:'hotkeys',ru:'Горячие клавиши',en:'Keyboard shortcuts',icon:Keyboard,color:'#686c76'},
 ]},
 {id:'personalization',ru:'Персонализация',en:'Personalization',items:[
  {id:'appearance',ru:'Оформление',en:'Appearance',icon:Paintbrush,color:'#326de0'},
  {id:'home',ru:'Главный экран',en:'Home screen',icon:Home,color:'#4381bb'},
  {id:'workspace',ru:'Рабочее пространство',en:'Workspace',icon:LayoutGrid,color:'#617cbf'},
  {id:'navigation',ru:'Навигация',en:'Navigation',icon:Navigation,color:'#128f8b'},
  {id:'effects',ru:'Анимации и эффекты',en:'Motion & effects',icon:Film,color:'#9560c4'},
  {id:'profiles',ru:'Профили оформления',en:'Appearance profiles',icon:Layers,color:'#4b936a'},
 ]},
 {id:'system',ru:'Система',en:'System',items:[
  {id:'java',ru:'Производительность',en:'Performance Center',icon:Coffee,color:'#b66b2b'},
  {id:'resources',ru:'Хранилище',en:'Storage',icon:FolderClosed,color:'#487fb1'},
 ]},
 {id:'account',ru:'Аккаунт',en:'Account',items:[
  {id:'profile',ru:'Профиль',en:'Profile',icon:CircleUserRound,color:'#9560c4'},
 ]},
]
const sections=groups.flatMap(group=>group.items)
const ru=computed(()=>props.lang==='ru'),label=s=>s?(ru.value?s.ru:s.en):''
const current=computed(()=>sections.find(s=>s.id===props.active))
const frame=ref(null),sidebar=ref(null),history=ref(null),pane=ref(null),categoryNav=ref(null),searchBox=ref(null),resultList=ref(null),sideScroll=ref(null),separator=ref(null),compactButton=ref(null)
const searchExpanded=ref(false),dragWidth=ref(null),pressed=ref(false),sideScrolling=ref(false),detailScrolling=ref(false)
const storedWidth=computed(()=>Math.max(150,Math.min(320,Math.round(Number(props.sidebarWidth)||232))))
const compactLayout=computed(()=>props.sidebarCompact&&!searchExpanded.value&&!props.query.trim()&&!pressed.value)
const frameStyle=computed(()=>({'--cc-user-side-width':(compactLayout.value?64:dragWidth.value??storedWidth.value)+'px'}))
const sideToggleLabel=computed(()=>props.sidebarCompact?(ru.value?'Развернуть боковую панель':'Expand sidebar'):(ru.value?'Свернуть боковую панель':'Collapse sidebar'))
const searchText=computed({get:()=>props.query,set:value=>emit('update:query',value)})
const browsing=computed(()=>!props.query.trim()),selected=ref(0),visits=ref([props.active]),cursor=ref(0)
let previousFocus=null,ignoredVisit=null,displayed=null,missing=false,paint=0,stopFeedback=()=>{},drag=null,sideTimer=0,detailTimer=0,stopRanges=()=>{},sideObserver=null,sideLayoutFrame=0
function sideActive(){
 sideScrolling.value=true;clearTimeout(sideTimer);sideTimer=setTimeout(()=>sideScrolling.value=false,750)
 if(browsing.value&&sideScroll.value)sidebarScrollPosition=sideScroll.value.scrollTop
}
function paneActive(){detailScrolling.value=true;clearTimeout(detailTimer);detailTimer=setTimeout(()=>detailScrolling.value=false,750)}
function ensureSelected(){
 if(!browsing.value)return
 const port=sideScroll.value,row=categoryNav.value?.querySelector('[aria-selected=true]')
 if(!port||!row)return
 const a=port.getBoundingClientRect(),b=row.getBoundingClientRect()
 if(b.top<a.top+2)port.scrollTop-=a.top+2-b.top
 else if(b.bottom>a.bottom-2)port.scrollTop+=b.bottom-a.bottom+2
}
// Refit only when the navigation/viewport actually changes size (DPI,
// interface scale or sidebar width), not on every user scroll. No polling.
function queueSidebarLayout(){
 if(sideLayoutFrame||!browsing.value)return
 sideLayoutFrame=requestAnimationFrame(()=>{sideLayoutFrame=0;if(!browsing.value)return;ensureSelected();indicate()})
}
function watchSidebarLayout(){
 if(typeof ResizeObserver!=='function'||!sideScroll.value||!categoryNav.value)return
 sideObserver=new ResizeObserver(queueSidebarLayout)
 sideObserver.observe(sideScroll.value);sideObserver.observe(categoryNav.value)
}
function focusSearch(select=false){searchExpanded.value=true;nextTick(()=>{searchBox.value?.focus();if(select)searchBox.value?.select()})}
function searchBlur(e){if(!props.query.trim()&&!e.currentTarget.contains(e.relatedTarget))searchExpanded.value=false}
function toggleCompact(){searchExpanded.value=false;emit('update:sidebarCompact',!props.sidebarCompact);nextTick(()=>ensureSelected())}
function startDivider(e){
 if(e.button!==0)return;e.preventDefault();e.stopPropagation()
 const width=sidebar.value?.getBoundingClientRect().width??storedWidth.value
 drag={id:e.pointerId,x:e.clientX,width,change:false};try{e.currentTarget.setPointerCapture?.(e.pointerId)}catch{/* Synthetic/accessibility pointer; native drag still works. */}
}
function moveDivider(e){if(!drag||drag.id!==e.pointerId)return;const d=e.clientX-drag.x;if(!drag.change&&Math.abs(d)<4)return
 drag.change=true;pressed.value=true;dragWidth.value=Math.max(150,Math.min(320,Math.round(drag.width+d)))}
function endDivider(e,commit=true){if(!drag||e.pointerId!==drag.id)return
 if(commit&&drag.change&&dragWidth.value!==null){emit('update:sidebarWidth',dragWidth.value);if(props.sidebarCompact)emit('update:sidebarCompact',false)}
 drag=null;pressed.value=false;dragWidth.value=null;try{if(e.currentTarget.hasPointerCapture?.(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}catch{}
}
function dividerKey(e){if(!plainControlKey(e))return
 if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleCompact();return}
 const delta=e.key==='ArrowLeft'?-8:e.key==='ArrowRight'?8:0
 if(!delta&&!['Home','End'].includes(e.key))return;e.preventDefault()
 emit('update:sidebarWidth',e.key==='Home'?150:e.key==='End'?320:Math.max(150,Math.min(320,storedWidth.value+delta*(e.shiftKey?2:1))))
 if(props.sidebarCompact)emit('update:sidebarCompact',false)
}
function onFieldRow(e){
 if(e.defaultPrevented||e.button>0||e.target.closest?.('button,input,textarea,select,summary,a,[role=button],label[for],[data-pc-no-row-toggle]'))return
 const row=e.target.closest?.('.settings-toggle-row,.cc-form-row,.cc-row')
 if(!row||!pane.value?.contains(row))return
 const switches=row.querySelectorAll('button[role=switch]')
 if(switches.length!==1||switches[0].disabled||row.querySelector('button:not([role=switch]),input,textarea,select,a,summary'))return
 switches[0].click()
}
function remember(id){if(pane.value&&sections.some(s=>s.id===id))scrollPositions.set(id,pane.value.scrollTop)}
function restore(id){const p=pane.value;if(p&&(!p.contains(document.activeElement)||document.activeElement===p))p.scrollTop=scrollPositions.get(id)||0}
function clear(focus=false){emit('update:query','');if(focus)focusSearch();else searchExpanded.value=false}
function choose(id){
 clear()
 if(id!==props.active)emit('update:active',id)
 else if(pane.value){scrollPositions.delete(id);pane.value.scrollTop=0}
}
function visit(step){const n=cursor.value+step;if(n<0){if(props.embeddedWindow)emit('close');return}if(n>=visits.value.length)return;cursor.value=n;ignoredVisit=visits.value[n];choose(ignoredVisit)}
function moveTab(e,d){const tabs=Array.from(categoryNav.value?.querySelectorAll('[role=tab]')||[]);if(!tabs.length)return;const i=tabs.indexOf(e.currentTarget)
 const target=d==='first'?tabs[0]:d==='last'?tabs.at(-1):tabs[(i+d+tabs.length)%tabs.length];choose(target.dataset.tab);target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'})}
function moveMatch(step){if(!props.results.length)return;selected.value=(selected.value+step+props.results.length)%props.results.length
 nextTick(()=>resultList.value?.children[selected.value]?.scrollIntoView({block:'nearest'}))}
function submit(i=selected.value){const m=props.results[i];if(!m)return;clear();emit('reveal',m)}
function queryKey(e){
 if(!plainControlKey(e))return
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){if(!browsing.value&&props.results.length){e.preventDefault();moveMatch(e.key==='ArrowDown'?1:-1)}return}
 if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat&&!browsing.value)submit();return}
 if(e.key==='Escape'&&!browsing.value){e.preventDefault();e.stopPropagation();clear(true)}
}
function tabKey(e){
 if(!plainControlKey(e))return
 const target={ArrowUp:-1,ArrowDown:1,Home:'first',End:'last'}[e.key];if(target===undefined)return
 e.preventDefault();moveTab(e,target)
}
const bindings=inject(hotkeyContext,ref(null))
function find(e){if(e.defaultPrevented||composingKey(e)||e.repeat||e.target?.closest?.('[data-pc-hotkey-capture]')||document.querySelector('.modal-back:not([inert])'))return
 if(e.target?.closest?.('textarea,[contenteditable=true],input:not([type=button]):not([type=checkbox])')&&!e.target?.closest?.('.cc-search'))return
 if(matchesHotkey(e,bindings.value,'catalog')){e.preventDefault();focusSearch(true)}}
watch([()=>props.query,()=>props.results],([query,results],[before,oldResults])=>{
 if(query!==before){selected.value=0;return}
 const match=oldResults?.[selected.value]
 const index=match?results.findIndex(row=>row.key===match.key&&row.tab===match.tab):-1
 selected.value=index>=0?index:Math.max(0,Math.min(selected.value,results.length-1))
})
watch(()=>props.active,(id,before)=>{if(displayed===before)remember(before);if(id!==ignoredVisit){visits.value.splice(cursor.value+1);visits.value.push(id);cursor.value=visits.value.length-1}
 ignoredVisit=null})
function indicate(){
 const nav=categoryNav.value;if(!nav)return
 if(!browsing.value){disposeMotionContainer(nav);return}
 const selectedTab=nav.querySelector('[aria-selected="true"]')
 if(selectedTab)slideSelection(nav,selectedTab,props.active)
}
function commitDetail(){
 const content=pane.value?.firstElementChild
 if(!content)return
 if(!props.contentReady){missing=true;cancelInteraction(content);return}
 if(displayed===props.active){if(missing)restore(displayed);missing=false;return}
 missing=false
 const before=displayed;displayed=props.active;restore(displayed)
 if(before){const idx=id=>sections.findIndex(s=>s.id===id);revealInteraction(content,'category',Math.sign(idx(displayed)-idx(before)))}
}
watch([()=>props.active,browsing,compactLayout,storedWidth],()=>{indicate();if(browsing.value)ensureSelected()},{flush:'post'})
watch(()=>[props.settings?.immersiveBlurDepth,props.settings?.immersiveBlurStrength,props.settings?.immersiveBlurSidebarStrength,props.settings?.immersiveBlurSettingsStrength,props.settings?.glassMatte,props.settings?.glassIntensity,props.settings?.glassRefraction,props.settings?.glassHighlights,props.settings?.windowCornerRadius,props.settings?.customBgBlur,props.settings?.customBgDim,props.settings?.effectSpeed,props.settings?.effectIntensity,props.settings?.homeRecentCount,props.settings?.libraryPaneWidth,props.settings?.catalogPaneWidth],()=>{if(frame.value)document.dispatchEvent(new Event('pc-control-ranges-update'))},{flush:'post'})
watch(browsing,(value,old)=>{if(!sideScroll.value)return;if(value){sideScroll.value.scrollTop=sidebarScrollPosition;ensureSelected()}else sideScroll.value.scrollTop=0},{flush:'post'})
watch([()=>props.active,()=>props.contentReady],commitDetail,{flush:'post'})
onMounted(()=>{previousFocus=document.activeElement;if(sideScroll.value)sideScroll.value.scrollTop=sidebarScrollPosition;ensureSelected();watchSidebarLayout();stopRanges=installControlRanges(frame.value);document.addEventListener('keydown',find);if(props.nativeCaption&&!props.embeddedWindow)stopFeedback=installInteractiveFeedback(frame.value)||(()=>{});indicate();commitDetail()
 paint=requestAnimationFrame(()=>{
 if(props.embeddedWindow){revealInteraction(sidebar.value,'panel',-1);revealInteraction(history.value,'results')}
 if(!pane.value||pane.value.contains(document.activeElement))return
 if(document.activeElement===document.body||document.activeElement===previousFocus)pane.value.focus({preventScroll:true})})})
onBeforeUnmount(()=>{stopFeedback();stopRanges();sideObserver?.disconnect();sideObserver=null;cancelAnimationFrame(sideLayoutFrame);sideLayoutFrame=0;clearTimeout(sideTimer);clearTimeout(detailTimer);if(browsing.value&&sideScroll.value)sidebarScrollPosition=sideScroll.value.scrollTop;cancelInteraction(sidebar.value);cancelInteraction(history.value);if(props.contentReady&&displayed===props.active)remember(displayed);disposeMotionContainer(categoryNav.value);cancelInteraction(pane.value?.firstElementChild);cancelAnimationFrame(paint);document.removeEventListener('keydown',find)
 if(!props.embeddedWindow&&previousFocus?.isConnected&&!previousFocus.closest('[inert]'))previousFocus.focus({preventScroll:true})})
</script>
<template>
 <section ref="frame" class="cc-frame" :class="{'cc-opaque':opaque,'cc-compact-nav':compactLayout,'cc-native-caption':nativeCaption,'cc-dragging-divider':pressed}" :style="frameStyle" :aria-label="t('settingsTitle')">
  <aside ref="sidebar" class="cc-sidebar" :data-pc-glass-reactive="nativeCaption&&!opaque?'':undefined" :aria-label="t('settingsTitle')">
   <div class="cc-side-header" data-tauri-drag-region>
    <div class="cc-brand-slot" aria-hidden="true"><img v-if="!embeddedWindow" :src="logo||'/logo.png'" alt=""/></div>
    <button v-if="compactLayout" type="button" class="cc-search-icon cc-icon" :title="t('searchPreferences')" :aria-label="t('searchPreferences')" @click="focusSearch(true)"><Search :size="15"/></button>
    <div v-else class="cc-search" @focusout="searchBlur">
    <span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>
    <Search :size="15" aria-hidden="true"/>
    <input ref="searchBox" id="cc-find" type="search" role="combobox" autocomplete="off" spellcheck="false" :aria-label="t('searchPreferences')" :placeholder="ru?'Поиск':'Search'"
      aria-autocomplete="list" aria-controls="cc-results" :aria-expanded="!browsing" :aria-activedescendant="!browsing&&results.length?'cc-match-'+selected:undefined" v-model="searchText" @keydown="queryKey"/>
    <button v-if="!browsing" type="button" class="cc-clear" :aria-label="ru?'Очистить поиск':'Clear search'" @click="clear(true)"><X :size="13"/></button>
   </div>
   </div>
   <div class="cc-scroll-plane cc-side-plane">
   <div ref="sideScroll" class="cc-side-scroll" :data-scrolling="sideScrolling||undefined" @scroll.passive="sideActive">
    <nav ref="categoryNav" v-show="browsing" class="cc-categories" role="tablist" aria-orientation="vertical" :aria-label="t('settingsTitle')">
     <template v-for="group of groups" :key="group.id">
      <span :id="'cc-nav-group-'+group.id" class="cc-nav-group-heading" :data-cc-nav-group="group.id" aria-hidden="true" :title="label(group)">{{label(group)}}</span>
      <button v-for="(item,i) of group.items" :id="'cc-tab-'+item.id" :key="item.id" type="button" class="cc-tab" role="tab" data-pc-selection-target :data-tab="item.id" :data-cc-group-start="i===0&&group.id!=='basic'?true:undefined" :tabindex="active===item.id?0:-1" :aria-selected="active===item.id" aria-controls="cc-content" :aria-describedby="'cc-nav-group-'+group.id"
       @click="choose(item.id)" @keydown="tabKey" :aria-label="label(item)" :title="label(item)">
       <span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><span class="cc-category-icon" :style="{'--cc-icon-color':item.color}"><component :is="item.icon" :size="16" :stroke-width="1.85" aria-hidden="true"/></span><span class="cc-category-label">{{label(item)}}</span>
      </button>
     </template>
    </nav>
    <ul id="cc-results" ref="resultList" v-show="!browsing" class="cc-results" role="listbox" :aria-label="t('searchPreferences')">
     <li v-for="(match,i) of results" :id="'cc-match-'+i" :key="match.key" role="option" :aria-selected="i===selected" @mouseenter="selected=i" @mousedown.prevent @click="submit(i)">
      <span>{{t(match.key)}}</span><small>{{label(sections.find(s=>s.id===match.tab))}}</small>
     </li>
    </ul>
    <p v-if="!browsing&&!results.length" class="cc-empty" role="status">{{t('nothingFoundSettings')}}</p>
   </div>
   </div>
   <div class="cc-sidebar-tools"><button ref="compactButton" type="button" class="cc-icon cc-compact-toggle" data-setting-key="controlSidebarCompact" :aria-label="sideToggleLabel" :title="sideToggleLabel" :aria-pressed="sidebarCompact" @click="toggleCompact"><component :is="sidebarCompact?PanelLeftOpen:PanelLeftClose" :size="16"/></button></div>
  </aside>
  <div ref="separator" role="separator" aria-orientation="vertical" :aria-label="t('controlSidebarWidth')" :title="t('controlSidebarWidth')" :aria-valuemin="150" :aria-valuemax="320" :aria-valuenow="storedWidth" tabindex="0" class="cc-sidebar-divider" data-setting-key="controlSidebarWidth" @pointerdown="startDivider" @pointermove="moveDivider" @pointerup="endDivider($event,true)" @pointercancel="endDivider($event,false)" @lostpointercapture="endDivider($event,false)" @keydown="dividerKey" @dblclick.prevent="emit('update:sidebarWidth',232)"></div>
  <div class="cc-main">
   <header class="cc-page-head" data-tauri-drag-region>
    <div ref="history" class="cc-history">
     <button type="button" class="cc-icon" :disabled="cursor===0&&!embeddedWindow" :aria-label="cursor===0&&embeddedWindow?(ru?'Назад к лаунчеру':'Back to launcher'):(ru?'Предыдущая категория':'Previous category')" :title="cursor===0&&embeddedWindow?(ru?'Назад к лаунчеру':'Back to launcher'):(ru?'Предыдущая категория':'Previous category')" @click="visit(-1)"><ChevronLeft :size="17"/></button>
     <button type="button" class="cc-icon" :disabled="cursor>=visits.length-1" :aria-label="ru?'Следующая категория':'Next category'" :title="ru?'Следующая категория':'Next category'" @click="visit(1)"><ChevronRight :size="17"/></button>
    </div>
    <h1 id="cc-heading" :title="label(current)" data-pc-shared="workspace-search" data-pc-shared-kind="text" data-tauri-drag-region>{{label(current)}}</h1>
    <button v-if="!nativeCaption" class="cc-icon cc-embedded-close" type="button" :aria-label="ru?'Закрыть настройки':'Close settings'" @click="emit('close')"><X :size="16"/></button>
   </header>
   <div class="cc-scroll-plane cc-detail-plane">
   <div id="cc-content" ref="pane" class="settings-pane cc-pane" role="tabpanel" aria-labelledby="cc-heading" tabindex="-1" :data-scrolling="detailScrolling||undefined" @scroll.passive="paneActive" @click="onFieldRow">
    <div class="cc-flow" :class="'cc-page-'+active"><slot/></div>
   </div>
   </div>
  </div>
 </section>
</template>
