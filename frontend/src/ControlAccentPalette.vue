<script setup>
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {Check,RotateCcw,Star,Image as ImageIcon} from 'lucide-vue-next'
import ControlColorPicker from './ControlColorPicker.vue'
import ControlAccentHex from './ControlAccentHex.vue'
import {colorInk,normalizeHex} from './controlColor.js'
import {savedWallpaper} from './savedWallpaper.js'
import {ACCENT_RECENT_LIMIT,ACCENT_FAVORITE_LIMIT,normalizeAccentCollection,rememberAccent,toggleFavoriteAccent,parseRgb,formatRgb,accentFromWallpaper} from './accentPaletteControls.js'
const p=defineProps({settings:Object,defaults:Object,lang:String,t:Function,presets:{type:Array,default:()=>[]},resetRevision:Number})
const ru=computed(()=>p.lang==='ru')
const tr=(a,b)=>ru.value?a:b
const current=computed(()=>normalizeHex(p.settings.accentColor)||p.defaults.accentColor)
const presetColors=computed(()=>normalizeAccentCollection([p.defaults.accentColor,...p.presets],16))
const recent=computed(()=>normalizeAccentCollection(p.settings.accentRecentColors,ACCENT_RECENT_LIMIT))
const favorites=computed(()=>normalizeAccentCollection(p.settings.accentFavoriteColors,ACCENT_FAVORITE_LIMIT))
const wallpaper=computed(()=>savedWallpaper(p.settings.customBg))
const rgb=ref(formatRgb(current.value)),rgbError=ref(false),hexReset=ref(0),working=ref(false),artError=ref('')
let generation=0
function name(col){
 if(col===p.defaults.accentColor)return tr('Акцент по умолчанию','Default accent')+' · '+col
 const names={'#1bd96a':['Зелёный','Green'],'#4f9cff':['Синий','Blue'],'#c78aff':['Фиолетовый','Purple'],'#ffa347':['Оранжевый','Orange'],'#ff496e':['Розовый','Pink'],'#22d3ee':['Бирюзовый','Cyan']}
 return (names[col]?.[ru.value?0:1]||tr('Акцент','Accent'))+' · '+col
}
function select(color){
 const c=normalizeHex(color);if(!c)return
 p.settings.accentColor=c
 p.settings.accentRecentColors=rememberAccent(recent.value,c)
}
function reset(){select(p.defaults.accentColor);++hexReset.value}
function commitRgb(){
 const color=parseRgb(rgb.value);rgbError.value=!color
 if(color){select(color);rgb.value=formatRgb(color)}
}
function rgbKey(e){
 if(e.isComposing)return
 if(e.key==='Enter'){e.preventDefault();e.stopPropagation();commitRgb()}
 else if(e.key==='Escape'&&(rgbError.value||rgb.value!==formatRgb(current.value))){e.preventDefault();e.stopPropagation();rgb.value=formatRgb(current.value);rgbError.value=false}
}
function toggle(){p.settings.accentFavoriteColors=toggleFavoriteAccent(favorites.value,current.value)}
watch(current,n=>{if(parseRgb(rgb.value)!==n){rgb.value=formatRgb(n);rgbError.value=false}})
watch(()=>p.resetRevision,()=>{++hexReset.value;rgb.value=formatRgb(current.value);rgbError.value=false})
watch(wallpaper,()=>{++generation;working.value=false;artError.value=''})
async function fromPhoto(){
 const pic=wallpaper.value;if(!pic||working.value)return
 const g=++generation;working.value=true;artError.value=''
 try{const c=await accentFromWallpaper(pic);if(g!==generation)return;if(c)select(c);else artError.value=tr('Не удалось выделить цвет из изображения.','No usable color was found in the image.')}
 catch{if(g===generation)artError.value=tr('Не удалось прочитать изображение.','Could not read the image.')}
 finally{if(g===generation)working.value=false}
}
onBeforeUnmount(()=>++generation)
</script>
<template>
 <div class="settings-block cc-option pc-accent-main" data-setting-key="accentColorLabel">
  <div class="settings-sec-title">{{t('accentColorLabel')}}</div>
  <div class="accent-dots">
   <button v-for="col in presetColors" :key="col" type="button" class="accent-dot" :aria-label="name(col)" :title="name(col)" :aria-pressed="current===col" :style="{background:col,color:colorInk(col)}" @click="select(col)"><Check v-if="current===col" :size="14" aria-hidden="true"/></button>
   <ControlColorPicker :model-value="current" :lang="lang" :label="t('accentColorLabel')" :active="!presetColors.includes(current)" @update:model-value="select"/>
   <ControlAccentHex :model-value="current" :lang="lang" :reset-revision="hexReset" @update:model-value="select"/>
   <button type="button" class="btn quiet icon sm" :title="t('accentReset')" :aria-label="t('accentReset')" @click="reset"><RotateCcw :size="15" aria-hidden="true"/></button>
  </div>
 </div>
 <details class="pc-accent-extra" data-setting-key="accentColorDetails">
  <summary class="settings-sec-title">{{tr('Палитра и избранное','Palette and favorites')}}</summary>
  <div class="cc-form-row"><span class="cc-caption">{{tr('Ввод RGB','RGB input')}}</span><div class="pc-accent-rgb"><input class="input" type="text" inputmode="text" spellcheck="false" maxlength="24" :aria-label="tr('RGB: красный, зелёный, синий','RGB: red, green, blue')" :aria-invalid="rgbError" v-model="rgb" @blur="commitRgb" @keydown="rgbKey"/><small v-if="rgbError" role="alert">{{tr('Три числа от 0 до 255','Three numbers from 0 to 255')}}</small></div></div>
  <div class="cc-form-row"><span class="cc-caption">{{tr('Недавние цвета','Recent colors')}}</span><div class="accent-dots pc-accent-collection"><button v-for="col in recent" :key="col" type="button" class="accent-dot" :style="{background:col,color:colorInk(col)}" :title="col" :aria-label="col" :aria-pressed="current===col" @click="select(col)"><Check v-if="current===col" :size="13"/></button><span v-if="!recent.length" class="cc-help">{{tr('Пока нет','None yet')}}</span></div></div>
  <div class="cc-form-row"><span class="cc-caption">{{tr('Избранные цвета','Favorite colors')}}</span><div class="accent-dots pc-accent-collection"><button v-for="col in favorites" :key="col" type="button" class="accent-dot" :style="{background:col,color:colorInk(col)}" :title="col" :aria-label="col" :aria-pressed="current===col" @click="select(col)"><Check v-if="current===col" :size="13"/></button><button type="button" class="btn quiet icon sm" :title="favorites.includes(current)?tr('Убрать текущий цвет из избранного','Remove current color from favorites'):tr('Добавить текущий цвет в избранное','Save current color as favorite')" :aria-label="favorites.includes(current)?tr('Убрать текущий цвет из избранного','Remove current color from favorites'):tr('Добавить текущий цвет в избранное','Save current color as favorite')" :aria-pressed="favorites.includes(current)" @click="toggle"><Star :size="15" :fill="favorites.includes(current)?'currentColor':'none'"/></button></div></div>
  <div class="cc-form-row"><div class="cc-caption-stack"><span>{{tr('Акцент из фона','Accent from wallpaper')}}</span><p class="cc-help">{{wallpaper?tr('Подобрать преобладающий цвет изображения.','Pick the dominant color of the image.'):tr('Сначала выберите фоновое изображение.','Choose a background image first.')}}</p><p v-if="artError" role="alert" class="cc-help">{{artError}}</p></div><button type="button" class="btn sm" :disabled="!wallpaper||working" @click="fromPhoto"><ImageIcon :size="14" aria-hidden="true"/>{{working?tr('Поиск…','Sampling…'):tr('Подобрать','Pick color')}}</button></div>
 </details>
</template>
<style scoped>
.pc-accent-main .accent-dots{flex-wrap:wrap}.pc-accent-extra{padding-block:.58rem}.pc-accent-extra>summary{cursor:pointer;line-height:1.45}.pc-accent-extra[open]>summary{margin-bottom:.28rem}.pc-accent-extra .cc-form-row+.cc-form-row{border-top:1px solid var(--cc-line)}
.pc-accent-collection{display:flex;justify-content:flex-end;align-items:center;gap:.45rem;min-width:0;max-width:65%;flex-wrap:wrap}
.pc-accent-collection .accent-dot{width:1.35rem;height:1.35rem;flex:none;padding:0;border:0;box-shadow:inset 0 0 0 1px #0002}
.pc-accent-collection .accent-dot[aria-pressed=true]{outline:2px solid var(--pc-selection-mark);outline-offset:2px}
.pc-accent-rgb{width:10rem;max-width:60%;min-width:0;display:grid;gap:.2rem}
.pc-accent-rgb input{width:100%;font-variant-numeric:tabular-nums}
.pc-accent-rgb small{font:var(--pc-type-group);color:var(--pc-danger-ink)}
.pc-accent-extra :is(button,input):focus-visible{outline:2px solid var(--pc-focus-visible);outline-offset:2px}
</style>
