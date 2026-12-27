<script setup>
import { computed, onMounted, onBeforeUnmount, nextTick, ref, watch } from 'vue';
import { Search, Copy } from 'lucide-vue-next';
import { recallView, rememberView } from './instanceViewState.js';
import {supportText} from './sessionResult.js';
import { splitLog, filterLog, visibleRange } from './instanceLogs.js';

const props = defineProps({
  text: { type: String, default: '' }, lang: { type: String, default: 'en' },
  viewKey: String, follow: Boolean, placeholder: { type: String, default: '' }
});
const initial = recallView(props.viewKey);
const query = ref(initial.query || ''), level = ref(initial.level || 'all'), box = ref(null), scroll = ref(0), height = ref(260), feedback = ref('');
let observer;
const words = computed(() => props.lang === 'ru'
  ? { search: 'Найти в журнале', level: 'Уровень', all: 'Все уровни', other: 'Без уровня', copy: 'Копировать выборку', done: 'Выборка скопирована', failed: 'Не удалось скопировать выборку', none: 'Нет совпадений', reset: 'Сбросить фильтры', entries: 'Строки', console: 'Журнал игры' }
  : { search: 'Search game log', level: 'Level', all: 'All levels', other: 'Unclassified', copy: 'Copy matching lines', done: 'Matching lines copied', failed: 'Could not copy matching lines', none: 'No matching lines', reset: 'Reset filters', entries: 'Lines', console: 'Game log' });
const rows = computed(() => splitLog(props.text));
const result = computed(() => filterLog(rows.value, query.value, level.value));
const active = computed(() => Boolean(query.value.trim() || level.value !== 'all'));
const range = computed(() => visibleRange(result.value.length, scroll.value, height.value));
const visible = computed(() => result.value.slice(...range.value));
function toPosition(bottom = false) {
  const el = box.value;
  if (!el) return;
  el.scrollTop = bottom ? el.scrollHeight : 0;
  scroll.value = el.scrollTop;
}
function reset() { query.value = ''; level.value = 'all'; }
const firstIssue=computed(()=>rows.value.find(row=>row.level==='error')||rows.value.find(row=>row.level==='warn'));
async function jump(){
  reset();
  await nextTick();await nextTick();
  if(box.value&&firstIssue.value){
    box.value.scrollTop=(firstIssue.value.number-1)*20;
    box.value.focus({preventScroll:true});
  }
}
async function copyMatches() {
  const text = result.value.map(row => row.text).join('\n');
  try { await navigator.clipboard.writeText(supportText(text)); feedback.value = words.value.done; }
  catch { feedback.value = words.value.failed; }
}
watch([query, level], async () => { feedback.value = ''; await nextTick(); toPosition(); });
watch(() => [props.text, props.follow], async () => {
  if (props.follow) { await nextTick(); toPosition(true); }
});
onMounted(async () => {
  observer = new ResizeObserver(items => { height.value = Math.max(20, items[0].contentRect.height); });
  if (box.value) observer.observe(box.value);
  await nextTick();
  if (props.follow) toPosition(true);
  else if (box.value) { box.value.scrollTop = initial.scroll || 0; scroll.value = box.value.scrollTop; }
});
onBeforeUnmount(() => {
  observer?.disconnect();
  rememberView(props.viewKey, { query:query.value, level:level.value, scroll:box.value?.scrollTop || 0 });
});
</script>

<template>
  <div class="instance-log-viewer">
    <div class="ilv-tools">
      <button type="button" class="btn sm" v-if="firstIssue" @click="jump">{{lang==='ru'?'К строке':'Go to line'}} {{firstIssue.number}}</button>
      <label class="ilv-search"><Search aria-hidden="true" :size="15" /><input v-model="query" type="search" :placeholder="words.search" :aria-label="words.search" /></label>
      <select v-model="level" class="input ilv-select" :aria-label="words.level">
        <option value="all">{{ words.all }}</option>
        <option v-for="v in ['error','warn','info','debug','other']" :key="v" :value="v">{{ v === 'other' ? words.other : v.toUpperCase() }}</option>
      </select>
      <button v-if="active" type="button" class="btn quiet sm" :disabled="!result.length" @click="copyMatches"><Copy :size="14" /> {{ words.copy }}</button>
    </div>
    <div v-if="feedback" role="status" class="ilv-feedback">{{ feedback }}</div>
    <div ref="box" class="ilv-screen selectable" tabindex="0" role="region" :aria-label="words.console" @scroll.passive="scroll = $event.currentTarget.scrollTop">
      <div v-if="result.length" class="ilv-plane" :style="{ height: (result.length * 20) + 'px' }">
        <div class="ilv-window" :style="{ top: (range[0] * 20) + 'px' }">
          <div v-for="row in visible" :key="row.number" class="ilv-line" :data-level="row.level"><span class="ilv-number" aria-hidden="true">{{ row.number }}</span><span>{{ row.text }}</span></div>
        </div>
      </div>
      <div v-else class="ilv-empty"><span>{{ rows.length ? words.none : placeholder }}</span><button v-if="active" type="button" class="btn sm" @click="reset">{{ words.reset }}</button></div>
    </div>
    <footer class="ilv-footer">
      <span class="ilv-count">{{ words.entries }}: {{ result.length }}<template v-if="active"> / {{ rows.length }}</template></span>
      <slot name="footer"></slot>
    </footer>
  </div>
</template>

<style scoped>
.instance-log-viewer {min-width:0;color:var(--pc-ink,var(--color-base));background:var(--ip-pane);border-radius:7px}
.ilv-tools,.ilv-footer {display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:6px 9px}
.ilv-tools {border-bottom:1px solid var(--ip-line)}
.ilv-search {display:flex;align-items:center;gap:7px;padding:0 5px;flex:1 1 10rem;min-width:7rem;border-radius:4px;color:var(--ip-muted)}
.ilv-search:focus-within {outline:2px solid var(--pc-focus-ring,var(--color-brand));outline-offset:0}
.ilv-search input {width:100%;min-width:0;min-height:29px;padding:0;border:0;background:transparent;font:inherit;font-size:13px;color:var(--pc-ink,var(--color-contrast))}
.ilv-search input:focus {outline:0}.ilv-search input::placeholder {color:var(--ip-muted)}
.ilv-select.input {width:auto;min-width:7rem;padding:3px 5px}
.ilv-count,.ilv-feedback,.ilv-empty {color:var(--ip-muted);font-size:12px}
.ilv-feedback {padding:2px 10px}
.ilv-footer {border-top:1px solid var(--ip-line);gap:8px}
.ilv-count {margin-inline-end:auto;font-variant-numeric:tabular-nums}
.ilv-screen {height:clamp(12rem,49vh,37rem);overflow:auto;position:relative;background:var(--ip-canvas);scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:var(--ip-muted) transparent}
.ilv-screen:focus-visible {outline:2px solid var(--pc-focus-ring,var(--color-brand));outline-offset:-2px}
.ilv-plane {position:relative}
.ilv-window {position:absolute;left:0;min-width:100%;width:max-content;padding-block:0}
.ilv-line {font:12px/20px ui-monospace,Consolas,monospace;white-space:pre;height:20px;padding:0 10px}
.ilv-number {display:inline-block;min-width:4.7ch;padding-right:1.6ch;text-align:right;color:var(--ip-muted);user-select:none}
.ilv-line[data-level="error"] {border-inline-start:2px solid var(--pc-danger-ink,var(--color-red));color:var(--pc-danger-ink,var(--color-red));padding-inline-start:8px}
.ilv-line[data-level="warn"] {border-inline-start:2px solid var(--pc-warning-ink,var(--color-orange));color:var(--pc-warning-ink,var(--color-orange));padding-inline-start:8px}
.ilv-empty {display:grid;justify-items:center;align-content:center;min-height:100%;padding:1rem;text-align:center;gap:8px}
.ilv-select option {color:var(--pc-ink,var(--color-contrast));background:var(--pc-solid-popover,var(--ip-pane));}
</style>
