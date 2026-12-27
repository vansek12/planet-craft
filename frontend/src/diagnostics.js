// Local support diagnostics: retain metadata, never exception/request contents.
// Only developer-defined names, categories and code locations cross this boundary.
export const DIAGNOSTIC_LIMIT = 80
const PREFIX = 'pc.diagnostics.v1.'
const SOURCES = new Set(['vue','window','promise','ipc','event','listener','notification','bootstrap','storage','navigation','network','motion','control'])
const SEVERITIES = new Set(['error','warning','info'])
const WINDOWS = new Set(['main','control','browser'])
const ROUTES = new Set(['home','library','browse','project','instance','friends','tasks','settings'])
// Also validates previously persisted reports: retired operation names here are metadata, not callable commands.
const OPERATIONS = new Set(('set_window_material set_main_window_mode set_command_content_height open_control_window control_window_ready load_launcher_data save_launcher_data launch_instance stop_instance search_mods install_mod get_project_detail get_project_versions install_modpack control_pack install_modpack_bytes begin_local_input append_local_input finish_local_input cancel_local_input install_mod_file get_tags get_mc_versions scan_installed_content check_content_updates apply_content_update apply_mod_batch has_mod_snapshot publish_live_pack apply_live_pack restore_mod_snapshot list_content toggle_content remove_content delete_instance_dir open_folder open_url duplicate_instance import_instance_from_dir export_mrpack get_default_mc_dir elyby_login list_worlds backup_instance_worlds backup_world list_screenshots check_missing_deps get_storage_stats delete_downloaded_version delete_orphaned_instances cleanup_storage clear_cache pick_app_dir set_app_dir check_app_update install_app_update save_dropped_file physical_memory_mb pick_java check_java discover_java_runtimes probe_java_runtime performance_preview refresh_official_java set_window_icon get_launch_on_boot set_launch_on_boot set_discord_presence clear_discord_presence mc-state mc-log mc-progress pack-progress tauri://resize tauri://close-requested startup hydrate runtime setup render mounted watcher event-handler component-update load-view document-event promise-rejection window-error toast export diagnostics-storage storage-read storage-write focus modal tooltip live-request native-visibility friends-connect').split(' '))
const FILES = new Set(('App.vue CommandSurface.vue CommandActions.vue ControlCenter.vue ControlFields.vue ControlSelect.vue ControlColorPicker.vue ControlPopupTransition.vue PopupMotionTransition.vue ControlThemePreview.vue WorkspaceLibrary.vue WorkspaceCatalogResults.vue FriendsSurface.vue TasksSurface.vue TaskIndicator.vue InstanceContentTable.vue InstanceLogViewer.vue InstanceMark.vue LaunchMotionMark.vue LaunchActionContent.vue GlassLens.vue SeasonalScene.vue main.js preferences.js commandSearch.js controlSchema.js desktopWindow.js interactionMotion.js springMotion.js localFileInput.js postWriteReads.js launchLifecycle.js resolveContentFolder.js workspaceModel.js useWorkspaceMotion.js windowFamily.js taskActivity.js uiPrimitives.js diagnostics.js').split(' '))
const CODE_PREFIXES = ['ROOT_UNAVAILABLE','STALE_SETTINGS','WORLD_CONFIRM','WORLD_BUSY','WORLD_VERSION','PACK_CANCELLED','PACK_CONFLICT','LOCAL_INPUT_BUSY','BUSY','JAVA_EXIT','CONTROL_BAD_REQUEST','CONTROL_REQUEST_REJECTED','CONTROL_HOST_DISCONNECTED','CONTROL_SNAPSHOT_HANDLER','CONTROL_CONNECT_TIMEOUT','CONTROL_SESSION_ENDED','CONTROL_REQUEST_TIMEOUT','CONTROL_SEND_FAILED','CONTROL_CLOSED','EXPORT_BUSY','EXPORT_TARGET_EXISTS','EXPORT_UNSAFE_TARGET','EXPORT_INVALID_SOURCE','EXPORT_TOO_LARGE','EXPORT_LOADER_VERSION_UNAVAILABLE','EXPORT_UNSUPPORTED_LOADER','EXPORT_FAILED','LIVE_ACCOUNT_MISMATCH','LIVE_AUTH_REQUIRED','LIVE_BUSY','LIVE_CONFLICT','LIVE_ENDPOINT_INVALID','LIVE_FORBIDDEN','LIVE_HTTPS_REQUIRED','LIVE_INVALID_ID','LIVE_INVALID_RESPONSE','LIVE_INVITE_UNAVAILABLE','LIVE_LEGACY_CODE_INVALID','LIVE_LEGACY_PARTIAL','LIVE_LEGACY_PROFILE_MISMATCH','LIVE_PACK_MISSING','LIVE_REQUEST_TIMEOUT','LIVE_RESPONSE_INVALID','LIVE_REVISION_REGRESSED','LIVE_SERVER_ERROR','LIVE_SERVER_LIMIT','LIVE_SNAPSHOT_MISSING','LIVE_STORAGE_UNAVAILABLE','FRIENDS_RESPONSE_INVALID','FRIENDS_CONNECT_TIMEOUT','LIVE_TOO_LARGE','LIVE_TRANSFER_NETWORK','LIVE_TRANSFER_TIMEOUT']
const TYPES = new Set(['error','type-error','reference-error','syntax-error','range-error','abort','timeout','network','quota','permission','null-query-selector','null-access','invalid-data','import','unknown',...CODE_PREFIXES])
const allowed = (set, value, fallback='') => typeof value === 'string' && set.has(value) ? value : fallback
function member(value,key){try{return value?.[key]}catch{return undefined}}
function boundedText(value,max=8192){return typeof value==='string'?value.slice(0,max):''}
function safeCode(error){
 const message=boundedText(typeof error==='string'?error:member(error,'message'))
 const name=boundedText(member(error,'name'),80)
 for(const code of CODE_PREFIXES)if(message.startsWith(code) && (!message[code.length]||/[:\s]/.test(message[code.length])))return code
 if(/Cannot read propert(?:y|ies) of (?:undefined|null).*querySelector/i.test(message))return 'null-query-selector'
 if(/Cannot (?:read|set) propert(?:y|ies) of (?:undefined|null)/i.test(message))return 'null-access'
 if(name==='AbortError'||/\b(?:aborted|cancelled)\b/i.test(message))return 'abort'
 if(name==='TimeoutError'||/\b(?:timed out|timeout)\b/i.test(message))return 'timeout'
 if(name==='QuotaExceededError')return 'quota'
 if(name==='NotAllowedError'||name==='SecurityError'||/permission denied|not allowed/i.test(message))return 'permission'
 if(/failed to fetch|network error|network request|connection reset|offline|dns|name resolution|connection refused/i.test(message))return 'network'
 if(/dynamically imported module|loading chunk|importing a module script/i.test(message))return 'import'
 if(/invalid (?:launcher_data|instance|servers|json)|unexpected token|invalid snapshot/i.test(message))return 'invalid-data'
 if(name==='TypeError')return 'type-error'
 if(name==='ReferenceError')return 'reference-error'
 if(name==='SyntaxError')return 'syntax-error'
 if(name==='RangeError')return 'range-error'
 return name==='Error'||typeof error==='string'?'error':'unknown'
}
function safeLocation(stack){
 // Only known bundled/source filenames. Never retain function names, full
 // locations, query params or a parsed arbitrary URL/path. Unknown stays null.
 for(const line of boundedText(stack,12000).split('\n').slice(0,20)){
  const match=/(?:^|[\\/\s(])([A-Za-z][A-Za-z0-9._-]{0,80}\.(?:js|vue)):(\d{1,7}):(\d{1,7})(?:\)|\s|$)/.exec(line)
  if(!match)continue
  const name=FILES.has(match[1])?match[1]:/^(?:index|App|interactionMotion|WorkspaceLibrary|WorkspaceCatalogResults|FriendsSurface|TasksSurface|InstanceContentTable|InstanceLogViewer|SeasonalScene)-[A-Za-z0-9_-]{6,30}\.js$/.test(match[1])?'bundled.js':''
  if(name)return {file:name,line:Number(match[2]),column:Number(match[3])}
 }
 return null
}
function cleanRecord(record){
 if(!record||typeof record!=='object')return null
 const id=member(record,'id'),at=member(record,'at'),source=allowed(SOURCES,member(record,'source')),code=allowed(TYPES,member(record,'code'))
 if(!/^[a-z0-9]{6,32}$/.test(typeof id==='string'?id:'')||!Number.isSafeInteger(at)||at<0||at>8640000000000000||!source||!code)return null
 const f=member(record,'location')
 const location=(FILES.has(member(f,'file'))||member(f,'file')==='bundled.js')&&Number.isSafeInteger(member(f,'line'))&&member(f,'line')>0&&member(f,'line')<=9999999&&Number.isSafeInteger(member(f,'column'))&&member(f,'column')>=0&&member(f,'column')<=9999999
   ? {file:f.file,line:f.line,column:f.column}:null
 return {id,at,source,code,severity:allowed(SEVERITIES,member(record,'severity'),'error'),
   window:allowed(WINDOWS,member(record,'window'),'browser'),operation:allowed(OPERATIONS,member(record,'operation')),
   route:allowed(ROUTES,member(record,'route')),location,count:Math.max(1,Math.min(99999,Number.isSafeInteger(member(record,'count'))?record.count:1))}
}
function readRing(storage,label){
 try{
  const raw=storage?.getItem(PREFIX+label)
  // Never deserialize a huge external/corrupt log or trust its contents.
  if(typeof raw!=='string'||raw.length>65536)return []
  const data=JSON.parse(raw)
  if(!Array.isArray(data))return []
  return data.slice(-DIAGNOSTIC_LIMIT).map(cleanRecord).filter(Boolean)
 }catch{return []}
}
function globalStorage(){try{return typeof globalThis.window==='object'?globalThis.localStorage:null}catch{return null}}
function labelForWindow(){
 try{return allowed(WINDOWS,globalThis.window?.__TAURI__?.window?.getCurrentWindow?.().label,'browser')}catch{return 'browser'}
}
function eventKey(r){return [r.source,r.severity,r.code,r.window,r.operation,r.route,r.location?.file,r.location?.line,r.location?.column].join('|')}
export function createDiagnosticReporter({storage=globalStorage(),windowLabel=labelForWindow(),now=Date.now,consoleSink=(r)=>globalThis.console?.warn?.('[Planet Craft diagnostic]',r),schedule=(f)=>setTimeout(f,1200),cancel=clearTimeout}={}){
 const label=allowed(WINDOWS,windowLabel,'browser')
 let records=readRing(storage,label),scheduled=null,dirty=false,seq=0
 const seed=Math.floor(Math.random()*0xffffff).toString(36)
 let writing=false
 function flush(){
  if(scheduled!==null){try{cancel(scheduled)}catch{}scheduled=null}
  if(!dirty||writing)return
  dirty=false;writing=true
  try{storage?.setItem(PREFIX+label,JSON.stringify(records))}catch{/* Ring remains available in memory; no recursive diagnostic or retry. */}
  finally{writing=false}
 }
 function report(source,error,options={}){
  try{
   const at=Number(now())
   if(!Number.isSafeInteger(at)||at<0||at>8640000000000000)return null
   const record=cleanRecord({
    id:at.toString(36)+seed.padStart(5,'0')+(++seq).toString(36),at,
    source:allowed(SOURCES,source,'window'),severity:allowed(SEVERITIES,member(options,'severity'),'error'),
    code:safeCode(error),window:label,operation:allowed(OPERATIONS,member(options,'operation')),
    route:allowed(ROUTES,member(options,'route')),location:safeLocation(member(error,'stack')),count:1
   })
   if(!record)return null
   const last=records.at(-1),duplicate=last&&at-last.at<=3000&&at>=last.at&&eventKey(last)===eventKey(record)
   if(duplicate){record.id=last.id;record.count=Math.min(99999,last.count+1);records[records.length-1]=record}
   else{records.push(record);if(records.length>DIAGNOSTIC_LIMIT)records.shift()}
   dirty=true
   if(!duplicate){try{consoleSink({...record,location:record.location&&{...record.location}})}catch{}}
   if(scheduled===null){try{scheduled=schedule(flush)}catch{flush()}}
   return {...record,location:record.location&&{...record.location}}
  }catch{return null}
 }
 function snapshot(){
  // Other windows retain separate bounded rings. Every imported row is validated.
  return [...records,...[...WINDOWS].filter(w=>w!==label).flatMap(w=>readRing(storage,w))]
   .sort((a,b)=>a.at-b.at).slice(-DIAGNOSTIC_LIMIT).map(r=>({...r,location:r.location&&{...r.location}}))
 }
 return {report,flush,snapshot,dispose:flush}
}
const reporter=createDiagnosticReporter()
export const reportDiagnostic=(source,error,context)=>reporter.report(source,error,context)
export const flushDiagnostics=()=>reporter.flush()
export function exportDiagnosticText(){
 return JSON.stringify({format:'planet-craft-diagnostics-v1',events:reporter.snapshot()},null,2)
}
export function diagnosticReference(record){return record?'Error '+record.code+' · '+record.id:'Error (diagnostic unavailable)'}
export function guardedInvoke(call,context=()=>({}),report=reportDiagnostic){
 // Keep the original result, overload semantics and domain-error identity.
 return async function(command,...args){
  try{return await call(command,...args)}
  catch(e){try{report('ipc',e,{...context(),operation:command,severity:typeof e==='string'&&/^(PACK_CANCELLED|WORLD_CONFIRM|LOCAL_INPUT_BUSY)(?::|\s|$)/.test(e)?'info':'error'})}catch{}throw e}
 }
}
