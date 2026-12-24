<script setup>
import {computed,ref} from 'vue'
import {RotateCcw} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import KeyboardShortcut from './KeyboardShortcut.vue'
import {HOTKEY_DEFS,DEFAULT_HOTKEYS,normalizeHotkeys,hotkeyConflict,chordFromEvent,hotkeyLabels,isWindowsChord} from './hotkeys.js'
const p=defineProps({settings:Object,lang:String,t:Function})
const txt=(ru,en)=>p.lang==='ru'?ru:en
const map=computed(()=>normalizeHotkeys(p.settings.hotkeys)),capture=ref(null),error=ref('')
const sections=computed(()=>[{label:txt('Во всём лаунчере','Launcher-wide'),rows:HOTKEY_DEFS.filter(([id])=>id==='palette')},{label:txt('В разделах и меню','Within views and menus'),rows:HOTKEY_DEFS.filter(([id])=>id!=='palette')}])
const name=id=>{const row=HOTKEY_DEFS.find(x=>x[0]===id);return row?txt(row[2],row[3]):''}
function begin(id){capture.value=id;error.value=''}
function cancel(id){if(capture.value===id)capture.value=null}
function key(e,id){
 if(capture.value!==id)return
 if(e.key==='Tab'){capture.value=null;return}
 e.preventDefault();e.stopPropagation()
 if(e.repeat||e.isComposing)return
 if(e.key==='Escape'){capture.value=null;error.value='';return}
 if(isWindowsChord(e)){error.value=txt('Системное сочетание Windows заблокировано. Выберите другую комбинацию.','Windows system shortcut is reserved. Choose another combination.');return}
 if(['Control','Alt','Shift','Meta'].includes(e.key))return
 const chord=chordFromEvent(e)
 if(!chord){error.value=txt('Используйте Ctrl или Alt с буквой, цифрой или знаком. Системные и текстовые сочетания защищены.','Use Ctrl or Alt with a letter, digit or punctuation. System and editing shortcuts are reserved.');return}
 const conflict=hotkeyConflict(map.value,id,chord)
 if(conflict){error.value=txt('Уже назначено: ','Already assigned: ')+name(conflict);return}
 p.settings.hotkeys={...map.value,[id]:chord};capture.value=null;error.value=''
}
function resetOne(id){
 const conflict=hotkeyConflict(map.value,id,DEFAULT_HOTKEYS[id])
 if(conflict){error.value=txt('Уже назначено: ','Already assigned: ')+name(conflict);return}
 p.settings.hotkeys={...map.value,[id]:DEFAULT_HOTKEYS[id]};capture.value=null;error.value=''
}
function reset(){p.settings.hotkeys={...DEFAULT_HOTKEYS};capture.value=null;error.value=''}
</script>
<template>
 <SettingsGroup data-setting-key="hotkeys" :label="txt('Горячие клавиши','Keyboard shortcuts')" show-label>
  <p class="cc-keys-note">{{txt('Нажмите на сочетание и введите новое. Esc отменяет назначение. Клавиша Windows, Alt+Tab, Alt+F4 и стандартные команды редактирования зарезервированы системой.','Select a shortcut and press a new combination. Esc cancels recording. Windows key, Alt+Tab, Alt+F4 and editing shortcuts are reserved.')}}</p>
  <section v-for="group in sections" :key="group.label" class="cc-keys-group" :aria-label="group.label">
   <h3>{{group.label}}</h3>
   <div v-for="[id] in group.rows" :key="id" class="cc-row cc-hotkey-row" :data-setting-key="'hotkey-'+id">
    <label :for="'pc-hotkey-'+id">{{name(id)}}</label>
    <div class="cc-hotkey-controls">
     <button :id="'pc-hotkey-'+id" type="button" class="cc-hotkey-record" :aria-pressed="capture===id" :aria-label="name(id)+': '+hotkeyLabels(map[id]).join(' ')" data-pc-hotkey-capture @click="begin(id)" @blur="cancel(id)" @keydown="key($event,id)">
      <span v-if="capture===id">{{txt('Нажмите клавиши…','Press keys…')}}</span><KeyboardShortcut v-else :keys="hotkeyLabels(map[id])"/>
     </button>
     <button type="button" class="cc-hotkey-reset" :id="'pc-hotkey-reset-'+id" :disabled="map[id]===DEFAULT_HOTKEYS[id]" :title="txt('Сбросить сочетание','Reset shortcut')" :aria-label="txt('Сбросить сочетание: ','Reset shortcut: ')+name(id)" @click="resetOne(id)"><RotateCcw :size="14" aria-hidden="true"/></button>
    </div>
   </div>
  </section>
  <p class="cc-keys-note" role="status" v-if="error">{{error}}</p>
  <div class="cc-row"><button type="button" class="cc-small-button" @click="reset">{{txt('Сбросить сочетания','Reset shortcuts')}}</button></div>
 </SettingsGroup>
</template>
<style scoped>
.cc-hotkey-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:42px}
.cc-hotkey-row label{flex:1;min-width:0}
.cc-keys-note{margin:0;padding:10px 12px;color:var(--pc-ink-muted);line-height:1.45;font:var(--pc-type-meta)}
.cc-keys-group h3{margin:.5rem 0 .1rem;padding:.3rem .6rem;color:var(--pc-ink-muted);font:var(--pc-type-group)}
.cc-hotkey-controls{display:flex;align-items:center;gap:.22rem;max-width:52%;min-width:0;flex:none}
.cc-hotkey-reset{border:0;background:transparent;color:var(--pc-ink-muted);padding:.36rem;border-radius:6px;display:grid;place-items:center;flex:none}.cc-hotkey-reset:hover:not(:disabled){background:var(--pc-fill-selected);color:var(--pc-ink)}.cc-hotkey-reset:disabled{visibility:hidden}
.cc-hotkey-record{min-height:28px;max-width:100%;min-width:min(4.5rem,100%);border-radius:7px;padding:4px 8px;background:var(--pc-fill-control);border:1px solid var(--pc-stroke-subtle);color:var(--pc-ink);font:var(--pc-type-meta);overflow-wrap:anywhere}
.cc-hotkey-record[aria-pressed=true]{border-color:var(--pc-accent);background:var(--pc-fill-selected)}
.cc-hotkey-record:focus-visible{outline:2px solid var(--pc-focus-visible);outline-offset:1px}
</style>
