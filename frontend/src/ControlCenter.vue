<script>
// Window-session history only; controls are never persisted between launcher runs.
const scrollPositions = new Map()
</script>
<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {ChevronLeft,ChevronRight,CircleUserRound,Coffee,FolderClosed,Globe2,Paintbrush,Search,Settings2,X} from 'lucide-vue-next'
import {slideSelection,disposeMotionContainer,revealInteraction,cancelInteraction,installInteractiveFeedback} from './interactionMotion.js'
import {composingKey,plainControlKey} from './controlFieldUtils.js'
import './ControlCenter.css'
import './controlForm.css'
const props=defineProps({active:{type:String,required:true},query:{type:String,default:''},results:{type:Array,default:()=>[]},t:{type:Function,required:true},lang:{type:String,default:'en'},version:{type:String,default:''},opaque:Boolean,logo:String,nativeCaption:Boolean,embeddedWindow:Boolean,contentReady:{type:Boolean,default:true}})
const emit=defineEmits(['update:active','update:query','reveal','close','changelog'])
const sections=[
 {id:'appearance',ru:'Оформление',en:'Appearance',icon:Paintbrush,color:'#326de0'},
 {id:'behavior',ru:'Поведение',en:'Behavior',icon:Settings2,color:'#686c76'},
 {id:'language',ru:'Язык',en:'Language',icon:Globe2,color:'#128f8b'},
 {id:'profile',ru:'Профиль',en:'Profile',icon:CircleUserRound,color:'#9560c4'},
 {id:'java',ru:'Java и память',en:'Java & memory',icon:Coffee,color:'#b66b2b'},
 {id:'resources',ru:'Хранилище',en:'Storage',icon:FolderClosed,color:'#487fb1'},
]
const ru=computed(()=>props.lang==='ru'),label=s=>s?(ru.value?s.ru:s.en):''
const current=computed(()=>sections.find(s=>s.id===props.active))
const frame=ref(null),sidebar=ref(null),history=ref(null),pane=ref(null),categoryNav=ref(null),searchBox=ref(null),resultList=ref(null)
const searchText=computed({get:()=>props.query,set:value=>emit('update:query',value)})
const browsing=computed(()=>!props.query.trim()),selected=ref(0),visits=ref([props.active]),cursor=ref(0)
let previousFocus=null,ignoredVisit=null,displayed=null,missing=false,paint=0,stopFeedback=()=>{}
function remember(id){if(pane.value&&sections.some(s=>s.id===id))scrollPositions.set(id,pane.value.scrollTop)}
function restore(id){const p=pane.value;if(p&&(!p.contains(document.activeElement)||document.activeElement===p))p.scrollTop=scrollPositions.get(id)||0}
function clear(focus=false){emit('update:query','');if(focus)nextTick(()=>searchBox.value?.focus())}
function choose(id){clear();if(id!==props.active)emit('update:active',id)}
function visit(step){const n=cursor.value+step;if(n<0||n>=visits.value.length)return;cursor.value=n;ignoredVisit=visits.value[n];choose(ignoredVisit)}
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
function find(e){if(e.defaultPrevented||composingKey(e)||e.repeat||e.altKey||document.querySelector('.modal-back:not([inert])'))return
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();searchBox.value?.focus();searchBox.value?.select()}}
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
watch([()=>props.active,browsing],indicate,{flush:'post'})
watch([()=>props.active,()=>props.contentReady],commitDetail,{flush:'post'})
onMounted(()=>{previousFocus=document.activeElement;document.addEventListener('keydown',find);if(props.nativeCaption&&!props.embeddedWindow)stopFeedback=installInteractiveFeedback(frame.value)||(()=>{});indicate();commitDetail()
 paint=requestAnimationFrame(()=>{
 if(props.embeddedWindow){revealInteraction(sidebar.value,'panel',-1);revealInteraction(history.value,'results')}
 if(!pane.value||pane.value.contains(document.activeElement))return
 if(document.activeElement===document.body||document.activeElement===previousFocus)pane.value.focus({preventScroll:true})})})
onBeforeUnmount(()=>{stopFeedback();cancelInteraction(sidebar.value);cancelInteraction(history.value);if(props.contentReady&&displayed===props.active)remember(displayed);disposeMotionContainer(categoryNav.value);cancelInteraction(pane.value?.firstElementChild);cancelAnimationFrame(paint);document.removeEventListener('keydown',find)
 if(!props.embeddedWindow&&previousFocus?.isConnected&&!previousFocus.closest('[inert]'))previousFocus.focus({preventScroll:true})})
</script>
<template>
 <section ref="frame" class="cc-frame" :class="{'cc-opaque':opaque}" :aria-label="t('settingsTitle')">
  <aside ref="sidebar" class="cc-sidebar" :data-pc-glass-reactive="nativeCaption&&!opaque?'':undefined" :aria-label="t('settingsTitle')">
   <div class="cc-side-grip" data-tauri-drag-region></div>
   <div class="cc-search">
    <Search :size="15" aria-hidden="true"/>
    <input ref="searchBox" id="cc-find" type="search" role="combobox" autocomplete="off" spellcheck="false" :aria-label="t('searchPreferences')" :placeholder="ru?'Поиск':'Search'"
      aria-autocomplete="list" aria-controls="cc-results" :aria-expanded="!browsing" :aria-activedescendant="!browsing&&results.length?'cc-match-'+selected:undefined" v-model="searchText" @keydown="queryKey"/>
    <button v-if="!browsing" type="button" class="cc-clear" :aria-label="ru?'Очистить поиск':'Clear search'" @click="clear(true)"><X :size="13"/></button>
   </div>
   <div class="cc-side-scroll">
    <nav ref="categoryNav" v-show="browsing" class="cc-categories" role="tablist" aria-orientation="vertical" :aria-label="t('settingsTitle')">
     <button v-for="item of sections" :id="'cc-tab-'+item.id" :key="item.id" type="button" class="cc-tab" role="tab" data-pc-selection-target :data-tab="item.id" :tabindex="active===item.id?0:-1" :aria-selected="active===item.id" aria-controls="cc-content"
      @click="choose(item.id)" @keydown="tabKey">
      <span class="cc-category-icon" :style="{'--cc-icon-color':item.color}"><component :is="item.icon" :size="16" :stroke-width="1.85" aria-hidden="true"/></span><span>{{label(item)}}</span>
     </button>
    </nav>
    <ul id="cc-results" ref="resultList" v-show="!browsing" class="cc-results" role="listbox" :aria-label="t('searchPreferences')">
     <li v-for="(match,i) of results" :id="'cc-match-'+i" :key="match.key" role="option" :aria-selected="i===selected" @mouseenter="selected=i" @mousedown.prevent @click="submit(i)">
      <span>{{t(match.key)}}</span><small>{{label(sections.find(s=>s.id===match.tab))}}</small>
     </li>
    </ul>
    <p v-if="!browsing&&!results.length" class="cc-empty" role="status">{{t('nothingFoundSettings')}}</p>
   </div>
  </aside>
  <div class="cc-main">
   <header class="cc-page-head" data-tauri-drag-region>
    <div ref="history" class="cc-history">
     <button type="button" class="cc-icon" :disabled="cursor===0" :aria-label="ru?'Предыдущая категория':'Previous category'" @click="visit(-1)"><ChevronLeft :size="17"/></button>
     <button type="button" class="cc-icon" :disabled="cursor>=visits.length-1" :aria-label="ru?'Следующая категория':'Next category'" @click="visit(1)"><ChevronRight :size="17"/></button>
    </div>
    <h1 id="cc-heading" data-pc-shared="workspace-search" data-pc-shared-kind="text" data-tauri-drag-region>{{label(current)}}</h1>
    <button v-if="!nativeCaption" class="cc-icon cc-embedded-close" type="button" :aria-label="ru?'Закрыть настройки':'Close settings'" @click="emit('close')"><X :size="16"/></button>
   </header>
   <div id="cc-content" ref="pane" class="settings-pane cc-pane" role="tabpanel" aria-labelledby="cc-heading" tabindex="-1">
    <div class="cc-flow" :class="'cc-page-'+active"><slot/></div>
   </div>
  </div>
 </section>
</template>
