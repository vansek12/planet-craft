<script setup>
import PlayGlowSample from './PlayGlowSample.vue'
import {computed} from 'vue'
import {UsersRound} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ControlColorPicker from './ControlColorPicker.vue'
import ControlAccentHex from './ControlAccentHex.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import DynamicHalftone from './DynamicHalftone.vue'
import LaunchActionContent from './LaunchActionContent.vue'
import {HOME_LOOK_OPTIONS,normalizeHomeLook} from './homeLayout.js'
import {resolvedEffectPreset} from './effectPresets.js'

const p=defineProps({settings:Object,lang:String,t:Function,build:Object})
const tr=(a,b)=>p.lang==='ru'?a:b
const look=computed(()=>normalizeHomeLook(p.settings))
const modes=computed(()=>[
 ['live',tr('Динамический','Animated')],['still',tr('Статичный','Still')],['tint',tr('Градиент','Gradient')],['off',tr('Без фона','None')]
].map(([value,label])=>({value,label})))
const playKeys=['homePlayStyle','homePlayShape','homePlaySize','homePlayContent']
const labels=computed(()=>({
 homePlayStyle:tr(['Классика','Акцент','Контраст','Контур','Свой цвет'],['Classic','Accent','Contrast','Outline','Custom color']),
 homePlayShape:tr(['Капсула','Скруглённая','Прямая'],['Pill','Rounded','Straight']),
 homePlaySize:tr(['Обычный','Компактный','Крупный'],['Regular','Compact','Large']),
 homePlayContent:tr(['Значок и текст','Текст','Значок'],['Icon and text','Text','Icon']),
 homeFriendCount:tr(['В сети / всего','Всего','Скрыт'],['Online / total','Total','Hidden'])
}))
const options=key=>HOME_LOOK_OPTIONS[key].map((value,i)=>({value,label:labels.value[key][i]}))
const mode=computed(()=>p.settings.ditherEnabled===false?'off':look.value.homeCardMode)
function effect(key,on){
 p.settings[key]=on
 p.settings.effectsPreset=resolvedEffectPreset(p.settings)
}
function changeMode(value){
 if(value!=='off')p.settings.homeCardMode=value
 effect('ditherEnabled',value!=='off')
}
const playSample=computed(()=>({id:'example',name:p.build?.name||'Minecraft',launchPhase:'idle'}))
</script>
<template>
 <SettingsGroup :label="tr('Продолжить игру','Continue playing')" show-label :reset-keys="['homeCardMode','homeCardSpeed','homeCardOpacity','ditherEnabled']">
  <div class="pc-card-sample" inert aria-hidden="true">
   <div v-if="mode==='tint'" class="pc-resume-wash" :style="{opacity:look.homeCardOpacity/100}"></div>
   <DynamicHalftone v-else-if="mode!=='off'" :still="mode==='still'" :speed="look.homeCardSpeed/100" :style="{opacity:look.homeCardOpacity/100}"/>
   <strong data-pc-halftone-shield>{{playSample.name}}</strong>
   <button tabindex="-1" type="button" class="resume-play pc-chromatic-play" data-pc-halftone-shield><LaunchActionContent :build="playSample" :ru="lang==='ru'" preview/></button>
  </div>
  <div class="cc-form-row"><div class="cc-caption-stack"><label class="cc-caption bold" for="cc-card-mode">{{t('homeCardMode')}}</label>
   <p v-if="settings.homeHiddenSections?.includes('resume')" class="cc-help">{{tr('Карточка скрыта. Включите её в расположении главного экрана.','The card is hidden. Enable it in Home composition.')}}</p>
   <p v-else-if="mode==='live'&&['reduced','off'].includes(settings.motion)" class="cc-help">{{tr('Движение ограничено в настройках анимации.','Motion is limited in animation settings.')}}</p>
  </div><ControlSelect id="cc-card-mode" setting-key="homeCardMode" :label="t('homeCardMode')" :options="modes" :model-value="mode" @update:model-value="changeMode"/></div>
  <div v-for="key in ['homeCardOpacity','homeCardSpeed']" :key="key" class="cc-form-row">
   <label class="cc-caption" :for="'cc-'+key">{{t(key)}}</label>
   <div class="pc-card-range"><input type="range" :id="'cc-'+key" :data-setting-key="key" :disabled="mode==='off'||(key==='homeCardSpeed'&&mode!=='live')" :min="key==='homeCardSpeed'?50:10" :max="key==='homeCardSpeed'?150:100" :value="look[key]" :aria-valuetext="look[key]+'%'" @input="settings[key]=Number($event.currentTarget.value)"/><span>{{look[key]}}%</span></div>
  </div>
 </SettingsGroup>
 <SettingsGroup :label="tr('Кнопка «Играть»','Play button')" show-label :reset-keys="[...playKeys,'homePlayColor','chromaticGlowEnabled']">
  <template v-for="key in playKeys" :key="key">
   <div class="cc-form-row">
   <label :for="'cc-'+key" class="cc-caption">{{t(key)}}</label>
   <ControlSelect :id="'cc-'+key" :setting-key="key" :label="t(key)" :model-value="look[key]" :options="options(key)" @update:model-value="settings[key]=$event"/>
   </div>
   <div v-if="key==='homePlayStyle'&&look.homePlayStyle==='custom'" class="cc-form-row">
    <span class="cc-caption">{{tr('Свой цвет','Custom color')}}</span>
    <div class="pc-scheme-color">
     <ControlColorPicker v-model="settings.homePlayColor" :lang="lang" :label="t('homePlayStyle')"/>
     <ControlAccentHex v-model="settings.homePlayColor" :lang="lang" :label="t('homePlayStyle')+' HEX'"/>
    </div>
   </div>
  </template>
  <div class="cc-form-row"><div class="cc-caption-stack"><span id="cc-play-glow" class="cc-caption">{{tr('Цветное свечение','Color glow')}}</span>
  <p class="cc-help">{{tr('Цвет, форма и свечение действуют на основные кнопки запуска. Размер и подпись меняются на главной.','Color, shape and glow apply to primary Play buttons. Size and label affect Home.')}}</p></div>
  <div class="cc-field"><PlayGlowSample/>
  <button type="button" class="toggle" role="switch" aria-labelledby="cc-play-glow" :aria-checked="settings.chromaticGlowEnabled!==false" :class="{on:settings.chromaticGlowEnabled!==false}" @click="effect('chromaticGlowEnabled',settings.chromaticGlowEnabled===false)"><ControlSwitchThumb :active="settings.chromaticGlowEnabled!==false"/></button></div></div>
 </SettingsGroup>
 <SettingsGroup :label="tr('Рядом с аватаркой','Beside the avatar')" show-label :reset-keys="['homeFriendCount']">
  <div class="cc-form-row"><label for="cc-friends-count" class="cc-caption"><UsersRound :size="15" aria-hidden="true"/> {{t('homeFriendCount')}}</label>
   <ControlSelect id="cc-friends-count" setting-key="homeFriendCount" :model-value="look.homeFriendCount" :options="options('homeFriendCount')" :label="t('homeFriendCount')" @update:model-value="settings.homeFriendCount=$event"/></div>
 </SettingsGroup>
</template>
<style scoped>
.pc-card-sample{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:space-between;gap:.45rem;min-height:4.7rem;border-radius:.85rem;padding:.65rem .85rem;margin:.75rem;overflow:hidden;background:var(--pc-solid-base);border:1px solid var(--pc-stroke-subtle)}
.pc-card-sample strong{z-index:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font:var(--pc-type-row);font-weight:620}
.pc-card-sample button{flex-shrink:0;z-index:1}
.pc-card-range{display:grid;grid-template-columns:minmax(4rem,8rem) 3.25rem;gap:.4rem;align-items:center;max-width:100%;min-width:0;font:var(--pc-type-meta);font-variant-numeric:tabular-nums}
.pc-card-range input{width:100%;min-width:0;accent-color:var(--color-brand)}
.pc-scheme-color{display:flex;align-items:center;gap:.5rem}
.pc-card-range span{min-width:3.25rem;text-align:right}
</style>
