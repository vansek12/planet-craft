<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {RefreshCw} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import {benchmarkRecommendations} from './benchmarkPresentation.js'
import './performanceBenchmark.css'
const p=defineProps({instance:Object,lang:{type:String,default:'en'},tauri:Boolean,invoke:Function,hardware:Object,effectiveConfig:Object,currentProfile:[String,Object],applyRecommendation:Function,t:Function})
const tx=(ru,en)=>p.lang==='ru'?ru:en
const expert=computed(()=>p.effectiveConfig?.policy?.ui_mode==='expert')
const plainText=text=>expert.value||typeof text!=='string'?text:text
 .replace(/\bXmx\b/g,tx('Лимит памяти','Memory limit'))
 .replace(/лимит heap\b/gi,'лимит памяти')
 .replace(/\bheap limit\b/gi,'memory limit')
 .replace(/\bheap\b/gi,tx('лимит памяти','memory limit'))
 .replace(/\bJVM\b/g,'Java')
 .replace(/\bGC\b/g,tx('очистки памяти','memory cleanup'))
const data=ref(null),loading=ref(false),error=ref(false)
let generation=0,disposed=false
async function refresh(){
 const id=p.instance?.id,seq=++generation;data.value=null;error.value=false
 if(!id||!(p.tauri||window.__TAURI__?.core?.invoke))return
 loading.value=true
 try{const response=await (p.invoke?p.invoke('benchmark_diagnostics',{instanceId:id}):window.__TAURI__.core.invoke('benchmark_diagnostics',{instanceId:id}));if(!disposed&&seq===generation)data.value=response}
 catch{if(!disposed&&seq===generation)error.value=true}
 finally{if(seq===generation)loading.value=false}
}
watch(()=>p.instance?.id,refresh,{immediate:true})
onBeforeUnmount(()=>{disposed=true;++generation})
const recommendations=computed(()=>benchmarkRecommendations({latest:data.value?.latest,options:data.value?.options,hardware:p.hardware,effectiveConfig:p.effectiveConfig},p.lang))
const source=code=>({measured:tx('Измерение','Measurement'),inference:tx('Гипотеза по измерению','Measurement inference'),hardware:tx('Снимок оборудования','Hardware snapshot'),policy:tx('Настройка','Setting'),unavailable:tx('Нет данных','Unavailable'),official:tx('Официальное требование','Official requirement')})[code]
const confidence=code=>({medium:tx('Средняя','Medium'),low:tx('Низкая','Low'),none:tx('Не оценена','Not assessed')})[code]
const optionsNames=computed(()=>({renderDistance:tx('Дальность прорисовки','Render distance'),simulationDistance:tx('Дальность симуляции','Simulation distance'),maxFps:tx('Лимит FPS','FPS limit'),enableVsync:'VSync',fullscreen:tx('Полноэкранный режим','Fullscreen'),graphicsMode:tx('Графика','Graphics'),graphics:tx('Графика','Graphics'),particles:tx('Частицы','Particles'),clouds:tx('Облака','Clouds'),guiScale:tx('Масштаб GUI','GUI scale'),mipmapLevels:'Mipmap',fancyGraphics:tx('Качественная графика','Fancy graphics')}))
const value=v=>typeof v==='boolean'?(v?tx('Вкл.','On'):tx('Выкл.','Off')):String(v)
</script>
<template>
 <div class="cp-benchmark" data-performance-diagnostics>
  <SettingsGroup :label="tx('Диагностика','Diagnostics')" show-label>
   <div class="cp-bench-body">
    <div class="row space-between"><strong>{{instance?.name||tx('Выбери сборку','Choose an instance')}}</strong><ContextHelp topic="diagnostics" :lang="lang"/><button class="btn icon quiet sm" type="button" :aria-label="tx('Обновить диагностику','Refresh diagnostics')" :disabled="loading" @click="refresh"><RefreshCw :size="14"/></button></div>
    <p v-if="error" class="cp-bench-error" role="alert">{{tx('Диагностика недоступна; данные не заменены предположениями.','Diagnostics unavailable; data is not replaced with guesses.')}}</p>
    <dl class="cp-bench-metrics cp-bench-process">
     <div><dt>{{tx('Игровой процесс','Game process')}}</dt><dd>{{data?.running?tx('Запущен','Running'):tx('Не подтверждён','Not verified')}}</dd></div>
     <div><dt>{{expert?tx('Подготовка → JVM spawn','Preparation → JVM spawn'):tx('Подготовка → запуск Java','Preparation → Java process launch')}}</dt><dd>{{data?.prepare_spawn_ms!=null?data.prepare_spawn_ms+' ms':'—'}}</dd></div>
     <div><dt>{{tx('Последний полный замер','Last complete capture')}}</dt><dd>{{data?.latest?new Date(data.latest.timestamp).toLocaleString(lang==='ru'?'ru':'en'):'—'}}</dd></div>
     <div><dt>{{tx('GPU процесса','Process GPU identity')}}</dt><dd>{{tx('Не определён достоверно','Not reliably identified')}}</dd></div></dl>
    <p class="cc-help">{{tx('Показатели оборудования, игровой процесс и замеры различаются. Настройки на следующий запуск не означают, что запущенная JVM уже изменилась.','Hardware inventory, the game process and captures are different. Next-launch settings do not mean the running JVM has changed.')}}</p>
   </div>
  </SettingsGroup>
  <SettingsGroup :label="tx('Графика игры · только чтение','Game graphics · read-only')" show-label>
   <div class="cp-bench-body">
    <dl v-if="data?.options&&Object.keys(data.options).length" class="cp-bench-metrics cp-bench-process"><div v-for="(v,key) in data.options" :key="key"><dt>{{optionsNames[key]||key}}</dt><dd>{{value(v)}}</dd></div></dl>
    <p v-else class="cc-help">{{tx('options.txt не найден или недоступен.','options.txt not found or unavailable.')}}</p>
    <p class="cc-help">{{tx('Только разрешённые параметры графики. Имена миров, серверов или аккаунтов не сохраняются и не выводятся. Изменяемые настройки остаются в самой игре.','Only allowlisted graphics options. World, server and account names are not retained or displayed. Editable settings remain in the game.')}}</p>
   </div>
  </SettingsGroup>
  <SettingsGroup :label="tx('Рекомендации и основания','Recommendations and evidence')" show-label>
   <div class="cp-bench-body cp-bench-recs">
    <article v-for="item in recommendations" :key="item.code">
     <div class="row gap-2 cp-bench-wrap"><strong>{{plainText(item.title)}}</strong><ContextHelp topic="recommendations" :lang="lang"/></div>
     <p class="cp-bench-source">{{source(item.source)}} · {{tx('Уверенность','Confidence')}}: {{confidence(item.confidence)}}</p>
     <p>{{plainText(item.evidence)}}</p><p><strong>{{tx('Что делать','Action')}}:</strong> {{plainText(item.solution)}}</p>
     <p class="cc-help">{{plainText(item.tradeoff)}} · {{item.restart?tx('Следующий запуск игры','Next game launch'):tx('Перезапуск не нужен','No restart required')}}</p>
     <button v-if="item.proposal&&applyRecommendation" class="btn sm" type="button" @click="applyRecommendation(item.proposal)">{{tx('Предварительный просмотр','Preview recommendation')}}</button>
    </article>
    <p v-if="!recommendations.length" class="cc-help">{{tx('Нет подтверждённых проблем; это не доказательство отсутствия ограничений.','No confirmed issues; this does not prove there are no constraints.')}}</p>
   </div>
  </SettingsGroup>
 </div>
</template>
