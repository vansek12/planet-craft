<script setup>
import {computed} from 'vue'
import SettingsGroup from './SettingsGroup.vue'
import ControlWorkspacePreview from './ControlWorkspacePreview.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
const p=defineProps({settings:{type:Object,required:true},lang:String,t:Function})
const txt=(ru,en)=>p.lang==='ru'?ru:en
const modes=computed(()=>({library:[['list',txt('Список','List')],['grid',txt('Сетка','Grid')],['compact',txt('Компактный список','Compact list')]],catalog:[['list',txt('Список','List')],['cards',txt('Карточки','Cards')],['gallery',txt('Галерея','Gallery')],['split',txt('Две панели','Two panels')]]}))
const sizes=computed(()=>[['small',txt('Малый','Small')],['medium',txt('Средний','Medium')],['large',txt('Большой','Large')]].map(([value,label])=>({value,label})))
const sections=computed(()=>[
 {key:'library',label:txt('Библиотека сборок','Instance library'),fallback:'list',width:520},
 {key:'catalog',label:txt('Каталог контента','Content catalog'),fallback:'cards',width:480}
])
</script>
<template>
  <SettingsGroup v-for="section in sections" :key="section.key" :label="section.label" :reset-keys="[section.key+'ViewMode',section.key+'CardSize',section.key+'PaneWidth',section.key+'PaneVisible',section.key+'PanePinned',...(section.key==='library'?['showPlaytime']:['hideSidebar'])]" show-label>
    <div class="pc-settings-subgroup cw-visual-options" :data-setting-key="section.key+'ViewMode'">
      <h3 class="settings-sec-title">{{txt('Отображение','View mode')}}</h3>
      <div class="cw-preview-grid" role="radiogroup" :aria-label="section.label+' · '+txt('Отображение','View mode')">
        <label v-for="[value,label] in modes[section.key]" :key="value" class="cw-preview-choice">
          <input type="radio" :name="'cc-'+section.key+'-view'" :value="value" :checked="(settings[section.key+'ViewMode'] || section.fallback)===value" @change="settings[section.key+'ViewMode']=value"/>
          <ControlWorkspacePreview :variant="value"/>
          <span>{{label}}</span>
        </label>
      </div>
    </div>
    <div class="pc-settings-subgroup cw-visual-options" :data-setting-key="section.key+'CardSize'">
      <h3 class="settings-sec-title">{{txt('Размер карточек','Card size')}}</h3>
      <p class="cc-help">{{txt('Размер применяется в карточках и сетке.','Applies in cards and grid.') }}</p>
      <div class="cw-preview-grid cw-size-grid" role="radiogroup" :aria-label="section.label+' · '+txt('Размер карточек','Card size')">
        <label v-for="{value,label} in sizes" :key="value" class="cw-preview-choice">
          <input type="radio" :name="'cc-'+section.key+'-size'" :value="value" :checked="(settings[section.key+'CardSize'] || 'medium')===value" @change="settings[section.key+'CardSize']=value"/>
          <ControlWorkspacePreview :variant="value"/>
          <span>{{label}}</span>
        </label>
      </div>
    </div>
    <div class="settings-toggle-row" v-if="section.key==='library'" data-setting-key="showPlaytimeTitle">
    <div class="grow">
      <div class="bold contrast small">{{ t('showPlaytimeTitle') }}</div>
      <div class="secondary xs">{{ t('showPlaytimeDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('showPlaytimeTitle')" :aria-checked="!!settings.showPlaytime" class="toggle" :class="{ on: !!settings.showPlaytime }" @click="settings.showPlaytime = !settings.showPlaytime"><ControlSwitchThumb :active="!!(!!settings.showPlaytime)"/></button>
  </div>
    <details class="pc-settings-subgroup cc-option">
      <summary class="settings-sec-title">{{txt('Информационная панель','Information pane')}}</summary>
      <p class="cc-help" v-if="section.key==='catalog'">{{txt('Панель доступна в режиме «Две панели».','Available in Two panels mode.') }}</p>
      <div class="settings-toggle-row cc-form-row">
        <div class="grow"><div class="bold contrast small">{{txt('Показывать боковую панель','Show side pane')}}</div><div class="secondary xs">{{txt('Если выключено, подробности открываются во всём окне.','When off, details open in the full window.') }}</div></div>
        <button type="button" class="toggle" role="switch" :data-setting-key="section.key+'PaneVisible'" :aria-label="section.label+' · '+txt('Показывать боковую панель','Show side pane')" :aria-checked="settings[section.key+'PaneVisible']!==false" :class="{on:settings[section.key+'PaneVisible']!==false}" @click="settings[section.key+'PaneVisible']=settings[section.key+'PaneVisible']===false"><ControlSwitchThumb :active="settings[section.key+'PaneVisible']!==false"/></button>
      </div>
      <div class="settings-toggle-row cc-form-row">
        <div class="grow"><div class="bold contrast small">{{txt('Закрепить панель','Pin pane')}}</div><div class="secondary xs">{{txt('Иначе панель появляется по выбору элемента.','Otherwise it appears on selection.') }}</div></div>
        <button type="button" class="toggle" role="switch" :data-setting-key="section.key+'PanePinned'" :aria-label="section.label+' · '+txt('Закрепить панель','Pin pane')" :aria-checked="settings[section.key+'PanePinned']!==false" :class="{on:settings[section.key+'PanePinned']!==false}" @click="settings[section.key+'PanePinned']=settings[section.key+'PanePinned']===false"><ControlSwitchThumb :active="settings[section.key+'PanePinned']!==false"/></button>
      </div>
      <div class="settings-toggle-row cc-form-row">
        <div class="cc-caption-stack"><label class="cc-caption bold" :for="'cc-'+section.key+'-pane-width'">{{txt('Ширина панели','Pane width')}}</label><p class="cc-help">{{txt('Ограничивается доступной шириной окна.','Bounded by available window width.') }}</p></div>
        <div class="cc-field cc-blur-field">
          <input :id="'cc-'+section.key+'-pane-width'" class="cc-edge-range" type="range" min="240" max="640" step="1" :data-setting-key="section.key+'PaneWidth'" :value="settings[section.key+'PaneWidth']??section.width" :aria-label="section.label+' · '+txt('Ширина панели','Pane width')" :aria-valuetext="(settings[section.key+'PaneWidth']??section.width)+' px'" @input="settings[section.key+'PaneWidth']=Number($event.currentTarget.value)"/>
          <span class="cc-blur-number" aria-hidden="true">{{settings[section.key+'PaneWidth']??section.width}} px</span>
        </div>
      </div>
      <div class="settings-toggle-row" v-if="section.key==='catalog'" data-setting-key="hideSidebarTitle">
    <div class="grow">
      <div class="bold contrast small">{{ t('hideSidebarTitle') }}</div>
      <div class="secondary xs">{{ t('hideSidebarDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('hideSidebarTitle')" :aria-checked="!!settings.hideSidebar" class="toggle" :class="{ on: !!settings.hideSidebar }" @click="settings.hideSidebar = !settings.hideSidebar"><ControlSwitchThumb :active="!!(!!settings.hideSidebar)"/></button>
  </div>
    </details>
  </SettingsGroup>
  <SettingsGroup :label="txt('Управление сборкой','Instance management')" :reset-keys="['installedContentGroup']" show-label>
    <div class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label class="cc-caption bold" for="cc-installed-group">{{txt('Группировка установленного контента','Installed content grouping')}}</label><p class="cc-help">{{txt('Группы можно свернуть прямо в списке файлов.','Groups can be collapsed directly in the file list.') }}</p></div>
      <div class="cc-field"><ControlSelect id="cc-installed-group" setting-key="installedContentGroup" :label="txt('Группировка установленного контента','Installed content grouping')" :model-value="settings.installedContentGroup||'none'" :options="[{value:'none',label:txt('Без групп','No grouping')},{value:'type',label:txt('По типу файла','By file type')},{value:'state',label:txt('По состоянию','By state')},{value:'updates',label:txt('По обновлениям','By updates')}]" @update:model-value="settings.installedContentGroup=$event"/></div>
    </div>
  </SettingsGroup>
  <SettingsGroup :label="txt('Окно лаунчера','Launcher window')" :reset-keys="['rememberWindowGeometry']" show-label>
  <div class="settings-toggle-row cc-form-row" data-setting-key="rememberWindowGeometry">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-remember-window">{{txt('Запоминать положение и размер окна','Remember window position and size')}}</label><p class="cc-hint cc-help">{{txt('Сохраняет геометрию для последующих запусков.','Restores window geometry on subsequent launches.')}}</p></div>
   <button id="pc-remember-window" type="button" class="toggle" role="switch" :class="{on:settings.rememberWindowGeometry!==false}" :aria-checked="settings.rememberWindowGeometry!==false" :aria-label="txt('Запоминать положение и размер окна','Remember window position and size')" @click="settings.rememberWindowGeometry=settings.rememberWindowGeometry===false">
    <ControlSwitchThumb :active="settings.rememberWindowGeometry!==false"/>
   </button>
  </div>
  </SettingsGroup>
</template>

<style scoped>
.cw-visual-options{padding-block:10px}
.cw-preview-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,5.5rem),1fr));gap:7px;align-items:start;margin-top:8px}
.cw-preview-grid.cw-size-grid{max-width:23rem;grid-template-columns:repeat(3,minmax(0,1fr))}
.cw-preview-choice{min-width:0;display:grid;gap:5px;text-align:center;cursor:pointer;position:relative;padding:3px;border-radius:8px}
.cw-preview-choice>input{position:absolute;width:1px;height:1px;opacity:0}
.cw-preview-choice>svg{border-radius:8px}
.cw-preview-choice>span{font-size:.77rem;line-height:1.25;color:var(--pc-ink-muted);overflow-wrap:anywhere;min-width:0}
.cw-preview-choice:has(input:checked)>svg{outline:2px solid var(--pc-accent,var(--color-brand));outline-offset:0}
.cw-preview-choice:has(input:checked)>span{color:var(--pc-ink);font-weight:550}
.cw-preview-choice:has(input:focus-visible){outline:2px solid var(--pc-focus-visible,var(--color-brand));outline-offset:2px}
.cw-preview-choice:hover{background:var(--pc-fill-hover,var(--pc-control-input))}
</style>
