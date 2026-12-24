// Presentation only; never invent metrics or write game graphics options.
const present=v=>typeof v==='number'&&Number.isFinite(v)
const average=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null
const peak=values=>values.length?Math.max(...values):null
export function summarizeProcess(record){
 const rows=Array.isArray(record?.process)?record.process:[]
 const values=key=>rows.map(r=>r?.[key]).filter(present)
 return {cpuCores:average(values('cpu_cores')),workingSetPeak:peak(values('working_set_bytes')),privatePeak:peak(values('private_bytes')),samples:rows.length}
}
export function frameSeries(stats,width=240,height=58){
 const series=Array.isArray(stats?.series)?stats.series.filter(v=>present(v?.avg_ms)&&present(v?.max_ms)&&v.avg_ms>0&&v.max_ms>=v.avg_ms):[]
 const max=peak(series.map(v=>v.max_ms))
 if(!max)return null
 const line=key=>series.map((v,i)=>(series.length===1?width/2:i*width/(series.length-1))+','+(height-v[key]*height/max)).join(' ')
 return {average:line('avg_ms'),max:line('max_ms'),maxMs:max}
}
const stableOptions=o=>o&&Object.keys(o).sort().map(key=>[key,o[key]])
export function compareEligibility(a,b,confirmed=false){
 if(!a||!b||a.id===b.id||a.status!=='completed'||b.status!=='completed')return 'incomplete'
 if(a.instance_id!==b.instance_id||!a.scenario?.trim()||a.scenario.trim()!==b.scenario?.trim())return 'scenario'
 if(a.config?.version!==b.config?.version||a.config?.loader!==b.config?.loader)return 'version'
 if(a.requested_secs!==b.requested_secs||Math.abs(a.elapsed_ms-b.elapsed_ms)>Math.max(1000,a.requested_secs*50))return 'duration'
 if(!a.options||!b.options||JSON.stringify(stableOptions(a.options))!==JSON.stringify(stableOptions(b.options)))return 'options'
 if(!confirmed)return 'confirm'
 return null
}
export function compareFrames(a,b,kind,confirmed=false){
 if(compareEligibility(a,b,confirmed))return null
 const left=a?.frames?.[kind],right=b?.frames?.[kind]
 if(!present(left?.average_fps)||!present(right?.average_fps)||left.average_fps<=0)return null
 return (right.average_fps-left.average_fps)/left.average_fps*100
}
// An experimental collector may be suggested only from comparable completed
// captures and the exact verified current runtime/heap. No path, token, or
// automatic change; this is a measured suggestion, not a causal guarantee.
export function measuredCollectorRecommendation(a,b,{confirmed=false,effectiveConfig=null,instanceId='',lang='en'}={}){
 if(compareEligibility(a,b,confirmed)||!instanceId||a.instance_id!==instanceId||b.instance_id!==instanceId)return null
 const left=a.config||{},right=b.config||{},preview=effectiveConfig?.preview,rt=preview?.runtime,mem=preview?.memory
 if(!rt||!mem||preview?.requirement?.game_version!==left.version||preview?.requirement?.loader!==left.loader)return null
 const positive=n=>present(n)&&n>0,collector=x=>['g1','zgc','genzgc','shenandoah','parallel'].includes(x)
 if(!collector(left.gc)||!collector(right.gc)||left.gc===right.gc||!left.gc_logging||!right.gc_logging)return null
 if(!Number.isInteger(left.java_major)||left.java_major!==right.java_major||left.java_major!==rt.major||typeof left.java_version!=='string'||!left.java_version||left.java_version!==right.java_version||left.java_version!==rt.version||typeof left.java_distribution!=='string'||!left.java_distribution||left.java_distribution!==right.java_distribution||left.java_distribution!==rt.distribution)return null
 if(!positive(left.xms_mb)||!positive(left.xmx_mb)||left.xms_mb!==right.xms_mb||left.xmx_mb!==right.xmx_mb||left.xms_mb!==mem.xms_mb||left.xmx_mb!==mem.xmx_mb)return null
 const frameSource=['displayed','presents'].find(k=>[a,b].every(r=>Number.isInteger(r.frames?.[k]?.frames)&&r.frames[k].frames>=100&&positive(r.frames[k].p99_ms)&&positive(r.frames[k].average_fps)))
 if(!frameSource||![a,b].every(r=>Number.isInteger(r.gc?.pause_count)&&r.gc.pause_count>=1&&positive(r.gc.max_pause_ms)))return null
 const pts=r=>r.frames[frameSource],winner=pts(a).p99_ms<pts(b).p99_ms?a:b,loser=winner===a?b:a
 const improved=pts(winner).p99_ms<=pts(loser).p99_ms*.9&&winner.gc.max_pause_ms<=loser.gc.max_pause_ms*.9&&pts(winner).average_fps>=pts(loser).average_fps*.95
 if(!improved||!Array.isArray(preview.supported_gc)||!preview.supported_gc.includes(winner.config.gc)||winner.config.gc===preview.selected_gc)return null
 const fmt=n=>n.toFixed(1),kind=frameSource==='displayed'?(lang==='ru'?'показанные кадры':'displayed frames'):(lang==='ru'?'события Present':'Present events'),before=pts(loser).p99_ms,after=pts(winner).p99_ms,pauseBefore=loser.gc.max_pause_ms,pauseAfter=winner.gc.max_pause_ms
 const reason=lang==='ru'?`В сопоставимых подтверждённых тестах (${kind}) p99: ${fmt(before)} → ${fmt(after)} мс; максимальная пауза GC: ${fmt(pauseBefore)} → ${fmt(pauseAfter)} мс. Это наблюдение, не доказательство причинной связи.`:`In comparable confirmed captures (${kind}), p99: ${fmt(before)} → ${fmt(after)} ms; maximum GC pause: ${fmt(pauseBefore)} → ${fmt(pauseAfter)} ms. This is an observation, not proof of causation.`
 return {policy:{gc:winner.config.gc},reason,measured:true,evidence:{instanceId,version:left.version,loader:left.loader,javaMajor:left.java_major,javaVersion:left.java_version,javaDistribution:left.java_distribution,xmsMb:left.xms_mb,xmxMb:left.xmx_mb,recordIds:[loser.id,winner.id],p99Before:before,p99After:after,pauseBefore,pauseAfter,frameSource}}
}
export function benchmarkRecommendations({latest,options,hardware,effectiveConfig}={},lang='en'){
 const tx=(ru,en)=>lang==='ru'?ru:en,items=[]
 const add=(code,source,confidence,title,evidence,solution,tradeoff,restart,proposal)=>items.push({code,source,confidence,title,evidence,solution,tradeoff,restart,proposal})
 const policy=effectiveConfig?.policy||{},confirmedMemory=effectiveConfig?.preview?.memory?.xmx_mb,memory=present(confirmedMemory)&&confirmedMemory>0?confirmedMemory:policy.memory_mode==='manual'?effectiveConfig?.memoryMb:null,available=hardware?.ram_available_mb,total=hardware?.ram_total_mb
 // A cancelled or failed capture is not comparative evidence. Partial data
 // remain displayable in history, but cannot drive recommendations.
 if(latest?.status!=='completed')latest=null
 const req=effectiveConfig?.preview?.requirement, runtime=effectiveConfig?.preview?.runtime
 if(present(req?.major)){
  const authoritative=['official-metadata','mojang-metadata','mojang-component','loader-metadata'].includes(req.source)
  add('java',authoritative?'official':'inference',authoritative?'medium':'low',tx('Требование Java для сборки','Java requirement for this instance'),
   tx('Версия '+req.major+' · источник: '+String(req.source||'unknown')+(present(runtime?.major)?' · обнаружена Java '+runtime.major:''),'Java '+req.major+' · source: '+String(req.source||'unknown')+(present(runtime?.major)?' · detected Java '+runtime.major:'')),
   tx('Используйте совместимую Java, проверенную политикой запуска.','Use compatible Java verified by the launch policy.'),
   tx('Требование совместимости не является измерением производительности; версия загрузчика может быть строже.','Compatibility is not a performance measurement; loader requirements may be stricter.'),true)
 }
 if(present(memory)&&present(total)&&memory>total*.75){
  add('heap','hardware','medium',tx('Слишком большой лимит heap','Large heap limit'),
   tx('Xmx '+memory+' МБ, физическая RAM '+total+' МБ; heap не включает всю память JVM.','Xmx '+memory+' MB, physical RAM '+total+' MB; heap does not include all JVM memory.'),
   tx('Посмотрите предлагаемый автоматический размер памяти.','Review the automatic memory recommendation.'),
   tx('Слишком малый heap может вызывать частые паузы GC или ошибки; сравните одинаковый тест.','Too little heap can also increase GC or cause errors; compare the same test.'),
   true,{policy:{memory_mode:'recommended'},reason:tx('Лимит heap занимает более 75% физической RAM.','Heap limit exceeds 75% of physical RAM.')})
 }
 if(present(available)&&available<1024){
  add('ram','hardware','low',tx('Мало свободной RAM сейчас','Low available RAM now'),
   tx('Доступно '+available+' МБ по системному снимку; это не измерение в игровом тесте.',available+' MB available in the system snapshot; not a game-time measurement.'),
   tx('Сверьте фоновые приложения и фактическую память процесса.','Review background applications and measured process memory.'),
   tx('Не закрываем приложения и не очищаем память автоматически.','No automatic process termination or memory cleaning.'),false)
 }
 const p=latest?.frames?.presents,d=latest?.frames?.displayed,gc=latest?.gc, measuredOptions=latest?.options
 if(present(p?.average_fps)&&measuredOptions&&present(measuredOptions.maxFps)&&measuredOptions.maxFps>0&&Math.abs(p.average_fps-measuredOptions.maxFps)<=measuredOptions.maxFps*.08){
  add('limit','measured','medium',tx('Вероятное ограничение частоты кадров','Likely frame-rate cap'),
   tx('Измерено '+p.average_fps.toFixed(1)+' presents/с, в сохранённом снимке замера maxFps='+measuredOptions.maxFps+'.','Measured '+p.average_fps.toFixed(1)+' presents/s, captured options report maxFps='+measuredOptions.maxFps+'.'),
   tx('Учитывайте ограничение при сравнении; если нужно, измените его самостоятельно в игре.','Account for the cap when comparing; change it manually in the game only if desired.'),
   tx('Повышение FPS может увеличить энергопотребление и температуру. options.txt не изменяется.','Higher FPS may increase power use and temperature. options.txt is never modified.'),false)
 }
 if(present(gc?.max_pause_ms)&&gc.max_pause_ms>=50){
  add('gc','measured','medium',tx('Зафиксированы длинные паузы GC','Long GC pauses recorded'),
   tx('Максимальная подтверждённая пауза '+gc.max_pause_ms.toFixed(1)+' мс; источник — включённый JVM unified GC log.','Longest confirmed pause '+gc.max_pause_ms.toFixed(1)+' ms, from enabled JVM unified GC logging.'),
   tx('Сравните стандартный и совместимый автоматический профиль JVM на том же маршруте.','Compare standard and compatible automatic JVM profiles on the same route.'),
   tx('Новая JVM может менять пропускную способность и объём памяти; причинная связь с конкретным кадром не доказана.','A JVM change may affect throughput and memory; causation for a specific frame is not established.'),true,
   policy.gc&&policy.gc!=='auto'&&latest?.config?.gc===(effectiveConfig?.preview?.selected_gc||policy.gc)?{policy:{gc:'auto'},reason:tx('В тесте обнаружены паузы GC ≥50 мс.','The test recorded GC pauses ≥50 ms.'),measured:true}:undefined)
 }
 if(present(latest?.frames?.gpu_busy_ms_mean)&&present(p?.average_fps)&&latest.frames.gpu_busy_ms_mean>=1000/p.average_fps*.85){
  add('gpu','inference','low',tx('Возможно ограничение GPU','Possible GPU constraint'),
   tx('ETW: средняя занятость GPU за кадр близка к интервалу Present; OpenGL/HAGS могут искажать значение.','ETW GPU work per frame is close to the Present interval; OpenGL/HAGS may skew it.'),
   tx('Повторите тест в той же сцене и проверьте фактический GPU в Windows; не меняйте графику ради результата.','Repeat in the same scene and check the actual GPU in Windows; do not lower graphics for a benchmark.'),
   tx('Это не доказательство GPU‑bottleneck или определения адаптера.','This is not proof of a GPU bottleneck or adapter identity.'),false)
 }
 if(latest?.status==='completed'){
  const cpu=summarizeProcess(latest)
  if(present(cpu.cpuCores))add('cpu','measured','low',tx('Измерена нагрузка процесса Java','Java process CPU measured'),
   tx('Среднее '+cpu.cpuCores.toFixed(2)+' занятых логических ядра по времени процесса. Один поток может быть узким местом даже при низкой общей нагрузке.','Mean '+cpu.cpuCores.toFixed(2)+' occupied logical-core equivalents from process CPU time. One thread may be limiting even at low aggregate utilization.'),
   tx('Сравните frame-time и GC; отдельные игровые потоки пока не измеряются.','Compare frame times and GC; individual game threads are not measured.'),tx('Не меняем affinity, SMT или realtime priority.','No affinity, SMT or realtime priority changes.'),false)
 }
 if(policy.game_mode===false)add('background','policy','medium',tx('Игровой режим выключен','Game mode is off'),
  tx('Настройка лаунчера, не замер прироста FPS.','Launcher setting, not a measured FPS gain.'),
  tx('Проверьте безопасное снижение фоновых эффектов при скрытом лаунчере.','Review reducing background effects while the launcher is hidden.'),
  tx('Обязательные игровые события и логи не должны останавливаться.','Required game events and logs must continue.'),false,
  {policy:{game_mode:true},reason:tx('Игровой режим сейчас выключен.','Game mode is currently off.')})
 const free=hardware?.storage_free_bytes??hardware?.storage?.free_bytes
 if(present(free)&&free<2*1024**3)add('disk','hardware','medium',tx('Мало места на диске','Low free storage'),
  tx('Свободно '+(free/1024**3).toFixed(1)+' ГБ по системному снимку.',(free/1024**3).toFixed(1)+' GB free in the system snapshot.'),
  tx('Проверьте хранилище перед загрузками.','Review storage before downloads.'),
  tx('Автоматическое удаление пользовательских файлов не выполняется.','No automatic deletion of user files.'),false)
 if(!p&&!d)add('capture','unavailable','none',tx('FPS ещё не измерен','FPS not measured'),
  tx('Нет надёжных событий PresentMon для данной игры.','No reliable PresentMon events for this game.'),
  tx('Прогрейте JVM и чанки, проведите ручной тест в одной сцене с официальным PresentMon.','Warm up the JVM and chunks, then run a manual same-scene test with official PresentMon.'),
  tx('Процессные CPU/RAM не заменяют измерение FPS.','Process CPU/RAM does not substitute for FPS.'),false)
 return items
}
