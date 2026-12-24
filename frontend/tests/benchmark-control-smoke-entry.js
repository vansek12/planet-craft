import {createApp,h,nextTick,ref} from 'vue'
import ControlPerformanceBenchmarks from '/src/ControlPerformanceBenchmarks.vue'
import ControlPerformanceDiagnostics from '/src/ControlPerformanceDiagnostics.vue'
import '/src/style.css'
import '/src/designTokens.css'
import '/src/ControlCenter.css'
import '/src/shell.css'
const params=new URLSearchParams(location.search),caseId=params.get('id'),c=JSON.parse(params.get('case'))
const host=document.getElementById('test')
document.documentElement.dataset.theme=c.theme;document.documentElement.dataset.motion='off'
const page=ref('benchmarks'),calls=[],proposals=[],errors=[]
const t=(ru,en)=>c.lang==='ru'?ru:en
const options={maxFps:144,renderDistance:16,enableVsync:true}
const frames=fps=>({presents:{frames:1000,average_fps:fps,low_1_fps:45,low_01_fps:30,median_ms:10,p95_ms:18,p99_ms:24,max_ms:55,series:[{avg_ms:10,max_ms:25},{avg_ms:20,max_ms:55}]},displayed:null,gpu_busy_ms_mean:null,runtime_other:true})
const record=(id,fps)=>({id,instance_id:'fixture',scenario:'same route',timestamp:Date.now()-4000,status:'completed',requested_secs:30,elapsed_ms:30000,config:{version:'1.21.4',loader:'fabric',java_major:21,gc:'g1',xmx_mb:4096},prepare_spawn_ms:72,frames:frames(fps),process:[{cpu_cores:1.75,working_set_bytes:123456789,private_bytes:255555555}],gc:{pause_count:4,max_pause_ms:70},options,tool_state:'captured'})
let records=[record('b',120),record('a',100)],active=null,count=0,installed=false,installActive=null,lastInstall=null,installerSettlement=null
const stage=value=>parent.postMessage({id:caseId,stage:value},location.origin)
const check=(v,m)=>{++count;if(!v)throw Error(m)}
async function invoke(command,args){
 calls.push({command,args})
 if(command==='benchmark_status')return {running:true,can_capture:true,prepare_spawn_ms:72,active,records:args.includeHistory?records:[],history_error:null,last_error:null}
 if(command==='benchmark_tool_check')return {state:installed?'available':'not-found',version:installed?'2.6.1':null}
 if(command==='benchmark_tool_install_status')return {active:installActive,last:lastInstall}
 if(command==='benchmark_tool_install'){
  check(args.consent===true&&typeof args.requestId==='string','explicit consent and request identity')
  installActive={request_id:args.requestId,phase:'downloading',received_bytes:16384,total_bytes:980320,cancelling:false}
  return new Promise((resolve,reject)=>{installerSettlement={resolve,reject}})
 }
 if(command==='benchmark_tool_install_cancel'){
  check(installActive?.request_id===args.requestId,'cancel exact installation request')
  installActive=null;lastInstall={request_id:args.requestId,state:'cancelled',error:null}
  const pending=installerSettlement;installerSettlement=null;pending.reject('PRESENTMON_CANCELLED');return true
 }
 if(command==='benchmark_start'){active={id:'capture',instance_id:'fixture',requested_secs:args.durationSecs,elapsed_ms:1200,preparing:false,cancelling:false};return active}
 if(command==='benchmark_cancel'){active=null;records=[{...record('cancelled',0),status:'cancelled',frames:{presents:null,displayed:null,reason:'not-completed'},process:[],gc:null},...records];return true}
 if(command==='benchmark_diagnostics')return {options,running:true,prepare_spawn_ms:72,latest:records.find(r=>r.status==='completed')}
 throw Error('Unexpected mocked IPC '+command)
}
const tick=async()=>{await nextTick();await Promise.resolve();await nextTick()}
const q=s=>host.querySelector(s),all=s=>[...host.querySelectorAll(s)],button=(label)=>all('button').find(b=>b.textContent.trim().includes(label))
async function wait(fn,m){for(let i=0;i<80;i++){await tick();const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,10))}throw Error(m)}
const click=async(el)=>{check(el&&!el.disabled,'actual enabled control');el.click();await tick()}
const update=(el,value,event='input')=>{el.value=value;el.dispatchEvent(new Event(event,{bubbles:true}))}
const props={instance:{id:'fixture',name:'Fixture instance'},lang:c.lang,tauri:true,invoke,hardware:{ram_total_mb:8192,ram_available_mb:2048},effectiveConfig:{memoryMb:7168,policy:{gc:'g1',game_mode:false}},applyRecommendation:proposal=>proposals.push(proposal)}
const app=createApp({setup(){return ()=>h('div',{class:'cc-shell',style:{padding:'6px',width:'100%',height:'100%',overflow:'auto'}},[h(page.value==='benchmarks'?ControlPerformanceBenchmarks:ControlPerformanceDiagnostics,props)])}})
app.config.errorHandler=(e)=>errors.push(String(e))
try{
 stage('mount');app.mount(host)
 await wait(()=>q('[data-performance-benchmarks]')&&button(t('Начать замер','Start measurement'))&&!button(t('Начать замер','Start measurement')).disabled,'actual benchmark mounted')
 check(q('svg.cp-bench-graph')&&q('.cp-bench-frame').textContent.includes('120.0'),'real stored frames display graph and values')
 stage('consent controls');await wait(()=>button(t('Установить portable CLI','Install portable CLI')),'portable tool controls')
 q('.cp-bench-tool').open=true;await tick()
 const downloadCount=()=>calls.filter(c=>c.command==='benchmark_tool_install').length
 check(downloadCount()===0,'mount makes no install request')
 await click(button(t('Установить portable CLI','Install portable CLI')))
 check(q('.cp-install-consent')&&downloadCount()===0,'opening consent UI performs no download')
 await click(button(t('Не устанавливать','Do not install')));check(!q('.cp-install-consent')&&downloadCount()===0,'decline performs no download')
 await click(button(t('Установить portable CLI','Install portable CLI')));await click(button(t('Скачать и проверить','Download and verify')))
 stage('downloading');await wait(()=>q('[data-presentmon-install]')&&downloadCount()===1,'actual consent starts one installer')
 await wait(()=>q('[data-presentmon-install] progress')?.max===100,'actual bounded progress')
 stage('cancelling');await click(button(t('Отменить загрузку','Cancel download')))
 await wait(()=>!q('[data-presentmon-install]')&&host.textContent.includes(t('Установка отменена','Installation cancelled')),'cancellation settles without false installation')
 check(installed===false,'cancel does not install')
 await click(button(t('Установить portable CLI','Install portable CLI')));await click(button(t('Скачать и проверить','Download and verify')))
 stage('retry');await wait(()=>installerSettlement&&downloadCount()===2,'retry exact optional installer')
 installed=true;lastInstall={request_id:installActive.request_id,state:'installed',error:null};installActive=null
 installerSettlement.resolve({state:'available',version:'2.6.1'});installerSettlement=null
 await wait(()=>!q('[data-presentmon-install]')&&host.textContent.includes(t('Проверен SHA-256','SHA-256 verified')),'verified tool status after install')
 check(!button(t('Установить portable CLI','Install portable CLI')),'no redundant install action after successful check')
 check(all('.cp-bench-frame').length===2&&all('.cp-bench-frame')[1].textContent.includes(t('Недоступно','Unavailable')),'display FPS separately unavailable')
 const choose=q('.cp-bench-body select[id="cp-bench-seconds"]');update(choose,'15','change')
 const scenario=q('.cp-bench-scenario input');update(scenario,'same route')
 stage('manual measurement');await click(button(t('Начать замер','Start measurement')));await wait(()=>q('.cp-bench-active'),'active progress')
 const started=calls.find(c=>c.command==='benchmark_start').args
 check(started.instanceId==='fixture'&&started.durationSecs===15&&started.scenario==='same route','actual manual target and duration')
 await click(button(t('Отмена','Cancel')));await wait(()=>!q('.cp-bench-active')&&all('.cp-bench-history-row').length===3,'cancel status/history')
 check(calls.find(c=>c.command==='benchmark_cancel').args.captureId==='capture','cancel exact capture only')
 await click(all('.cp-bench-history-row')[1])
 const compare=all('.cp-bench-body select').at(-1);update(compare,'a','change');await tick()
 check(q('.cp-bench-confirm')&&!host.textContent.includes('(20.0%)'),'comparison requires confirmation')
 await click(q('.cp-bench-confirm input'));await wait(()=>host.textContent.includes('(20.0%)'),'measured difference visible only after matching conditions')
 check(button(t('Экспорт JSON','Export JSON'))&&!button(t('Экспорт JSON','Export JSON')).disabled,'history export reachable')
 stage('diagnostics');page.value='diagnostics';await wait(()=>q('[data-performance-diagnostics]')&&host.textContent.includes('144'),'read-only options rendered')
 check(host.textContent.includes(t('Зафиксированы длинные паузы очистки памяти','Long memory cleanup pauses recorded')),'measured recommendation source')
 const preview=button(t('Предварительный просмотр','Preview recommendation'));await click(preview)
 check(proposals.length===1&&!!proposals[0].policy,'recommendation invokes existing preview, not writes')
 check(calls.every(c=>['benchmark_status','benchmark_tool_check','benchmark_tool_install_status','benchmark_tool_install','benchmark_tool_install_cancel','benchmark_start','benchmark_cancel','benchmark_diagnostics'].includes(c.command)),'no graphics, process or unrelated commands')
 check(document.documentElement.scrollWidth<=innerWidth+2,'no horizontal overflow')
 check(errors.length===0,'no Vue errors: '+errors.join(';'))
 parent.postMessage({id:caseId,pass:true,count},location.origin)
}catch(e){parent.postMessage({id:caseId,pass:false,count,error:String(e?.stack||e)},location.origin)}
finally{app.unmount()}
