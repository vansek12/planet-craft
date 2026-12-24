<script setup>
import {computed,ref} from 'vue'
import {RotateCcw} from 'lucide-vue-next'
import {motions} from './preferences.js'
import {scrollEdgeRadius} from './scrollEdges.js'
import {effectPresetPatch} from './effectPresets.js'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import ControlEffectPreview from './ControlEffectPreview.vue'

const p=defineProps({settings:{type:Object,required:true},lang:{type:String,required:true},t:{type:Function,required:true}})
const txt=(ru,en)=>p.lang==='ru'?ru:en
const tr=(key,ru,en)=>{const s=p.t(key);return !s||s===key?txt(ru,en):s}
const previewOpen=ref(false)
const presets=computed(()=>[
 ['minimal',txt('Минимальный','Minimal')],['balanced',txt('Сбалансированный','Balanced')],
 ['cinematic',txt('Кинематографический','Cinematic')],['none',txt('Без эффектов','No effects')],['custom',txt('Пользовательский','Custom')]
].map(([value,label])=>({value,label})))
const field=(key,ru,en,helpRu,helpEn)=>({key,label:txt(ru,en),help:txt(helpRu,helpEn)})
const materialFields=computed(()=>[
 field('liquidGlassEnabled','Стеклянный эффект','Glass effect','Liquid Glass — оптический материал плавающих панелей. Зависит от темы и поддержки Windows.','Liquid Glass on floating controls, subject to theme and Windows support.'),
 field('gradualBlurEnabled','Прогрессивное размытие','Progressive blur','Gradual Blur — плавное размытие прокручиваемого текста и изображений по краям. Независимо от прозрачности окна.','Gradual Blur progressively softens scrolling text and images at edges, independently of window transparency.')
])
const groups=computed(()=>[
 {label:txt('Графика и освещение','Graphics and lighting'),fields:[
  field('ditherEnabled','Динамическая графика','Dynamic graphic','Dynamic Halftone — живой фон карточки последней сборки. Использует GPU, останавливается в скрытом окне.','Dynamic Halftone on the last-played card uses the GPU and stops when the window is hidden.'),
  field('lightBurstEnabled','Спектральная подсветка','Spectral highlight','Light Burst — короткий акцент при успешном завершении операции.','Light Burst briefly highlights a successfully completed operation.'),
  field('chromaticGlowEnabled','Подсветка кнопки «Играть»','Play button glow','Chromatic Glow — цветной свет под кнопкой запуска.','Chromatic Glow adds colored light beneath Play.')
 ]},
 {label:txt('Переходы между представлениями','View transitions'),fields:[
  field('apertureEnabled','Трансформация интерфейса','Interface transformation','Aperture Reveal — раскрытие представления из исходного элемента.','Aperture Reveal opens the next view from its originating element.'),
  field('animatedListEnabled','Анимации списков','List animations','Animated List — появление и перестановка элементов.','Animated List animates items entering and reordering.'),
  field('animatedCountEnabled','Анимации чисел','Number animations','Animated Count — плавное обновление показателей и прогресса.','Animated Count updates numbers and progress smoothly.'),
  field('morphImageEnabled','Плавная смена изображений','Smooth image transitions','MorphImage — переходы между изображениями и снимками.','MorphImage transitions between backgrounds and screenshots.')
 ]},
 {label:txt('Интерактивные эффекты','Interactive effects'),fields:[
  field('cursorReactionEnabled','Реакции на курсор','Cursor reactions','Мягкий визуальный отклик интерактивных поверхностей.','Subtle response from interactive surfaces.'),
  field('staggeredMenuEnabled','Анимация меню действий','Action menu animation','Последовательное раскрытие команд.','Staggered command reveal.')
 ]}
])
const ranges=computed(()=>[
 {key:'effectSpeed',id:'cc-effect-speed',min:.5,max:1.5,step:.05,unit:'×',label:tr('effectSpeed','Скорость анимаций','Animation speed'),help:txt('Выше значение — быстрее переходы.','Higher values make transitions faster.')},
 {key:'effectIntensity',id:'cc-effect-intensity',min:.5,max:1.5,step:.05,unit:'×',label:tr('effectIntensity','Интенсивность эффектов','Effect intensity'),help:txt('Выраженность движения и бликов без изменения размера текста.','Motion amplitude and highlights, not text size.')},
])
const blurFields=computed(()=>[
 {key:'immersiveBlurDepth',id:'cc-immersive-blur-depth',min:64,max:100,step:1,label:tr('immersiveBlurDepth','Высота размытия','Blur depth'),help:txt('Общая глубина области от края внутрь содержимого.','Shared depth of the edge effect.')},
 {key:'immersiveBlurStrength',id:'cc-immersive-blur-strength',min:24,max:32,step:1,label:txt('Размытие содержимого','Content blur'),help:txt('Списки, библиотека и каталог.','Lists, library and catalog.')},
 {key:'immersiveBlurSidebarStrength',id:'cc-immersive-blur-sidebar-strength',min:0,max:32,step:1,label:tr('immersiveBlurSidebarStrength','Размытие боковой панели','Sidebar blur'),help:txt('Мягкая кромка в пределах одной строки навигации. 0 — без размытия.','A soft edge within one navigation row. 0 disables it.')},
 {key:'immersiveBlurSettingsStrength',id:'cc-immersive-blur-settings-strength',min:0,max:32,step:1,label:tr('immersiveBlurSettingsStrength','Размытие настроек','Settings blur'),help:txt('В компактном окне автоматически мягче; указан максимальный радиус. 0 — без размытия.','Automatically softer in a compact window; the value is the maximum radius. 0 disables it.')}
])
const balanced=effectPresetPatch('balanced')
const valueOf=field=>p.settings[field.key]??balanced[field.key]
function change(key,value){
 if(p.settings[key]===value)return
 p.settings[key]=value;p.settings.effectsPreset='custom'
}
function reset(key){change(key,balanced[key])}
function preset(name){const patch=effectPresetPatch(name);if(!patch)return;const {effectsPreset,...values}=patch;Object.assign(p.settings,values);p.settings.effectsPreset=effectsPreset}
const decimal=value=>new Intl.NumberFormat(p.lang,{maximumFractionDigits:2}).format(value)
const unit=field=>field.unit==='×'?decimal(valueOf(field))+'×':decimal(field.key==='immersiveBlurSidebarStrength'?scrollEdgeRadius('sidebar',valueOf(field)):valueOf(field))+' '+txt('пкс','px')
const resetLabel=field=>txt('Сбросить ','Reset ')+field.label
function toggle(key){change(key,p.settings[key]===false)}
</script>

<template>
  <SettingsGroup :label="txt('Общий режим анимаций','Animation mode')" show-label :reset-keys="['motion']">
    <div class="cc-form-row">
      <div class="cc-caption-stack"><div class="pc-help-label"><label class="cc-caption bold" for="cc-effects-preset">{{ tr('effectsPreset','Пресет эффектов','Effects preset') }}</label><ContextHelp topic="effectsPreset" :lang="lang"/></div>
        <p class="cc-help">{{ txt('Выбирает согласованный набор настроек. Изменения применяются сразу.','Applies a coordinated set of preferences immediately.') }}</p></div>
      <ControlSelect id="cc-effects-preset" setting-key="effectsPreset" class="cc-field" :label="tr('effectsPreset','Пресет эффектов','Effects preset')" :model-value="settings.effectsPreset" :options="presets" @update:model-value="preset"/>
    </div>
    <div class="cc-form-row">
      <div class="cc-caption-stack"><div class="pc-help-label"><label class="cc-caption bold" for="cc-motion">{{ t('motionTitle') }}</label><ContextHelp topic="motion" :lang="lang"/></div><p class="cc-help">{{ t('motionHelp') }}</p></div>
      <ControlSelect id="cc-motion" setting-key="motionTitle" class="cc-field" :model-value="settings.motion" :label="t('motionTitle')" :options="motions.map(mode=>({value:mode,label:t('motion_'+mode)}))" @update:model-value="change('motion',$event)"/>
    </div>
  </SettingsGroup>
  <SettingsGroup :label="txt('Скорость и интенсивность','Speed and intensity')" show-label :reset-keys="ranges.map(f=>f.key)">
    <div v-for="field in ranges" :key="field.key" class="cc-form-row">
      <div class="cc-caption-stack"><div class="pc-help-label"><label class="cc-caption bold" :for="field.id">{{field.label}}</label><ContextHelp :topic="field.key" :lang="lang"/></div><p class="cc-help" :id="field.id+'-help'">{{field.help}}</p></div>
      <div class="cc-field cc-blur-field pc-effect-range-controls">
        <input :id="field.id" :data-setting-key="field.key" :aria-describedby="field.id+'-help'" :aria-valuetext="unit(field)" class="cc-edge-range" type="range" :min="field.min" :max="field.max" :step="field.step" :value="valueOf(field)" @input="change(field.key,Number($event.currentTarget.value))"/>
        <output class="cc-blur-number" :for="field.id" aria-hidden="true">{{unit(field)}}</output>
        <button type="button" class="btn quiet icon sm pc-effect-reset" :title="resetLabel(field)" :aria-label="resetLabel(field)" :disabled="valueOf(field)===balanced[field.key]" @click="reset(field.key)"><RotateCcw :size="14" aria-hidden="true"/></button>
      </div>
    </div>
  </SettingsGroup>
  <details class="settings-block appearance-tools pc-effects-preview" @toggle="previewOpen=$event.currentTarget.open">
    <summary class="cc-caption bold">{{txt('Предпросмотр эффектов','Effect preview')}}</summary>
    <ControlEffectPreview v-if="previewOpen" :settings="settings" :lang="lang"/>
  </details>
  <SettingsGroup :label="txt('Стеклянные материалы и размытие','Glass and progressive blur')" show-label :reset-keys="[...materialFields.map(f=>f.key),...blurFields.map(f=>f.key)]">
    <div v-for="f in materialFields" :key="f.key" class="cc-form-row pc-effect-switch-row" @click.self="toggle(f.key)">
      <div class="cc-caption-stack pc-effect-switch-label"><div class="pc-help-label"><label :for="'cc-effect-'+f.key" :id="'cc-effect-'+f.key+'-name'" class="cc-caption bold">{{f.label}}</label><ContextHelp :topic="f.key" :lang="lang"/></div><label class="cc-help" :for="'cc-effect-'+f.key">{{f.help}}</label></div>
      <button :id="'cc-effect-'+f.key" :data-setting-key="f.key" role="switch" type="button" class="toggle" :class="{on:settings[f.key]!==false}" :aria-labelledby="'cc-effect-'+f.key+'-name'" :aria-checked="settings[f.key]!==false" @click="toggle(f.key)"><ControlSwitchThumb :active="settings[f.key]!==false"/></button>
    </div>
    <details class="appearance-tools pc-effects-advanced">
      <summary class="cc-caption bold">{{ txt('Расширенные параметры размытия','Advanced blur settings') }}</summary>
      <div v-for="field in blurFields" :key="field.key" class="cc-form-row">
        <div class="cc-caption-stack"><div class="pc-help-label"><label class="cc-caption bold" :for="field.id">{{field.label}}</label><ContextHelp :topic="field.key" :lang="lang"/></div><p class="cc-help" :id="field.id+'-help'">{{field.help}}</p></div>
        <div class="cc-field cc-blur-field pc-effect-range-controls">
          <input :id="field.id" :data-setting-key="field.key" class="cc-edge-range" type="range" :min="field.min" :max="field.max" :step="field.step" :value="valueOf(field)" :aria-describedby="field.id+'-help'" :aria-valuetext="unit(field)" @input="change(field.key,Number($event.currentTarget.value))"/>
          <output class="cc-blur-number" :for="field.id" aria-hidden="true">{{unit(field)}}</output>
          <button type="button" class="btn quiet icon sm pc-effect-reset" :title="resetLabel(field)" :aria-label="resetLabel(field)" :disabled="valueOf(field)===balanced[field.key]" @click="reset(field.key)"><RotateCcw :size="14" aria-hidden="true"/></button>
        </div>
      </div>
    </details>
  </SettingsGroup>
  <SettingsGroup v-for="group in groups" :key="group.label" :label="group.label" show-label :reset-keys="group.fields.map(f=>f.key)">
    <div v-for="f in group.fields" :key="f.key" class="cc-form-row pc-effect-switch-row" @click.self="toggle(f.key)">
      <div class="cc-caption-stack pc-effect-switch-label"><div class="pc-help-label"><label :for="'cc-effect-'+f.key" :id="'cc-effect-'+f.key+'-name'" class="cc-caption bold">{{f.label}}</label><ContextHelp :topic="f.key" :lang="lang"/></div><label class="cc-help" :for="'cc-effect-'+f.key">{{f.help}}</label></div>
      <button :id="'cc-effect-'+f.key" :data-setting-key="f.key" role="switch" type="button" class="toggle" :class="{on:settings[f.key]!==false}" :aria-labelledby="'cc-effect-'+f.key+'-name'" :aria-checked="settings[f.key]!==false" @click="toggle(f.key)"><ControlSwitchThumb :active="settings[f.key]!==false"/></button>
    </div>
  </SettingsGroup>
  <p class="cc-help pc-effect-performance">{{txt('Ограничения анимаций Windows имеют приоритет. Во время игры и в скрытом окне лаунчер останавливает ненужную графику; при нехватке графических возможностей прогрессивное размытие упрощается.','Windows animation preferences take priority. While Minecraft is running or this window is hidden, decorative rendering is stopped; progressive blur uses a simpler fallback only when graphics resources are constrained.')}}</p>
</template>
<style>
.pc-effect-switch-label{display:flex;flex-direction:column;cursor:pointer;min-width:0}
.pc-effect-switch-label .cc-help{display:block}
.pc-effect-range-controls{gap:.42rem}
.pc-effect-range-controls .pc-effect-reset{flex:none;width:1.7rem;height:1.7rem;min-height:1.7rem;padding:0}
.pc-effect-range-controls .cc-blur-number{min-inline-size:3.3rem;font-variant-numeric:tabular-nums}
.pc-effects-advanced{padding:.52rem .04rem;min-width:0}
.pc-effects-advanced .cc-form-row+.cc-form-row{border-block-start:1px solid var(--cc-line)}
.pc-effects-advanced .cc-form-row {min-width:0}
.pc-effects-advanced .cc-field {flex:none}
.pc-effect-performance{margin:.5rem .3rem .8rem}
@container settings-detail (max-width:25rem){
 .pc-effect-range-controls .cc-edge-range{max-inline-size:min(6rem,30cqi)}
}
</style>
