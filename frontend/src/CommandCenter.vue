<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import { ref, nextTick } from 'vue'
import { Search, Play, Square, MoreHorizontal, Library, Compass, Plus, ChevronRight, Sliders, UserRound, Layers3, Activity, FolderOpen, Star } from 'lucide-vue-next'
const props=defineProps({ ru:Boolean, builds:{type:Array,default:()=>[]}, commands:{type:Array,default:()=>[]}, recent:{type:Array,default:()=>[]}, launcher:String })
const emit=defineEmits(['search','command','play','stop','inspect','folder','favorite'])
const icons={library:Library,catalog:Compass,create:Plus,settings:Sliders,friends:UserRound,operations:Activity}
const menu=ref(null), anchors=new Map()
function close(){const id=menu.value;menu.value=null;nextTick(()=>anchors.get(id)?.focus())}
function toggle(id){menu.value=menu.value===id?null:id; if(menu.value)nextTick(()=>document.getElementById('pc-action-'+id)?.querySelector('button')?.focus())}
function action(type,b){menu.value=null;emit(type,b.id)}
</script>
<template>
  <section class="pc-command-center">
    <header><span class="pc-appname">Planet Craft</span><h1>{{ru?'Командный центр':'Command Center'}}</h1></header>
    <button class="pc-search-launch" @click="$emit('search')"><Search :size="18"/><span>{{ru?'Найти сборку, мод или команду…':'Find an instance, mod or command…'}}</span><kbd>Ctrl K</kbd></button>
    <div class="pc-list-heading"><h2>{{ru?'Быстрый запуск':'Quick launch'}}</h2><button @click="$emit('command','library')">{{ru?'В библиотеку':'Open library'}} <ChevronRight :size="13"/></button></div>
    <div v-if="!builds.length" class="pc-empty-build"><Layers3 :size="22"/><div><strong>{{ru?'Сборок пока нет':'No instances yet'}}</strong><span>{{ru?'Создай свою сборку или импортируй готовую.':'Create an instance or import an existing one.'}}</span></div><button class="btn sm" @click="$emit('command','create')">{{ru?'Создать или импортировать':'Create or import'}}</button></div>
    <ul v-else class="pc-builds">
      <li v-for="b in builds" :key="b.id" @focusout="e=>{if(menu===b.id && !e.currentTarget.contains(e.relatedTarget)) menu=null}">
        <button class="pc-build-main" :disabled="b.disabled" :aria-label="(b.running?(ru?'Остановить':'Stop'):(ru?'Запустить':'Launch'))+' '+b.name" @click="action(b.running?'stop':'play',b)">
          <img v-if="b.icon" :src="b.icon" alt=""/><span v-else class="pc-build-initial" :style="{background:b.color}">{{b.name.slice(0,1)}}</span>
          <span class="pc-build-label"><strong><Star v-if="b.favorite" :size="11" aria-hidden="true"/> {{b.name}}</strong><small>{{b.meta}}</small></span><span class="pc-launch-icon"><Square v-if="b.running" :size="13"/><Play v-else :size="15"/></span>
        </button>
        <button :ref="el=>{ if(el)anchors.set(b.id,el);else anchors.delete(b.id) }" class="pc-more" :aria-label="(ru?'Действия: ':'Actions: ')+b.name" :aria-expanded="menu===b.id" @click="toggle(b.id)"><MoreHorizontal :size="17"/></button>
        <div v-if="menu===b.id" :id="'pc-action-'+b.id" class="pc-action-menu" @keydown.esc.stop.prevent="close"><FloatingGlassPlane/><button @click="action('inspect',b)"><Sliders :size="14"/>{{ru?'Управление сборкой':'Manage instance'}}</button><button @click="action('favorite',b)"><Star :size="14"/>{{b.favorite?(ru?'Убрать из избранного':'Remove favorite'):(ru?'В избранное':'Add to favorites')}}</button><button @click="action('folder',b)"><FolderOpen :size="14"/>{{ru?'Открыть папку':'Open folder'}}</button></div>
      </li>
    </ul>
    <div class="pc-list-heading"><h2>{{ru?'Команды':'Commands'}}</h2></div>
    <ul class="pc-command-list"><li v-for="c in commands" :key="c.id"><button @click="$emit('command',c.id)"><component :is="icons[c.id]||Compass" :size="16"/><span>{{c.title}}</span><ChevronRight :size="13"/></button></li></ul>
    <template v-if="recent.length"><div class="pc-list-heading"><h2>{{ru?'Недавние операции':'Recent operations'}}</h2></div>
    <ul class="pc-command-list"><li v-for="r in recent" :key="r.id"><button @click="$emit('command','operations')"><Activity :size="15"/><span>{{r.title}}</span><small>{{r.subtitle}}</small><ChevronRight :size="13"/></button></li></ul></template>
  </section>
</template>
<style scoped>
.pc-command-center{max-width:980px;margin:0 auto;padding:clamp(20px,3vw,42px) clamp(20px,3vw,44px) 40px;color:var(--color-contrast)}
.pc-appname{font-size:11px;letter-spacing:.045em;font-weight:600;color:var(--color-secondary)}
h1{font-size:clamp(23px,2.1vw,30px);letter-spacing:-.03em;line-height:1.26;font-weight:620;margin:3px 0 18px}
.pc-search-launch{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:var(--pc-panel,var(--surface-2));border:1px solid var(--pc-line,var(--surface-4));border-radius:8px;min-height:44px;padding:8px 13px;color:var(--color-secondary);font-size:14px}.pc-search-launch span,.pc-command-list button>span{flex:1}
kbd{font:11px 'Segoe UI',sans-serif;border:1px solid var(--color-button-border);padding:1px 5px;border-radius:4px}
.pc-list-heading{display:flex;align-items:center;justify-content:space-between;margin:23px 0 7px}.pc-list-heading h2{font-size:14px;font-weight:600}.pc-list-heading button{display:inline-flex;align-items:center;gap:4px;color:var(--color-secondary);font-size:12px}
ul{list-style:none;padding:0;margin:0}
.pc-builds,.pc-command-list,.pc-empty-build{border-radius:8px;background:var(--pc-panel,var(--surface-2));padding:0 10px}
.pc-builds li{display:flex;align-items:center;position:relative;gap:3px}.pc-builds li+li,.pc-command-list li+li{border-top:1px solid var(--pc-line,var(--surface-4))}
.pc-build-main,.pc-command-list button{display:flex;align-items:center;gap:11px;text-align:left;width:100%;min-width:0;padding:7px 4px;color:var(--color-base);border-radius:4px}.pc-build-main:disabled{opacity:.55}
.pc-command-list button{min-height:37px;font-size:13px;font-weight:480}
.pc-build-main img,.pc-build-initial{width:30px;height:30px;border-radius:6px;object-fit:cover}.pc-build-initial{display:grid;place-items:center;font-size:14px;font-weight:650;color:#111}
.pc-build-label{display:flex;flex-direction:column;min-width:0;flex:1}.pc-build-label strong,.pc-build-label small,.pc-command-list span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pc-build-label strong{font-size:13px;font-weight:600;color:var(--color-contrast)}.pc-build-label small,.pc-command-list small,.pc-empty-build span{font-size:12px;color:var(--color-secondary)}
.pc-launch-icon,.pc-more{width:30px;height:30px;display:grid;place-items:center;color:var(--color-secondary);border-radius:4px}.pc-build-main:hover:not(:disabled) .pc-launch-icon{background:var(--surface-3-5);color:var(--color-brand)}.pc-more:hover,.pc-command-list button:hover,.pc-search-launch:hover{background:var(--surface-3)}
.pc-action-menu{position:absolute;right:4px;top:calc(100% - 5px);z-index:5;display:grid;min-width:160px;padding:4px;border:1px solid var(--pc-line,var(--surface-4));border-radius:7px;background:var(--surface-2-5);box-shadow:var(--shadow-floating)}
.pc-action-menu button{display:flex;align-items:center;gap:8px;text-align:start;padding:7px;border-radius:4px;font-size:12px}.pc-action-menu button:hover,.pc-action-menu button:focus-visible{background:var(--surface-4)}
.pc-empty-build{display:flex;align-items:center;gap:12px;min-height:62px;padding:10px 12px}.pc-empty-build>div{flex:1;display:grid;gap:2px}.pc-empty-build strong{font-size:13px;font-weight:600}
</style>
