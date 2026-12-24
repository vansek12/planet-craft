<script setup>
import SettingsGroup from './SettingsGroup.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
const p=defineProps({settings:Object,lang:String,t:Function})
const txt=(ru,en)=>p.lang==='ru'?ru:en
</script>
<template>
 <SettingsGroup :label="txt('Навигация','Navigation')" :reset-keys="['navigationMode','navigationHideSensitivity','rememberWindowGeometry']">
  <div class="cc-row cc-form-row" data-setting-key="navigationMode">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-navigation-mode">{{txt('Режим панелей','Panel behavior')}}</label><p class="cc-hint cc-help">{{txt('Основные действия остаются доступны. В автоматическом режиме дополнительные элементы возвращаются при прокрутке вверх, наведении и фокусе.','Primary actions stay available. Automatic mode restores secondary controls on upward scroll, hover and focus.')}}</p></div>
   <ControlSelect id="pc-navigation-mode" setting-key="navigationMode" :label="txt('Режим панелей','Panel behavior')" v-model="settings.navigationMode"
    :options="[{value:'auto',label:txt('Автоматический','Automatic')},{value:'floating',label:txt('Плавающие','Floating')},{value:'fixed',label:txt('Закреплённые','Fixed')}]"/>
  </div>
  <div class="cc-row cc-form-row" v-if="settings.navigationMode!=='fixed'" data-setting-key="navigationHideSensitivity">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-navigation-sensitivity">{{txt('Чувствительность скрытия','Auto-hide sensitivity')}}</label><p class="cc-hint cc-help">{{txt('Насколько быстро второстепенные элементы скрываются при прокрутке.','How quickly secondary controls hide while scrolling.')}}</p></div>
   <ControlSelect id="pc-navigation-sensitivity" setting-key="navigationHideSensitivity" :label="txt('Чувствительность скрытия','Auto-hide sensitivity')" v-model="settings.navigationHideSensitivity"
    :options="[{value:'low',label:txt('Низкая','Low')},{value:'normal',label:txt('Средняя','Normal')},{value:'high',label:txt('Высокая','High')}]"/>
  </div>
  <div class="cc-row cc-form-row" data-setting-key="rememberWindowGeometry">
   <div class="cc-caption-stack"><label class="cc-caption bold" for="pc-remember-window">{{txt('Запоминать положение и размер окна','Remember window position and size')}}</label><p class="cc-hint cc-help">{{txt('Сохраняет геометрию для последующих запусков.','Restores window geometry on subsequent launches.')}}</p></div>
   <button id="pc-remember-window" type="button" class="toggle" role="switch" :class="{on:settings.rememberWindowGeometry!==false}" :aria-checked="settings.rememberWindowGeometry!==false" :aria-label="txt('Запоминать положение и размер окна','Remember window position and size')" @click="settings.rememberWindowGeometry=settings.rememberWindowGeometry===false">
    <ControlSwitchThumb :active="settings.rememberWindowGeometry!==false"/>
   </button>
  </div>
 </SettingsGroup>
</template>
<style scoped>
.cc-row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-width:0}.cc-row>div{min-width:0;flex:1}
.cc-hint{margin:3px 0 0;color:var(--pc-ink-muted);font:var(--pc-type-meta)}
.cc-row :deep(.cc-select-trigger){max-width:45%}
</style>
