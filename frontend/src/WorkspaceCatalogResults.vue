<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { ArrowUpRight, Box, Check, ChevronRight, Copy, Download, ExternalLink, Plus, Play, RefreshCw, Search, X } from 'lucide-vue-next';
import { releaseMatches, workspaceSession } from './workspaceModel.js';
import {useWorkspaceMotion} from './useWorkspaceMotion.js';
import {revealInteraction} from './interactionMotion.js';
import AnimatedCount from './AnimatedCount.vue';
import {formatCompactCount} from './animatedCount.js';
import './workspace.css';
const p = defineProps({
  hits: {type: Array, required:true}, total: Number, busy: Boolean, error: String, type: String, lang: String,
  viewKey:{type:String,default:''}, target: Object, installing: Array, installed: Set, canInstall: Boolean, serverMeta: Object,
  ui: {type: Object, required:true}, invoke: Function
});
const emit = defineEmits(['retry','open','install','installPack','copy','addServer','playServer','openAuthor']);
const txt = (ru,en) => p.lang === 'ru' ? ru : en;
const t = (...args) => p.ui.t(...args);
const server = computed(() => p.type === 'minecraft_java_server');
const choice = ref(workspaceSession.hit?.type === p.type ? workspaceSession.hit.slug : null);
const picked = computed(() => p.hits.find(h => h.slug === choice.value && (!h.project_type || h.project_type === p.type)));
const versions = ref([]), status = ref('idle'), attempt = ref(0), pane = ref(null);
const rowRefs = new Map(), mobileInspect = ref(Boolean(workspaceSession.hit?.detail && workspaceSession.hit.type===p.type));
const master=ref(null),root=ref(null);
const motionKeys=computed(()=>p.hits.map(h=>p.type+':'+h.slug));
const motion=useWorkspaceMotion({master,pane,keys:motionKeys,selection:()=>picked.value?p.type+':'+picked.value.slug:null,
  selectedRow:()=>rowRefs.get(picked.value?.slug)?.closest('.ws-row'),singlePane:()=>root.value?.clientWidth<=600,
  inspecting:mobileInspect,heading:'.ws-detail-header',body:'.ws-description',unselectedPane:()=>root.value?.querySelector('.ws-prompt')});
const positions=workspaceSession.catalogPositions || (workspaceSession.catalogPositions=new Map());
function savePosition(e){
  if(!p.viewKey)return;
  positions.delete(p.viewKey);positions.set(p.viewKey,e.currentTarget.scrollTop);
  if(positions.size>32)positions.delete(positions.keys().next().value);
}
watch([master,()=>p.viewKey],async()=>{const key=p.viewKey;await nextTick();if(master.value && p.viewKey===key)master.value.scrollTop=positions.get(key)||0;},{flush:'post'});
let sequence = 0;
function select(h, inspect=true) {
  if (p.busy || (h.project_type && h.project_type !== p.type)) return;
  motion.beforeSelect(p.type+':'+h.slug,rowRefs.get(h.slug),inspect);
  workspaceSession.hit = { slug:h.slug, type:p.type, detail:inspect };
  choice.value = h.slug;
  mobileInspect.value = inspect;
  if(inspect)nextTick(()=>{if(master.value?.getBoundingClientRect().width===0)pane.value?.focus({preventScroll:true});});
}
function move(h,delta) {
  const at=p.hits.findIndex(row=>row.slug===h.slug),next=p.hits[Math.max(0,Math.min(p.hits.length-1,at+delta))];
  if(!next || p.busy)return;
  select(next,false);nextTick(()=>{const el=rowRefs.get(next.slug);el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'});});
}
function dismiss() {
  motion.beforeBack();
  const prev = choice.value;
  choice.value = null;
  workspaceSession.hit = null;
  mobileInspect.value = false;
  nextTick(() => rowRefs.get(prev)?.focus({ preventScroll:true }));
}
watch(() => p.type, () => { choice.value = null; mobileInspect.value = false; workspaceSession.hit = null; });
watch([() => picked.value?.slug, () => p.type, () => p.busy, attempt], async ([slug]) => {
  const n = ++sequence;
  versions.value = [];
  status.value = 'idle';
  if (!slug || server.value || p.busy) return;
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
  p.type === 'modpack' ? t('installModpack') : p.installed.has(h.slug) ? t('installed') : t('install');
</script>

<template>
  <div ref="root" class="ws-host ws-results" :aria-busy="busy">
    <p v-if="busy && hits.length" class="ws-alert" role="status"><RefreshCw :size="13" class="spin"/>{{ txt('Обновление результатов…','Updating results…') }}</p>
    <div v-if="error" class="ws-alert ws-error" role="status"><span>{{ txt('Не удалось обновить результаты.','Could not update results.') }}</span><button class="btn sm" type="button" @click="emit('retry')">{{ txt('Повторить','Retry') }}</button></div>
    <div v-if="busy && !hits.length" class="ws-empty" role="status"><RefreshCw :size="20" class="spin"/>{{ txt('Поиск…','Searching…') }}</div>
    <div v-else-if="!hits.length && !error" class="ws-empty"><Search :size="22"/><strong>{{ t('nothingFound') }}</strong></div>
    <div v-else-if="hits.length" class="ws-split" :inert="busy" :class="{ 'is-inspecting': picked && mobileInspect, 'has-selection': picked }">
      <div ref="master" class="ws-master" @scroll="savePosition"><div class="ws-section-h"><span>{{ txt('Результаты','Results') }}</span><span>{{ total }}</span></div>
        <div v-for="h in hits" :key="h.slug" :data-motion-key="type+':'+h.slug" data-pc-selection-target class="ws-row" :class="{active:picked?.slug === h.slug}">
          <button :ref="el => el ? rowRefs.set(h.slug,el) : rowRefs.delete(h.slug)" class="ws-row-main" type="button" :aria-pressed="picked?.slug === h.slug" @click="select(h)" @keydown.down.prevent="move(h,1)" @keydown.up.prevent="move(h,-1)" @keydown.right.prevent="select(h)">
            <span class="ws-icon" :data-pc-shared="'project:'+h.slug+':icon'"><img v-if="h.icon_url" :src="h.icon_url" alt="" loading="lazy" decoding="async"><Box v-else :size="16"/></span>
            <span class="ws-row-lines"><strong :data-pc-shared="'project:'+h.slug+':title'">{{ h.title }}</strong><small>{{ h.description || h.author }}</small></span>
            <span v-if="!server && installed.has(h.slug)" class="ws-row-number" :title="t('installed')"><Check :size="14"/></span>
            <span v-else-if="!server" class="ws-row-number"><Download :size="12"/>{{ ui.fmtCount(h.downloads) }}</span>
            <span v-else-if="serverMeta[h.slug]?.online != null" class="ws-row-number">{{ serverMeta[h.slug].online }}</span>
            <ChevronRight class="ws-chevron" :size="14"/>
          </button>
        </div>
      </div>
      <aside v-if="picked" ref="pane" tabindex="-1" class="ws-detail" :aria-label="txt('Инспектор проекта','Project inspector')" @keydown.esc.stop="dismiss">
        <div class="ws-detail-header"><div class="ws-detail-title"><span class="ws-icon" :data-pc-shared="'project:'+picked.slug+':icon'"><img v-if="picked.icon_url" :src="picked.icon_url" alt=""><Box v-else :size="17"/></span><h2 :data-pc-shared="'project:'+picked.slug+':title'">{{ picked.title }}</h2></div>
          <button class="ws-icon-action" type="button" :aria-label="txt('Вернуться к результатам','Back to results')" @click="dismiss"><X :size="15"/></button></div>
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
            <button type="button" class="btn sm brand" :disabled="!target" @click="emit('playServer',picked)"><Play :size="14"/>{{ t('play') }}</button>
            <button type="button" class="btn sm" @click="emit('copy',picked)"><Copy :size="14"/>{{ t('copyIpBtn') }}</button>
            <button type="button" class="btn sm" @click="emit('addServer',picked)"><Plus :size="14"/>{{ t('addServerBtn') }}</button>
          </div>
        </template>
        <template v-else>
          <dl class="ws-facts">
            <div v-if="picked.author"><dt>{{ txt('Автор','Author') }}</dt><dd><button type="button" class="ws-link" @click="emit('openAuthor',picked.author)">{{ picked.author }}<ExternalLink :size="11"/></button></dd></div>
            <div><dt>{{ txt('Загрузки','Downloads') }}</dt><dd><AnimatedCount :value="Number.isFinite(picked.downloads)?picked.downloads:null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :reset-key="picked.slug" appear :once-key="'catalog:downloads:'+type+':'+picked.slug"/></dd></div>
            <div v-if="picked.follows != null"><dt>{{ txt('Подписчики','Followers') }}</dt><dd><AnimatedCount :value="Number.isFinite(picked.follows)?picked.follows:null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :reset-key="picked.slug" appear :once-key="'catalog:follows:'+type+':'+picked.slug"/></dd></div>
            <div v-if="picked.date_modified"><dt>{{ txt('Обновлено','Updated') }}</dt><dd>{{ ui.fmtRel(picked.date_modified) }}</dd></div>
            <div v-if="ui.env(picked)"><dt>{{ t('environment') }}</dt><dd>{{ ui.env(picked) }}</dd></div>
            <div v-if="target && canInstall"><dt>{{ txt('Установить в','Install into') }}</dt><dd>{{ target.name }} · {{ target.version }} / {{ ui.loaderName(target.loader) }}</dd></div>
          </dl>
          <div class="ws-version-note">
            <p v-if="status === 'loading'" role="status"><RefreshCw :size="13" class="spin"/>{{ txt('Проверка версий…','Checking versions…') }}</p>
            <p v-else-if="status === 'error'" class="ws-version-error" role="status">{{ txt('Версии недоступны.','Versions unavailable.') }} <button type="button" class="ws-link" @click="attempt++">{{ txt('Повторить','Retry') }}</button></p>
            <template v-else-if="preferred">
              <strong>{{ txt('Версия для просмотра','Release preview') }}: {{ preferred.version_number || preferred.name }}</strong>
              <p>{{ txt('Доступные версии','Matching releases') }}: {{ matches.length }}</p>
              <details v-if="deps.length"><summary>{{ txt('Требования и конфликты','Requirements and conflicts') }}: {{ deps.length }}</summary><ul><li v-for="(d,i) in deps" :key="i">{{ d.dependency_type === 'required' ? t('depRequired') : txt('Конфликт','Conflict') }} · {{ d.project_id || d.version_id || '—' }}</li></ul></details>
              <p v-else>{{ txt('Требования и конфликты не указаны.','No requirements or conflicts declared.') }}</p>
            </template>
            <p v-else-if="status === 'done'">{{ txt('Нет подходящих версий.','No matching releases.') }}</p>
          </div>
          <div class="ws-actions">
            <button v-if="type === 'modpack' || canInstall" ref="installButton" class="btn brand sm ws-install-action" type="button" :aria-busy="active(picked.slug)" :disabled="!mayInstall" @click="requestInstall"><RefreshCw v-if="active(picked.slug)" class="spin" :size="14"/><Check v-else-if="installed.has(picked.slug)" :size="14"/><Download v-else :size="14"/>{{ label(picked) }}<span v-if="active(picked.slug)&&installPct>0" class="ws-install-progress" aria-hidden="true" :style="{transform:'scaleX('+installPct/100+')'}"></span></button>
          </div>
        </template>
        <p v-if="ui.tags(picked).length" class="ws-tags">{{ ui.tags(picked).map(ui.tagLabel).join(' · ') }}</p>
        <button v-if="!picked.isCustom" type="button" class="ws-link ws-project-link" @click="emit('open',picked.slug)">{{ txt('Открыть страницу проекта','Open project page') }}<ArrowUpRight :size="14"/></button>
      </aside>
      <aside v-else class="ws-detail ws-prompt"><Box :size="24"/><p>{{ txt('Выберите результат, чтобы посмотреть подробности.','Select a result to inspect it.') }}</p></aside>
    </div>
  </div>
</template>