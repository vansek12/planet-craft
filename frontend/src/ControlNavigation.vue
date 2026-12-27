<script setup>
import SettingsGroup from './SettingsGroup.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
const p=defineProps({settings:Object,lang:String,t:Function})
const txt=(ru,en)=>p.lang==='ru'?ru:en
</script>
<template>
 <SettingsGroup :label="txt('Навигация','Navigation')" :reset-keys="['navigationMode','navigationHideSensitivity']">
  <div class="cc-row cc-form-row" data-setting-key="navigationMode">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-navigation-mode">{{txt('Режим панелей','Panel behavior')}}</label><p class="cc-hint cc-help">{{txt('Основные действия всегда доступны. Плавающие панели скрывают детали позже, чем автоматические; закреплённые не скрывают их.','Primary actions stay available. Floating panels hide details later than Automatic; Fixed panels never hide them.')}}</p></div>
   <ControlSelect id="pc-navigation-mode" setting-key="navigationMode" :label="txt('Режим панелей','Panel behavior')" v-model="settings.navigationMode"
    :options="[{value:'auto',label:txt('Автоматический','Automatic')},{value:'floating',label:txt('Плавающие','Floating')},{value:'fixed',label:txt('Закреплённые','Fixed')}]"/>
  </div>
  <div class="cc-row cc-form-row" v-if="settings.navigationMode!=='fixed'" data-setting-key="navigationHideSensitivity">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-navigation-sensitivity">{{txt('Чувствительность скрытия','Auto-hide sensitivity')}}</label><p class="cc-hint cc-help">{{txt('Насколько быстро второстепенные элементы скрываются при прокрутке.','How quickly secondary controls hide while scrolling.')}}</p></div>
   <ControlSelect id="pc-navigation-sensitivity" setting-key="navigationHideSensitivity" :label="txt('Чувствительность скрытия','Auto-hide sensitivity')" v-model="settings.navigationHideSensitivity"
    :options="[{value:'low',label:txt('Низкая','Low')},{value:'normal',label:txt('Средняя','Normal')},{value:'high',label:txt('Высокая','High')}]"/>
  </div>

 </SettingsGroup>
</template>
<style scoped>
.cc-row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-width:0}.cc-row>div{min-width:0;flex:1}
.cc-hint{margin:3px 0 0;color:var(--pc-ink-muted);font:var(--pc-type-meta)}
.cc-row :deep(.cc-select-trigger){max-width:45%}
</style>
