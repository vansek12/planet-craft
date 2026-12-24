<script setup>
import {computed,ref,onMounted,onBeforeUnmount} from 'vue'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import ControlColorPicker from './ControlColorPicker.vue'
import ControlAccentHex from './ControlAccentHex.vue'
import {RotateCcw} from 'lucide-vue-next'
import {glassOpticDefaults,glassThemeResetKeys,personalizationDefaults} from './personalization.js'
import {integer} from './preferences.js'
import {savedWallpaper} from './savedWallpaper.js'
import {encodeWallpaper} from './controlWallpaper.js'
const p=defineProps({settings:Object,lang:String,t:Function,glassAvailable:{type:Boolean,default:true}})
const t=(...args)=>p.t(...args),pic=computed(()=>savedWallpaper(p.settings.customBg)),file=ref(null),busy=ref(false),error=ref('')
let generation=0
async function choose(e){
 const input=e.target,image=input.files?.[0];input.value='';if(!image)return
 const g=++generation;busy.value=true;error.value=''
 try{const jpg=await encodeWallpaper(image);if(g===generation)p.settings.customBg=jpg}
 catch{if(g===generation)error.value=t('customBgInvalid')}
 finally{if(g===generation)busy.value=false}
}
function clear(){++generation;busy.value=false;error.value='';p.settings.customBg=''}
// Read the actual compositor acknowledgement, not its requested state.
const nativeBackdrop=ref(false);let materialObserver,contrastQuery
function syncBackdrop(){nativeBackdrop.value=document.documentElement.dataset.material==='acrylic'&&!contrastQuery?.matches}
onMounted(()=>{contrastQuery=window.matchMedia?.('(prefers-contrast: more)');contrastQuery?.addEventListener?.('change',syncBackdrop);syncBackdrop();if(typeof MutationObserver==='function'){materialObserver=new MutationObserver(syncBackdrop);materialObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-material']})}})
onBeforeUnmount(()=>{++generation;materialObserver?.disconnect();contrastQuery?.removeEventListener?.('change',syncBackdrop)})
const colors=['customSurfaceColor','customPanelColor','customInkColor','customMutedColor']
const glassOpticKeys=Object.keys(glassOpticDefaults)
const transparency=computed(()=>100-integer(p.settings.glassMatte,0,100,12))
const opticsPaused=computed(()=>!p.glassAvailable||p.settings.liquidGlassEnabled===false)
const ranges={windowCornerRadius:[8,40],customBgBlur:[0,24],customBgDim:[0,85]}
function reset(key){p.settings[key]=personalizationDefaults[key]}
function commit(e,key){const n=e.currentTarget.valueAsNumber,[min,max]=ranges[key];if(Number.isFinite(n))p.settings[key]=integer(n,min,max,personalizationDefaults[key]);e.currentTarget.value=p.settings[key]}
function keyCommit(e,key){if(e.key==='Enter'&&!e.isComposing){e.preventDefault();e.stopPropagation();commit(e,key)}}
</script>
<template>
 <SettingsGroup v-if="settings.theme==='liquid-glass'" :label="t('themeLiquidGlass')" :reset-keys="glassThemeResetKeys" show-label>
  <div class="cc-form-row">
   <div class="pc-help-label"><label for="glass-matte" class="cc-caption">{{t('glassMatte')}}</label><ContextHelp topic="glassMatte" :lang="lang"/></div>
   <div class="cc-field cc-blur-field pc-appearance-range"><input id="glass-matte" class="cc-edge-range" data-setting-key="glassMatte" type="range" min="0" max="100" step="1" :value="transparency" :aria-valuetext="transparency+'%'" aria-describedby="pc-glass-material-note" :disabled="!glassAvailable||!nativeBackdrop" @input="settings.glassMatte=100-$event.currentTarget.valueAsNumber"/><span class="pc-number-unit">{{transparency}}%</span></div>
  </div>
  <p id="pc-glass-material-note" class="cc-help">{{t('glassMaterialNote')}}</p>
  <p v-if="!nativeBackdrop&&glassAvailable" class="cc-help" role="status">{{t('glassNativeUnavailable')}}</p>
  <div v-for="key in glassOpticKeys" :key="key" class="cc-form-row">
   <label :for="'pc-'+key" class="cc-caption">{{t(key)}}</label>
   <div class="cc-field cc-blur-field pc-appearance-range"><input :id="'pc-'+key" :data-setting-key="key" class="cc-edge-range" type="range" min="0" max="100" step="1" :value="settings[key]??glassOpticDefaults[key]" :aria-valuetext="(settings[key]??glassOpticDefaults[key])+'%'" :disabled="opticsPaused||(key==='glassHighlights'&&settings.glassGlintsEnabled===false)" @input="settings[key]=$event.currentTarget.valueAsNumber"/><span class="pc-number-unit">{{settings[key]??glassOpticDefaults[key]}}%</span></div>
  </div>
  <div class="cc-form-row">
   <span id="pc-glass-animations-label" class="cc-caption">{{t('glassAnimationsEnabled')}}</span><button type="button" class="toggle" role="switch" data-setting-key="glassAnimationsEnabled" aria-labelledby="pc-glass-animations-label" :disabled="opticsPaused" :aria-checked="settings.glassAnimationsEnabled!==false" :class="{on:settings.glassAnimationsEnabled!==false}" @click="settings.glassAnimationsEnabled=settings.glassAnimationsEnabled===false"><ControlSwitchThumb :active="settings.glassAnimationsEnabled!==false"/></button>
  </div>
  <p v-if="opticsPaused" class="cc-help" role="status">{{t('glassOpticsInactive')}}</p>
 </SettingsGroup>
 <details class="settings-block">
  <summary class="settings-sec-title" data-setting-key="customSchemeEnabled">{{t('customSchemeEnabled')}}</summary>
  <div class="cc-form-row"><div class="cc-caption-stack"><span id="pc-custom-scheme-label">{{t('customSchemeEnabled')}}</span><p class="cc-help">{{t('customSchemeHelp')}}</p></div>
   <button type="button" class="toggle" role="switch" aria-labelledby="pc-custom-scheme-label" :aria-checked="!!settings.customSchemeEnabled" :class="{on:settings.customSchemeEnabled}" @click="settings.customSchemeEnabled=!settings.customSchemeEnabled"><ControlSwitchThumb :active="!!settings.customSchemeEnabled"/></button>
  </div>
  <template>
   <div v-for="key in colors" :key="key" class="cc-form-row" :data-setting-key="key"><span class="cc-caption">{{t(key)}}</span><div class="pc-scheme-color"><ControlColorPicker v-model="settings[key]" :lang="lang" :label="t(key)"/><ControlAccentHex v-model="settings[key]" :lang="lang" :label="t(key)+' HEX'"/></div></div>
  </template>
 </details>
 <SettingsGroup :label="lang==='ru'?'Геометрия и материалы':'Geometry and materials'" :reset-keys="['windowCornerRadius','glassGlintsEnabled']" show-label>
  <div class="cc-form-row" data-setting-key="glassGlintsEnabled"><div class="pc-help-label"><span id="pc-glints-label">{{t('glassGlintsEnabled')}}</span><ContextHelp topic="glassGlintsEnabled" :lang="lang"/></div><button type="button" class="toggle" role="switch" aria-labelledby="pc-glints-label" :aria-checked="settings.glassGlintsEnabled!==false" :class="{on:settings.glassGlintsEnabled!==false}" @click="settings.glassGlintsEnabled=settings.glassGlintsEnabled===false"><ControlSwitchThumb :active="settings.glassGlintsEnabled!==false"/></button></div>
  <div class="cc-form-row"><label for="pc-window-radius" class="cc-caption">{{t('windowCornerRadius')}}</label><div class="cc-field cc-blur-field pc-appearance-range"><input id="pc-window-radius" data-setting-key="windowCornerRadius" class="cc-edge-range" type="range" min="8" max="40" step="1" :value="settings.windowCornerRadius" :aria-valuetext="t('immersiveBlurUnit',{value:settings.windowCornerRadius})" @input="settings.windowCornerRadius=Number($event.currentTarget.value)"/><div class="pc-number-unit"><input class="input" type="number" min="8" max="40" step="1" :value="settings.windowCornerRadius" :aria-label="t('windowCornerRadius')" @blur="commit($event,'windowCornerRadius')" @keydown="keyCommit($event,'windowCornerRadius')"/><span>px</span></div><button type="button" class="btn quiet icon sm" :title="t('reset')" :aria-label="t('reset')+': '+t('windowCornerRadius')" @click="reset('windowCornerRadius')"><RotateCcw :size="13"/></button></div></div>
 </SettingsGroup>
 <SettingsGroup :label="t('customBgTitle')" :reset-keys="['customBgBlur','customBgDim']" show-label>
  <div class="pc-wallpaper-row" data-setting-key="customBgTitle">
   <div v-if="pic" class="pc-wallpaper-preview"><img :src="pic" :style="{filter:'blur('+settings.customBgBlur/4+'px) brightness('+(1-settings.customBgDim/100)+')'}" alt=""/></div>
   <div class="pc-wallpaper-copy"><span>{{pic?t('customBgDesc'):t('customBgEmpty')}}</span>
    <p v-if="pic&&settings.theme==='liquid-glass'&&glassAvailable" class="cc-help" role="status">{{t('glassWallpaperPaused')}}</p>
    <div class="pc-wallpaper-actions"><input ref="file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif" hidden @change="choose"/>
     <button type="button" class="btn sm" :disabled="busy" @click="file.click()">{{t(pic?'customBgChange':'customBgPick')}}</button>
     <button v-if="pic||busy" type="button" class="btn quiet sm" @click="clear">{{t('customBgReset')}}</button></div>
    <p v-if="error" class="cc-help" role="alert">{{error}}</p>
   </div>
  </div>
  <div v-for="field in [{key:'customBgBlur',max:24},{key:'customBgDim',max:85}]" :key="field.key" class="cc-form-row"><label :for="'pc-'+field.key" class="cc-caption">{{t(field.key)}}</label><div class="cc-field cc-blur-field pc-appearance-range"><input :id="'pc-'+field.key" :data-setting-key="field.key" class="cc-edge-range" type="range" min="0" :max="field.max" step="1" :value="settings[field.key]" @input="settings[field.key]=Number($event.currentTarget.value)" :aria-valuetext="field.key==='customBgDim'?settings[field.key]+'%':t('immersiveBlurUnit',{value:settings[field.key]})"/><div class="pc-number-unit"><input class="input" type="number" min="0" :max="field.max" step="1" :value="settings[field.key]" :aria-label="t(field.key)" @blur="commit($event,field.key)" @keydown="keyCommit($event,field.key)"/><span>{{field.key==='customBgDim'?'%':'px'}}</span></div><button type="button" class="btn quiet icon sm" :title="t('reset')" :aria-label="t('reset')+': '+t(field.key)" @click="reset(field.key)"><RotateCcw :size="13"/></button></div></div>
 </SettingsGroup>
 <SettingsGroup :label="t('appearanceReading')" :reset-keys="['textSize','interfaceDensity']" show-label>
  <div class="cc-form-row"><label for="pc-text-size" class="cc-caption">{{t('textSize')}}</label><ControlSelect id="pc-text-size" setting-key="textSize" :label="t('textSize')" v-model="settings.textSize" :options="[90,100,110,120].map(value=>({value,label:value+'%'}))"/></div>
  <div class="cc-form-row"><label for="pc-density" class="cc-caption">{{t('interfaceDensity')}}</label><ControlSelect id="pc-density" setting-key="interfaceDensity" :label="t('interfaceDensity')" v-model="settings.interfaceDensity" :options="[{value:'compact',label:t('densityCompact')},{value:'normal',label:t('densityNormal')},{value:'comfortable',label:t('densityComfortable')}]"/></div>
 </SettingsGroup>
</template>
<style scoped>
.pc-appearance-range{gap:.35rem;flex-wrap:wrap;justify-content:flex-end;max-width:65%}.pc-appearance-range .cc-edge-range{flex:1 1 4.5rem;min-width:3rem;max-width:7rem}.pc-number-unit{display:flex;align-items:center;gap:.22rem;flex:none;color:var(--pc-ink-muted);font:var(--pc-type-meta);font-variant-numeric:tabular-nums}.pc-number-unit .input{width:3.35rem;text-align:right;padding-inline:.35rem;appearance:textfield}.pc-number-unit input::-webkit-inner-spin-button,.pc-number-unit input::-webkit-outer-spin-button{appearance:none;margin:0}.pc-scheme-color,.pc-wallpaper-actions{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap}
.pc-wallpaper-row{display:flex;align-items:center;gap:.75rem;padding:.7rem 0;min-width:0}
.pc-wallpaper-preview{width:7.5rem;aspect-ratio:16/9;overflow:hidden;border:1px solid var(--pc-stroke-subtle);border-radius:var(--pc-radius-group);flex:none}
.pc-wallpaper-preview img{width:100%;height:100%;display:block;object-fit:cover}
.pc-wallpaper-copy{min-width:0;display:grid;gap:.4rem;font:var(--pc-type-meta);color:var(--pc-ink-muted)}
@media(max-width:600px){.pc-wallpaper-row{align-items:flex-start;flex-wrap:wrap}.pc-wallpaper-preview{width:min(7.5rem,100%)}}
</style>
