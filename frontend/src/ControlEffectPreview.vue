<script setup>
// Explicit opt-in sampler of the real engines. No live accounts, files,
// commands, launch operations, timers or additional effect implementations.
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue'
import {CheckCircle2,Play,RotateCcw} from 'lucide-vue-next'
import AnimatedCount from './AnimatedCount.vue'
import DynamicHalftone from './DynamicHalftone.vue'
import MorphImage from './MorphImage.vue'
import GlassLens from './GlassLens.vue'
import ControlSelect from './ControlSelect.vue'
import {reconcileMotionRows,disposeMotionContainer,playLightBurst,cancelInteraction,playQuickAperture,revealQuickDestination,cancelQuickAperture} from './interactionMotion.js'
import {measureMorphTarget} from './quickAperture.js'

const p=defineProps({settings:{type:Object,required:true},lang:{type:String,required:true}})
const txt=(ru,en)=>p.lang==='ru'?ru:en
const mode=ref('motion'),count=ref(1024),rows=ref([0,1,2]),sampleRows=ref(null),trigger=ref(null),scroll=ref(null)
const stage=ref(null),origin=ref(null),destination=ref(null),expanded=ref(false),imageIndex=ref(0),artRevision=ref(0)
const options=computed(()=>[
 ['motion',txt('Движение и свет','Motion and light')],
 ['blur-content',txt('Размытие содержимого','Content blur')],
 ['blur-sidebar',txt('Размытие боковой панели','Sidebar blur')],
 ['blur-settings',txt('Размытие настроек','Settings blur')],
 ['graphics',txt('Динамическая графика','Dynamic graphic')],
 ['image',txt('Смена изображений','Image transition')],
 ['glass',txt('Стеклянный эффект','Glass effect')],
 ['aperture',txt('Трансформация интерфейса','Interface transformation')]
].map(([value,label])=>({value,label})))
const blurMode=computed(()=>mode.value.startsWith('blur-'))
const blurScope=computed(()=>mode.value.substring(5))
const effectiveMotion=computed(()=>{void p.settings.motion;return document.documentElement.dataset.motion||'off'})
const optical=computed(()=>p.settings.liquidGlassEnabled!==false&&p.settings.theme==='liquid-glass'&&document.documentElement.dataset.glass==='full')
const assets=[
 '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="128"><rect width="300" height="128" fill="#283245"/><path d="M0 113 Q75 22 150 66 T300 26V128H0Z" fill="#5a90a9"/><circle cx="226" cy="33" r="20" fill="#dfcf9a"/></svg>',
 '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="128"><rect width="300" height="128" fill="#3a3042"/><path d="M0 74 Q75 4 150 86 T300 44V128H0Z" fill="#bd8373"/><circle cx="73" cy="32" r="27" fill="#c6a9c7"/></svg>'
].map(s=>'data:image/svg+xml,'+encodeURIComponent(s))
const rowText=i=>[txt('Первая сборка','First instance'),txt('Библиотека','Library'),txt('Поиск контента','Discover content')][i]
const description=computed(()=>blurMode.value?txt('Прокрутите образец: края размываются настоящим фильтром.','Scroll the sample: its edges use the actual optical filter.'):
 mode.value==='graphics'?txt('Перемещайте курсор по образцу. Рендеринг существует только пока открыт предпросмотр.','Move the pointer over the sample. Rendering exists only while this preview is open.'):
 mode.value==='image'?txt('Смените два встроенных тестовых изображения.','Switch between the two built-in sample images.'):
 mode.value==='glass'?txt('Оптическая линза доступна в стеклянной теме; её можно проверить курсором.','The optical lens is available with the Glass theme; move the pointer over it.'):
 mode.value==='aperture'?txt('Попробуйте локальную трансформацию без открытия настоящего окна.','Try a local transformation without opening a native window.'):
 txt('Повторите изменение числа, перестановку строк и световой акцент.','Replay a number change, row reorder and light accent.'))
watch(sampleRows,(next,old)=>{if(old)disposeMotionContainer(old);if(next)reconcileMotionRows(next,{structural:true})},{flush:'post'})
watch(rows,()=>{if(sampleRows.value)reconcileMotionRows(sampleRows.value,{structural:true})},{flush:'post'})
watch(mode,async()=>{if(stage.value)cancelQuickAperture(stage.value);expanded.value=false;await nextTick();if(blurMode.value&&scroll.value)scroll.value.scrollTop=42},{flush:'pre'})
async function demonstrate(){
 if(mode.value==='motion'){
   count.value=count.value===1024?2048:1024;rows.value=[...rows.value.slice(1),rows.value[0]];playLightBurst(trigger.value)
 }else if(blurMode.value&&scroll.value){
   const el=scroll.value;el.scrollTo({top:el.scrollTop>0?0:Math.min(50,el.scrollHeight-el.clientHeight),behavior:'instant'})
 }else if(mode.value==='image')imageIndex.value=1-imageIndex.value
 else if(mode.value==='aperture'&&stage.value&&origin.value){
   cancelQuickAperture(stage.value);expanded.value=false;await nextTick()
   const anchor=measureMorphTarget(stage.value,origin.value,'library')
   expanded.value=true;await nextTick()
   if(anchor&&destination.value&&playQuickAperture(stage.value,anchor,{target:measureMorphTarget(stage.value,destination.value,'library')}))revealQuickDestination(stage.value,destination.value)
 }else if(mode.value==='graphics')artRevision.value++
}
onBeforeUnmount(()=>{if(sampleRows.value)disposeMotionContainer(sampleRows.value);if(stage.value)cancelQuickAperture(stage.value);cancelInteraction(trigger.value)})
</script>
<template>
 <div class="pc-effect-preview-box" data-pc-effect-preview>
  <div class="pc-effect-preview-tools">
    <ControlSelect id="pc-effect-preview-mode" :label="txt('Эффект в предпросмотре','Preview effect')" v-model="mode" :options="options"/>
    <button v-if="mode!=='glass'" ref="trigger" class="btn quiet sm pc-effect-replay" data-pc-feedback type="button" :aria-label="txt('Повторить демонстрацию','Replay demonstration')" @click="demonstrate">
      <RotateCcw :size="14" aria-hidden="true"/>{{txt('Повторить','Replay')}}
    </button>
  </div>
  <div v-if="mode==='motion'" class="pc-effect-preview-stage pc-effect-motion-stage" data-pc-glass-reactive>
    <div class="pc-effect-number"><CheckCircle2 :size="18" aria-hidden="true"/><AnimatedCount :value="count" :lang="lang" :reserve-digits="4" roll/><span>{{txt('операций','operations')}}</span></div>
    <div ref="sampleRows" class="pc-effect-sample-rows">
     <div v-for="i in rows" :key="i" :data-motion-key="'preview-'+i" class="pc-effect-demo-row"><i :style="{background:['var(--color-brand)','#63a6e5','#a17cc6'][i]}"/>{{rowText(i)}}</div>
    </div>
  </div>
  <div v-else-if="blurMode" class="pc-effect-preview-stage pc-effect-blur-stage">
   <div ref="scroll" data-pc-edge-preview data-pc-immersive-scroll :data-pc-edge-scope="blurScope" class="pc-effect-preview-scroll" tabindex="0" role="region" :aria-label="txt('Образец прокрутки','Scroll sample')">
    <div v-for="i in 8" :key="i" class="pc-effect-demo-row"><i :style="{background:['var(--color-brand)','#63a6e5','#a17cc6'][i%3]}"/>{{rowText(i%3)}} <small>{{(i+1)*16}} MB</small></div>
   </div>
  </div>
  <div v-else-if="mode==='graphics'" class="pc-effect-preview-stage pc-effect-art-stage">
    <DynamicHalftone v-if="settings.ditherEnabled!==false" :key="artRevision" visible/>
    <span class="pc-effect-art-label" data-pc-halftone-shield>{{txt('Динамическая графика','Dynamic graphic')}}</span>
  </div>
  <div v-else-if="mode==='image'" class="pc-effect-preview-stage pc-effect-image-stage">
    <MorphImage :src="assets[imageIndex]" :alt="txt('Тестовый пейзаж','Sample landscape')" fit="cover" :motion="effectiveMotion" :paused="false"/>
  </div>
  <div v-else-if="mode==='glass'" class="pc-effect-preview-stage pc-effect-glass-stage">
    <div aria-hidden="true" class="pc-effect-glass-sample"></div>
    <div class="pc-effect-glass-overlay" data-pc-glass-reactive>
      <GlassLens v-if="optical" />
      <span>{{optical?txt('Стеклянный материал','Glass material'):txt('Обычный материал','Solid material')}}</span>
    </div>
  </div>
  <div v-else ref="stage" class="pc-effect-preview-stage pc-effect-aperture-stage">
    <button ref="origin" class="btn quiet sm" type="button" @click="demonstrate"><Play :size="14" aria-hidden="true"/>{{txt('Открыть','Open')}}</button>
    <div v-if="expanded" ref="destination" class="pc-effect-aperture-content" data-pc-edge-exempt>
      <span class="pc-effect-aperture-title">{{txt('Представление','View')}}</span>
      <div class="pc-effect-demo-row"><i style="background:var(--color-brand)"/>{{txt('Переход завершён','View opened')}}</div>
    </div>
  </div>
  <p class="cc-help pc-effect-preview-help">{{description}}</p>
 </div>
</template>
<style>
.pc-effect-preview-box{display:grid;min-width:0;gap:.45rem}
.pc-effect-preview-tools{display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap}
.pc-effect-preview-tools .cc-select-trigger{max-width:100%;flex:1}
.pc-effect-preview-tools .pc-effect-replay{flex:none}
.pc-effect-preview-stage{min-width:0;position:relative;isolation:isolate;overflow:hidden;height:7.25rem;border-radius:var(--pc-radius-group,.625rem);background:var(--pc-solid-base,var(--pc-stage));box-shadow:inset 0 0 0 1px var(--pc-stroke-subtle,transparent)}
.pc-effect-motion-stage{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr);align-items:center;padding:.5rem;gap:.5rem}
.pc-effect-number{display:grid;justify-items:center;gap:.22rem;min-width:0;color:var(--pc-ink)}
.pc-effect-number svg{color:var(--color-brand)}.pc-effect-number .pc-animated-count{font:var(--pc-type-inspector,600 22px/1.2 var(--pc-font-ui))}
.pc-effect-number>span:last-child{font-size:.72rem;color:var(--pc-ink-muted)}
.pc-effect-sample-rows{display:grid;gap:.18rem;min-width:0}
.pc-effect-demo-row{display:flex;align-items:center;gap:.42rem;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:.26rem .46rem;border-radius:var(--pc-radius-control);font:var(--pc-type-meta);background:var(--pc-fill-hover)}
.pc-effect-demo-row i{width:.68rem;height:.68rem;border-radius:.2rem;flex:none}.pc-effect-demo-row small{margin-left:auto;color:var(--pc-ink-muted);flex:none}
.pc-effect-preview-scroll{height:100%;min-height:0;overflow:auto;scrollbar-width:thin;padding:.32rem .5rem;display:grid;grid-auto-rows:minmax(1.75rem,max-content);align-content:start;gap:.25rem}
.pc-effect-art-stage,.pc-effect-aperture-stage,.pc-effect-glass-stage{display:grid;place-items:center}
.pc-effect-art-label{z-index:2;position:relative;padding:.35rem .7rem;border-radius:var(--pc-radius-control);background:var(--pc-solid-base);color:var(--pc-ink);font:var(--pc-type-meta)}
.pc-effect-image-stage .pc-morph-image{width:100%;height:100%}
.pc-effect-glass-sample{position:absolute;inset:0;background:linear-gradient(125deg,#4b6c8c 0 28%,#aa8294 28% 52%,#5f7c74 52% 74%,#c2af82 74%);opacity:.75}
.pc-effect-glass-overlay{position:relative;width:min(78%,14rem);min-height:3rem;padding:.5rem;display:grid;place-items:center;border-radius:var(--pc-radius-popover);background:var(--pc-solid-stage);border:1px solid var(--pc-stroke-subtle)}
.pc-effect-glass-overlay:has(.glass-lens){background:color-mix(in srgb,var(--pc-solid-stage) 30%,transparent)}
.pc-effect-glass-overlay>span{position:relative;z-index:2;color:var(--pc-ink);font:var(--pc-type-meta)}
.pc-effect-aperture-content{position:absolute;inset:.4rem;padding:.45rem;display:grid;align-content:center;gap:.35rem;border-radius:var(--pc-radius-group);background:var(--pc-solid-panel)}
.pc-effect-aperture-title{font:var(--pc-type-row);color:var(--pc-ink)}
.pc-effect-preview-help{min-height:1.55rem}
</style>
