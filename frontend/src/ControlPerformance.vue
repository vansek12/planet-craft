<script setup>
import {computed,ref,watch,onBeforeUnmount,defineAsyncComponent} from 'vue'
import {ChevronRight,FolderOpen,Copy,Search,RotateCcw,RefreshCw,ExternalLink,Zap} from 'lucide-vue-next'
import ControlSelect from './ControlSelect.vue'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import ContextHelp from './ContextHelp.vue'
import {PERFORMANCE_PROFILES,JAVA_DISTRIBUTIONS,GC_MODES,PRIORITIES,effectivePerformance,normalizeGlobalPerformance,normalizeInstancePolicy,validPerformanceField,changePerformanceField,clearPerformanceField,performanceSnapshot,restorePerformanceSnapshot,resetInstancePerformance,profilePolicy,normalizedHeapMb,normalizedBandwidth} from './performancePreferences.js'
import {recommendedMemory} from './preferences.js'
import {MESSAGES} from './language.js'
import {performanceReason,performanceErrorCode} from './performanceMessages.js'
import './performanceCenter.css'
const Benchmarks=defineAsyncComponent(()=>import('./ControlPerformanceBenchmarks.vue'))
const Diagnostics=defineAsyncComponent(()=>import('./ControlPerformanceDiagnostics.vue'))
const p=defineProps({ctx:{type:Object,required:true}}),ctx=p.ctx
const lang=computed(()=>ctx.lang==='ru'?'ru':'en'),tr=(ru,en)=>lang.value==='ru'?ru:en,t=(key,values)=>ctx.t?.(key,values)||MESSAGES[lang.value][key]||key
const fallbackScope=ref(''),settings=computed(()=>ctx.settings||{}),instances=computed(()=>Array.isArray(ctx.performanceInstances)?ctx.performanceInstances:[])
const scope=computed({get:()=>typeof ctx.performanceScope==='string'?ctx.performanceScope:fallbackScope.value,set:id=>{if(typeof ctx.performanceScope==='string')ctx.performanceScope=id;else fallbackScope.value=id}})
const scoped=computed(()=>instances.value.find(i=>i.id===scope.value)||null)
const contextInstance=computed(()=>scoped.value||instances.value.find(i=>i.id===ctx.performanceActiveIds?.at?.(-1))||instances.value.find(i=>i.id===ctx.performanceSelectedId)||instances.value[0]||null)
const effective=computed(()=>effectivePerformance(settings.value,scoped.value)),policy=computed(()=>effective.value.policy),expert=computed(()=>policy.value.ui_mode==='expert')
const scopes=computed(()=>[{value:'',label:t('performanceGlobal')},...instances.value.map(i=>({value:i.id,label:i.name}))])
const target=computed(()=>scoped.value||settings.value),native=computed(()=>!!ctx.tauri&&typeof ctx.performanceInvoke==='function')
const spec=computed(()=>{const i=contextInstance.value;return i?i.loader&&i.loader!=='vanilla'?`${i.version}-${i.loader}`:i.version:''})
const hardware=ref(null),hardwareBusy=ref(false),hardwareError=ref(''),preview=ref(null),previewBusy=ref(false),previewError=ref(''),inventory=ref([]),inventoryBusy=ref(false),inventoryError=ref(''),probe=ref(null),probeBusy=ref(false),probeError=ref(''),openDiagnostics=ref(false),openBenchmarks=ref(false),benchmarkSummary=ref(null),benchmarkChecked=ref(false),benchmarkError=ref(''),notice=ref(''),proposal=ref(null),saving=ref(false),measuredEvidence=ref(null)
const officialBusy=ref(false),officialVersion=ref(''),officialError=ref(''),inventorySearched=ref(false)
const javaContext=computed(()=>JSON.stringify([scope.value,contextInstance.value?.id,spec.value]))
let javaContextEpoch=0
watch(javaContext,()=>{++javaContextEpoch;officialVersion.value='';officialError.value=''})
const candidatePlan=ref(null),candidateCurrentPlan=ref(null),candidateCurrentUnavailable=ref(false),candidateBusy=ref(false),candidateError=ref(''),candidateRejected=ref(false)
let dead=false,previewEpoch=0,probeEpoch=0,hardwareEpoch=0,benchmarkEpoch=0,proposalEpoch=0
onBeforeUnmount(()=>{dead=true;previewEpoch++;probeEpoch++;hardwareEpoch++;benchmarkEpoch++;proposalEpoch++})
const fmtNum=v=>Number.isFinite(v)?new Intl.NumberFormat(lang.value).format(v):t('performanceUnavailable')
const bytes=v=>Number.isFinite(v)&&v>=0?new Intl.NumberFormat(lang.value,{maximumFractionDigits:1}).format(v/1024**3)+' '+tr('ГБ','GiB'):t('performanceUnavailable')
const ram=v=>Number.isFinite(v)&&v>=0?new Intl.NumberFormat(lang.value,{maximumFractionDigits:1}).format(v/1024)+' '+tr('ГБ','GiB'):t('performanceUnavailable')
const val=v=>v==null||v===''?t('performanceUnavailable'):String(v)
const enumOptions=(ids,labels)=>ids.map((value,i)=>({value,label:t(labels[i])}))
const javaModes=computed(()=>enumOptions(['auto','manual'],['performanceAutomatic','performanceManual']))
const memoryModes=computed(()=>enumOptions(['auto','recommended','manual'],['performanceAutomatic','performanceRecommended','performanceManual']))
const priorityOptions=computed(()=>enumOptions(PRIORITIES,['performancePriorityNormal','performancePriorityHigh','performancePriorityEconomy']))
const profileLabel=id=>t(({standard:'performanceProfileStandard',balanced:'performanceProfileBalanced','frame-stability':'performanceProfileFrames',economy:'performanceProfileEconomy',custom:'performanceProfileCustom'})[id]||'performanceProfileCustom')
const gcLabel=id=>({auto:t('performanceAutomatic'),standard:t('performanceStandardGc'),g1:'G1GC',zgc:'ZGC',genzgc:'Generational ZGC',shenandoah:'Shenandoah',parallel:'Parallel GC',manual:t('performanceManual')})[id]||id
// The ordinary interface explains what the method does; exact collector names
// remain available in Expert mode and in each contextual help definition.
const gcDisplay=id=>expert.value?gcLabel(id):({auto:t('performanceAutomatic'),standard:t('performanceStandardGc'),'vm-default':tr('По умолчанию Java','Java default'),manual:tr('Ручные параметры','Manual settings'),g1:tr('Сбалансированная очистка','Balanced cleanup'),zgc:tr('Короткие паузы','Low-pause cleanup'),genzgc:tr('Короткие паузы с группировкой объектов','Low pauses by object age'),shenandoah:tr('Очистка одновременно с игрой','Concurrent cleanup'),parallel:tr('Упор на пропускную способность','Throughput-focused cleanup')})[id]||t('performanceUnavailable')
const memoryModeLabel=id=>t(({auto:'performanceAutomatic',manual:'performanceManual',recommended:'performanceRecommended'})[id]||'performanceUnavailable')
const heapLabel=computed(()=>expert.value?'Xmx · '+t('allocatedMemoryTitle'):t('allocatedMemoryTitle'))
const gcTitle=computed(()=>expert.value?t('performanceGc'):t('performanceCleanupPlain'))
const plainTerms=label=>expert.value?String(label||''):String(label||'').replace(/\bXmx\b/g,tr('предел памяти','game memory limit')).replace(/\bXms\b/g,tr('начальная память','initial memory')).replace(/\bJVM\b/g,'Java').replace(/\bGC\b/g,tr('очистка памяти','memory cleanup'))
const localizedReason=value=>plainTerms(performanceReason(typeof value==='string'?value:(value?.code||''),lang.value))
const shownError=e=>performanceErrorCode(e?.message||e)?localizedReason(e?.message||e):String(e?.message||e)
const distributionLabel=id=>({auto:t('performanceAutomatic'),mojang:tr('Minecraft (официальная)','Minecraft (official)'),system:tr('Системная Java','System Java'),microsoft:'Microsoft OpenJDK',temurin:'Eclipse Temurin',zulu:'Azul Zulu',corretto:'Amazon Corretto',graalvm:'GraalVM'})[id]||id
const javaPathValue=computed(()=>target.value.javaPath||''),jvmValue=computed(()=>scoped.value?scoped.value.jvmArgs||'':settings.value.defaultJvmArgs||'')
const availableMemory=computed(()=>hardware.value?.ram_available_mb??preview.value?.memory?.ram_available_mb??null),physicalMemory=computed(()=>hardware.value?.ram_total_mb??ctx.physicalMb??null)
const recommendation=computed(()=>Number.isFinite(preview.value?.memory?.recommended_xmx_mb)?preview.value.memory.recommended_xmx_mb:recommendedMemory(physicalMemory.value))
const ramMax=computed(()=>Math.min(65536,Math.max(8192,effective.value.memoryMb,Number.isFinite(physicalMemory.value)?Math.floor(physicalMemory.value/1024)*1024:8192)))
const marks=computed(()=>ramMax.value<=24576?[2048,4096,8192]:[8192,16384,24576])
const percent=computed(()=>Math.max(0,Math.min(100,(effective.value.memoryMb-512)/(ramMax.value-512)*100)))
const actualHeap=computed(()=>(preview.value&&!preview.value.errors?.length?preview.value.memory?.xmx_mb:null)??(policy.value.memory_mode==='manual'?effective.value.memoryMb:null))
const currentGc=computed(()=>(preview.value&&!preview.value.errors?.length?preview.value.selected_gc:null)||policy.value.gc)
const memoryWarn=computed(()=>Number.isFinite(actualHeap.value)&&Number.isFinite(physicalMemory.value)&&actualHeap.value>Math.max(512,physicalMemory.value-Math.max(2048,physicalMemory.value*.2)))
function proposedConfig(value){
 if(!value)return null;const draftSettings={...settings.value},draftInstance=scoped.value?{...scoped.value}:null,owner=draftInstance||draftSettings;
 if(value.kind==='inherit'){if(!draftInstance)return null;resetInstancePerformance(draftInstance)}
 else if(value.kind==='restore'){if(!restorePerformanceSnapshot(draftSettings,draftInstance,value.value))return null}
 else{owner.performance={...(draftInstance?normalizeInstancePolicy(owner.performance,owner):normalizeGlobalPerformance(owner.performance,owner)),...value.patch};if(value.clearArgs){if(draftInstance){owner.jvmArgs='';owner.performance.override_jvm_args=true}else owner.defaultJvmArgs=''}}
 return effectivePerformance(draftSettings,draftInstance)
}
const candidateConfig=computed(()=>proposedConfig(proposal.value))
watch(proposal,async value=>{
 const ticket=++proposalEpoch;candidatePlan.value=null;candidateCurrentPlan.value=preview.value;candidateCurrentUnavailable.value=!!preview.value?.errors?.length;candidateBusy.value=false;candidateError.value='';candidateRejected.value=false;if(!value)return;
 requestAnimationFrame(()=>document.querySelector('.cc-frame .perf-proposal')?.scrollIntoView({block:'nearest'}));
 if(!native.value||!spec.value||value.kind!=='patch')return;
 // Both plans are read-only and use temporary values. Reuse an existing
 // current plan; an invalid current plan must not prevent a safer proposal.
 const config=candidateConfig.value,original=effective.value,gameSpec=spec.value;if(!config)return;candidateBusy.value=true;
 const ask=cfg=>ctx.performanceInvoke('performance_preview',{spec:gameSpec,javaPath:cfg.javaPath,memoryMb:cfg.memoryMb,launchOpts:cfg.launchOpts});
 try{
  if(!candidateCurrentPlan.value&&original.policy.memory_mode!=='manual'){try{const current=await ask(original);if(!dead&&ticket===proposalEpoch){candidateCurrentPlan.value=current;candidateCurrentUnavailable.value=!!current?.errors?.length}}catch(e){if(!dead&&ticket===proposalEpoch)candidateCurrentUnavailable.value=true}}
  if(dead||ticket!==proposalEpoch)return;
  const data=await ask(config);if(!dead&&ticket===proposalEpoch)candidatePlan.value=data
 }catch(e){if(!dead&&ticket===proposalEpoch){const code=performanceErrorCode(e?.message||e);candidateRejected.value=!!code;candidateError.value=code?localizedReason(code):t('performancePreviewUnavailable')}}
 finally{if(!dead&&ticket===proposalEpoch)candidateBusy.value=false}
},{flush:'post'})
const runtime=computed(()=>probe.value?.runtime||preview.value?.runtime||null)
const supportedGc=computed(()=>[...(probe.value?.supported_gc||preview.value?.supported_gc||[])].filter(x=>typeof x==='string'))
const knownRuntime=computed(()=>typeof(runtime.value?.path)==='string'&&runtime.value.path?runtime.value.path:effective.value.javaPath||'')
const actualArgs=computed(()=>Array.isArray(preview.value?.jvm_args)?preview.value.jvm_args.filter(x=>typeof x==='string').slice(0,128):[])
const diagnosticList=computed(()=>[...(preview.value?.errors||[]),...(preview.value?.warnings||[]),...(preview.value?.memory?.warnings||[]),...(preview.value?.reasons||[]),...(preview.value?.memory?.reasons||[])].slice(0,36).map(localizedReason).filter(Boolean))
const previewConfig=computed(()=>({scopeId:scoped.value?.id||'',policy:{...policy.value},memoryMb:effective.value.memoryMb,preview:preview.value?{requirement:preview.value.requirement,memory:preview.value.errors?.length?null:preview.value.memory,selected_gc:preview.value.errors?.length?null:preview.value.selected_gc,supported_gc:preview.value.supported_gc,runtime:preview.value.runtime?{major:preview.value.runtime.major,version:preview.value.runtime.version,distribution:preview.value.runtime.distribution,arch:preview.value.runtime.arch}:null}:null}))
const running=computed(()=>Array.isArray(ctx.performanceActiveIds)&&ctx.performanceActiveIds.length>0)
function field(key,value){if(saving.value)return;changePerformanceField(settings.value,scoped.value,key,value);notice.value=''}
function mode(value){changePerformanceField(settings.value,null,'ui_mode',value)}
function changeMemory(v){if(!Number.isFinite(v))return;target.value.memoryMb=normalizedHeapMb(v);field('memory_mode','manual')}
function changeXms(event){const raw=event.target.value.trim();if(!raw){field('xms_mb',null);return}const v=Number(raw);if(!Number.isInteger(v)||v<128||v>effective.value.memoryMb){notice.value=t(expert.value?'performanceXmsInvalid':'performanceManualRamInvalidPlain');event.target.value=policy.value.xms_mb??'';return}field('xms_mb',v)}
function changeJavaPath(v){target.value.javaPath=String(v).slice(0,4096);field('java_mode',v.trim()?'manual':'auto');field('java_distribution','auto');field('java_major',null);probe.value=null;probeError.value=''}
function changeArgs(v){if(scoped.value){scoped.value.jvmArgs=String(v).slice(0,32768);field('override_jvm_args',true)}else settings.value.defaultJvmArgs=String(v).slice(0,32768);if(policy.value.profile!=='custom')field('profile','custom')}
async function pickJava(){const owner=target.value,before=owner.javaPath;await ctx.pickJava?.(owner);if(!dead&&owner===target.value&&owner.javaPath&&owner.javaPath!==before){field('java_mode','manual');field('java_distribution','auto');field('java_major',null);probe.value=null}}
function chooseRuntime(event){const selected=inventory.value.find(r=>r.path===event.target.value);if(!selected)return;changeJavaPath(selected.path);if(JAVA_DISTRIBUTIONS.includes(selected.distribution))field('java_distribution',selected.distribution);if(Number.isInteger(selected.major))field('java_major',selected.major)}
// An explicit search bypasses native discovery's one-minute preview cache.
async function discover(){
 if(!native.value||inventoryBusy.value)return
 inventoryBusy.value=true;inventoryError.value=''
 try{
  const result=await ctx.performanceInvoke('discover_java_runtimes',{refresh:true})
  if(!Array.isArray(result))throw Error('JAVA_PROBE_FAILED')
  if(!dead){inventory.value=result.filter(r=>r&&typeof r.path==='string'&&r.path.length<=4096).slice(0,100);inventorySearched.value=true}
 }catch(e){if(!dead)inventoryError.value=performanceErrorCode(e?.message||e)?shownError(e):tr('Не удалось получить список Java. Повторите поиск.','Could not list Java runtimes. Try searching again.')}
 finally{if(!dead)inventoryBusy.value=false}
}
async function updateOfficialJava(){
 if(!native.value||!spec.value||running.value||ctx.isBusy||officialBusy.value||inventoryBusy.value)return
 const ticket=javaContextEpoch,gameSpec=spec.value
 officialBusy.value=true;officialVersion.value='';officialError.value=''
 try{
  // Downloads only the managed Mojang component for this game spec. Never
  // select it as a manual path or change any global/instance Java preference.
  const result=await ctx.performanceInvoke('refresh_official_java',{spec:gameSpec})
  if(!result||typeof result.version!=='string'||!result.version.trim())throw Error('JAVA_VERSION_UNAVAILABLE')
  if(dead||ticket!==javaContextEpoch)return
  officialVersion.value=result.version
  await discover()
  if(!dead&&ticket===javaContextEpoch)await loadPreview()
 }catch(e){
  if(!dead&&ticket===javaContextEpoch){const message=String(e?.message||e)
   officialError.value=message.startsWith('BUSY:')?tr('Лаунчер занят. Дождитесь окончания игры или другой операции и повторите.','The launcher is busy. Wait for the game or operation to finish and try again.'):performanceErrorCode(message)?shownError(e):tr('Не удалось обновить Java. Проверьте подключение и повторите.','Could not update Java. Check your connection and try again.')
  }
 }finally{if(!dead)officialBusy.value=false}
}
async function probeRuntime(){if(!native.value){await ctx.testJava?.(effective.value.javaPath);return}const path=effective.value.javaPath||knownRuntime.value;if(!path){await loadPreview();return}const ticket=++probeEpoch;probeBusy.value=true;probeError.value='';try{const data=await ctx.performanceInvoke('probe_java_runtime',{path});if(!dead&&ticket===probeEpoch)probe.value=data}catch(e){if(!dead&&ticket===probeEpoch){probe.value=null;probeError.value=shownError(e)}}finally{if(!dead&&ticket===probeEpoch)probeBusy.value=false}}
async function loadHardware(refresh=false){if(!native.value||hardwareBusy.value)return;const ticket=++hardwareEpoch;hardwareBusy.value=true;hardwareError.value='';try{const data=await ctx.performanceInvoke('get_hardware_info',{refresh});if(!dead&&ticket===hardwareEpoch)hardware.value=data}catch(e){if(!dead&&ticket===hardwareEpoch)hardwareError.value=String(e?.message||e)}finally{if(!dead&&ticket===hardwareEpoch)hardwareBusy.value=false}}
async function loadPreview(){if(!native.value||!spec.value){previewError.value=t('performanceSelectInstance');return}const ticket=++previewEpoch;previewBusy.value=true;previewError.value='';preview.value=null;const config=effective.value;try{const data=await ctx.performanceInvoke('performance_preview',{spec:spec.value,javaPath:config.javaPath,memoryMb:config.memoryMb,launchOpts:config.launchOpts});if(!dead&&ticket===previewEpoch)preview.value=data}catch(e){if(!dead&&ticket===previewEpoch)previewError.value=shownError(e)}finally{if(!dead&&ticket===previewEpoch)previewBusy.value=false}}
watch(()=>JSON.stringify([spec.value,scope.value,effective.value.policy.profile,effective.value.policy.game_mode,effective.value.policy.java_mode,effective.value.policy.java_distribution,effective.value.policy.java_major,effective.value.policy.memory_mode,effective.value.policy.xms_mb,effective.value.policy.gc,effective.value.policy.gc_logging,effective.value.policy.process_priority,effective.value.memoryMb,effective.value.javaPath,effective.value.jvmArgs,effective.value.envVars]),()=>{++previewEpoch;++probeEpoch;preview.value=null;probe.value=null;previewBusy.value=false;probeBusy.value=false;previewError.value='';probeError.value='';if(!saving.value)proposal.value=null})
async function latestBenchmark(){if(!native.value||!contextInstance.value)return;const ticket=++benchmarkEpoch;benchmarkError.value='';benchmarkChecked.value=false;try{const data=await ctx.performanceInvoke('benchmark_status',{instanceId:contextInstance.value.id,includeHistory:true});if(!dead&&ticket===benchmarkEpoch){benchmarkSummary.value=(Array.isArray(data?.records)?data.records:[]).find(r=>['completed','complete'].includes(r.status))||null;benchmarkChecked.value=true}}catch(e){if(!dead&&ticket===benchmarkEpoch)benchmarkError.value=String(e?.message||e)}}
watch(()=>contextInstance.value?.id,()=>{measuredEvidence.value=null;++benchmarkEpoch;benchmarkSummary.value=null;benchmarkChecked.value=false;benchmarkError.value='';proposal.value=null})
function section(event,kind){if(!event.currentTarget.open)return;if(kind==='hardware'&&!hardware.value)void loadHardware();if((kind==='java'||kind==='memory'||kind==='jvm')&&!preview.value&&!previewBusy.value&&native.value&&spec.value)void loadPreview();if(kind==='diagnostics')openDiagnostics.value=true;if(kind==='benchmarks')openBenchmarks.value=true}
const supportsGc=id=>['auto','standard','manual'].includes(id)||supportedGc.value.includes(id)||id===policy.value.gc
const javaDistributionAvailable=id=>['auto','mojang','system'].includes(id)||inventory.value.some(r=>r.distribution===id)||id===policy.value.java_distribution
const majorAvailable=major=>major===policy.value.java_major||(!preview.value?.requirement?.major||major===preview.value.requirement.major)&&(inventory.value.some(r=>r.major===major)||runtime.value?.major===major||major===preview.value?.requirement?.major)
const collectorEvidenceMatches=value=>{const e=value?.evidence,rt=preview.value?.runtime,mem=preview.value?.memory,req=preview.value?.requirement,gc=value?.policy?.gc;return!!(scoped.value&&e&&e.instanceId===scoped.value.id&&e.version===scoped.value.version&&e.loader===scoped.value.loader&&e.version===req?.game_version&&e.loader===req?.loader&&rt&&mem&&e.javaMajor===rt.major&&e.javaVersion===rt.version&&e.javaDistribution===rt.distribution&&e.xmsMb===mem.xms_mb&&e.xmxMb===mem.xmx_mb&&supportedGc.value.includes(gc)&&['g1','zgc','genzgc','shenandoah','parallel'].includes(gc)&&Array.isArray(e.recordIds)&&e.recordIds.length===2&&e.recordIds[0]!==e.recordIds[1]&&[e.p99Before,e.p99After,e.pauseBefore,e.pauseAfter].every(n=>Number.isFinite(n)&&n>0)&&e.p99After<=e.p99Before*.9&&e.pauseAfter<=e.pauseBefore*.9)}
const measuredGc=computed(()=>collectorEvidenceMatches(measuredEvidence.value)?measuredEvidence.value.policy.gc:null)
const safeText=(k,v)=>k==='gc'?gcLabel(v):k==='profile'?profileLabel(v):k==='java_distribution'?distributionLabel(v):k==='memory_mode'||k==='java_mode'?t(({auto:'performanceAutomatic',manual:'performanceManual',recommended:'performanceRecommended'})[v]||'performanceUnavailable'):k==='xms_mb'?v==null?t('performanceAutomatic'):String(v)+' MB':typeof v==='boolean'?(v?tr('Включено','On'):tr('Выключено','Off')):v==null?t('performanceAutomatic'):String(v)
const presetReason=id=>({standard:expert.value?tr('Официальная Java и стандартный сборщик. Ручные JVM-аргументы можно вернуть отменой.','Official Minecraft Java and standard GC. Undo restores manual JVM arguments.'):tr('Официальная Java и стандартная очистка памяти. Ручные параметры можно вернуть отменой.','Official Minecraft Java and default memory cleanup. Undo restores manual options.'),balanced:tr('Совместимые автоматические параметры, без обещания роста FPS.','Compatible automatic parameters, without promising an FPS increase.'),'frame-stability':expert.value?tr('Проверенная рекомендация по GC из измерений.','Measured, compatible garbage-collector recommendation.'):tr('Метод очистки памяти по сопоставимым измерениям.','Memory cleanup method based on comparable measurements.'),economy:tr('Меньше фоновой нагрузки. Пониженный приоритет может замедлить игру при конкуренции за CPU.','Less background activity. Below-normal priority can slow the game during CPU contention.')})[id]||''
function profilePreview(id){const patch=profilePolicy(id,measuredGc.value);if(!patch){notice.value=t(expert.value?'performanceFramesEvidence':'performanceFramesEvidencePlain');return}proposal.value={kind:'patch',patch,reason:presetReason(id),scope:scope.value,clearArgs:id==='standard'&&!!effective.value.jvmArgs};notice.value=''}
function applyRecommendation(value){
 if(!value||typeof value!=='object')return false;
 const specificGc=value.policy?.gc&&!['auto','standard'].includes(value.policy.gc),verified=specificGc&&value.measured===true&&collectorEvidenceMatches(value);
 if(specificGc&&!verified){notice.value=tr('Выберите параметры измеренной сборки и проверьте её точную конфигурацию.','Select the measured instance and check its exact configuration.');return false}
 if(value.measured===true&&!scoped.value){notice.value=tr('Для измеренной рекомендации выберите конкретную сборку.','Select the measured instance for this recommendation.');return false}
 const allowed=['memory_mode','gc','game_mode','process_priority','xms_mb'],patch={};for(const [key,val] of Object.entries(value.policy||{}))if(allowed.includes(key)&&validPerformanceField(key,val)&&(key!=='gc'||['auto','standard'].includes(val)||verified))patch[key]=val;
 if(!Object.keys(patch).length)return false;
 if(verified)measuredEvidence.value=value;
 proposal.value={kind:'patch',patch:{...patch,profile:verified?'frame-stability':'custom'},reason:typeof value.reason==='string'?value.reason.slice(0,700):t('performanceRecommendation'),scope:scope.value};return true
}
function proposeReset(){if(!scoped.value)return profilePreview('standard');proposal.value={kind:'inherit',scope:scope.value,reason:t('performanceInheritHint')}}
function proposeUndo(){const value=target.value.performanceUndo;if(value)proposal.value={kind:'restore',scope:scope.value,value,reason:t('performanceUndoHint')}}
const workingCurrent=computed(()=>scoped.value?.performanceLastWorking?.spec===spec.value&&!!scoped.value?.performanceLastWorking)
function proposeWorking(){const work=scoped.value?.performanceLastWorking;if(work&&workingCurrent.value)proposal.value={kind:'restore',scope:scope.value,value:work.config,reason:t('performanceWorkingHint')}}
const validPlan=plan=>plan&&!plan.errors?.length?plan:null
const resolvedHeap=(config,plan)=>Number.isFinite(validPlan(plan)?.memory?.xmx_mb)?plan.memory.xmx_mb:config?.policy?.memory_mode==='manual'?config.memoryMb:null
const amountText=amount=>ram(amount)+(expert.value||amount%512!==0?' ('+fmtNum(amount)+' MB)':'')
const formatHeap=(config,plan)=>{const amount=resolvedHeap(config,plan);return Number.isFinite(amount)?amountText(amount)+' · '+memoryModeLabel(config.policy.memory_mode):memoryModeLabel(config.policy.memory_mode)}
const fieldReason=(key,mode)=>{
 if(proposal.value?.kind==='inherit')return t('performanceReasonInherit');if(proposal.value?.kind==='restore')return t('performanceReasonRestore');
 switch(key){
 case 'memory_mode':{const reasons=validPlan(candidatePlan.value)?.memory?.reasons||[];return reasons.length?reasons.slice(0,2).map(localizedReason).join(' '):t('performanceReasonMemory')}
 case 'xms_mb':return t('performanceReasonInitialMemory');case 'java_mode':case 'java_distribution':case 'java_major':case 'runtime':return t('performanceReasonRuntime');
 case 'gc':return mode==='frame-stability'?proposal.value.reason:t('performanceReasonCleanup');case 'gc_logging':return t('performanceReasonLogging');case 'process_priority':return candidateConfig.value?.policy.process_priority==='economy'?t('performanceReasonPriorityLow'):t('performanceReasonPriorityNormal');case 'game_mode':return t('performanceGameHint');case 'jvm_args':return t('performanceReasonArguments');default:return proposal.value?.reason||''
 }
}
const differences=computed(()=>{
 const value=proposal.value,after=candidateConfig.value,before=effective.value;if(!value||!after)return [];
 const oldPlan=validPlan(candidateCurrentPlan.value||preview.value),newPlan=validPlan(candidatePlan.value),old=before.policy,next=after.policy,rows=[];
 const add=(key,label,from,to,change=from!==to,major=false,delta=null)=>{if(change)rows.push({key,label,from,to,reason:fieldReason(key,next.profile),major,delta})};
 const fromHeap=resolvedHeap(before,oldPlan),toHeap=resolvedHeap(after,newPlan),delta=Number.isFinite(fromHeap)&&Number.isFinite(toHeap)?toHeap-fromHeap:null;
 const major=Number.isFinite(delta)&&delta!==0&&(Math.abs(delta)>=1024||Math.abs(delta)/Math.max(1,fromHeap)>=.25);
 add('memory_mode',heapLabel.value,formatHeap(before,oldPlan),formatHeap(after,newPlan),old.memory_mode!==next.memory_mode||old.memory_mode==='manual'&&before.memoryMb!==after.memoryMb||Number.isFinite(delta)&&delta!==0,major,major?(delta<0?'−':'+')+ram(Math.abs(delta)):null);
 const start=(cfg,plan)=>{const size=validPlan(plan)?.memory?.xms_mb??cfg.policy.xms_mb;return Number.isFinite(size)?amountText(size):t('performanceAutomatic')};
 add('xms_mb',expert.value?'Xms · '+t('performanceXms'):t('performanceXms'),start(before,oldPlan),start(after,newPlan),old.xms_mb!==next.xms_mb||oldPlan&&newPlan&&oldPlan.memory?.xms_mb!==newPlan.memory?.xms_mb);
 const runtimeText=(cfg,plan)=>{const runtime=validPlan(plan)?.runtime;return runtime?.version?runtime.version+' · '+distributionLabel(runtime.distribution):cfg.policy.java_mode==='manual'?t('performanceManual'):t('performanceAutomatic')};
 const runtimeChanged=old.java_mode!==next.java_mode||old.java_distribution!==next.java_distribution||old.java_major!==next.java_major||before.javaPath!==after.javaPath;
 add('runtime',t('performanceJava'),runtimeText(before,oldPlan),runtimeText(after,newPlan),runtimeChanged||oldPlan&&newPlan&&runtimeText(before,oldPlan)!==runtimeText(after,newPlan));
 if(old.java_distribution!==next.java_distribution)add('java_distribution',t('performanceJavaDistribution'),distributionLabel(old.java_distribution),distributionLabel(next.java_distribution));
 if(old.java_major!==next.java_major)add('java_major',t('performanceJavaMajor'),old.java_major??t('performanceAutomatic'),next.java_major??t('performanceAutomatic'));
 add('gc',gcTitle.value,gcDisplay(oldPlan?.selected_gc||old.gc),gcDisplay(newPlan?.selected_gc||next.gc),old.gc!==next.gc||oldPlan&&newPlan&&oldPlan.selected_gc!==newPlan.selected_gc);
 add('profile',t('performanceProfile'),profileLabel(old.profile),profileLabel(next.profile));
 for(const [key,label] of [['gc_logging',expert.value?t('performanceGcLogging'):t('performanceCleanupLogPlain')],['process_priority',t('performanceProcessPriority')],['game_mode',t('performanceGameMode')]])if(old[key]!==next[key])add(key,label,key==='process_priority'?t('performancePriority'+({normal:'Normal',high:'High',economy:'Economy'})[old[key]]):safeText(key,old[key]),key==='process_priority'?t('performancePriority'+({normal:'Normal',high:'High',economy:'Economy'})[next[key]]):safeText(key,next[key]));
 if(value.kind==='inherit'&&Object.keys(before.overrides).length)add('inherit',t('performanceOverrides'),t('performanceProfileCustom'),t('performanceGlobal'),true);
 if(before.jvmArgs!==after.jvmArgs)add('jvm_args',t('performanceManualArgsPlain'),before.jvmArgs?t('performanceManual'):t('performanceStandardGc'),after.jvmArgs?t('performanceManual'):t('performanceStandardGc'),true);
 return rows
})
async function commitProposal(){const selected=proposal.value,inst=scoped.value,owner=target.value;if(!selected||saving.value||candidateBusy.value||candidateRejected.value||candidatePlan.value?.errors?.length||selected.scope!==scope.value)return;const previous=performanceSnapshot(settings.value,inst),oldUndo=owner.performanceUndo;saving.value=true;try{if(selected.kind==='inherit')resetInstancePerformance(inst);else if(selected.kind==='restore'){if(!restorePerformanceSnapshot(settings.value,inst,selected.value))throw Error(t('performanceInvalid'))}else{const old=inst?normalizeInstancePolicy(owner.performance,owner):normalizeGlobalPerformance(owner.performance,owner);owner.performance={...old,...selected.patch};if(selected.clearArgs){if(inst){owner.jvmArgs='';owner.performance.override_jvm_args=true}else owner.defaultJvmArgs=''}}owner.performanceUndo=previous;if(ctx.performancePersist&&!await ctx.performancePersist())throw Error(t('performanceSaveFailed'));if(!dead){proposal.value=null;notice.value=t('performanceApplied');preview.value=null}}catch(e){restorePerformanceSnapshot(settings.value,inst,previous);if(oldUndo)owner.performanceUndo=oldUndo;else delete owner.performanceUndo;if(!dead)notice.value=String(e?.message||e)}finally{if(!dead)saving.value=false}}
async function openGpu(){if(!native.value)return;try{await ctx.performanceInvoke('open_gpu_preferences')}catch(e){notice.value=String(e?.message||e)}}
function setBandwidth(event){const v=Number(event.target.value);if(!Number.isFinite(v)||event.target.value.trim()===''){event.target.value=normalizedBandwidth(settings.value.downloadBandwidthMiB);return}settings.value.downloadBandwidthMiB=normalizedBandwidth(v);event.target.value=settings.value.downloadBandwidthMiB}
const bandwidthValue=computed(()=>normalizedBandwidth(settings.value.downloadBandwidthMiB))
const bandwidthStatus=computed(()=>!native.value?t('performanceDesktopOnly'):ctx.bandwidthError?t('performanceBandwidthFailed'):(ctx.bandwidthApplied?.mib===bandwidthValue.value&&ctx.bandwidthApplied.concurrency===settings.value.maxConcurrentDownloads&&ctx.bandwidthApplied.maxWrites===settings.value.maxConcurrentWrites&&ctx.bandwidthApplied.cacheGib===settings.value.cacheLimitGb)?t('performanceBandwidthApplied'):t('performanceBandwidthPending'))
</script>
<template>
 <div class="pc-performance">
  <section class="perf-overview cc-band" data-setting-key="performanceOverview">
   <div class="perf-scope" :data-local="!!scoped">
    <div class="perf-scope-copy"><span class="perf-scope-kind">{{scoped?t('performanceInstanceScope'):t('performanceGlobal')}}</span><strong v-if="scoped">{{scoped.name}}</strong><p>{{scoped?t('performanceScopeLocalHint'):t('performanceScopeGlobalHint')}}</p></div>
    <ControlSelect id="cc-performance-scope" setting-key="performanceScope" :model-value="scoped?.id||''" :options="scopes" :label="t('performanceScope')" @update:model-value="scope=$event"/>
   </div>
   <div class="settings-toggle-row cc-form-row"><label class="cc-caption bold" for="cc-performance-ui-mode">{{t('performanceMode')}}<span v-if="scoped" class="secondary xs"> · {{tr('для всех сборок','all instances')}}</span></label><ControlSelect id="cc-performance-ui-mode" setting-key="performanceMode" :model-value="policy.ui_mode" :options="[{value:'normal',label:t('performanceNormal')},{value:'expert',label:t('performanceExpert')}]" :label="t('performanceMode')" @update:model-value="mode"/></div>
   <p class="perf-help">{{tr('Режим интерфейса меняется сразу для всех сборок. Параметры игры применяются при следующем запуске.','The interface mode changes immediately for all instances. Game settings apply on the next launch.')}}</p>
   <div class="perf-current-summary">
    <div class="perf-memory-summary"><span class="perf-summary-label">{{heapLabel}}</span><strong>{{Number.isFinite(actualHeap)?ram(actualHeap):t('performanceAutomatic')}}</strong><span class="perf-memory-meta">{{memoryModeLabel(policy.memory_mode)}}<template v-if="!Number.isFinite(actualHeap)&&recommendation"> · {{tr('Оценка','Estimate')}} {{ram(recommendation)}}</template></span></div>
    <dl class="perf-current-spec"><div><dt>{{t('performanceProfile')}}</dt><dd>{{profileLabel(policy.profile)}}</dd></div><div><dt>Java</dt><dd>{{runtime?.version||runtime?.major||(effective.javaPath?t('performanceManual'):t('performanceAutomatic'))}}</dd></div><div><dt>{{gcTitle}} <ContextHelp topic="gc" :lang="lang" :variant="currentGc==='genzgc'?'generational-zgc':currentGc"/></dt><dd>{{gcDisplay(currentGc)}}</dd></div><div><dt>{{t('performanceGameMode')}}</dt><dd>{{policy.game_mode?tr('Включён','On'):tr('Выключен','Off')}}</dd></div></dl>
   </div>
   <p class="perf-help perf-overview-note"><span v-if="!scoped&&contextInstance">{{t('performanceCheckContext')}}: <strong>{{contextInstance.name}}</strong>. </span>{{t('performanceIntro')}}</p>
   <div class="perf-row-buttons"><button type="button" class="btn brand sm" data-setting-key="performanceOptimize" @click="profilePreview('balanced')"><Zap :size="14"/>{{t('performanceOptimize')}}</button><button type="button" class="btn sm" :disabled="previewBusy||!native" @click="loadPreview()"><Search :size="14"/>{{previewBusy?t('checking'):t('performanceCheck')}}</button><button type="button" class="btn sm" :disabled="!native||!contextInstance" @click="latestBenchmark">{{t('performanceLatestMeasurements')}}</button></div>
   <p v-if="benchmarkSummary" class="perf-help"><template v-if="Number.isFinite(benchmarkSummary.frames?.presents?.average_fps)">{{tr('Present-события','Present events')}}: {{fmtNum(benchmarkSummary.frames.presents.average_fps)}} FPS · </template><template v-if="Number.isFinite(benchmarkSummary.prepare_spawn_ms)">{{(expert?tr('Подготовка → запуск JVM','Prepare → JVM spawn'):tr('Подготовка до запуска Java','Preparation before Java starts'))}}: {{fmtNum(benchmarkSummary.prepare_spawn_ms)}} ms</template><template v-if="!Number.isFinite(benchmarkSummary.frames?.presents?.average_fps)&&!Number.isFinite(benchmarkSummary.prepare_spawn_ms)">{{t('performanceUnavailable')}}</template></p><p v-else-if="benchmarkError||benchmarkChecked" role="status" class="perf-help">{{benchmarkError||t('performanceNoMeasurements')}}</p><p v-if="previewBusy||previewError||preview" role="status" class="perf-help">{{previewBusy?t('checking'):previewError|| (preview?.errors?.length?localizedReason(preview.errors[0]):preview?.runtime_pending?t('performanceRuntimePending'):t('performanceChecked'))}}</p>
   <p v-if="notice" class="perf-status" role="status" aria-live="polite">{{notice}}</p>
   <div v-if="proposal" class="perf-proposal" role="region" :aria-label="t('performanceProposal')">
    <div class="perf-proposal-title"><strong>{{t('performanceProposal')}}</strong><span>{{scoped?.name||t('performanceGlobal')}}</span></div><p>{{plainTerms(proposal.reason)}}</p><p v-if="candidateCurrentUnavailable" class="perf-help">{{tr('Текущая конфигурация не подтверждена; показаны сохранённые значения.','The current configuration could not be verified; stored values are shown.')}}</p>
    <div v-if="differences.length" class="perf-changes" role="list" :aria-label="t('performanceProposal')">
      <div v-for="row in differences" :key="row.key" role="listitem" class="perf-change" :class="{substantial:row.major}" :data-change-key="row.key">
        <div class="perf-change-heading"><strong>{{row.label}}</strong><span v-if="row.delta" class="perf-delta" :aria-label="t('performanceSubstantialChange')+' '+row.delta">{{row.delta}}</span></div>
        <div class="perf-change-values"><div><span>{{t('performanceCurrentValue')}}</span><strong>{{row.from}}</strong></div><ChevronRight :size="14" aria-hidden="true"/><div><span>{{t('performanceProposedValue')}}</span><strong>{{row.to}}</strong></div></div>
        <p>{{plainTerms(row.reason)}}</p>
      </div>
    </div><p v-else-if="!candidateBusy">{{t('performanceNoChanges')}}</p>
    <p v-if="candidateBusy||candidateError" class="perf-help" :class="{warn:candidateRejected}" role="status">{{candidateBusy?t('checking'):candidateError}}</p><div v-if="candidatePlan" class="perf-help" aria-live="polite"><p v-if="candidatePlan.runtime_pending">{{t('performanceRuntimePending')}}</p><ul v-if="candidatePlan.errors?.length" class="perf-diagnostics-list warn"><li v-for="(error,i) in candidatePlan.errors" :key="i">{{localizedReason(error)}}</li></ul></div><p class="perf-help">{{t('performanceNextLaunch')}}</p><div class="perf-row-buttons"><button type="button" class="btn brand sm" :disabled="saving||candidateBusy||candidateRejected||!!candidatePlan?.errors?.length" data-performance-apply @click="commitProposal">{{saving?t('checking'):t('performanceApply')}}</button><button class="btn sm" :disabled="saving" @click="proposal=null">{{t('cancel')}}</button></div>
   </div>
  </section>
  <h3 class="cc-group-label perf-group-label">{{t('performanceConfigurationGroup')}}</h3>
  <div class="perf-band cc-band" data-performance-group="launch">
  <details class="perf-section" data-setting-key="performanceProfiles"><summary><span>{{t('performanceProfiles')}}</span><ContextHelp topic="profiles" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary>
   <div v-if="scoped" class="ux-scope" data-scope-field="profile">
     <span>{{Object.hasOwn(effective.overrides,'profile')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'profile')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'profile')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="perf-presets"><button v-for="id in PERFORMANCE_PROFILES.filter(p=>p!=='custom')" :key="id" type="button" class="perf-preset btn" :aria-pressed="policy.profile===id" :disabled="id==='frame-stability'&&!measuredGc" @click="profilePreview(id)"><strong>{{profileLabel(id)}}</strong><span>{{id==='frame-stability'&&!measuredGc?t(expert?'performanceFramesEvidence':'performanceFramesEvidencePlain'):presetReason(id)}}</span></button></div>
   <div class="perf-row-buttons"><button type="button" class="btn sm" @click="proposeReset"><RotateCcw :size="14"/>{{scoped?t('performanceInherit'):t('performanceRestoreStandard')}}</button><button v-if="target.performanceUndo" type="button" class="btn sm" @click="proposeUndo">{{t('performanceUndo')}}</button><button v-if="scoped?.performanceLastWorking" type="button" class="btn sm" :disabled="!workingCurrent" :title="!workingCurrent?tr('Конфигурация относится к другой версии сборки.','Configuration belongs to another instance version.'):undefined" @click="proposeWorking">{{t('performanceLastWorking')}}</button></div>
    <p v-if="scoped?.performanceLastWorking&&!workingCurrent" class="perf-help">{{tr('Последняя рабочая конфигурация относится к другой версии сборки.','The last working configuration belongs to another instance version.')}}</p>
  </details>
  <details class="perf-section" data-setting-key="performanceJava" @toggle="section($event,'java')"><summary><span>Java</span><ContextHelp topic="java" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{t('performanceJavaMode')}}</span><ControlSelect id="cc-perf-java-mode" setting-key="performanceJavaMode" :model-value="policy.java_mode" :options="javaModes" :label="t('performanceJavaMode')" @update:model-value="field('java_mode',$event)"/></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="java_mode">
     <span>{{Object.hasOwn(effective.overrides,'java_mode')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'java_mode')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'java_mode')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <p class="perf-help">{{t('performanceOfficialJavaHint')}} <template v-if="preview?.requirement?.major">{{tr('Требуется','Required')}} Java {{preview.requirement.major}} · {{val(preview.requirement.source)}}</template></p>
   <div class="perf-field"><label class="perf-row-title" for="cc-perf-java-path">{{t('javaLocationTitle')}}</label><ContextHelp topic="javaPath" :lang="lang"/><div class="perf-inline"><input id="cc-perf-java-path" data-setting-key="javaLocationTitle" :value="javaPathValue" maxlength="4096" class="input cc-path-input grow" :title="javaPathValue||t('javaAutoPlaceholder')" :placeholder="scoped&&effective.javaPath?effective.javaPath:t('javaAutoPlaceholder')" :aria-label="t('javaPathLabel')" @change="changeJavaPath($event.target.value)"/><button v-if="ctx.tauri" class="btn icon" :aria-label="t('pickJava')" :title="t('pickJava')" @click="pickJava"><FolderOpen :size="15"/></button><button v-if="javaPathValue" class="btn icon" :aria-label="t('copyJava')" :title="t('copyJava')" @click="ctx.copyText?.(javaPathValue)"><Copy :size="14"/></button></div><p class="perf-help" role="status">{{probeError||runtime?.version||(!scoped?ctx.javaInfo:'')||t('javaAutoNote')}}<template v-if="scoped&&!javaPathValue&&effective.javaPath"> · {{t('performanceGlobal')}}</template></p></div>
   <div class="perf-row-buttons"><button class="btn sm" :disabled="!ctx.tauri||probeBusy" @click="probeRuntime"><Search :size="14"/>{{t('checkBtn')}}</button><button class="btn sm" :disabled="!native||inventoryBusy||officialBusy" :aria-busy="inventoryBusy" @click="discover">{{inventoryBusy?tr('Ищем Java…','Searching for Java…'):t('performanceDiscoverJava')}}</button><button type="button" class="btn sm" data-refresh-official-java :disabled="!native||!spec||running||ctx.isBusy||inventoryBusy||officialBusy" :aria-busy="officialBusy" @click="updateOfficialJava"><RefreshCw :size="14"/>{{t('performanceUpdateOfficialJava')}}</button><button v-if="javaPathValue" class="btn sm" @click="changeJavaPath('')">{{t('javaResetAuto')}}</button></div>
   <p class="perf-help" data-official-java-status role="status" :class="{warn:officialError}"><template v-if="officialError">{{officialError}}</template><template v-else-if="officialBusy">{{tr('Проверяем официальную Java и загружаем недостающие файлы…','Checking official Java and downloading any missing files…')}}</template><template v-else-if="officialVersion">{{tr('Официальная Java готова:','Official Java ready:')}} {{officialVersion}}</template><template v-else-if="!spec">{{t('performanceSelectInstance')}}</template><template v-else-if="running||ctx.isBusy">{{tr('Обновление будет доступно после завершения игры или другой операции.','Updating is available after the game or operation finishes.')}}</template><template v-else>{{tr('Официальная Java для сборки','Official Java for')}} «{{contextInstance?.name}}» ({{spec}}). {{tr('Ручной выбор Java не изменится.','Your manual Java selection will not change.')}}</template></p>
   <p v-if="inventorySearched&&!inventoryBusy&&!inventoryError&&!inventory.length" class="perf-help" role="status">{{tr('Установленная Java не найдена.','No installed Java runtimes found.')}}</p>
   <p v-if="inventoryError" class="perf-help warn" role="status">{{inventoryError}}</p><div v-if="inventory.length" class="perf-field"><label for="cc-perf-installed-java">{{t('performanceInstalledJava')}}</label><select id="cc-perf-installed-java" class="input" :value="effective.javaPath" @change="chooseRuntime"><option value="">{{t('performanceSelectJava')}}</option><option v-for="j in inventory" :key="j.path" :value="j.path">{{j.distribution||j.vendor}} · {{j.version||j.major}} · {{j.arch||''}}</option></select></div>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{t('performanceJavaDistribution')}} <ContextHelp topic="javaDistribution" :lang="lang"/></span><select data-setting-key="performanceJavaDistribution" class="input perf-select" :value="policy.java_distribution" :disabled="!expert" :aria-label="t('performanceJavaDistribution')" @change="field('java_distribution',$event.target.value)"><option v-for="id in JAVA_DISTRIBUTIONS" :key="id" :value="id" :disabled="!javaDistributionAvailable(id)">{{distributionLabel(id)}}{{id==='graalvm'?' · '+tr('экспериментально','experimental'):''}}</option></select></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="java_distribution">
     <span>{{Object.hasOwn(effective.overrides,'java_distribution')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'java_distribution')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'java_distribution')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{t('performanceJavaMajor')}} <ContextHelp topic="javaVersion" :lang="lang"/></span><select data-setting-key="performanceJavaMajor" class="input perf-select" :value="policy.java_major??''" :disabled="!expert" :aria-label="t('performanceJavaMajor')" @change="field('java_major',$event.target.value?Number($event.target.value):null)"><option value="">{{t('performanceAutomatic')}}</option><option v-for="major in [...new Set([8,16,17,21,25,...inventory.map(r=>r.major).filter(Number.isInteger),...(policy.java_major?[policy.java_major]:[])])].sort((a,b)=>a-b)" :key="major" :value="major" :disabled="!majorAvailable(major)">Java {{major}}</option></select></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="java_major">
     <span>{{Object.hasOwn(effective.overrides,'java_major')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'java_major')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'java_major')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <p v-if="!expert" class="perf-help">{{t('performanceExpertHint')}}</p>
  </details>
  <details class="perf-section" data-setting-key="performanceMemory" @toggle="section($event,'memory')"><summary><span>{{t('performanceMemory')}}</span><ContextHelp topic="heap" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary>
   <div class="settings-toggle-row cc-form-row"><label class="cc-caption bold" for="cc-perf-memory-mode">{{t('performanceMemoryMode')}}</label><ControlSelect id="cc-perf-memory-mode" setting-key="performanceMemoryMode" :model-value="policy.memory_mode" :options="memoryModes" :label="t('performanceMemoryMode')" @update:model-value="field('memory_mode',$event)"/></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="memory_mode">
     <span>{{Object.hasOwn(effective.overrides,'memory_mode')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'memory_mode')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'memory_mode')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="perf-field" data-setting-key="allocatedMemoryTitle"><div class="perf-row-title">{{heapLabel}} <ContextHelp topic="xmx" :lang="lang"/></div><p class="perf-help">{{tr('Физическая память','Physical memory')}}: {{ram(physicalMemory)}}<template v-if="availableMemory!=null"> · {{tr('доступно','available')}} {{ram(availableMemory)}}</template></p>
    <div class="perf-row-buttons"><button v-if="recommendation" type="button" class="btn sm" @click="field('memory_mode','recommended')">{{t('performanceRecommended')}} · {{ram(recommendation)}}</button><span v-if="memoryWarn" class="perf-warning">{{t('ramWarning',{amount:ram(physicalMemory)})}}</span></div>
    <div class="perf-ram-row"><div class="ram-slider-wrap grow"><div class="ram-track-box"><div class="ram-track"><div class="ram-fill" :style="{width:percent+'%'}"></div><div class="ram-thumb" :style="{left:percent+'%'}"></div></div><input class="ram-native-input" type="range" min="512" :max="ramMax" step="1" :value="effective.memoryMb" :aria-label="t('memoryLabel')" :aria-valuetext="effective.memoryMb+' MB'" @input="changeMemory(Number($event.target.value))"/></div><div class="ram-marks"><button v-for="mb in marks" :key="mb" type="button" class="ram-mark" :class="{active:effective.memoryMb===mb&&policy.memory_mode==='manual'}" :style="{left:(mb-512)/(ramMax-512)*100+'%'}" @click="changeMemory(mb)"><span class="ram-mark-dot"/><span class="ram-mark-lbl">{{ram(mb)}}</span></button></div></div><input type="number" min="512" max="65536" step="1" class="input perf-mb" :value="effective.memoryMb" :aria-label="t('memoryLabel')" @change="changeMemory($event.target.valueAsNumber)" @keydown.enter.prevent="changeMemory($event.target.valueAsNumber)"/></div>
    <p class="perf-help">{{policy.memory_mode==='manual'?t(expert?'performanceManualRam':'performanceManualRamPlain'):t('performanceAutoRam')}} {{t(expert?'performanceNativeMemoryHint':'performanceNativeMemoryPlain')}}</p>
   </div>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{expert?'Xms · '+t('performanceXms'):t('performanceInitialMemoryPlain')}} <ContextHelp topic="xms" :lang="lang"/></span><input data-setting-key="performanceXms" class="input perf-mb" :disabled="!expert" type="number" min="128" max="65536" step="1" :value="policy.xms_mb??''" :placeholder="t('performanceAutomatic')" :aria-label="t(expert?'performanceXms':'performanceInitialMemoryPlain')" @change="changeXms"/></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="xms_mb">
     <span>{{Object.hasOwn(effective.overrides,'xms_mb')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'xms_mb')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'xms_mb')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <button v-if="scoped" class="btn quiet sm" @click="clearPerformanceField(settings,scoped,'memory_mode');clearPerformanceField(settings,scoped,'xms_mb')">{{t('memoryResetDefault')}}</button>
  </details>
  <details class="perf-section cc-java-expert" data-setting-key="performanceJvm" @toggle="section($event,'jvm')"><summary><span>{{expert?'JVM · GC':t('performanceCleanupAndLaunch')}}</span><ContextHelp topic="jvm" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{gcTitle}} <ContextHelp topic="gc" :lang="lang" :variant="policy.gc==='genzgc'?'generational-zgc':policy.gc"/></span><select class="input perf-select" data-setting-key="performanceGc" :value="policy.gc" :disabled="!expert" :aria-label="gcTitle" @change="field('gc',$event.target.value)"><option v-for="id in GC_MODES" :key="id" :value="id" :disabled="!supportsGc(id)">{{gcDisplay(id)}}{{id==='parallel'?' · '+tr('экспериментально','experimental'):''}}</option></select></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="gc">
     <span>{{Object.hasOwn(effective.overrides,'gc')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'gc')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'gc')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <p class="perf-help">{{!supportedGc.length?t(expert?'performanceGcUnknown':'performanceCleanupUnknownPlain'):t(expert?'performanceGcCompatible':'performanceCleanupCompatiblePlain')}} {{t('performanceNextLaunch')}}</p>
   <div class="settings-toggle-row cc-form-row" data-setting-key="performanceGcLogging"><span class="cc-caption bold">{{t(expert?'performanceGcLogging':'performanceCleanupLogPlain')}} <ContextHelp topic="gcLogging" :lang="lang"/></span><button type="button" role="switch" class="toggle" :class="{on:policy.gc_logging}" :aria-checked="policy.gc_logging" :aria-label="t(expert?'performanceGcLogging':'performanceCleanupLogPlain')" @click="field('gc_logging',!policy.gc_logging)"><ControlSwitchThumb :active="policy.gc_logging"/></button></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="gc_logging">
     <span>{{Object.hasOwn(effective.overrides,'gc_logging')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'gc_logging')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'gc_logging')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="perf-field"><label class="perf-row-title" for="cc-perf-jvm">{{t(expert?'jvmArgsGlobalTitle':'performanceManualArgsPlain')}}</label><ContextHelp topic="jvmArgs" :lang="lang"/><textarea id="cc-perf-jvm" data-setting-key="jvmArgsGlobalTitle" class="input perf-args" :value="jvmValue" maxlength="32768" :placeholder="t(expert?'jvmArgsGlobalPh':'performanceManualArgsPlaceholder')" :aria-label="t(expert?'jvmArgsGlobalTitle':'performanceManualArgsPlain')" @input="changeArgs($event.target.value)"/><p class="perf-help">{{t(expert?'jvmArgsGlobalDesc':'performanceManualArgsHintPlain')}}</p><button v-if="scoped" class="btn quiet sm" @click="clearPerformanceField(settings,scoped,'override_jvm_args')">{{t('memoryResetDefault')}}</button></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="override_jvm_args">
     <span>{{Object.hasOwn(effective.overrides,'override_jvm_args')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'override_jvm_args')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'override_jvm_args')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="perf-field"><label class="perf-row-title" for="cc-perf-env">{{t('envVarsTitle')}}<span v-if="scoped" class="secondary"> · {{t('performanceGlobal')}}</span></label><textarea id="cc-perf-env" class="input perf-args" data-setting-key="envVarsTitle" v-model="settings.defaultEnvVars" maxlength="32768" :placeholder="t('envVarsPh')" :aria-label="t('envVarsTitle')"/><p class="perf-help">{{t('envVarsDesc')}}</p></div>
   <button class="btn sm" :disabled="previewBusy||!native" @click="loadPreview()">{{t('performanceCheck')}}</button><p v-if="previewError" class="perf-help warn" role="alert">{{previewError}}</p><ul v-if="diagnosticList.length" class="perf-diagnostics-list"><li v-for="(d,i) in diagnosticList" :key="i">{{d}}</li></ul><pre v-if="expert&&actualArgs.length" class="perf-args-preview selectable">{{actualArgs.join('\n')}}</pre><p v-else-if="expert" class="perf-help">{{t('performancePreviewUnavailable')}}</p><p v-else class="perf-help">{{t('performanceExpertHint')}}</p>
  </details>
  <details class="perf-section" data-setting-key="performanceGaming"><summary><span>{{t('performanceGaming')}}</span><ChevronRight :size="14" class="perf-chevron"/></summary>
   <div class="settings-toggle-row cc-form-row" data-setting-key="performanceGameMode"><div class="cc-caption-stack"><span class="cc-caption bold">{{t('performanceGameMode')}} <ContextHelp topic="gameMode" :lang="lang"/></span><p class="cc-help">{{t('performanceGameHint')}}</p></div><button role="switch" type="button" class="toggle" :class="{on:policy.game_mode}" :aria-checked="policy.game_mode" :aria-label="t('performanceGameMode')" @click="field('game_mode',!policy.game_mode)"><ControlSwitchThumb :active="policy.game_mode"/></button></div>
   <div v-if="scoped" class="ux-scope" data-scope-field="game_mode">
     <span>{{Object.hasOwn(effective.overrides,'game_mode')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'game_mode')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'game_mode')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="settings-toggle-row cc-form-row"><span class="cc-caption bold">{{t('performanceProcessPriority')}} <ContextHelp topic="processPriority" :lang="lang"/></span><select id="cc-perf-priority" data-setting-key="performanceProcessPriority" class="input perf-select" :value="policy.process_priority" :disabled="!expert||hardware?.process_priority_support===false" :aria-label="t('performanceProcessPriority')" @change="field('process_priority',$event.target.value)"><option v-for="o in priorityOptions" :key="o.value" :value="o.value">{{o.label}}</option></select></div><p class="perf-help">{{t('performancePriorityHint')}}</p>
   <div v-if="scoped" class="ux-scope" data-scope-field="process_priority">
     <span>{{Object.hasOwn(effective.overrides,'process_priority')?tr('Переопределено для этой сборки','Overridden for this instance'):tr('Из общих настроек','From global settings')}}</span>
     <button v-if="Object.hasOwn(effective.overrides,'process_priority')" type="button" :disabled="saving" @click="clearPerformanceField(settings,scoped,'process_priority')">{{tr('Восстановить общее значение','Use global value')}}</button>
   </div>
   <div class="perf-row-title" data-setting-key="performanceGpuPreference">{{t('performanceGpuPreference')}} <ContextHelp topic="gpuPreference" :lang="lang"/></div><p class="perf-help">{{t('performanceGpuHint')}}</p><div v-if="knownRuntime" class="perf-inline"><span class="perf-path selectable" :title="knownRuntime">{{knownRuntime}}</span><button class="btn icon" :title="t('copyJava')" :aria-label="t('copyJava')" @click="ctx.copyText?.(knownRuntime)"><Copy :size="14"/></button></div><p v-else class="perf-help">{{t('performanceGpuPathUnknown')}}</p><button class="btn sm" :disabled="!native||hardware?.gpu_preference_support==='unsupported'" @click="openGpu">{{t('performanceWindowsGpu')}} <ExternalLink :size="13"/></button>
  </details>
  </div>
  <h3 class="cc-group-label perf-group-label">{{t('performanceMeasurementGroup')}}</h3>
  <div class="perf-band cc-band" data-performance-group="diagnostics">
  <details class="perf-section" data-setting-key="performanceHardware" @toggle="section($event,'hardware')"><summary><span>{{t('performanceHardware')}}</span><ChevronRight :size="14" class="perf-chevron"/></summary>
   <p v-if="!hardware" class="perf-help" role="status">{{hardwareBusy?t('checking'):hardwareError||t('performanceHardwareHint')}}</p>
   <template v-else><dl class="perf-spec">
    <dt>{{expert?'CPU':tr('Процессор','Processor')}} <ContextHelp topic="cpu" :lang="lang"/></dt><dd>{{val(hardware.cpu_name)}} · {{val(hardware.architecture)}}</dd><dt>{{tr('Ядра / потоки','Cores / threads')}}</dt><dd>{{fmtNum(hardware.physical_cores)}} / {{fmtNum(hardware.logical_cores)}}</dd><dt>{{expert?'RAM':tr('Оперативная память','System memory')}} <ContextHelp topic="ram" :lang="lang"/></dt><dd>{{ram(hardware.ram_total_mb)}} · {{tr('доступно','available')}} {{ram(hardware.ram_available_mb)}}</dd><dt>{{tr('Монитор','Display')}}</dt><dd>{{val(hardware.monitor?.name)}}<template v-if="hardware.monitor?.width_px&&hardware.monitor?.height_px"> · {{hardware.monitor.width_px}}×{{hardware.monitor.height_px}}</template><template v-if="hardware.monitor?.refresh_hz"> · {{fmtNum(hardware.monitor.refresh_hz)}} Hz</template></dd><dt>{{tr('Накопитель','Storage')}}</dt><dd>{{val(hardware.storage?.drive_type)}} · {{tr('свободно','free')}} {{bytes(hardware.storage?.available_bytes)}} / {{bytes(hardware.storage?.total_bytes)}}<small v-if="hardware.storage?.seek_penalty!=null">{{hardware.storage.seek_penalty?tr('Накопитель сообщает задержку позиционирования','Reported seek penalty'):tr('Без задержки позиционирования','No reported seek penalty')}}</small></dd><dt>{{tr('Питание','Power')}}</dt><dd>{{hardware.power?.source==='ac'?tr('От сети','AC power'):hardware.power?.source==='battery'?tr('Батарея','Battery'):t('performanceUnavailable')}}<template v-if="Number.isFinite(hardware.power?.battery_percent)"> · {{hardware.power.battery_percent}}%</template></dd></dl>
   <div class="perf-row-title">{{expert?'GPU':tr('Видеокарта','Graphics')}} <ContextHelp topic="gpu" :lang="lang"/></div><p v-if="!hardware.gpus?.length" class="perf-help">{{t('performanceUnavailable')}}</p><div v-for="(gpu,i) in hardware.gpus||[]" :key="i" class="perf-gpu"><strong>{{gpu.name}}</strong><span>{{tr('Видеопамять','VRAM')}} {{bytes(gpu.dedicated_video_memory_bytes)}} · {{tr('Общая','Shared')}} {{bytes(gpu.shared_system_memory_bytes)}} · {{tr('Драйвер','Driver')}} {{val(gpu.driver_version)}}</span></div></template>
   <div class="perf-row-buttons"><button class="btn sm" :disabled="hardwareBusy||!native" @click="loadHardware(true)"><RefreshCw :size="14"/>{{t('performanceRefreshHardware')}}</button></div>
  </details>
  <details class="perf-section" data-setting-key="performanceDiagnostics" @toggle="section($event,'diagnostics')"><summary><span>{{t('performanceDiagnostics')}}</span><ContextHelp topic="recommendations" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary><Diagnostics v-if="openDiagnostics" :instance="contextInstance" :lang="lang" :t="t" :hardware="hardware" :effective-config="previewConfig" :current-profile="policy.profile" :tauri="native" :invoke="ctx.performanceInvoke" :apply-recommendation="applyRecommendation"/></details>
  <details class="perf-section" data-setting-key="performanceBenchmarks" @toggle="section($event,'benchmarks')"><summary><span>{{t('performanceBenchmarks')}}</span><ContextHelp topic="benchmark" :lang="lang"/><ChevronRight :size="14" class="perf-chevron"/></summary><Benchmarks v-if="openBenchmarks" :instance="contextInstance" :lang="lang" :t="t" :hardware="hardware" :effective-config="previewConfig" :current-profile="policy.profile" :tauri="native" :invoke="ctx.performanceInvoke" :apply-recommendation="applyRecommendation"/></details>
  </div>
  <h3 class="cc-group-label perf-group-label">{{t('performanceLauncherGroup')}}<span v-if="scoped"> · {{t('performanceGlobal')}}</span></h3>
  <div class="perf-band cc-band" data-performance-group="launcher">
  <details class="perf-section" data-setting-key="performanceLauncher"><summary><span>{{t('performanceLauncher')}}</span><ChevronRight :size="14" class="perf-chevron"/></summary>
   <dl class="perf-spec"><dt>{{t('performanceRendering')}} <ContextHelp topic="webview2" :lang="lang"/></dt><dd>{{ctx.effectsPaused?tr('Фоновые эффекты приостановлены','Background effects paused'):tr('Обычная отрисовка','Normal rendering')}}</dd><dt>{{t('performanceGameMode')}}</dt><dd>{{running?tr('Minecraft запущен','Minecraft running'):tr('Нет запущенной игры','No running game')}}</dd><dt>{{t('maxDlTitle')}} <ContextHelp topic="parallelDownloads" :lang="lang"/></dt><dd>{{settings.maxConcurrentDownloads||10}} <button class="btn quiet sm" @click="ctx.performanceOpenStorage?.()">{{t('performanceOpenStorage')}}</button></dd></dl>
   <div class="settings-toggle-row cc-form-row"><div class="cc-caption-stack"><label for="cc-perf-bandwidth" class="cc-caption bold">{{t('downloadBandwidthMiB')}}</label><p class="cc-help">{{t('performanceBandwidthHint')}}</p></div><div class="perf-inline"><input id="cc-perf-bandwidth" data-setting-key="downloadBandwidthMiB" class="input perf-mb" type="number" min="0" max="500" step="1" :value="bandwidthValue" :aria-label="t('downloadBandwidthMiB')" @change="setBandwidth" @keydown.enter.prevent="setBandwidth"/><span class="secondary xs">{{bandwidthValue?'MiB/s':tr('Без лимита','Unlimited')}}</span></div></div><p class="perf-help" role="status">{{bandwidthStatus}} <button v-if="ctx.bandwidthError" class="btn quiet sm" @click="ctx.applyDownloadBandwidth?.()">{{t('transferRetry')}}</button></p>
   <slot name="downloads"/>
  </details>
  </div>
 </div>
</template>
