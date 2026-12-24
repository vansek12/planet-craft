<script setup>
import {computed,nextTick,onBeforeUnmount,ref,watch} from 'vue'
import {Activity,Download,ExternalLink,Play,Square,RefreshCw} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import {summarizeProcess,frameSeries,compareEligibility,compareFrames,measuredCollectorRecommendation} from './benchmarkPresentation.js'
import './performanceBenchmark.css'
const p=defineProps({instance:Object,lang:{type:String,default:'en'},tauri:Boolean,invoke:Function,effectiveConfig:Object,hardware:Object,currentProfile:[String,Object],applyRecommendation:Function,t:Function})
const tx=(ru,en)=>p.lang==='ru'?ru:en
const expert=computed(()=>p.effectiveConfig?.policy?.ui_mode==='expert')
const call=(command,args)=>p.invoke?p.invoke(command,args):window.__TAURI__?.core?.invoke(command,args)
const available=()=>p.tauri||!!window.__TAURI__?.core?.invoke
const status=ref(null),tool=ref(null),toolPath=ref(''),scenario=ref(''),duration=ref(30),error=ref(''),busy=ref(false),checking=ref(false),selected=ref(''),compared=ref(''),confirmed=ref(false)
const installConfirm=ref(false),installRequest=ref(''),installer=ref(null),installNote=ref('')
let disposed=false,timer=null,generation=0,toolGeneration=0,installTimer=null,installGeneration=0
const installActive=computed(()=>installer.value?.active)
const installing=computed(()=>!!installRequest.value||!!installActive.value)
const installPercent=computed(()=>installActive.value?.total_bytes?Math.min(100,100*installActive.value.received_bytes/installActive.value.total_bytes):null)
const records=computed(()=>status.value?.records||[])
const active=computed(()=>status.value?.active)
const current=computed(()=>records.value.find(r=>r.id===selected.value)||records.value[0])
const other=computed(()=>records.value.find(r=>r.id===compared.value))
const process=computed(()=>summarizeProcess(current.value))
const plots=computed(()=>['presents','displayed'].map(kind=>({kind,stats:current.value?.frames?.[kind],graph:frameSeries(current.value?.frames?.[kind])})))
const comparison=computed(()=>compareEligibility(other.value,current.value,confirmed.value))
const collectorProposal=computed(()=>p.effectiveConfig?.scopeId===p.instance?.id&&confirmed.value&&p.instance?.id
 ?measuredCollectorRecommendation(other.value,current.value,{confirmed:confirmed.value,effectiveConfig:p.effectiveConfig,instanceId:p.instance.id,lang:p.lang}):null)
const percent=computed(()=>!active.value||active.value.preparing?0:Math.min(100,active.value.elapsed_ms/(active.value.requested_secs*10)))
const missing=computed(()=>tx('Недоступно','Unavailable'))
const num=(n,d=1)=>typeof n==='number'&&Number.isFinite(n)?n.toFixed(d):missing.value
const mib=n=>typeof n==='number'&&Number.isFinite(n)?(n/1024**2).toFixed(0)+' '+tx('МБ','MB'):missing.value
const ms=n=>typeof n==='number'&&Number.isFinite(n)?num(n)+' '+tx('мс','ms'):missing.value
const date=r=>new Date(r.timestamp).toLocaleString(p.lang==='ru'?'ru':'en',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const stateName=s=>({completed:tx('Завершён','Completed'),cancelled:tx('Отменён','Cancelled'),interrupted:tx('Прерван','Interrupted')})[s]||missing.value
const sourceName=k=>k==='presents'?tx('FPS — события Present','FPS — Present events'):tx('FPS — показанные кадры','FPS — displayed frames')
const frameReason=computed(()=>({
 'not-found':tx('PresentMon не установлен; замер содержит только доступные показатели процесса.','PresentMon not installed; only available process measurements were captured.'),
 unverified:tx('Файл PresentMon не прошёл проверку SHA-256.','PresentMon file did not pass SHA-256 verification.'),
 unsupported:tx('Поддерживаемый portable CLI недоступен на этой архитектуре.','Supported portable CLI unavailable on this architecture.'),
 'etw-access-denied':tx('Windows не разрешила запись кадров. Замер CPU и RAM продолжен; лаунчер не повышал права и не менял системные группы.','Windows did not permit frame tracing. CPU/RAM measurement continued; the launcher did not elevate or change system groups.'),
 'trace-failed':tx('Не удалось получить события кадров. Замер CPU и RAM продолжен.','Could not capture frame events. CPU/RAM measurement continued.'),
 'trace-failed-or-access-denied':tx('ETW-сеанс не запустился или недоступны необходимые разрешения. Права системы не изменялись.','ETW trace failed to start or required permission is unavailable. System permissions were not changed.'),
 'start-failed':tx('Не удалось запустить проверенный CLI.','Could not start the verified CLI.'),
 'ambiguous-swapchain':tx('Невозможно однозначно определить игровую поверхность. FPS не суммируется.','The game swapchain is ambiguous. FPS is not aggregated.'),
 'no-frames':tx('Нет событий кадров для точного процесса игры.','No frame events for the exact game process.'),
 'no-csv':tx('PresentMon не вернул файл измерений.','PresentMon did not return a capture file.'),
 'unsupported-csv':tx('Формат CSV не поддерживает необходимые метрики.','CSV format does not expose required metrics.'),
 'insufficient-frames':tx('Недостаточно достоверных событий кадров.','Insufficient reliable frame events.'),
 'not-completed':tx('Замер отменён или прерван.','Capture was cancelled or interrupted.')
})[current.value?.frames?.reason]||tx('Нет надёжных событий этого типа.','No reliable events of this type.'))
const toolLabel=computed(()=>({available:tx('Проверен SHA-256 · PresentMon 2.6.1','SHA-256 verified · PresentMon 2.6.1'),'not-found':tx('PresentMon не найден · CPU/RAM доступны','PresentMon not found · CPU/RAM available'),unverified:tx('Файл не совпадает с официальной версией','File does not match the official version'),unsupported:tx('Сборка инструмента недоступна на этой архитектуре','Tool build not supported on this architecture')})[tool.value?.state]||missing.value)
function errorText(e){const code=String(e||'').split(':')[0];return ({BENCHMARK_BUSY:tx('Уже выполняется замер.','A measurement is already running.'),BENCHMARK_GAME_NOT_RUNNING:tx('Запусти эту сборку Minecraft.','Start this Minecraft instance.'),BENCHMARK_PROCESS_UNAVAILABLE:tx('Не удалось достоверно определить игровой процесс.','Could not verify the game process.'),BENCHMARK_TOOL_UNVERIFIED:tx('Указан непроверенный файл PresentMon; очисти путь для CPU/RAM.','Unverified PresentMon file; clear the path for CPU/RAM.'),BENCHMARK_HISTORY_INVALID:tx('Файл истории повреждён; данные не заменены.','History file is invalid; data was not replaced.'),BENCHMARK_HISTORY_WRITE:tx('Не удалось сохранить историю замеров.','Could not save benchmark history.'),PRESENTMON_CONSENT_REQUIRED:tx('Подтвердите установку официального инструмента.','Confirm installation of the official tool.'),PRESENTMON_BUSY:tx('Уже выполняется замер или установка.','A measurement or installation is already running.'),PRESENTMON_NETWORK:tx('Официальный выпуск недоступен. Проверьте соединение и повторите.','The official release is unavailable. Check your connection and retry.'),PRESENTMON_HTTP:tx('GitHub не выдал файл выпуска. Повторите позже.','GitHub did not return the release asset. Retry later.'),PRESENTMON_SIZE:tx('Размер загрузки не соответствует допустимому. Ничего не установлено.','Download size is not acceptable. Nothing was installed.'),PRESENTMON_CHECKSUM:tx('SHA-256 не совпал. Файл не установлен.','SHA-256 mismatch. File was not installed.'),PRESENTMON_TARGET_OCCUPIED:tx('В папке инструмента уже есть другой файл. Он не перезаписан; укажите проверенный EXE или проверьте папку tools.','Another file already occupies the tool location. It was not overwritten; choose a verified EXE or inspect the tools folder.'),PRESENTMON_PATH:tx('Папка инструмента недоступна или не является безопасным локальным путём.','Tool directory is unavailable or not a safe local path.'),PRESENTMON_WRITE:tx('Не удалось записать проверенный файл. Проверьте место и права на папку tools.','Could not save the verified file. Check free space and tools-folder permissions.'),PRESENTMON_UNSUPPORTED:tx('Официальный CLI этой версии недоступен на данной архитектуре.','This official CLI version is unavailable on this architecture.')})[code]||tx('Операция недоступна. Повторите позже.','Operation unavailable. Retry later.')}
function clearTimer(){if(timer!==null){clearTimeout(timer);timer=null}}
async function refresh(includeHistory=true){
 clearTimer();const id=p.instance?.id,seq=++generation
 if(!available()||!id){status.value=null;return}
 try{
  const result=await call('benchmark_status',{instanceId:id,includeHistory})
  if(disposed||seq!==generation||id!==p.instance?.id)return
  if(!result||typeof result!=='object')throw Error('invalid')
  const wasActive=!!status.value?.active
  if(!includeHistory&&wasActive&&!result.active){await refresh(true);return}
  status.value={...result,records:includeHistory?(result.records||[]):(status.value?.records||[])}
  if(includeHistory){if(!records.value.some(r=>r.id===selected.value))selected.value=records.value[0]?.id||'';if(!records.value.some(r=>r.id===compared.value))compared.value=''}
  error.value=result.history_error||result.last_error?errorText(result.history_error||result.last_error):''
 }catch(e){if(!disposed&&seq===generation)error.value=errorText(e)}
 if(!disposed&&seq===generation&&status.value?.active)timer=setTimeout(()=>refresh(false),1000)
}
async function checkTool(){
 const seq=++toolGeneration;checking.value=true
 try{
  const result=await call('benchmark_tool_check',{toolPath:toolPath.value.trim()||null})
  if(!disposed&&seq===toolGeneration)tool.value=result
 }catch(e){if(!disposed&&seq===toolGeneration){tool.value=null;error.value=errorText(e)}}
 finally{if(seq===toolGeneration)checking.value=false}
}
function clearInstallTimer(){if(installTimer!==null){clearTimeout(installTimer);installTimer=null}}
async function refreshInstaller(){
 clearInstallTimer();if(!available()||disposed)return
 const seq=++installGeneration
 try{
  const result=await call('benchmark_tool_install_status')
  if(disposed||seq!==installGeneration)return
  installer.value=result
  if(result?.last?.request_id&&result.last.request_id!==installRequest.value){
   if(result.last.state==='failed'&&result.last.error)installNote.value=errorText(result.last.error)
   else if(result.last.state==='cancelled')installNote.value=tx('Установка отменена. Существующий инструмент не изменён.','Installation cancelled. Existing tool was not changed.')
   else if(result.last.state==='installed'&&tool.value?.state!=='available'){toolPath.value='';await nextTick();void checkTool()}
  }
 }catch(e){if(!disposed&&seq===installGeneration&&installing.value)installNote.value=errorText(e)}
 if(!disposed&&seq===installGeneration&&installing.value)installTimer=setTimeout(refreshInstaller,500)
}
async function installTool(){
 if(!installConfirm.value||installing.value||active.value)return
 const requestId='pm-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10))
 installConfirm.value=false;installRequest.value=requestId;installNote.value=''
 const task=Promise.resolve().then(()=>call('benchmark_tool_install',{requestId,consent:true}))
 void refreshInstaller()
 try{
  const result=await task
  if(disposed)return
  if(result?.state!=='available')throw Error('PRESENTMON_WRITE')
  toolPath.value='';await nextTick();tool.value=result
  installNote.value=tx('Официальный portable CLI установлен, SHA-256 подтверждён.','Official portable CLI installed; SHA-256 verified.')
  await checkTool()
 }catch(e){
  if(!disposed)installNote.value=String(e).includes('PRESENTMON_CANCELLED')?tx('Установка отменена. Существующий инструмент не изменён.','Installation cancelled. Existing tool was not changed.'):errorText(e)
 }finally{
  installRequest.value='';if(!disposed)await refreshInstaller()
 }
}
async function cancelInstall(){
 const id=installActive.value?.request_id||installRequest.value
 if(!id)return
 try{
  if(!await call('benchmark_tool_install_cancel',{requestId:id}))installNote.value=tx('Установка уже завершена или выполняется атомарное сохранение.','Installation already finished or is being saved atomically.')
  await refreshInstaller()
 }catch(e){if(!disposed)installNote.value=errorText(e)}
}
watch(()=>p.instance?.id,()=>{
 ++generation;clearTimer();status.value=null;selected.value='';compared.value='';confirmed.value=false;error.value='';
 if(available()){if(p.instance?.id)void refresh();if(!tool.value)void checkTool();void refreshInstaller()}
},{immediate:true})
watch([selected,compared],()=>{confirmed.value=false})
watch(toolPath,()=>{tool.value=null})
onBeforeUnmount(()=>{disposed=true;++generation;++toolGeneration;++installGeneration;clearTimer();clearInstallTimer()})
async function start(){
 if(!p.instance?.id||active.value||installing.value||!status.value?.can_capture||busy.value)return
 const id=p.instance.id;busy.value=true;error.value=''
 try{
  const next=await call('benchmark_start',{instanceId:id,durationSecs:Number(duration.value),toolPath:toolPath.value.trim()||null,scenario:scenario.value.trim()})
  if(disposed||p.instance?.id!==id)return
  status.value={...status.value,active:next};await refresh(false)
 }catch(e){if(!disposed)error.value=errorText(e)}
 finally{busy.value=false}
}
async function cancel(){
 const id=active.value?.id;if(!id||busy.value)return;busy.value=true
 try{await call('benchmark_cancel',{captureId:id});if(!disposed)await refresh(false)}
 catch(e){if(!disposed)error.value=errorText(e)}
 finally{busy.value=false}
}
async function official(){try{await call('open_url',{url:'https://github.com/GameTechDev/PresentMon/releases/tag/v2.6.1'})}catch(e){error.value=errorText(e)}}
function exportHistory(){
 if(!records.value.length)return
 // Backend schema contains metadata/metrics only: no raw command line,
 // login, world files, process image path, authentication or raw logs.
 const blob=new Blob([JSON.stringify({format:'planet-craft-benchmark-v1',method:{present:'1000*N/sum(MsBetweenPresents)',display:'1000*N/sum(MsBetweenDisplayChange or DisplayedTime); excludes NA',lows:'1000/mean(slowest ceil(N*fraction) frame intervals); 1% N>=100; 0.1% N>=1000',cpu:'CPU-seconds/wall-seconds, logical-core equivalents',launch:'IPC preparation to JVM spawn; not gameplay-ready',gpu:'ETW approximate GPU busy ms/frame where available'},records:records.value},null,2)],{type:'application/json'})
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='planet-craft-benchmarks.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
const comparisonText=computed(()=>({incomplete:tx('Выберите два завершённых замера.','Choose two completed measurements.'),scenario:tx('Нужны одинаковые сборка и название сценария.','Use the same instance and scenario label.'),version:tx('Версия игры или загрузчик отличаются.','Game version or loader differs.'),duration:tx('Длительность тестов различается.','Capture durations differ.'),options:tx('Графические параметры отличаются или не подтверждены.','Graphics options differ or could not be verified.'),confirm:tx('Подтвердите одинаковые условия вручную.','Confirm identical conditions manually.')})[comparison.value])
</script>
<template>
 <div class="cp-benchmark" data-performance-benchmarks>
  <SettingsGroup :label="tx('Ручной бенчмарк','Manual benchmark')" show-label>
   <div class="cp-bench-body">
    <div class="row gap-2"><Activity :size="17"/><strong>{{instance?.name||tx('Выбери сборку','Choose an instance')}}</strong><ContextHelp topic="benchmark" :lang="lang"/><button class="btn icon quiet sm" type="button" :aria-label="tx('Обновить','Refresh')" @click="refresh()"><RefreshCw :size="14"/></button></div>
    <p class="cc-help">{{tx('Запусти игру, прогрей JVM и чанки, затем вернись к той же сцене. После старта есть 3 секунды для переключения в Minecraft. Игра и её графика не изменяются.','Start the game, warm up the JVM and chunks, then return to the same scene. There are 3 seconds to switch to Minecraft after starting. The game and graphics are not modified.')}}</p>
    <div v-if="!instance||!status?.can_capture" class="cp-bench-note">{{!instance?tx('Для замера нужна конкретная сборка.','A concrete instance is required.'):tx('Запусти выбранную сборку; должен быть доступен её точный процесс Java.','Start the selected instance; its exact Java process must be verifiable.')}}</div>
    <div class="cp-bench-controls">
     <div><label for="cp-bench-seconds">{{tx('Длительность','Duration')}}</label> <ContextHelp topic="benchmarkDuration" :lang="lang"/><select id="cp-bench-seconds" class="input" v-model="duration" :disabled="!!active"><option v-for="n in [15,30,60,120,180]" :key="n" :value="n">{{n}} {{tx('с','s')}}</option></select></div>
     <label class="cp-bench-scenario">{{tx('Метка сценария (для сравнения)','Scenario label (for comparison)')}}<input class="input" v-model="scenario" maxlength="120" type="text" :disabled="!!active" :placeholder="tx('Например: тот же маршрут','e.g. same route')"/></label>
    </div>
    <details class="cp-bench-tool">
     <summary>{{tx('Источник кадров: PresentMon','Frame source: PresentMon')}} <span class="secondary">{{toolLabel}}</span></summary>
     <p class="cc-help">{{tx('Поддерживается официальный standalone PresentMon 2.6.1 x64 (MIT) с проверкой SHA-256. Без установки служб, DLL, модов или повышения прав. OpenGL поддерживается, но CPU pacing/latency и GPU timing могут быть неточны. Доступность ETW проверяется при ручном замере, не при установке.','Supports official standalone PresentMon 2.6.1 x64 (MIT), SHA-256 verified. No service installation, DLL, mods or elevation. OpenGL is supported, but CPU pacing/latency and GPU timing may be less accurate. ETW availability is determined during a manual capture, not installation.')}}
     </p>
     <p class="cc-help">{{tx('Сам файл не даёт прав на запись кадров. Windows может ограничивать ETW правами администратора или группы Performance Log Users. Лаунчер их не запрашивает и не выдаёт. Без доступных событий измеряются только CPU и RAM.','Installing the file does not grant trace access. Windows can restrict ETW to Administrators or Performance Log Users. The launcher neither requests nor grants those permissions. Without trace events, only process metrics are measured.')}}</p>
     <label>{{tx('Путь к скачанному официальному EXE (необязательно)','Path to downloaded official EXE (optional)')}}<input class="input" v-model="toolPath" :disabled="!!active||installing" placeholder="C:\…\PresentMon-2.6.1-x64.exe"/></label>
     <div class="row gap-2 cp-bench-wrap">
      <button class="btn sm" type="button" :disabled="checking||!!active||installing" @click="checkTool">{{tx('Проверить','Verify')}}</button>
      <button v-if="tool?.state!=='available'&&tool?.state!=='unsupported'&&!installing" class="btn sm brand" type="button" :disabled="!!active||checking" :aria-expanded="installConfirm" @click="installConfirm=!installConfirm">{{tx('Установить portable CLI','Install portable CLI')}}</button>
      <button class="btn sm quiet" type="button" @click="official"><ExternalLink :size="13"/>{{tx('Официальный выпуск','Official release')}}</button>
     </div>
     <div v-if="installConfirm&&!installing" class="cp-bench-note cp-install-consent" role="group" :aria-label="tx('Подтверждение установки','Installation confirmation')" @keydown.esc.stop="installConfirm=false">
      <strong>{{tx('Скачать официальный PresentMon 2.6.1 x64?','Download official PresentMon 2.6.1 x64?')}}</strong>
      <p class="cc-help">{{tx('Около 957 КиБ с GitHub (MIT). Сохранится только проверенный EXE в папку tools лаунчера. Без прав администратора, служб, автозапуска, изменений системы и запуска до ручного бенчмарка. Несовпадающий SHA-256 или уже занятый файл не будут установлены.','About 957 KiB from GitHub (MIT). Only a verified EXE is saved to the launcher tools folder. No admin, services, autostart, system changes or execution until a manual benchmark. A checksum mismatch or occupied file will not be installed.')}}</p>
      <div class="row gap-2 cp-bench-wrap"><button class="btn brand sm" type="button" @click="installTool">{{tx('Скачать и проверить','Download and verify')}}</button><button class="btn sm quiet" type="button" @click="installConfirm=false">{{tx('Не устанавливать','Do not install')}}</button></div>
     </div>
     <div v-if="installing" class="cp-bench-active" role="status" data-presentmon-install>
      <span>{{installActive?.phase==='saving'?tx('Атомарное сохранение','Atomic save'):installActive?.phase==='verifying'?tx('Проверка SHA-256','Verifying SHA-256'):installActive?.cancelling?tx('Отмена загрузки…','Cancelling download…'):tx('Загрузка официального файла','Downloading official file')}} <template v-if="installActive?.received_bytes!=null">{{(installActive.received_bytes/1024).toFixed(0)}} {{tx('КиБ','KiB')}}</template></span>
      <progress v-if="installPercent!==null" :value="installPercent" max="100" :aria-label="tx('Ход загрузки','Download progress')"/><progress v-else :aria-label="tx('Ход загрузки','Download progress')"/>
      <button class="btn sm" type="button" :disabled="installActive?.phase==='saving'||installActive?.cancelling" @click="cancelInstall">{{tx('Отменить загрузку','Cancel download')}}</button>
     </div>
     <p v-if="installNote" class="cc-help" role="status">{{installNote}}</p>
    </details>
    <div v-if="error" class="cp-bench-error" role="alert">{{error}}</div>
    <div v-if="active" class="cp-bench-active" role="status">
     <span>{{active.preparing?tx('Подготовка, переключитесь в игру…','Preparing, switch to the game…'):active.cancelling?tx('Остановка…','Stopping…'):tx('Запись измерений','Recording measurements')}} {{Math.floor(active.elapsed_ms/1000)}} / {{active.requested_secs}} {{tx('с','s')}}</span>
     <progress :value="percent" max="100" :aria-label="tx('Ход замера','Capture progress')"/>
     <button class="btn sm" type="button" :disabled="active.cancelling||busy" @click="cancel"><Square :size="13"/>{{tx('Отмена','Cancel')}}</button>
    </div>
    <button v-else type="button" class="btn brand sm" :disabled="!status?.can_capture||busy||installing" @click="start"><Play :size="14"/>{{tx('Начать замер','Start measurement')}}</button>
   </div>
  </SettingsGroup>
  <SettingsGroup :label="tx('Результаты','Measurements')" show-label>
   <div v-if="!current" class="cp-bench-body cc-help">{{tx('Пока нет сохранённых измерений. FPS не оценивается по CPU или количеству модов.','No saved measurements yet. FPS is not estimated from CPU or mod count.')}}</div>
   <div v-else class="cp-bench-body">
    <div class="row space-between cp-bench-wrap"><strong>{{date(current)}} · {{stateName(current.status)}}</strong><span class="secondary xs">{{current.elapsed_ms/1000}} {{tx('с','s')}}</span></div>
    <div class="secondary small">{{current.config?.version}} · {{current.config?.loader}} · Java {{current.config?.java_major??missing}} · {{expert?'GC':tx('Очистка памяти','Memory cleanup')}} {{current.config?.gc||missing}} · {{expert?'Xmx':tx('Выделенная память','Allocated memory')}} {{current.config?.xmx_mb??missing}} {{tx('МБ','MB')}}</div>
    <div v-for="plot in plots" :key="plot.kind" class="cp-bench-frame">
     <div class="row gap-2"><strong>{{sourceName(plot.kind)}}</strong><ContextHelp topic="fps" :lang="lang"/></div>
     <template v-if="plot.stats">
      <dl class="cp-bench-metrics"><div><dt>{{tx('Среднее','Average')}}</dt><dd>{{num(plot.stats.average_fps)}}</dd></div><div><dt>1% Low <ContextHelp topic="low1" :lang="lang"/></dt><dd>{{num(plot.stats.low_1_fps)}}</dd></div><div><dt>0.1% Low <ContextHelp topic="low01" :lang="lang"/></dt><dd>{{num(plot.stats.low_01_fps)}}</dd></div><div><dt>p99 <ContextHelp topic="frametime" :lang="lang"/></dt><dd>{{ms(plot.stats.p99_ms)}}</dd></div></dl>
      <svg v-if="plot.graph" class="cp-bench-graph" viewBox="0 0 240 58" role="img" :aria-label="tx('Время кадров, среднее и максимумы','Frame time, averages and peaks')" preserveAspectRatio="none"><polyline :points="plot.graph.max" class="cp-bench-max"/><polyline :points="plot.graph.average" class="cp-bench-avg"/></svg>
      <p v-if="plot.kind==='displayed'&&current.frames?.display_field" class="cc-help">{{tx('Источник','Source')}}: {{current.frames.display_field}}</p>
      <p class="cc-help">{{plot.stats.frames}} {{tx('интервалов · медиана','intervals · median')}} {{ms(plot.stats.median_ms)}} · p95 {{ms(plot.stats.p95_ms)}} · {{tx('макс.','max')}} {{ms(plot.stats.max_ms)}}</p>
     </template><p v-else class="cc-help">{{missing}} · {{frameReason}}</p>
    </div>
    <dl class="cp-bench-metrics cp-bench-process"><div><dt>{{tx('CPU, логические ядра','CPU, logical-core equivalents')}} <ContextHelp topic="cpu" :lang="lang"/></dt><dd>{{num(process.cpuCores,2)}}</dd></div><div><dt>{{expert?tx('RAM · пик working set','RAM · peak working set'):tx('Память в RAM · пик','RAM in use · peak')}} <ContextHelp topic="ram" :lang="lang"/></dt><dd>{{mib(process.workingSetPeak)}}</dd></div><div><dt>{{expert?tx('Private bytes · пик','Private bytes · peak'):tx('Частная память процесса · пик','Process private memory · peak')}}</dt><dd>{{mib(process.privatePeak)}}</dd></div><div><dt>{{expert?tx('GPU busy / кадр','GPU busy / frame'):tx('Работа GPU за кадр','GPU work per frame')}} <ContextHelp topic="gpu" :lang="lang"/></dt><dd>{{ms(current.frames?.gpu_busy_ms_mean)}}</dd></div><div><dt>{{expert?tx('Паузы GC · максимум','GC pauses · maximum'):tx('Паузы очистки памяти · максимум','Memory cleanup pauses · longest')}} <ContextHelp topic="gcLogging" variant="measurement" :lang="lang"/></dt><dd>{{current.gc?(current.gc.pause_count===0?tx('0 пауз','0 pauses'):current.gc.pause_count+' · '+ms(current.gc.max_pause_ms)):missing}}</dd></div><div><dt>{{expert?tx('Подготовка → JVM spawn','Preparation → JVM spawn'):tx('Подготовка → запуск Java','Preparation → Java process launch')}}</dt><dd>{{ms(current.prepare_spawn_ms)}}</dd></div></dl>
    <p v-if="current.config?.gc_logging&&!current.gc" class="cc-help">{{tx('Надёжная статистика пауз недоступна: журнал мог не содержать требуемых записей фаз. Это не означает ноль пауз.','Reliable pause statistics unavailable: the log may omit required phase events. This does not mean zero pauses.')}}</p>
    <p v-if="current.gc?.source==='hotspot-zgc-phases'" class="cc-help">{{tx('Источник: явные паузы фаз ZGC; длительность параллельной сборки и общие safepoint-события не включены.','Source: explicit ZGC phase pauses; concurrent collection duration and general safepoint events are excluded.')}}</p>
    <p v-if="current.frames?.runtime_other" class="cc-help">{{tx('OpenGL (Runtime Other): это только зарегистрированные ETW события представления и показа. Они могут не совпадать с внутренними циклами рендера Minecraft.','OpenGL (Runtime Other): these are recorded ETW present/display events only. They may differ from the internal Minecraft render-loop count.')}}</p>
    <p class="cc-help">{{tx('CPU/RAM sampled только у зарегистрированного Java-процесса. GPU busy — оценка ETW, не загрузка адаптера; время запуска означает появление процесса JVM, не готовность мира.','CPU/RAM sampled from the registered Java process only. GPU busy is an ETW estimate, not adapter utilization; startup is JVM process spawn, not world readiness.')}}</p>
   </div>
  </SettingsGroup>
  <SettingsGroup :label="tx('История и сравнение','History and comparison')" show-label>
   <div class="cp-bench-body">
    <div v-if="records.length" class="cp-bench-history">
     <button v-for="r in records" :key="r.id" type="button" class="cp-bench-history-row" :class="{active:current?.id===r.id}" :aria-pressed="current?.id===r.id" @click="selected=r.id"><span>{{date(r)}} · {{r.scenario||stateName(r.status)}}</span><span>{{r.frames?.presents?num(r.frames.presents.average_fps)+' FPS':missing}}</span></button>
    </div>
    <label v-if="records.length>1">{{tx('Сравнить с прежним замером','Compare with previous measurement')}}<select class="input" v-model="compared"><option value="">{{tx('Выбери замер','Choose measurement')}}</option><option v-for="r in records.filter(r=>r.id!==current?.id)" :key="r.id" :value="r.id">{{date(r)}} · {{r.scenario||stateName(r.status)}}</option></select></label>
    <template v-if="other&&current">
     <label class="cp-bench-confirm"><input type="checkbox" v-model="confirmed"/> {{tx('Подтверждаю одинаковый мир, маршрут, камеру, разрешение, прогрев, фоновые условия, остальные параметры запуска Java и приоритет процесса.','I confirm the same world, route, camera, resolution, warm-up, background conditions, remaining Java launch arguments and process priority.')}}</label>
     <p v-if="comparisonText" class="cc-help">{{comparisonText}}</p><div v-else class="cp-bench-note"><p v-for="kind in ['presents','displayed']" :key="kind">{{sourceName(kind)}}: {{num(other.frames?.[kind]?.average_fps)}} → {{num(current.frames?.[kind]?.average_fps)}} <strong v-if="compareFrames(other,current,kind,confirmed)!==null">({{num(compareFrames(other,current,kind,confirmed))}}%)</strong></p><p class="cc-help">{{tx('Разница измерений, не доказанный эффект настройки.','Difference between measurements, not proven causation.')}}</p></div>
     <button v-if="collectorProposal&&applyRecommendation" class="btn sm" type="button" @click="applyRecommendation(collectorProposal)">{{tx('Предпросмотр проверенного профиля GC','Preview measured collector profile')}}</button>
     <p v-else-if="!comparison&&confirmed" class="cc-help">{{tx('Для рекомендации конкретного GC нужны одинаковая подтверждённая Java, heap и достаточные измерения p99/GC в обоих тестах. Выберите настройки этой сборки и проверьте конфигурацию.','A concrete collector recommendation requires matching verified Java, heap, and sufficient p99/GC measurements in both tests. Select the performance settings for this instance and check its configuration.')}}</p>
    </template>
    <button type="button" class="btn sm" :disabled="!records.length" @click="exportHistory"><Download :size="13"/>{{tx('Экспорт JSON','Export JSON')}}</button>
    <p class="cc-help">{{tx('До 24 последних замеров. Экспорт не содержит токенов, командной строки Java, путей или игровых файлов. Метка сценария вводится вами.','Up to 24 recent captures. Export contains no tokens, Java command line, paths or game files. The scenario label is entered by you.')}}</p>
   </div>
  </SettingsGroup>
  <details class="cp-bench-method"><summary>{{tx('Методика измерений','Measurement method')}}</summary><p class="cc-help">{{tx('Средний FPS = 1000 × N / сумма интервалов (мс). 1%/0,1% Low = 1000 / среднее самых медленных ceil(N×доля) интервалов, минимум 100/1000 соответственно. p99 — ближайший ранг. Отдельно Present интервалы и время показанных кадров; NA исключается только из отображённых. Неоднозначные swapchain не суммируются.','Average FPS = 1000 × N / sum of intervals (ms). 1%/0.1% Low = 1000 / mean of the slowest ceil(N×fraction) intervals, at least 100/1000 respectively. p99 is nearest rank. Present intervals and displayed durations are separate; NA is excluded only from display frames. Ambiguous swapchains are not summed.')}}</p></details>
 </div>
</template>
