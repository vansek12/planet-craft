<script setup>
import {leaveAnimatedRow} from './interactionMotion.js';
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { ArrowLeft, ArrowUpRight, Box, Check, ChevronRight, Copy, Download, ExternalLink, Plus, Play, RefreshCw, Search, Trash2, X } from 'lucide-vue-next';
import { releaseMatches, workspaceSession } from './workspaceModel.js';
import {useWorkspaceMotion} from './useWorkspaceMotion.js';
import {useWorkspacePane,capturePaneAnchor,recoverPaneAnchor} from './useWorkspacePane.js';
import WorkspacePaneResize from './WorkspacePaneResize.vue';
import {revealInteraction} from './interactionMotion.js';
import AnimatedCount from './AnimatedCount.vue';
import {formatCompactCount,formatCount} from './animatedCount.js';
import './workspace.css';
import './catalogGallery.css';
const p = defineProps({
  hits: {type: Array, required:true}, total: Number, busy: Boolean, error: String, type: String, lang: String,
  viewKey:{type:String,default:''}, mode:{type:String,default:'cards'},cardSize:{type:String,default:'medium'},paneWidth:{type:Number,default:480},paneVisible:{type:Boolean,default:true},panePinned:{type:Boolean,default:true}, target: Object, installing: Array, installed: Set, disabledFiles:Set, hasUpdate:Function, canInstall: Boolean, serverMeta: Object,
  ui: {type: Object, required:true}, invoke: Function
});
const emit = defineEmits(['retry','open','install','installPack','copy','addServer','playServer','openAuthor','manageInstalled','update:paneWidth']);
const txt = (ru,en) => p.lang === 'ru' ? ru : en;
const t = (...args) => p.ui.t(...args);
const server = computed(() => p.type === 'minecraft_java_server');
const displayMode=computed(()=>['list','cards','gallery','split'].includes(p.mode)?p.mode:'cards');
const choice = ref(workspaceSession.hit?.type === p.type ? workspaceSession.hit.slug : null);
const picked = computed(() => p.hits.find(h => h.slug === choice.value && (!h.project_type || h.project_type === p.type)));
const versions = ref([]), status = ref('idle'), attempt = ref(0), pane = ref(null);
const rowRefs = new Map(), mobileInspect = ref(Boolean(workspaceSession.hit?.detail && workspaceSession.hit.type===p.type));
const master=ref(null),root=ref(null);
const inspecting=computed(()=>!!picked.value&&mobileInspect.value);
const infoPane=useWorkspacePane(root,{width:()=>p.paneWidth,commit:n=>emit('update:paneWidth',n),fallback:480});
const splitPossible=computed(()=>displayMode.value==='split'&&p.paneVisible!==false&&!infoPane.narrow.value);
const splitShowing=computed(()=>splitPossible.value&&(p.panePinned!==false||inspecting.value));
const showDetails=computed(()=>!!picked.value&&(inspecting.value||splitShowing.value));

const motionKeys=computed(()=>p.hits.map(h=>p.type+':'+h.slug));
const motion=useWorkspaceMotion({master,pane,keys:motionKeys,selection:()=>picked.value?p.type+':'+picked.value.slug:null,
  selectedRow:()=>rowRefs.get(picked.value?.slug)?.closest('.ws-row'),singlePane:()=>!splitPossible.value,
  inspecting:mobileInspect,heading:'.ws-detail-header',body:'.ws-description',unselectedPane:()=>root.value?.querySelector('.ws-prompt')});
let paneLayoutTicket=0;
watch(()=>infoPane.actual.value,async()=>{
  const ticket=++paneLayoutTicket,anchor=capturePaneAnchor(master.value,'.ws-row:not([data-pc-list-leaving])');
  await nextTick();if(ticket!==paneLayoutTicket)return;
  recoverPaneAnchor(anchor);
  if(!infoPane.dragging.value)motion.syncLayout?.();
},{flush:'pre'});

const positions=workspaceSession.catalogPositions || (workspaceSession.catalogPositions=new Map());
const positionKey=(m=displayMode.value,k=p.viewKey)=>JSON.stringify([k,m]);
let changingMode=false,modeTicket=0;
function storePosition(port,mode=displayMode.value){
  if(!p.viewKey||!port)return;
  const key=positionKey(mode);
  positions.delete(key);positions.set(key,port.scrollTop);
  if(positions.size>40)positions.delete(positions.keys().next().value);
}
function savePosition(e){
  if(p.busy||inspecting.value&&!splitShowing.value||changingMode)return;
  storePosition(e.currentTarget);
}
function topEdge(port){
  const box=port.getBoundingClientRect();
  const inset=Number.parseFloat(port.ownerDocument.defaultView.getComputedStyle(port).scrollPaddingTop)||0;
  return box.top+inset;
}
function restorePosition(port,alignSelected=false){
  if(!port)return;
  const key=positionKey();
  if(positions.has(key)){port.scrollTop=positions.get(key);return}
  if(alignSelected&&choice.value){
    const row=rowRefs.get(choice.value)?.closest('.ws-row');
    if(row){port.scrollTop+=row.getBoundingClientRect().top-topEdge(port);return}
  }
  port.scrollTop=0;
}
watch([master,()=>p.viewKey,()=>p.busy],async()=>{
 const key=p.viewKey;if(p.busy)return;
 await nextTick();if(!p.busy&&master.value&&p.viewKey===key&&!changingMode&&(!inspecting.value||splitShowing.value))restorePosition(master.value);
},{flush:'post'});
// Preserve the first visible project identity, not a stale pixel coordinate
// from a differently sized set of rows. The real keyed cards remain mounted.
watch(displayMode,async (next,prior)=>{
  const ticket=++modeTicket,port=master.value;
  if(!port||(inspecting.value&&port.clientWidth===0))return;
  const atTop=port.scrollTop<=1,edge=topEdge(port),oldScroll=port.scrollTop;
  const row=atTop?null:[...port.querySelectorAll('.ws-row:not([data-pc-list-leaving])')].find(el=>el.getBoundingClientRect().bottom>edge+1);
  const offset=row?row.getBoundingClientRect().top-edge:0;
  storePosition(port,prior);changingMode=true;
  await nextTick();
  if(ticket!==modeTicket)return;
  if(master.value===port&&displayMode.value===next&&port.clientWidth>0){
    if(atTop)port.scrollTop=0;
    else if(row?.isConnected)port.scrollTop+=row.getBoundingClientRect().top-topEdge(port)-offset;
    else if(positions.has(positionKey(next)))port.scrollTop=positions.get(positionKey(next));
    else port.scrollTop=oldScroll;
    storePosition(port,next);
    motion.syncLayout?.();
  }
  changingMode=false;
},{flush:'pre'});
let sequence = 0;
function select(h, inspect=true) {
  if (p.busy || (h.project_type && h.project_type !== p.type)) return;
  if(inspect&&master.value&&master.value.clientWidth>0)storePosition(master.value);
  motion.beforeSelect(p.type+':'+h.slug,rowRefs.get(h.slug),inspect);
  workspaceSession.hit = { slug:h.slug, type:p.type, detail:inspect };
  choice.value = h.slug;
  mobileInspect.value = inspect||(splitPossible.value&&mobileInspect.value);
  if(inspect&&!splitPossible.value)nextTick(()=>{if(pane.value){pane.value.scrollTop=0;pane.value.focus({preventScroll:true});}});
}
function move(h,delta) {
  const at=p.hits.findIndex(row=>row.slug===h.slug),next=p.hits[Math.max(0,Math.min(p.hits.length-1,at+delta))];
  if(!next || p.busy)return;
  select(next,false);nextTick(()=>{const el=rowRefs.get(next.slug);el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});});
}
function dismiss(restoreFocus=true) {
  if(!showDetails.value)return false;
  motion.beforeBack();
  const prev = choice.value,isSplit=splitPossible.value;
  // A pinned split inspector stays as an empty pane; a transient one closes.
  // Single-pane details retain the selected card/scroll anchor for return.
  if(isSplit){choice.value=null;workspaceSession.hit=null}
  else workspaceSession.hit = {slug:prev,type:p.type,detail:false};
  mobileInspect.value = false;
  nextTick(() => {
    if(!isSplit)restorePosition(master.value,true);
    if(restoreFocus===true)rowRefs.get(prev)?.focus({ preventScroll:true });
  });
  return true;
}
defineExpose({backToResults:dismiss});
function galleryKey(e,h){
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return;
  const grid=master.value?.querySelector('.ws-gallery-grid');
  const columns=grid?.ownerDocument.defaultView.getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length|| (displayMode.value==='gallery'?3:2);
  const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns,Home:-p.hits.length,End:p.hits.length}[e.key];
  if(delta==null)return;
  e.preventDefault();move(h,delta);
}
watch(() => p.type, () => { choice.value = null; mobileInspect.value = false; workspaceSession.hit = null; });
watch([() => showDetails.value?picked.value?.slug:null, () => p.type, attempt], async ([slug]) => {
  const n = ++sequence;
  versions.value = [];
  status.value = 'idle';
  if (!slug || server.value) return;
  status.value = 'loading';
  try {
    const result = await p.invoke('get_project_versions', { slug });
    if (n !== sequence) return;
    versions.value = Array.isArray(result) ? result : [];
    status.value = 'done';
  } catch {
    if (n === sequence) status.value = 'error';
  }
}, {immediate:true});
onBeforeUnmount(() => { ++sequence; });
const matches = computed(() => versions.value.filter(v => releaseMatches(v,p.target,p.type)));
const preferred = computed(() => matches.value.find(v => v.version_type === 'release') || matches.value[0]);
const deps = computed(() => (preferred.value?.dependencies || []).filter(d => d.dependency_type === 'required' || d.dependency_type === 'incompatible'));
const active = slug => p.installing.includes(slug);
const installButton=ref(null);
const installPct=computed(()=>{
  const slug=picked.value?.slug
  if(!slug || !active(slug))return 0
  const n=Number(p.ui.pct(slug))
  return Number.isFinite(n)?Math.min(100,Math.max(0,n)):0
});
// A completion accent requires a real backend-updated installed entry for
// the same instance and slug. Changing filters/target or failure cannot play it.
let confirmedInstall=null;
watch([()=>picked.value?.slug,()=>p.target?.id,()=>p.type,
       ()=>!!picked.value&&active(picked.value.slug),()=>!!picked.value&&p.installed.has(picked.value.slug)],
  ([slug,target,type,busy,installed],[oldSlug,oldTarget,oldType,wasBusy,wasInstalled])=>{
    const same=slug && slug===oldSlug && target && target===oldTarget && type===oldType && type!=='modpack';
    if(!same||p.busy){confirmedInstall=null;return;}
    const key=JSON.stringify([slug,target,type]);
    if(wasBusy && installed&&!wasInstalled)confirmedInstall=key;
    if(!installed)confirmedInstall=null;
    if(wasBusy&&!busy){
      if(installed&&confirmedInstall===key)revealInteraction(installButton.value?.querySelector('svg:not(.spin)'),'complete');
      confirmedInstall=null;
    }
},{flush:'post'});
const mayInstall = computed(() => {
  const h = picked.value;
  if (!h || p.busy || active(h.slug) || !(p.type === 'modpack' || p.canInstall)) return false;
  // Without an instance the existing install dialog creates one explicitly.
  // Never invoke a direct file install until the user chooses the new target.
  // Removing an installed file needs an actual current target.
  return (p.type !== 'modpack' && !!p.target && p.installed.has(h.slug)) || (status.value === 'done' && !!preferred.value);
});
function requestInstall() {
  if (mayInstall.value) emit(p.type === 'modpack' ? 'installPack' : 'install', picked.value);
}
const label = h => active(h.slug) ? (p.ui.pct(h.slug) ? p.ui.pct(h.slug)+'%' : t('installingBtn')) :
  p.type === 'modpack' ? t('installModpack') : p.installed.has(h.slug) ? txt('Удалить','Remove') : t('install');

function cardActionLabel(h){
  if(server.value)return p.target?t('play'):t('addServerBtn');
  if(active(h.slug))return label(h);
  if(p.type!=='modpack'&&p.installed.has(h.slug))return txt('Управлять','Manage');
  return p.type==='modpack'||p.canInstall?label(h):t('details');
}
function cardActionDisabled(h){
  return p.busy||active(h.slug)||(!server.value&&p.type!=='modpack'&&p.installed.has(h.slug)&&!p.target);
}
function cardAction(h){
  if(cardActionDisabled(h)||!p.hits.some(item=>item.slug===h.slug)||(h.project_type&&h.project_type!==p.type))return;
  if(server.value){emit(p.target?'playServer':'addServer',h);return}
  if(p.type!=='modpack'&&!p.canInstall){select(h);return}
  if(p.type!=='modpack'&&p.installed.has(h.slug)){select(h,false);emit('manageInstalled',h);return}
  // The exact same App handler used by the inspector: opens target/version
  // selection (or explicit uninstall confirmation) before touching files.
  select(h,false);
  emit(p.type==='modpack'?'installPack':'install',h);
}

// The search response already contains author-supplied gallery URLs. Never
// generate artwork or send a request per hit for detail metadata. On a
// failed featured image, try the next actual cover, then the original icon.
const failedMedia=reactive(new Map());
const mediaKey=h=>p.type+':'+h.slug;
function availableMedia(h){
  const first=Array.isArray(h.gallery)?h.gallery.find(url=>typeof url==='string'&&url.trim()):null;
  const seen=new Set(), candidates=[];
  const photos=[[h.featured_gallery,'gallery'],[first,'gallery']],icon=[h.icon_url,'icon'];
  for(const [url,kind] of displayMode.value==='gallery'?[...photos,icon]:[icon,...photos]){
    if(typeof url!=='string'||!url.trim()||seen.has(url))continue;
    seen.add(url);candidates.push({url,kind});
  }
  const rejected=failedMedia.get(mediaKey(h));
  return candidates.find(candidate=>!rejected?.has(candidate.url))||null;
}
const previewMedia=computed(()=>new Map(p.hits.map(h=>[h.slug,availableMedia(h)])));
function mediaFailed(event,h){
  const url=event.currentTarget.getAttribute('src'),key=mediaKey(h);
  if(!url||previewMedia.value.get(h.slug)?.url!==url)return;
  const rejected=new Set(failedMedia.get(key)||[]);
  rejected.add(url);failedMedia.delete(key);failedMedia.set(key,rejected);
  if(failedMedia.size>500)failedMedia.delete(failedMedia.keys().next().value);
}
function tileLabel(h,detail=false){
  const status=server.value
    ?serverMetaLabel(h)
    :p.installed.has(h.slug)?t('installed'):txt('Загрузки','Downloads')+': '+p.ui.fmtCount(h.downloads);
  return [h.title,status,detail?(h.description||h.author):null].filter(Boolean).join(' · ');
}
function serverMetaLabel(h){
  const n=p.serverMeta?.[h.slug]?.online;
  return n==null?'':txt('В сети','Online')+': '+n;
}
</script>

<template>
  <div ref="root" class="ws-host ws-results ws-gallery" :data-pc-catalog-view="displayMode" :data-pc-card-size="cardSize" :aria-busy="busy">
    <p v-if="busy && hits.length" class="ws-alert" role="status"><RefreshCw :size="13" class="spin"/>{{ txt('Обновление результатов…','Updating results…') }}</p>
    <div v-if="error" class="ws-alert ws-error" role="status"><span>{{ txt('Не удалось обновить результаты.','Could not update results.') }}</span><button class="btn sm" type="button" @click="emit('retry')">{{ txt('Повторить','Retry') }}</button></div>
    <div v-if="busy && !hits.length" class="ws-empty" role="status"><RefreshCw :size="20" class="spin"/>{{ txt('Поиск…','Searching…') }}</div>
    <div v-else-if="!hits.length && !error" class="ws-empty"><Search :size="22"/><strong>{{ t('nothingFound') }}</strong></div>
    <div v-else-if="hits.length" class="ws-split" :inert="busy" :class="{ 'is-inspecting': inspecting, 'has-selection': picked, 'has-info-pane':splitShowing }" :style="{'--pc-info-pane-width':infoPane.actual.value+'px'}">
      <div v-show="!inspecting||splitShowing" ref="master" class="ws-master" data-pc-immersive-scroll @scroll="savePosition">
        <section class="ws-gallery-track" :aria-label="txt('Результаты поиска','Search results')"><div class="ws-section-h"><span>{{ txt('Результаты','Results') }}</span><span>{{ total }}</span></div>
<TransitionGroup tag="div" class="ws-gallery-grid" :css="false" @leave="leaveAnimatedRow">
        <div v-for="h in hits" :key="h.slug" :data-motion-key="type+':'+h.slug" data-pc-selection-target class="ws-row" :class="{active:picked?.slug === h.slug}">
          <button :ref="el => el ? rowRefs.set(h.slug,el) : rowRefs.delete(h.slug)" class="ws-row-main" type="button" :aria-pressed="picked?.slug === h.slug" :aria-label="tileLabel(h,true)" :title="tileLabel(h)" @click="select(h)" @keydown="galleryKey($event,h)">
            <span class="ws-icon ws-tile-media" :class="previewMedia.get(h.slug)?.kind==='gallery'?'ws-tile-photo':'ws-tile-icon'" :data-pc-shared="previewMedia.get(h.slug)?.kind==='icon'?'project:'+h.slug+':icon':undefined">
              <img v-if="previewMedia.get(h.slug)" :key="previewMedia.get(h.slug).url" :src="previewMedia.get(h.slug).url" alt="" loading="lazy" decoding="async" @error="mediaFailed($event,h)">
              <Box v-else :size="36" :stroke-width="1.4"/>
            </span>
            <span v-if="displayMode==='gallery'" class="ws-tile-accessible">{{ h.title }}</span>
            <span v-else class="ws-card-copy">
              <strong class="ws-card-title" :data-pc-shared="'project:'+h.slug+':title'" :title="h.title">{{ h.title }}</strong>
              <span class="ws-card-description" :title="h.description||h.author">{{ h.description || h.author }}</span>
            </span>
          </button>
          <div v-if="displayMode!=='gallery'" class="ws-card-footer">
            <div class="ws-card-metadata">
              <span v-if="server && serverMeta[h.slug]?.online!=null" class="ws-card-downloads"><span class="ws-card-online-dot" aria-hidden="true"/>{{ serverMeta[h.slug].online }} {{ txt('онлайн','online') }}</span>
              <template v-else-if="!server">
                <span v-if="installed.has(h.slug)" class="ws-card-installed"><Check :size="13" aria-hidden="true"/><span>{{ t('installed') }}</span></span>
                <span class="ws-card-downloads" :title="txt('Загрузки','Downloads')+': '+ui.fmtCount(h.downloads)"><Download :size="13" aria-hidden="true"/>{{ ui.fmtCount(h.downloads) }}</span>
              </template>
            </div>
            <button type="button" class="ws-card-action" :class="{'ws-card-manage':!server && type!=='modpack' && installed.has(h.slug),'pc-chromatic-play':server&&target}" :aria-label="cardActionLabel(h)+' · '+h.title" :title="cardActionLabel(h)" :disabled="cardActionDisabled(h)" data-pc-wxperia-transient @click="cardAction(h)"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>
              <RefreshCw v-if="active(h.slug)" :size="13" class="spin" aria-hidden="true"/>
              <Play v-else-if="server && target" :size="13" aria-hidden="true"/>
              <ChevronRight v-else-if="!server && type!=='modpack' && !canInstall" :size="13" aria-hidden="true"/>
              <ArrowUpRight v-else-if="!server&&type!=='modpack'&&installed.has(h.slug)" :size="13" aria-hidden="true"/>
              <Plus v-else-if="!installed.has(h.slug)||server" :size="13" aria-hidden="true"/>
              <span>{{ cardActionLabel(h) }}</span>
            </button>
          </div>
        </div>
</TransitionGroup>
        <slot name="pagination"/>
        </section>
      </div>
      <WorkspacePaneResize v-if="splitShowing" :width="infoPane.actual.value" :max="infoPane.max.value" :label="txt('Ширина панели подробностей','Details pane width')" @preview="infoPane.preview" @commit="infoPane.save"/>
      <aside v-if="showDetails" ref="pane" tabindex="-1" class="ws-detail" data-pc-immersive-scroll :aria-label="txt('Инспектор проекта','Project inspector')" @keydown.esc.stop.prevent="dismiss()">
        <div class="ws-detail-header"><button class="ws-icon-action ws-detail-back" type="button" :aria-label="txt('Вернуться к результатам','Back to results')" @click="dismiss()"><ArrowLeft :size="18"/></button><div class="ws-detail-title"><span class="ws-icon" :data-pc-shared="'project:'+picked.slug+':icon'"><img v-if="picked.icon_url" :src="picked.icon_url" alt=""><Box v-else :size="17"/></span><h2 :data-pc-shared="'project:'+picked.slug+':title'">{{ picked.title }}</h2></div></div>
        <p v-if="picked.description" class="ws-description">{{ picked.description }}</p>
        <template v-if="server">
          <dl class="ws-facts">
            <div v-if="picked.address"><dt>{{ txt('Адрес','Address') }}</dt><dd>{{ picked.address }}</dd></div>
            <div v-if="target"><dt>{{ txt('Сборка для запуска','Play with') }}</dt><dd>{{ target.name }}</dd></div>
            <div v-if="serverMeta[picked.slug]?.online != null"><dt>{{ txt('В сети','Online') }}</dt><dd>{{ serverMeta[picked.slug].online }}</dd></div>
            <div v-if="serverMeta[picked.slug]?.plays != null"><dt>{{ txt('Запуски','Plays') }}</dt><dd>{{ serverMeta[picked.slug].plays }}</dd></div>
            <div v-if="serverMeta[picked.slug]?.latencyMs != null"><dt>{{ txt('Задержка','Latency') }}</dt><dd>{{ serverMeta[picked.slug].latencyMs }} ms</dd></div>
          </dl>
          <div class="ws-actions">
            <button type="button" class="btn sm brand pc-chromatic-play" :disabled="!target" @click="emit('playServer',picked)"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><Play :size="14"/>{{ t('play') }}</button>
            <button type="button" class="btn sm" @click="emit('copy',picked)"><Copy :size="14"/>{{ t('copyIpBtn') }}</button>
            <button type="button" class="btn sm" @click="emit('addServer',picked)"><Plus :size="14"/>{{ t('addServerBtn') }}</button>
          </div>
        </template>
        <template v-else>
          <dl v-if="target&&canInstall" class="ws-facts">
            <div><dt>{{ installed.has(picked.slug)?txt('Установлено в','Installed in'):txt('Цель установки','Install into') }}</dt><dd>{{ target.name }} · {{ target.version }} / {{ ui.loaderName(target.loader) }}</dd></div>
          </dl>
          <div class="ws-version-note">
            <p v-if="target&&installed.has(picked.slug)">{{txt('Установленный файл','Installed file')}} · {{target.installedFiles?.[picked.slug]}}<template v-if="disabledFiles?.has(target.installedFiles?.[picked.slug])"> · {{txt('Отключено','Disabled')}}</template></p>
            <strong v-if="hasUpdate?.(target,picked.slug)">{{txt('Доступно обновление','Update available')}}</strong>
            <p v-if="status === 'loading'" role="status"><RefreshCw :size="13" class="spin"/>{{ txt('Проверка версий…','Checking versions…') }}</p>
            <p v-else-if="status === 'error'" class="ws-version-error" role="status">{{ txt('Версии недоступны.','Versions unavailable.') }} <button type="button" class="ws-link" @click="attempt++">{{ txt('Повторить','Retry') }}</button></p>
            <template v-else-if="preferred">
              <strong>{{target&&canInstall?txt('Совместимо','Compatible'):txt('Версия для просмотра','Release preview')}}: {{ preferred.version_number || preferred.name }}</strong>
              <p>{{ txt('Доступные версии','Matching releases') }}: {{ matches.length }}</p>
              <details v-if="deps.length"><summary>{{ txt('Требования и конфликты','Requirements and conflicts') }}: {{ deps.length }}</summary><ul><li v-for="(d,i) in deps" :key="i">{{ d.dependency_type === 'required' ? t('depRequired') : txt('Конфликт','Conflict') }} · {{ d.project_id || d.version_id || '—' }}</li></ul></details>
              <p v-else>{{ txt('Требования и конфликты не указаны.','No requirements or conflicts declared.') }}</p>
            </template>
            <p v-else-if="status === 'done'">{{ txt('Нет подходящих версий.','No matching releases.') }}</p>
          </div>
          <dl class="ws-facts">
            <div v-if="picked.author"><dt>{{ txt('Автор','Author') }}</dt><dd><button type="button" class="ws-link" @click="emit('openAuthor',picked.author)">{{ picked.author }}<ExternalLink :size="11"/></button></dd></div>
            <div><dt>{{ txt('Загрузки','Downloads') }}</dt><dd><AnimatedCount roll :duration="440" :exact-formatter="formatCount" :value="Number.isFinite(picked.downloads)?picked.downloads:null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :reset-key="picked.slug" appear :once-key="'catalog:downloads:'+type+':'+picked.slug"/></dd></div>
            <div v-if="picked.follows != null"><dt>{{ txt('Подписчики','Followers') }}</dt><dd><AnimatedCount roll :duration="440" :exact-formatter="formatCount" :value="Number.isFinite(picked.follows)?picked.follows:null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :reset-key="picked.slug" appear :once-key="'catalog:follows:'+type+':'+picked.slug"/></dd></div>
            <div v-if="picked.date_modified"><dt>{{ txt('Обновлено','Updated') }}</dt><dd>{{ ui.fmtRel(picked.date_modified) }}</dd></div>
            <div v-if="ui.env(picked)"><dt>{{ t('environment') }}</dt><dd>{{ ui.env(picked) }}</dd></div>
          </dl>
          <div class="ws-actions">
            <details v-if="type!=='modpack'&&target&&installed.has(picked.slug)"><summary>{{txt('Ещё','More')}}</summary>
              <button type="button" class="btn sm" :disabled="!mayInstall" @click="requestInstall">{{txt('Удалить из','Remove from')}} {{target.name}}</button>
            </details>
            <button v-else-if="type === 'modpack' || canInstall" ref="installButton"  class="btn brand sm ws-install-action" type="button" :aria-busy="active(picked.slug)" :disabled="!mayInstall" @click="requestInstall"><RefreshCw v-if="active(picked.slug)" class="spin" :size="14"/><Trash2 v-else-if="type!=='modpack'&&installed.has(picked.slug)" :size="14"/><Download v-else :size="14"/>{{ label(picked) }}<span v-if="active(picked.slug)&&installPct>0" class="ws-install-progress" aria-hidden="true" :style="{transform:'scaleX('+installPct/100+')'}"></span></button>
            <button v-if="type!=='modpack' && target && installed.has(picked.slug)" class="btn sm ws-manage-installed" type="button" @click="emit('manageInstalled',picked)"><ArrowUpRight :size="14"/>{{txt('Управлять','Manage')}}</button>
          </div>
        </template>
        <p v-if="ui.tags(picked).length" class="ws-tags">{{ ui.tags(picked).map(ui.tagLabel).join(' · ') }}</p>
        <button v-if="!picked.isCustom" type="button" class="ws-link ws-project-link" @click="emit('open',picked.slug)">{{ txt('Открыть страницу проекта','Open project page') }}<ArrowUpRight :size="14"/></button>
      </aside>
      <aside v-else-if="splitShowing" class="ws-detail ws-prompt"><Box :size="24"/><p>{{ txt('Выберите результат, чтобы посмотреть подробности.','Select a result to inspect it.') }}</p></aside>
    </div>
  </div>
</template>