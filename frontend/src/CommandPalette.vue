<script setup>
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { matchCommands, moveSelection, deferLookup } from './commandSearch.js'
import { Search, ChevronRight, X, LoaderCircle } from 'lucide-vue-next'
const props = defineProps({ items: { type: Array, required: true }, lookup: {type: Function, required: true}, ru: Boolean })
const emit = defineEmits(['choose','close'])
const text = ref(''), index = ref(0), remote = ref([]), status = ref(''), field = ref(null), list = ref(null)
const labels = computed(() => props.ru ? { title:'Поиск и команды', ph:'Сборки, моды, команды, настройки…', empty:'Совпадений нет', load:'Поиск в Modrinth…', offline:'Каталог недоступен. Локальный поиск работает.', pick:'выбрать', close:'Закрыть' } : {title:'Search & commands', ph:'Instances, mods, commands, settings…', empty:'No matching results', load:'Searching Modrinth…', offline:'Catalog unavailable. Local search still works.',pick:'select',close:'Close'})
const rows = computed(() => [...matchCommands(props.items,text.value),...remote.value])
watch(text, (raw, _, onCleanup) => {
  remote.value=[]; status.value=''; index.value=0
  const q=raw.trim()
  if(q.length<2) return
  status.value='loading'
  onCleanup(deferLookup(q,props.lookup,(records,nextStatus)=>{remote.value=records;status.value=nextStatus}))
})
watch(rows, ()=> { if(index.value>=rows.value.length) index.value=0 })
async function move(step){if(!rows.value.length)return;index.value=moveSelection(index.value,step,rows.value.length);await nextTick();list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest'})}
function choose(item){if(item) emit('choose',item)}
onMounted(()=>nextTick(()=>field.value?.focus()))
</script>
<template>
  <div class="modal-back pc-search-back" @click.self="$emit('close')" @keydown.esc.stop.prevent="$emit('close')">
    <section class="modal pc-search-panel" role="dialog" aria-modal="true" :aria-label="labels.title">
      <div class="pc-search-field"><Search :size="18" aria-hidden="true"/><input ref="field" v-model="text" role="combobox" aria-controls="pc-command-results" aria-expanded="true" :aria-activedescendant="rows[index] ? 'pc-command-'+index : undefined" :aria-label="labels.title" :placeholder="labels.ph" @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="choose(rows[index])"/><button :aria-label="labels.close" @click="$emit('close')"><X :size="15" /></button></div>
      <div ref="list" id="pc-command-results" role="listbox" class="pc-search-results" :aria-label="labels.title">
        <template v-for="(row,i) in rows" :key="row.id">
          <div v-if="i===0 || row.group!==rows[i-1].group" class="pc-search-group" role="presentation">{{row.group}}</div>
          <div :id="'pc-command-'+i" role="option" :aria-selected="index===i" class="pc-search-row" @mousemove="index=i" @mousedown.prevent @click="choose(row)">
            <span class="pc-search-row-text"><strong>{{row.title}}</strong><small v-if="row.detail">{{row.detail}}</small></span><ChevronRight :size="14" aria-hidden="true"/>
          </div>
        </template>
      </div>
      <p v-if="!rows.length && status!=='loading'" class="pc-search-notice">{{labels.empty}}</p>
      <p v-if="status" role="status" class="pc-search-notice"><LoaderCircle v-if="status==='loading'" :size="13" class="spin"/>{{ status==='loading'?labels.load:labels.offline }}</p>
      <footer><span>↑ ↓</span> <span>Enter · {{labels.pick}}</span><span>Esc</span></footer>
    </section>
  </div>
</template>
<style scoped>
.pc-search-back{z-index:110;align-items:flex-start;padding:clamp(54px,11vh,118px) 20px 24px}
.pc-search-panel{display:flex;flex-direction:column;background:var(--pc-panel,var(--surface-2));border:1px solid var(--pc-line,var(--surface-5));box-shadow:0 12px 48px #0006;max-height:min(65vh,540px);width:min(580px,100%);padding:0;gap:0;overflow:hidden;border-radius:12px}
.pc-search-field{display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--pc-line,var(--surface-5));color:var(--color-secondary)}
.pc-search-field input{border:0;outline:0;background:transparent;flex:1;min-width:0;color:var(--color-contrast);font-size:15px}
.pc-search-field button{display:grid;place-items:center;min-width:28px;min-height:28px;border-radius:5px}
.pc-search-results{overflow:auto;min-height:0;padding:4px 8px 8px}
.pc-search-group{font-size:11px;font-weight:600;letter-spacing:.025em;color:var(--color-secondary);padding:10px 9px 5px}
.pc-search-row{display:flex;align-items:center;justify-content:space-between;padding:6px 9px;min-height:34px;border-radius:5px;cursor:pointer;gap:8px;color:var(--color-secondary)}
.pc-search-row[aria-selected=true]{background:var(--surface-3-5);color:var(--color-contrast)}
.pc-search-row-text{min-width:0;display:grid;gap:1px}.pc-search-row strong,.pc-search-row small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pc-search-row strong{font-size:13px;font-weight:550;color:var(--color-contrast)}.pc-search-row small,.pc-search-notice,footer{font-size:12px;color:var(--color-secondary)}.pc-search-notice,footer{display:flex;align-items:center;gap:8px;padding:9px 16px;margin:0}footer{border-top:1px solid var(--pc-line,var(--surface-5));gap:16px}
</style>
