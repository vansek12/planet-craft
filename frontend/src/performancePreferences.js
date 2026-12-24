// Performance policy is local launcher state, never part of appearance JSON,
// social metadata, diagnostics exports or authentication. Existing Xmx, Java
// path and manual arguments remain the sole canonical editable values.
export const PERFORMANCE_PROFILES=Object.freeze(['standard','balanced','frame-stability','economy','custom'])
export const JAVA_MODES=Object.freeze(['auto','manual'])
export const JAVA_DISTRIBUTIONS=Object.freeze(['auto','mojang','system','microsoft','temurin','zulu','corretto','graalvm'])
export const MEMORY_MODES=Object.freeze(['auto','recommended','manual'])
export const GC_MODES=Object.freeze(['auto','standard','g1','zgc','genzgc','shenandoah','parallel','manual'])
export const PRIORITIES=Object.freeze(['normal','high','economy'])
export const PERFORMANCE_DEFAULTS=Object.freeze({ui_mode:'normal',profile:'balanced',java_mode:'auto',java_distribution:'auto',java_major:null,memory_mode:'auto',xms_mb:null,gc:'auto',gc_logging:false,process_priority:'normal',game_mode:true})
const enums={ui_mode:['normal','expert'],profile:PERFORMANCE_PROFILES,java_mode:JAVA_MODES,java_distribution:JAVA_DISTRIBUTIONS,memory_mode:MEMORY_MODES,gc:GC_MODES,process_priority:PRIORITIES}
const bools=new Set(['game_mode','gc_logging','override_jvm_args'])
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const own=(v,k)=>Object.hasOwn(v||{},k)
const rawPath=v=>typeof v==='string'&&v.length<=4096?v:''
const rawArgs=v=>typeof v==='string'&&v.length<=32768?v:''
export const normalizedHeapMb=v=>Number.isFinite(v)?Math.min(65536,Math.max(512,Math.round(v))):4096
export const normalizedBandwidth=v=>Number.isFinite(v)?Math.min(500,Math.max(0,Math.round(v))):0
export function validPerformanceField(key,value,{instance=false}={}){
 if(instance&&key==='ui_mode'||!instance&&key==='override_jvm_args')return false
 if(own(enums,key))return enums[key].includes(value)
 if(bools.has(key))return typeof value==='boolean'
 if(key==='java_major')return value===null||Number.isInteger(value)&&value>=5&&value<=100
 if(key==='xms_mb')return value===null||Number.isInteger(value)&&value>=128&&value<=65536
 return false
}
function cleanPolicy(value,instance=false){
 if(!plain(value))return {}
 return Object.fromEntries(Object.entries(value).filter(([k,v])=>validPerformanceField(k,v,{instance})))
}
function legacyGc(args){return /(?:^|\s)-XX:[+-]Use[A-Za-z]+GC(?:\s|$)/.test(args)}
export function normalizeGlobalPerformance(value,legacy={}){
 const clean=cleanPolicy(value),out={...PERFORMANCE_DEFAULTS,...clean}
 // Preserve legacy manual choices on existing profiles; a new install with
 // no stored choice starts in Automatic. No silently changed heap or path.
 if(!own(clean,'memory_mode')&&Number.isFinite(legacy?.memoryMb)&&legacy.memoryMb>=512){out.memory_mode='manual';if(!own(clean,'profile'))out.profile='custom'}
 if(!own(clean,'java_mode')&&rawPath(legacy?.javaPath).trim()){out.java_mode='manual';if(!own(clean,'profile'))out.profile='custom'}
 if(!own(clean,'gc')&&legacyGc(rawArgs(legacy?.defaultJvmArgs))){out.gc='manual';if(!own(clean,'profile'))out.profile='custom'}
 return out
}
export function normalizeInstancePolicy(value,legacy={}){
 const clean=cleanPolicy(value,true)
 if(!own(clean,'memory_mode')&&Number.isFinite(legacy?.memoryMb)&&legacy.memoryMb>0){clean.memory_mode='manual';if(!own(clean,'profile'))clean.profile='custom'}
 if(!own(clean,'java_mode')&&rawPath(legacy?.javaPath).trim()){clean.java_mode='manual';if(!own(clean,'profile'))clean.profile='custom'}
 if(!own(clean,'gc')&&legacyGc(rawArgs(legacy?.jvmArgs))){clean.gc='manual';if(!own(clean,'profile'))clean.profile='custom'}
 return clean
}
export function normalizePerformanceState(settings,source={}){
 settings.performance=normalizeGlobalPerformance(source?.performance,source)
 settings.downloadBandwidthMiB=normalizedBandwidth(settings.downloadBandwidthMiB)
 if(own(settings,'performanceUndo')){const undo=normalizePerformanceSnapshot(settings.performanceUndo,false);if(undo)settings.performanceUndo=undo;else delete settings.performanceUndo}
 return settings
}
export function normalizeInstancePerformance(inst){
 const clean=normalizeInstancePolicy(inst.performance,inst)
 if(Object.keys(clean).length)inst.performance=clean;else delete inst.performance
 if(own(inst,'performanceUndo')){const value=normalizePerformanceSnapshot(inst.performanceUndo,true);if(value)inst.performanceUndo=value;else delete inst.performanceUndo}
 if(own(inst,'performanceLastWorking')){const work=normalizeWorkingPerformance(inst.performanceLastWorking);if(work)inst.performanceLastWorking=work;else delete inst.performanceLastWorking}
 return inst
}
// All consumers (launch IPC, overview, inspector and preview) resolve the same
// canonical owner fields. Missing per-instance prefs inherit independently.
export function effectivePerformance(settings={},inst=null){
 const global=normalizeGlobalPerformance(settings.performance,settings),local=inst?normalizeInstancePolicy(inst.performance,inst):{}
 const policy={...global,...local,ui_mode:global.ui_mode}
 const memoryMb=normalizedHeapMb(inst?.memoryMb>0?inst.memoryMb:settings.memoryMb)
 const selectedPath=rawPath(inst?.javaPath).trim()||rawPath(settings.javaPath).trim()
 const javaPath=policy.java_mode==='manual'?selectedPath:''
 const jvmArgs=inst&&(local.override_jvm_args===true||rawArgs(inst.jvmArgs))?rawArgs(inst.jvmArgs):rawArgs(settings.defaultJvmArgs)
 const envVars=rawArgs(settings.defaultEnvVars)
 const launchPolicy=Object.fromEntries(['profile','java_mode','java_distribution','java_major','memory_mode','xms_mb','gc','gc_logging'].map(k=>[k,policy[k]]))
 return {policy,memoryMb,javaPath,jvmArgs,envVars,launchOpts:{jvm_args:jvmArgs,env_vars:envVars,process_priority:policy.process_priority,performance:launchPolicy},overrides:local}
}
export function changePerformanceField(settings,inst,key,value){
 const target=inst||settings,instance=!!inst
 if(!validPerformanceField(key,value,{instance}))return false
 const old=instance?normalizeInstancePolicy(target.performance,target):normalizeGlobalPerformance(target.performance,target)
 if(old[key]===value&&own(old,key))return false
 const next={...old,[key]:value}
 if(key!=='ui_mode'&&key!=='profile')next.profile='custom'
 target.performance=next;return true
}
export function clearPerformanceField(settings,inst,key){
 if(!inst)return false
 const values=cleanPolicy(inst.performance,true)
 delete values[key]
 if(key==='memory_mode')inst.memoryMb=0
 if(key==='java_mode')inst.javaPath=''
 if(key==='override_jvm_args')inst.jvmArgs=''
 if(Object.keys(values).length)inst.performance=values;else delete inst.performance
 return true
}
export function performanceSnapshot(settings,inst=null){
 const target=inst||settings
 return {policy:inst?normalizeInstancePolicy(target.performance,target):normalizeGlobalPerformance(target.performance,target),memoryMb:inst&&!(target.memoryMb>0)?0:normalizedHeapMb(target.memoryMb),javaPath:rawPath(target.javaPath),jvmArgs:rawArgs(inst?target.jvmArgs:target.defaultJvmArgs)}
}
export function normalizePerformanceSnapshot(value,instance=false){
 if(!plain(value)||!plain(value.policy)||!Number.isInteger(value.memoryMb)||(instance?value.memoryMb!==0&&value.memoryMb<512:value.memoryMb<512)||value.memoryMb>65536||typeof value.javaPath!=='string'||value.javaPath.length>4096||typeof value.jvmArgs!=='string'||value.jvmArgs.length>32768)return null
 if(Object.keys(value.policy).some(k=>!validPerformanceField(k,value.policy[k],{instance})))return null
 return {policy:instance?cleanPolicy(value.policy,true):{...PERFORMANCE_DEFAULTS,...cleanPolicy(value.policy)},memoryMb:instance&&value.memoryMb===0?0:normalizedHeapMb(value.memoryMb),javaPath:value.javaPath,jvmArgs:value.jvmArgs}
}
export function restorePerformanceSnapshot(settings,inst,value){
 const safe=normalizePerformanceSnapshot(value,!!inst);if(!safe)return false
 const target=inst||settings
 if(inst&&Object.keys(safe.policy).length===0)delete target.performance;else target.performance={...safe.policy}
 target.memoryMb=safe.memoryMb;target.javaPath=safe.javaPath
 if(inst)target.jvmArgs=safe.jvmArgs;else target.defaultJvmArgs=safe.jvmArgs
 return true
}
export function resetInstancePerformance(inst){
 if(!inst)return false
 delete inst.performance;inst.memoryMb=0;inst.javaPath='';inst.jvmArgs='';return true
}
// Never automatically use a GC based only on a generic hardware claim. The
// frame-stability profile requires a measured, compatible recommendation.
export function profilePolicy(profile,measuredGc=null){
 if(!PERFORMANCE_PROFILES.includes(profile)||profile==='custom')return null
 const base={...PERFORMANCE_DEFAULTS,profile};delete base.ui_mode
 if(profile==='standard'){base.java_distribution='mojang';base.gc='standard'}
 if(profile==='frame-stability'){
  if(!['g1','zgc','genzgc','shenandoah','parallel'].includes(measuredGc))return null
  // Do not change Java or heap from the configuration that was measured.
  return {profile:'frame-stability',gc:measuredGc}
 }
 if(profile==='economy'){base.memory_mode='recommended';base.process_priority='economy'}
 return base
}
export function normalizeWorkingPerformance(value){
 if(!plain(value)||!Number.isFinite(value.when)||value.when<0||typeof value.spec!=='string'||value.spec.length>128)return null
 const config=normalizePerformanceSnapshot(value.config,true);if(!config)return null
 return {when:value.when,spec:value.spec,config}
}
export function rememberWorkingPerformance(inst,config,outcome,spec){
 const actual=outcome?.performance
 // Only the native runner can confirm a clean sustained game session. Never
 // claim the requested parameters worked just because the process spawned.
 if(!inst||!config||outcome?.started==null||outcome.phase!=='exited'||outcome.error||actual?.working!==true)return false
 const {ui_mode,...policy}=config.policy
 const requested={...policy,override_jvm_args:true}
 // Pin the verified runtime/heap when representable; raw user arguments remain
 // local and authoritative. Do not copy native display args (redacted), env or auth.
 if(rawPath(actual.java_path)){requested.java_mode='manual';if(validPerformanceField('java_major',actual.java_major,{instance:true}))requested.java_major=actual.java_major;if(JAVA_DISTRIBUTIONS.includes(actual.java_distribution))requested.java_distribution=actual.java_distribution}
 if(validPerformanceField('gc',actual.gc,{instance:true}))requested.gc=actual.gc
 const xmx=actual.memory?.xmx_mb,xms=actual.memory?.xms_mb;
 if(Number.isInteger(xmx)&&xmx>=512&&xmx<=65536){requested.memory_mode='manual';if(validPerformanceField('xms_mb',xms,{instance:true}))requested.xms_mb=xms}
 const snapshot=normalizePerformanceSnapshot({policy:requested,memoryMb:requested.memory_mode==='manual'&&xmx>=512&&xmx<=65536?xmx:config.memoryMb,javaPath:rawPath(actual.java_path)||config.javaPath,jvmArgs:config.jvmArgs},true)
 if(!snapshot)return false
 inst.performanceLastWorking={when:Date.now(),spec:String(spec).slice(0,128),config:snapshot};return true
}
