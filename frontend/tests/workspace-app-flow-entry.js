// Exercise the real App + actual user-facing components against a strict,
// in-memory fixture for IPC and public metadata. Never import real settings or
// contact native commands, files, servers or Minecraft.
import {createApp,nextTick} from 'vue';
import {verifyHomeApp} from './home-app-flow.js';
import {verifyInstalledContent,verifyCatalogPendingSearch} from './installed-content-flow.js';
import {verifyLargeWorkspace} from './large-workspace-flow.js';
import {startupMetadataProbe} from './startup-perf-flow.js';
import {verifyLauncherUpdate} from './launcher-update-flow.js';
import {verifyArcSettings} from './arc-settings-flow.js';
import {verifyPerformanceSettings,performanceFixture} from './performance-settings-flow.js';
import {setupLivePackFixture,verifyLivePack} from './live-pack-flow.js';
import App from '/src/App.vue'; import {verifyCompactLayout} from './compact-layout-flow.js';
import {installScrollEdges} from '/src/scrollEdges.js';
import '/src/scrollEdges.css';
import '/src/style.css';
import '/src/designTokens.css';
const d=document,summary=d.getElementById('summary');
const params=new URLSearchParams(location.search),compactProbe=params.has('compact'),homeProbe=params.has('homeProbe'),installedProbe=params.has('installedProbe'),largeProbe=params.has('largeProbe'),layoutOnly=params.has('layout')||compactProbe,catalogProbe=params.has('catalogProbe'),edgeLifetime=new AbortController();
// Chromium --dump-dom virtual time does not guarantee compositor frames.
// Supply bounded timer-based frames for Vue's out-in transition bookkeeping;
// this fixture verifies functional post-transition DOM, not animation timing.
if(!params.has('performanceProbe'))window.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),16);
if(!params.has('performanceProbe'))window.cancelAnimationFrame=handle=>clearTimeout(handle);
let count=0,stage='startup',app,failures=[];
const check=(v,m)=>{++count;if(!v)failures.push(stage+': '+m)};
const need=(v,m)=>{if(!v)throw Error(stage+': '+m);return v};
const q=(s,r=d)=>r.querySelector(s),all=(s,r=d)=>[...r.querySelectorAll(s)];
const shown=el=>!!el?.getClientRects().length&&!el.closest('[inert],.modal-leave-active');
const visible=(s,r=d)=>all(s,r).find(shown);
const button=(s,text,r=d)=>all(s,r).find(x=>shown(x)&&x.textContent.trim().includes(text));
const text=(el)=>el?.textContent?.trim()||'';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,m,ms=2000){for(let i=0;i<ms/20;i++){await nextTick();const v=fn();if(v)return v;await delay(20)}throw Error(stage+': '+m)}
async function click(el,m='expected control'){need(el&&shown(el)&&!el.disabled,m);el.focus({preventScroll:true});el.click();await nextTick()}
function input(el,value){need(el,'input');el.focus();el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
function select(el,value){need(el,'select');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))}
function esc(el=d.activeElement){el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))}
const modal=()=>all('.modal-back:not(.modal-leave-active)').filter(shown).at(-1);
const seeded=[{id:'fixture-a',name:'Fixture Alpine',loader:'fabric',version:'1.20.1',created:1,lastPlayed:120,installedFiles:{'initial-fixture':'initial.jar'},installedTypes:{'initial-fixture':'mod'}},{id:'fixture-b',name:'Fixture Birch',loader:'forge',version:'1.20.1',created:2,lastPlayed:null,installedFiles:{},installedTypes:{}}];
const initial={settings:{onboarded:true,lang:'en',theme:'dark',motion:'off',discordRpc:false,pcAccountV2:true,warnThirdParty:true,skipMinorConfirm:false,lastSeenAppVersion:'1.0.0',glassReduceTransparency:true},instances:seeded,selectedId:'fixture-a',servers:[]};
if(homeProbe||compactProbe)initial.settings.homeActionMenuMode='classic';
if(compactProbe||homeProbe)Object.assign(initial.settings,{lang:params.get('lang')||'en',uiScale:Number(params.get('scale'))||100,glassReduceTransparency:false}); let snapshot=structuredClone(initial),saved=[],calls=[],unknown=[],blockedNet=[],listeners=new Map(),files=new Map(),catalogFiles=new Map(),imports=new Map();
const key=(id,kind='mods')=>'instances/'+id+'/'+kind;
files.set(key('fixture-a'),[{file_name:'initial.jar',enabled:true,size:12}]);catalogFiles.set('fixture-a',{'initial-fixture':'initial.jar'});
const livePackBackend=(params.has('livePackProbe')||params.has('liveModeProbe'))?setupLivePackFixture(snapshot,params.has('liveModeProbe')):null;
const state={listOffline:false,searchOffline:false,depOffline:false,depMissing:true,detailOffline:false,failSlug:'',nextExport:'cancel',deferMod:false,modPending:null,packPending:null,packMode:'cancel',saveCount:0};
if(params.has('performanceSettings'))state.depMissing=false;
const perfFixture=params.has('performanceSettings')?performanceFixture():null;
const hits=[['exact-fixture','Exact Fixture'],['modal-fixture','Modal Fixture']].map(([slug,title])=>({slug,title,project_id:slug,project_type:'mod',description:'Integration fixture',author:'Fixture',downloads:10,follows:1,icon_url:'',categories:['fabric'],versions:['1.20.1'],client_side:'optional',server_side:'optional'}));
if(catalogProbe)initial.settings.glassReduceTransparency=snapshot.settings.glassReduceTransparency=false;
if(largeProbe){
 state.depMissing=false;
 const size=600,rows=Array.from({length:size},(_,i)=>({file_name:'benchmark-'+String(i).padStart(4,'0')+'.jar',enabled:true,size:i+1000}));
 files.set(key('fixture-a'),rows);
 const index=Object.fromEntries(rows.map((r,i)=>['benchmark-project-'+String(i).padStart(4,'0'),r.file_name]));
 catalogFiles.set('fixture-a',index);
 snapshot.instances[0].installedFiles=index;
 snapshot.instances[0].installedTypes=Object.fromEntries(Object.keys(index).map(slug=>[slug,'mod']));
}
if(installedProbe){
 snapshot.settings.glassReduceTransparency=false;
 state.depMissing=false;
 files.get(key('fixture-a')).push(...Array.from({length:34},(_,i)=>({file_name:'fixture-'+i+'.jar',enabled:true,size:i+1})),{file_name:'zip-fixture.zip',enabled:false,size:23});
 hits.push({...hits[0],slug:'initial-fixture',project_id:'initial-fixture',title:'Initial Fixture Mod'});
}
if(layoutOnly){
 state.depMissing=false; for(let i=0;i<(catalogProbe?16:32);i++)snapshot.instances.push({...seeded[1],id:'fixture-layout-'+i,name:'Layout instance '+i,created:3+i});
 files.set(key('fixture-a'),Array.from({length:64},(_,i)=>({file_name:'fixture-'+i+'.jar',enabled:true,size:i+1})));
 hits[0].description='Layout fixture, long project description. '.repeat(190);
 for(let i=0;i<(catalogProbe?18:36);i++)hits.push({...hits[1],slug:'layout-'+i,title:'Layout '+i});
 if(catalogProbe){
  files.get(key('fixture-a')).push({file_name:'initial.jar',enabled:true,size:12});hits[2].slug='initial-fixture';hits[2].project_id='initial-fixture';
  const names=['Sodium','Iris Shaders','Entity Culling','Cloth Config API','FerriteCore','Mod Menu','Lithium','ImmediatelyFast','YetAnotherConfigLib (YACL)','Fabric Language Kotlin','Xaero’s Minimap','ETF Entity Texture Features','Dynamic FPS','Continuity','Sodium Extra','Reese’s Sodium Options','Fabric API','Indium','AppleSkin','Simple Voice Chat'];
  for(const [i,h] of hits.entries()){
   h.title=names[i];h.description=['A high-performance rendering engine replacement for Minecraft','A modern shader pack loader for Minecraft intended to improve rendering','Using async path-tracing to hide entities and blocks outside the view','Configuration library for Minecraft mods','Memory usage optimizations','Adds a mod list to view the mods you have installed'][i%6];
   h.icon_url='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="hsl('+((i*73+96)%360)+',44%,43%)"/><path d="M32 13L50 44H14Z" fill="white" opacity=".8"/><circle cx="32" cy="36" r="7" fill="hsl('+((i*73+96)%360)+',44%,36%)"/></svg>');
   const landscape='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="hsl('+((i*45+198)%360)+',44%,26%)"/><rect y="220" width="640" height="140" fill="hsl('+((i*53+77)%360)+',32%,38%)"/><path d="M0 245L120 153H200V128H280V75H362V133H426V153H500L640 237V270H0Z" fill="hsl('+((i*37+145)%360)+',34%,48%)"/><rect x="70" y="214" width="64" height="108" fill="hsl('+((i*53+198)%360)+',42%,56%)"/><circle cx="430" cy="73" r="44" fill="#e1cf9d" opacity=".8"/></svg>');
   if(i%3===0){h.featured_gallery=landscape;h.gallery=[h.icon_url];}
   else if(i%3===1){h.featured_gallery='data:image/png;base64,invalid';h.gallery=[landscape];}
   else{h.featured_gallery=null;h.gallery=null;}

  }
 }

}
const packHit={...hits[0],slug:'pack-fixture',title:'Pack Fixture',project_id:'pack-fixture',project_type:'modpack'};
const version=(slug,compatible=true)=>({id:slug+(compatible?'-v1':'-v2'),name:compatible?'Fixture stable':'Fixture incompatible',version_number:compatible?'1.0':'2.0',version_type:'release',loaders:[compatible?'fabric':'forge'],game_versions:[compatible?'1.20.1':'1.19.4'],date_published:'2025-01-01',downloads:7,dependencies:slug==='exact-fixture'&&compatible?[{dependency_type:'required',project_id:'dep-fixture'}]:[],files:[{primary:true,filename:slug+'.jar',url:'https://fixture.invalid/'+slug+'.jar',hashes:{sha1:'1234567890123456789012345678901234567890'}}]});
const detail=slug=>({...hits.find(h=>h.slug===slug)||{...hits[0],slug,title:slug==='dep-fixture'?'Required Fixture Library':slug},body:layoutOnly?'A real paragraph of project content.\n\n'.repeat(90):'Fixture description',gallery:[],game_versions:['1.20.1'],loaders:['fabric'],categories:['fabric'],links:{},source_url:null,issues_url:null,wiki_url:null,discord_url:null});
function put(folder,slug,file){need(/^instances\/[a-zA-Z0-9-]+\/(mods|resourcepacks|shaderpacks)$/.test(folder),'safe fixture folder');const rows=(files.get(folder)||[]).filter(f=>f.file_name!==file);rows.push({file_name:file,enabled:true,size:128});files.set(folder,rows);const id=folder.split('/')[1];catalogFiles.set(id,{...catalogFiles.get(id),[slug]:file})}
function send(event,payload){for(const callback of [...(listeners.get(event)||[])])callback({event,payload})}
function record(command,args,options){const safe=command==='append_local_input'?{size:args.byteLength,offset:options?.headers?.['x-pc-offset'],id:options?.headers?.['x-pc-input']}:command==='set_window_icon'?{}:structuredClone(args||{});calls.push({command,args:safe});return safe}
const records=cmd=>calls.filter(c=>c.command===cmd);
const last=cmd=>records(cmd).at(-1)?.args;
const countOf=cmd=>records(cmd).length;
async function invoke(command,arg={},opts){
 const a=record(command,arg,opts);
 if(perfFixture&&Object.hasOwn(perfFixture,command))return perfFixture[command](a);
 switch(command){
 case 'open_url':need(homeProbe&&Object.keys(a).length===1&&a.url==='https://planet-craft.onrender.com/api/support/link','only the fixed support URL may be requested; never open a real browser');return null;
 case 'load_launcher_data':return JSON.stringify(snapshot);
 case 'inspect_live_pack_source':if(livePackBackend)return livePackBackend.inspect(a);throw Error('Fixture refuses live pack source');
 case 'publish_live_pack':if(livePackBackend)return livePackBackend.publish(a);throw Error('Fixture refuses live publication');
 case 'apply_live_pack':if(livePackBackend)return livePackBackend.apply(a);throw Error('Fixture refuses live apply');
 case 'save_launcher_data':snapshot=JSON.parse(a.json);saved.push(structuredClone(snapshot));state.saveCount++;return null;
 case 'get_mc_versions':if(params.has('ux')){
   if(state.noVersions)throw Error('offline: https://fixture.invalid/token');
   return {versions:[{id:'1.20.1',kind:'release'}],manifest_cached_at:1735689600,loader_cached_at:null};
 }return [{id:'1.20.1',kind:'release'},{id:'1.19.4',kind:'release'}];
 case 'get_tags':return a.kind==='game_version'?[{version:'1.20.1',version_type:'release'},{version:'1.19.4',version_type:'release'}]:a.kind==='loader'?[{name:'fabric'},{name:'forge'}]:[];
 case 'physical_memory_mb':return 16384; case 'get_storage_stats':return {base_dir:'Fixture',instances_bytes:4294967296,saves_bytes:524288,versions_bytes:31457280,assets_bytes:419430400,libraries_bytes:52428800,runtime_bytes:100000000,cache_bytes:1000000,logs_bytes:80000,other_bytes:20000,total_bytes:4900000000,downloaded_versions:[{id:'1.20.1',size_bytes:31457280,modified_ms:0}],instance_folders:snapshot.instances.map(i=>({id:i.id,name:i.name,size_bytes:128000000,orphaned:false}))};
 case 'get_launch_on_boot':return false;
 case 'set_download_bandwidth':return null;
 case 'get_remote_features':return {available:true,revisions:{social:1,packs:1},flags:{socialRegistrations:true,friendRequests:true,legacyShares:true,packCreation:true,packJoin:true,packWrites:true}};
 case 'report_launcher_start':return snapshot.settings.telemetryLauncherStarts===true;
 case 'get_main_window_activity':return {visible:true,minimized:false,maximized:false,focused:true,presented:true,eventDriven:true};
 case 'check_java':return 'Java 17';
 case 'check_app_update':return params.has('launcherUpdate')?structuredClone(state.updateCheck||{revision:1,update:null}):null;
 case 'download_app_update':if(!params.has('launcherUpdate'))throw Error('Non-update fixture');return new Promise((resolve,reject)=>{state.downloadPending={resolve,reject,args:a}});
 case 'install_app_update':if(!params.has('launcherUpdate'))throw Error('Real install forbidden');state.installPendingMarker=JSON.parse(localStorage.getItem('mcl.pendingChangelog')||'null');if(state.installFail)throw Error('fixture installer failed');return null;
 case 'set_window_material':return 'opaque';
 case 'set_window_icon':case 'set_main_window_mode':case 'set_command_content_height':case 'clear_discord_presence':case 'set_discord_presence':return null;
 case 'launch_instance':if(params.has('ux'))return new Promise(resolve=>state.pendingSession={resolve,...a});throw Error('Real Minecraft forbidden');
 case 'list_worlds':if(state.worldLink)throw Error('Linked path: C:\\Users\\Fixture\\saves');return [{folder:'Fixture World',size_bytes:64,modified_ms:0,icon_url:''}];
 case 'list_screenshots':return [{name:'fixture.png',data_url:'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2264%22 height=%2236%22%3E%3Crect width=%2264%22 height=%2236%22 fill=%22teal%22/%3E%3C/svg%3E'}];
 case 'list_content':if(state.listDelay)await delay(state.listDelay);if(state.listOffline)throw Error('fixture read offline');return structuredClone(files.get(a.folder)||[]);
 case 'scan_installed_content':{const detected=catalogFiles.get(a.instanceId)||{};const existing_files=[...files.entries()].filter(([f])=>f.startsWith('instances/'+a.instanceId+'/')).flatMap(([,r])=>r.map(x=>x.file_name));return {detected:structuredClone(detected),existing_files}}
 case 'check_content_updates':return {updates:[],incompatible:[]};
 case 'check_missing_deps':if(a.instanceId==='fixture-a'&&state.depOffline)throw Error('fixture dependency scan offline');return a.instanceId==='fixture-a'&&state.depMissing?[{slug:'dep-fixture',title:'Required Fixture Library'}]:[];
 case 'has_mod_snapshot':return false;
 case 'search_mods':if(state.searchDelay)await delay(typeof state.searchDelay==='number'?state.searchDelay:state.searchDelay[a.query]||0);if(state.searchOffline)throw Error('fixture catalogue offline');{const type=(JSON.parse(a.facets||'[]').flat().find(x=>x.startsWith('project_type:'))||'project_type:mod').slice(13);const rows=type==='modpack'?[packHit]:type==='mod'?hits.filter(h=>!state.searchByQuery||!a.query||h.slug.includes(a.query)):[];return {hits:structuredClone(rows),total_hits:rows.length}}
 case 'get_project_versions':return [version(a.slug),version(a.slug,false)];
 case 'get_project_detail':if(a.slug==='dep-fixture'&&state.detailOffline)throw Error('fixture details offline');return detail(a.slug);
 case 'install_mod':{
  if(state.failSlug===a.slug)throw Error('fixture install offline');
  if(state.deferMod&&a.slug==='modal-fixture')await new Promise(r=>{state.modPending=r});
  const file=a.slug+'.jar';put(a.folder,a.slug,file);if(a.slug==='dep-fixture')state.depMissing=false;return {file,message:'Fixture install completed'}
 }
 case 'install_mod_file':put(a.folder,'exact-fixture',a.filename);return {file:a.filename,message:'Fixture exact release installed'};
 case 'toggle_content':{const row=files.get(a.folder)?.find(f=>f.file_name===a.fileName);need(row,'fixture toggle exact file');row.enabled=!row.enabled;row.file_name=row.enabled?a.fileName.replace(/\.disabled$/,''):a.fileName+'.disabled';return null}
 case 'remove_content':{const rows=files.get(a.folder)||[];need(rows.some(r=>r.file_name===a.fileName),'fixture remove exact file');files.set(a.folder,rows.filter(r=>r.file_name!==a.fileName));const id=a.folder.split('/')[1];catalogFiles.set(id,Object.fromEntries(Object.entries(catalogFiles.get(id)||{}).filter(([,f])=>f!==a.fileName&&a.fileName!==f+'.disabled')));return null}
 case 'export_mrpack':if(state.nextExport==='cancel')return null;if(state.nextExport==='exists')throw 'EXPORT_TARGET_EXISTS';return {fileName:'fixture-export.mrpack',size:128};
 case 'get_default_mc_dir':return 'C:\\Fixture\\Source';
 case 'import_instance_from_dir':return 3;
 case 'delete_instance_dir':need(/^i[a-z0-9]+$/.test(a.instanceId),'only created fixture deletion');for(const f of files.keys())if(f.startsWith('instances/'+a.instanceId+'/'))files.delete(f);catalogFiles.delete(a.instanceId);return null;
 case 'begin_local_input':imports.set(a.id,{meta:a.meta,received:0});return null;
 case 'append_local_input':{const item=imports.get(a.id);need(item&&Number(a.offset)===item.received,'stream chunk owner and offset');item.received+=a.size;return null}
 case 'preview_local_pack':return {name:'Fixture Local Pack',version:'1.20.1',loader:'fabric',files:1,existing:[]};
 case 'finish_local_input':{const item=imports.get(a.id);need(item&&item.received===item.meta.size,'stream complete exact bytes');imports.delete(a.id);return {name:'Fixture Local Pack',version:'1.20.1',loader:'fabric',files_count:1,overrides_count:0}}
 case 'cancel_local_input':imports.delete(a.id);return true;
 case 'install_modpack':return new Promise((resolve,reject)=>{state.packPending={resolve,reject,args:a};setTimeout(()=>send('mc-progress',{task_id:a.taskId,stage:'modpack',done:1,total:4,bytes_done:12,bytes_total:48}),30)});
 case 'control_pack':{need(state.packPending?.args.taskId===a.taskId,'cancel actual transfer');if(a.action==='cancelled')setTimeout(()=>{state.packPending.reject('PACK_CANCELLED');state.packPending=null},60);return true}
 default:unknown.push(command);throw Error('Fixture refuses unexpected IPC: '+command);
 }
}
window.__TAURI__={core:{invoke},event:{listen:async(name,cb)=>{const set=listeners.get(name)||new Set();set.add(cb);listeners.set(name,set);return ()=>set.delete(cb)},emitTo:async()=>{}},window:{getCurrentWindow:()=>({label:'main',onCloseRequested:async()=>()=>{},isMinimized:async()=>false,isMaximized:async()=>false,setFocus:async()=>{},minimize:async()=>{},unminimize:async()=>{},close:async()=>{}})},app:{getVersion:async()=>'1.0.0'}};
// No external access even if a future route starts a new request.
window.fetch=async (url)=>{
 const u=new URL(String(url),location.href);
 if(u.origin==='https://api.modrinth.com'&&u.pathname==='/v2/projects'){
  const ids=JSON.parse(u.searchParams.get('ids')||'[]');return new Response(JSON.stringify(ids.map(id=>({slug:id,id,title:id==='initial-fixture'?'Initial Fixture Mod':detail(id).title,icon_url:''}))),{status:200})
 }
 if(u.origin==='https://api.modrinth.com'&&u.pathname==='/v2/project/pack-fixture/version')return new Response(JSON.stringify([version('pack-fixture')]),{status:200});
 if(params.has('launcherUpdate')&&u.origin==='https://api.github.com'&&u.pathname==='/repos/vansek12/planet-craft/releases')return new Response(JSON.stringify([{tag_name:'v2.0.0',body:'Fixture signed release notes',published_at:'2026-01-01T00:00:00Z'}]),{status:200});
 blockedNet.push(u.origin+u.pathname);throw Error('External fixture request blocked');
};
if(livePackBackend)livePackBackend.install();else window.WebSocket=class{constructor(){blockedNet.push('websocket');throw Error('WebSocket blocked in fixture')}};
const errors=[];
const toast=needle=>text(q('.toasts')).includes(needle);
async function home(){for(let i=0;i<15&&!visible('.viewport-home .cmd-surface');i++){window.dispatchEvent(new MouseEvent('mouseup',{button:3,bubbles:true}));await delay(20)}await wait(()=>visible('.viewport-home .cmd-surface'),'home');}
async function homeCommand(title){await home();await click(await wait(()=>button('.cmd-row.home-quick',title),'home command '+title));}
async function library(){await homeCommand('Library');await wait(()=>visible('.lib-frame'),'library');}
async function manage(name){await library();await click(await wait(()=>button('[data-lib-row]',name),'row '+name));await click(q('.lib-manage'));await wait(()=>text(q('.inst-header h1'))===name,'manage exact instance');}
async function options(){await click(button('.instance-page .tab','Options'));await wait(()=>button('.instance-page button','Export .mrpack'),'instance options');}
async function createMenu(){await homeCommand('Create instance');await wait(()=>visible('.pc-create-panel'),'create menu');}
async function writeFileInput(name){const el=need(q('.pc-create-panel input[type=file]'),'real file input');const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(32)],name,{type:'application/zip'}));el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));await nextTick();}
async function catalogFromCurrent(){await click(button('.instance-page button','Add content')||button('.instance-page button','Find content'));await wait(()=>visible('.cat-stage:not(.project-stage)'),'catalog');}
async function selectHit(title){if(visible('.ws-detail-back')){await click(q('.ws-detail-back'));await nextTick()}await click(await wait(()=>button('.ws-row-main',title),'catalog row '+title));await wait(()=>q('.ws-detail .ws-install-action')&&!q('.ws-detail .ws-install-action').disabled,'compatible inspected release');}
try{
 app=createApp(App);app.config.errorHandler=(e,_,info)=>errors.push(info+': '+String(e));app.mount('#app');
 await wait(()=>visible('.cmd-row.home-quick'),'App hydrated');
 check(unknown.length===0,'startup used only allowlisted fixture IPC');
 if(params.has('ux')){
  stage='Session outcomes';state.depMissing=false;
  await click(await wait(()=>visible('.resume-play'),'resume play'));
  const first=await wait(()=>state.pendingSession,'launch request');
  const op={id:first.instanceId,operation:first.operation};
  send('mc-state',{...op,phase:'running'});
  send('mc-log',{...op,line:'[main/WARN] java.lang.NoClassDefFoundError: example/Absent'});
  await click(await wait(()=>visible('.ux-details'),'session details'));
  await wait(()=>visible('.instance-log-viewer'),'log screen');
  first.resolve({phase:'exited',started:Date.now(),elapsed:4000});
  await wait(()=>text(q('.ux-status')).includes('Game finished'),'successful exit');
  check(!q('.crash-banner')&&text(q('.ux-status')).includes('Warnings · 1'),'successful exit with diagnostics stays successful');
  check(text(q('.instance-log-viewer')).includes('NoClassDefFoundError'),'log retained');
  state.pendingSession=null;
  await click(q('.inst-header .pc-chromatic-play'));
  const second=await wait(()=>state.pendingSession,'second session');
  send('mc-state',{...op,phase:'failed'});send('mc-log',{...op,line:'ERROR: delayed event'});
  send('mc-state',{id:second.instanceId,operation:second.operation,phase:'running'});
  await delay(110);
  check(!text(q('.instance-log-viewer')).includes('delayed event')&&!q('.crash-banner'),'stale operation ignored');
  second.resolve({phase:'failed',error:'JAVA_EXIT:1',started:Date.now(),elapsed:15});
  await wait(()=>text(q('.ux-status')).includes('Game exited with an error'),'real failed session');
  stage='Session history';
  await click(await wait(()=>visible('[data-open-tasks]'),'tasks button'));
  const success=await wait(()=>all('[data-task-history]').find(row=>text(row).includes('Game finished')),'previous successful session');
  await click(success.querySelector('.ts-button'));
  await wait(()=>text(q('.ux-status')).includes('Game finished'),'previous outcome');
  check(text(q('.instance-log-viewer')).includes('NoClassDefFoundError')&&!q('.crash-banner'),'history uses the matching log');
  await click(button('.tabs button','Content'));
  await click(button('.tabs button','Logs'));
  await wait(()=>text(q('.ux-status')).includes('Game exited with an error'),'current session after switching tabs');
  check(!text(q('.instance-log-viewer')).includes('NoClassDefFoundError'),'current log is independent of historical session');
  stage='Independent world and screenshot reads';state.worldLink=true;
  await click(button('.tabs button','Worlds'));
  await wait(()=>visible('.instance-read-error'),'link diagnosis');
  check(text(q('.instance-read-error')).includes('link')&&!text(q('.toasts')).includes('Fixture'),'local error only');
  check(!!q('.instance-media img'),'screenshots survive worlds error');
  state.worldLink=false;
  await click(q('.instance-read-error button'));await wait(()=>visible('.world-card'),'world retry');
  stage='Version sources';state.noVersions=true;
  await createMenu();await click(button('.create-opt','Standard Minecraft'));
  await wait(()=>visible('.pc-create-panel .ux-status button'),'offline retry');
  const name=q('.pc-create-panel .field input');input(name,'Keep this name');
  check(q('.ux-pinned .brand').disabled,'no unverified version');
  state.noVersions=false;await click(q('.pc-create-panel .ux-status button'));
  await wait(()=>text(q('.pc-create-panel .ux-status')).includes('Saved list'),'saved versions');
  check(name.value==='Keep this name'&&!q('.ux-pinned .brand').disabled,'retry retains input and uses cache');
  const box=q('.ux-pinned .brand').getBoundingClientRect();
  check(box.top>=0&&box.bottom<=innerHeight&&box.right<=innerWidth,'Create stays visible at '+innerWidth+' × '+innerHeight);
  check(!unknown.length&&!errors.length&&!blockedNet.length,'no unexpected IPC, external network or render errors');
  d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({assertions:count,failures,unknown,errors,size:[innerWidth,innerHeight]});throw Error('__STARTUP_PERF_DONE__');
 }
 if(livePackBackend){
  stage='Shared pack controls';const remount=async()=>{app.unmount();await nextTick();app=createApp(App);app.config.errorHandler=(e,_,info)=>errors.push(info+': '+String(e));app.mount('#app');await wait(()=>visible('.cmd-row.home-quick'),'App restored from fixture snapshot')};const result=await verifyLivePack({q,all,visible,button,check,wait,delay,click,manage,options,esc,countOf,getSnapshot:()=>snapshot,backend:livePackBackend,errors,unknown,blockedNet,remount,modeOnly:params.has('liveModeProbe')});d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({...result,assertions:count,failures});throw Error('__STARTUP_PERF_DONE__');
 }
 if(params.has('performanceSettings')){
  stage='Performance Center';
  const remount=async()=>{app.unmount();await nextTick();app=createApp(App);app.config.errorHandler=(e,_,info)=>errors.push(info+': '+String(e));app.mount('#app');await wait(()=>visible('.cmd-row.home-quick'),'App restored from fixture snapshot')};
  const result=await verifyPerformanceSettings({d,q,all,visible,button,check,wait,delay,click,home,homeCommand,manage,options,esc,input,select,countOf,last,errors,unknown,blockedNet,getSnapshot:()=>snapshot,remount});
  d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({...result,assertions:count,failures});throw Error('__STARTUP_PERF_DONE__');
 }
 if(params.has('arcSettings')){
  const remount=async()=>{app.unmount();await nextTick();app=createApp(App);app.config.errorHandler=(e,_,info)=>errors.push(info+': '+String(e));app.mount('#app');await wait(()=>visible('.cmd-row.home-quick'),'App restored from fixture snapshot');};
  const result=await verifyArcSettings({d,q,all,visible,button,check,wait,delay,click,home,homeCommand,esc,input,countOf,errors,unknown,blockedNet,getSnapshot:()=>snapshot,remount});
  d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({...result,assertions:count,failures});throw Error('__STARTUP_PERF_DONE__');
 }
 if(params.has('launcherUpdate')){
  const result=await verifyLauncherUpdate({q,all,visible,button,check,wait,delay,click,modal,countOf,last,errors,unknown,blockedNet,send,state,esc});
  d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({...result,assertions:count,failures});
  throw Error('__STARTUP_PERF_DONE__');
 }
 if(params.has('startupPerf')){
  const result=await startupMetadataProbe({d,q,all,visible,button,check,wait,delay,home,homeCommand,createMenu,click,modal,countOf,errors,unknown,blockedNet,mode:params.get('startupPerf')})
  d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=JSON.stringify({...result,assertions:count,failures})
  throw Error('__STARTUP_PERF_DONE__')
 }
 if(catalogProbe){
  installScrollEdges(q('#app'),{signal:edgeLifetime.signal});
  stage='Catalog initial screen';
  await manage('Fixture Alpine');await wait(()=>visible('.ict-file'),'installed files');
  snapshot.settings.glassReduceTransparency=false;
  await catalogFromCurrent();
  await wait(()=>all('.ws-master .ws-row').length===20,'20 real results');
  const box=el=>el?.getBoundingClientRect()?.toJSON();
  const probe=()=>{
   const master=q('.ws-master'),cat=q('.cat-surface'),head=q('.cat-floating-head'),row=q('.ws-master .ws-row'),grid=q('.ws-gallery-grid');
   return {scrollTop:master.scrollTop,master:box(master),header:box(head),row:box(row),grid:box(grid),pt:getComputedStyle(master).paddingTop,headPx:getComputedStyle(cat).getPropertyValue('--pc-immersive-top-size'),alert:!!q('.ws-alert'),detail:box(q('.ws-detail')),window:[innerWidth,innerHeight],scale:getComputedStyle(d.documentElement).fontSize,transparency:d.documentElement.dataset.transparency};
  };
  const phases=[];
  for(let i=0;i<8;i++){phases.push(probe());await delay(60)}
  window.__workspaceProbe={
    library,home,manage,
    persisted:()=>snapshot.settings,
    async cardAction(){
      const before=countOf('install_mod'),action=need(all('.ws-card-action').find(el=>!el.disabled&&!el.classList.contains('ws-card-remove')),'actual install action');
      await click(action);
      await wait(()=>modal()?.querySelector('.existing-inst-list'),'card opens original install modal');
      await click(button('.modal button','Cancel',modal()));await wait(()=>!modal(),'cancel card installation');
      return countOf('install_mod')===before;
    },
    async catalogSize(value){
      if(!visible('.cat-gallery-pop'))await click(q('[aria-label="Catalog options"]'));
      const control=await wait(()=>visible('.cat-gallery-pop select[aria-label="Card size"]'),'catalog size select');
      select(control,value);await nextTick();esc(control);await delay(80);
      return q('.ws-gallery').dataset.pcCardSize;
    },
    async catalogFlag(label,checked){
      if(!visible('.cat-gallery-pop'))await click(q('[aria-label="Catalog options"]'));
      const control=await wait(()=>visible('.cat-gallery-pop input[aria-label="'+label+'"]'),'catalog pane control');
      if(control.checked!==checked)await click(control);
      esc(control);await delay(80);
    },
    async catalogMode(value){
      if(!visible('.cat-gallery-pop'))await click(q('[aria-label="Catalog options"]'));
      await wait(()=>visible('.cat-view-select'),'catalog mode select');
      select(q('.cat-view-select'),value);await nextTick();await delay(60);
      esc(q('.cat-view-select'));await delay(80);
      return q('.ws-gallery').dataset.pcCatalogView;
    },
    async libraryMode(value){
      if(!visible('.lib-filter-pop'))await click(q('.lib-top .lib-icon-button'));
      const control=await wait(()=>visible('.lib-filter-pop select[aria-label="Library view mode"]'),'library mode select');
      select(control,value);await nextTick();esc(control);await delay(80);
      return q('.lib-frame').dataset.pcLibraryView;
    },
    async libraryFlag(label,checked){
      if(!visible('.lib-filter-pop'))await click(q('.lib-top .lib-icon-button'));
      const row=need(all('.lib-pane-option').find(el=>text(el).includes(label)),'library pane toggle');
      const control=q('input',row);
      if(control.checked!==checked)await click(control);
      esc(control);await delay(80);
    },
  };
  d.body.dataset.catalogProbe=JSON.stringify(phases);d.body.dataset.result='ready';summary.textContent='catalog ready';
  // This isolated page stays mounted until the screenshot runner closes it.
  await new Promise(()=>{});
 }
 if(largeProbe){await verifyLargeWorkspace({d,q,all,check,wait,delay,input,manage,countOf,setStage:v=>stage=v});}else if(installedProbe){installScrollEdges(q('#app'),{signal:edgeLifetime.signal});await verifyInstalledContent({d,q,all,visible,check,need,click,wait,delay,esc,input,select,text,button,modal,manage,catalogFromCurrent,records,countOf,state,files,key,setStage:v=>stage=v});await verifyCatalogPendingSearch({d,q,all,visible,check,need,click,wait,delay,esc,input,text,records,countOf,state,setStage:v=>stage=v});}else if(homeProbe){installScrollEdges(q('#app'),{signal:edgeLifetime.signal});await verifyHomeApp({q,all,visible,check,need,click,wait,delay,esc,input,setStage:v=>stage=v,getSnapshot:()=>snapshot,countOf});}else if(compactProbe){installScrollEdges(q('#app'),{signal:edgeLifetime.signal}); const metrics=await verifyCompactLayout({d,q,all,shown,visible,check,need,click,wait,delay,home,esc,setStage:v=>stage=v,snapshot}); check(metrics.effective.length>0,'effective UI scale '+JSON.stringify(metrics));}else if(layoutOnly){ stage='Immersive App layout';
  installScrollEdges(q('#app'),{signal:edgeLifetime.signal});
  const box=el=>el.getBoundingClientRect();
  const inside=(el,sc)=>box(el).top>=box(sc).top-2&&box(el).bottom<=box(sc).bottom+2;
  const scrollBottom=async el=>{el.scrollTo({top:el.scrollHeight,behavior:'instant'});await delay(80);};
  await library();await delay(150);
  const libMaster=q('.lib-master'),libHead=q('.lib-top'),libFoot=q('.lib-foot'),libRows=all('.lib-item');
  check(libMaster.scrollTop===0 && box(libRows[0]).top>=box(libHead).bottom-1,'library first instance clears floating search');
  await scrollBottom(libMaster);check(box(libRows.at(-1)).bottom<=box(libFoot).top-1,'library last instance fully visible above floating actions');
  check(box(libMaster).top<box(libHead).bottom&&box(libMaster).bottom>box(libFoot).top,'library real scrollport extends under both bars');
  libMaster.scrollTo({top:0,behavior:'instant'});await delay(80);
  await click(button('[data-lib-row]','Fixture Alpine'));await click(q('.lib-manage'));await wait(()=>text(q('.inst-header h1'))==='Fixture Alpine','real instance');await wait(()=>visible('.ict-file'),'installed files');
  const viewport=q('.viewport'),bar=q('.instance-float-nav'),files=all('.ict-file');
  check(viewport.scrollHeight>viewport.clientHeight+150,'actual instance scrollport overflows');
  await delay(120);
  check(viewport.scrollTop===0&&box(files[0]).top>=box(bar).bottom-1,'instance first row clears floating primary navigation');
  await scrollBottom(viewport);check(inside(bar,viewport),'real instance Play/nav sticks in viewport');
  check(inside(files.at(-1),viewport),'last real installed file clears controls');
  check(!!q('.instance-file-float .ict-controls select'),'actual filter bound in floating toolbar');
  await click(button('.tabs button','Worlds'));await wait(()=>visible('.instance-media'),'worlds and screenshots view');
  await wait(()=>visible('.world-card')&&visible('.shot-card'),'real media cards');
  check(text(q('.world-card')).includes('Fixture World')&&q('.shot-card img').alt==='fixture.png','actual world and screenshot records stay intact');
  check(q('.instance-media').closest('[data-pc-immersive-scroll]')===viewport,'media uses same scrollport and navigation');
  await click(button('.tabs button','Content'));await wait(()=>visible('.instance-toolbar'),'content toolbar');
  await catalogFromCurrent();await wait(()=>visible('.ws-master .ws-row-main'),'real gallery');await delay(160);
  const c=q('.cat-surface'),master=q('.ws-master'),lastRow=all('.ws-master .ws-row').at(-1),head=q('.cat-floating-head');
  master.scrollTo({top:0,behavior:'instant'});await delay(90);
  check(master.scrollTop===0&&box(q('.ws-master .ws-row')).top>=box(head).bottom-1,'first real catalog tile clears floating head in accessibility fallback');
  await scrollBottom(master);check(box(lastRow).bottom<=box(master).bottom-1,'last real catalog tile clears scroller end');
  check(box(master).top<box(head).bottom,'gallery scrollport extends under top bar');
  master.scrollTo({top:0,behavior:'instant'});await delay(90);
  await selectHit('Exact Fixture');await delay(80);
  const install=q('.ws-install-action'),inspector=q('.ws-detail');
  check(inside(install,inspector),'install remains reachable through long inspector');
  await scrollBottom(inspector);await click(q('.ws-project-link'));await wait(()=>visible('.project-prose'),'actual long project');await delay(150);
  check(viewport.scrollHeight>viewport.clientHeight+150,'project description really overflows');
  for(const theme of ['light','dark']){
   d.documentElement.dataset.theme=theme;
   viewport.scrollTo({top:Math.round(viewport.scrollHeight*.48),behavior:'instant'});await delay(80);
   check(inside(q('.project-toolbar'),viewport),theme+' project top stays reachable');
   check(inside(q('.project-foot .cat-action'),viewport),theme+' project install stays reachable');
  }
 }else{
 stage='Library and content read';
 await library();check(all('[data-lib-row]').length===2,'two persisted fixture instances');
 const libSearch=q('.lib-search');input(libSearch,'Birch');await wait(()=>all('[data-lib-row]').length===1,'search narrows');check(text(q('[data-lib-row]')).includes('Birch')&&d.activeElement===libSearch,'real query and focus');input(libSearch,'');await nextTick();
 state.listOffline=true;await click(button('[data-lib-row]','Fixture Alpine'));await click(q('.lib-manage'));await wait(()=>visible('.instance-read-error'),'offline content error');check(!q('.ict-table'),'read error is not fake file list');
 state.listOffline=false;await click(q('.instance-read-error button'));await wait(()=>visible('.ict-file-link'),'content retry');check(text(q('.ict-file-link')).includes('Initial Fixture Mod')||text(q('.ict-file-link')).includes('initial'),'real title/filename path');
 const toggle=q('.ict-actions .toggle');await click(toggle);await wait(()=>q('.ict-filename')?.title==='initial.jar.disabled','toggle refreshed exact filename');check(last('toggle_content')?.folder===key('fixture-a')&&last('toggle_content').fileName==='initial.jar','toggle scope');
 await wait(()=>q('.ict-actions .toggle')?.getAttribute('aria-disabled')==='false','toggle refresh settled');await click(q('.ict-actions .toggle'));await wait(()=>q('.ict-filename')?.title==='initial.jar','reenable');
 stage='Missing dependencies';
 await wait(()=>visible('.dep-warn-banner'),'fixture dependency banner');
 state.failSlug='dep-fixture';state.depOffline=true;const scanBefore=countOf('check_missing_deps');await click(q('.dep-warn-banner button'));await wait(()=>countOf('check_missing_deps')>scanBefore,'post-install check');await delay(100);
 check(!toast('All dependencies installed'),'failed dependency and failed recheck must not claim success');
 state.failSlug='';state.depOffline=false;await click(await wait(()=>{const b=q('.dep-read-error button');return shown(b)&&!b.disabled&&b},'offline dependency retry enabled'));await click(await wait(()=>{const b=q('.dep-warn-banner:not(.dep-read-error) button');return shown(b)&&!b.disabled&&!visible('.dep-read-error')&&b},'successful retry enables installation'));await wait(()=>!visible('.dep-warn-banner')&&state.depMissing===false,'confirmed dependency installed');
 check(last('install_mod')?.slug==='dep-fixture'&&last('install_mod').folder===key('fixture-a'),'dependency installation exact target');
 stage='Content recovery and pre-launch';
 const initialRow=all('.ict-filename').find(el=>el.title==='initial.jar')?.closest('tr');
 const remove=()=>all('tr').find(r=>q('.ict-filename',r)?.title==='initial.jar')?.querySelector('.ict-actions button[aria-label^="Delete"]');
 need(initialRow,'initial file survives dependency write');const removeCount=countOf('remove_content');
 await click(await wait(()=>{const b=remove();return shown(b)&&!b.disabled&&b},'delete exact original file'));await wait(()=>visible('.safety-layer'),'file recovery confirmation');await click(button('.safety-layer button','Cancel'));await wait(()=>!visible('.safety-layer'),'cancel file recovery');check(countOf('remove_content')===removeCount,'file recovery cancel no IPC');
 await click(remove());await wait(()=>visible('.safety-layer'),'confirm file recovery');await click(button('.safety-layer button','Move'));await wait(()=>!all('.ict-filename').some(e=>e.title==='initial.jar'),'file recovered');check(last('remove_content').folder===key('fixture-a')&&last('remove_content').fileName==='initial.jar'&&files.get(key('fixture-a')).some(f=>f.file_name==='dep-fixture.jar'),'only selected content recovered');
 await home();state.depMissing=true;await click(await wait(()=>visible('.resume-play'),'actual resume play'));
 await wait(()=>modal()&&text(modal()).includes('Missing required dependencies'),'prelaunch dependency modal from Command');
 const beforeLaunch=countOf('launch_instance');state.failSlug='dep-fixture';state.depOffline=true;
 await click(q('.modal button.btn.brand',modal()));await wait(()=>toast('Could not verify dependencies'),'prelaunch verification failure visible');
 check(countOf('launch_instance')===beforeLaunch&&!!modal(),'failed dependency write and verification do not launch or dismiss review');
 await click(await wait(()=>{const b=button('.modal button','Cancel',modal());return b&&!b.disabled?b:null},'prelaunch cancel'));await wait(()=>!modal(),'prelaunch cancelled');
 state.depMissing=false;state.depOffline=false;state.failSlug='';await manage('Fixture Alpine');await wait(()=>visible('.ict-file-link'),'return to exact instance');
 stage='Catalog / project';
 state.searchOffline=true;await catalogFromCurrent();await wait(()=>visible('.ws-alert'),'offline catalogue alert');check(!visible('.ws-row-main'),'offline not stale results');
 state.searchOffline=false;await click(q('.ws-alert button'));await selectHit('Exact Fixture');
 check(text(q('.ws-version-note')).includes('1.0'),'compatible release preview');
 state.detailOffline=true;await click(q('.ws-project-link'));await wait(()=>visible('.project-summary'),'project loaded');await click(button('.project-tabs button','Dependencies'));await wait(()=>button('.project-tabs button[aria-pressed=true]','Dependencies'),'actual Dependencies tab selected');
 await wait(()=>visible('.project-deps-error'),'dependency metadata error distinct');check(text(q('.project-deps-error')).includes('unavailable'),'dependency failure not empty');
 state.detailOffline=false;await click(q('.project-deps-error button'));await wait(()=>text(q('.project-body')).includes('Required Fixture Library'),'dependency detail retry');
 await click(button('.project-tabs button','Versions'));await wait(()=>visible('.project-match'),'compatible version list');
 check(all('.project-list-item').length===1,'incompatible version hidden explicitly');await click(q('.project-match input'));await wait(()=>all('.project-list-item').length===2,'show all versions');
 await click(q('.project-match input'));await wait(()=>all('.project-list-item').length===1,'restore compatible');
 await click(q('.project-list-item .cat-action'));await wait(()=>text(q('.project-list-item .cat-action')).includes('Installed'),'exact release installed');
 check(last('install_mod_file')?.folder===key('fixture-a')&&last('install_mod_file').dependencies.join(',')==='dep-fixture'&&last('install_mod_file').filename==='exact-fixture.jar','exact file and required dependency IDs passed');
 stage='Install into new / existing';
 await click(q('.cat-back'));await wait(()=>visible('.cat-stage:not(.project-stage)'),'back catalog');await selectHit('Modal Fixture');await click(q('.ws-install-action'));await wait(()=>modal()?.querySelector('.existing-inst-list'),'install modal existing');
 const modalWrites=countOf('install_mod');await click(button('.modal button','New instance',modal()));await wait(()=>visible('[data-version-picker="install"]'),'new destination');
 input(q('[data-version-picker="install"] input'),'1.20');await wait(()=>visible('#install-version-options'),'new mode version picker');esc();await wait(()=>!q('#install-version-options'),'Escape scoped to picker');
 check(!!modal()&&countOf('install_mod')===modalWrites,'Escape only closes picker, no write');
 await click(button('.modal button','Existing instance',modal()));await wait(()=>modal()?.querySelector('.existing-inst-list'),'switch mode');await click(button('.existing-inst-row','Fixture Birch',modal()));await click(button('.modal button','Cancel',modal()));await wait(()=>!modal(),'cancel existing');check(countOf('install_mod')===modalWrites,'cancel does not install');
 await click(q('.ws-install-action'));await wait(()=>modal()?.querySelector('.existing-inst-list'),'reopen install modal');await click(button('.modal button','New instance',modal()));await wait(()=>visible('[data-version-picker="install"]'),'new mode');
 const fields=all('.field input.input',modal()).filter(el=>!el.closest('[data-version-picker]'));input(fields[0],'Fixture Install Target');
 state.deferMod=true;await click(button('.modal button','Add to instance',modal()));await wait(()=>state.modPending,'real install sent');await delay(260);const newId=last('install_mod').folder.split('/')[1];check(snapshot.instances.some(i=>i.id===newId&&i.name==='Fixture Install Target'),'new install target persisted before result');
 state.modPending();state.deferMod=false;await delay(400);
 check(snapshot.instances.find(i=>i.id===newId)?.installedFiles?.['modal-fixture']==='modal-fixture.jar','new target confirmed installed file persisted after delayed IPC');
 await click(q('[aria-label="Catalog options"]'));await wait(()=>visible('#ws-target'),'target in gallery options');select(q('#ws-target'),'fixture-a');await selectHit('Modal Fixture');await click(q('.ws-install-action'));await wait(()=>modal()?.querySelector('.existing-inst-list'),'existing target install');
 await click(button('.existing-inst-row','Fixture Alpine',modal()));await click(button('.modal button','Add to instance',modal()));await wait(()=>last('install_mod')?.folder===key('fixture-a'),'existing target exact IPC');await delay(260);check(snapshot.instances.find(i=>i.id==='fixture-a')?.installedFiles?.['modal-fixture']==='modal-fixture.jar','existing target persists successful install independently');
 stage='Create / export / delete';
 await createMenu();await click(button('.create-opt','Custom setup'));await wait(()=>visible('[data-version-picker="create"]'),'custom setup');
 const nameField=all('.pc-create-panel .field input.input').find(el=>!el.closest('[data-version-picker]'));input(nameField,'Fixture Created');input(q('[data-version-picker="create"] input'),'1.20');await wait(()=>visible('#create-version-options'),'create version options');await click(button('#create-version-options button','1.20.1'));
 await click(button('.pc-create-panel button','Create'));await wait(()=>text(q('.inst-header h1'))==='Fixture Created','created actual instance');await delay(240);const created=snapshot.instances.find(i=>i.name==='Fixture Created');need(created,'persisted created instance');
 await options();let exp=countOf('export_mrpack');state.nextExport='cancel';await click(button('.instance-page button','Export .mrpack'));await wait(()=>countOf('export_mrpack')>exp,'export picker cancelled');check(!toast('Saved "fixture-export.mrpack"'),'cancelled export no success');
 state.nextExport='exists';await click(button('.instance-page button','Export .mrpack'));await wait(()=>toast('already exists'),'export exists visible');
 state.nextExport='success';await click(button('.instance-page button','Export .mrpack'));await wait(()=>toast('Saved "fixture-export.mrpack"'),'export receipt success');check(last('export_mrpack').instanceId===created.id&&last('export_mrpack').name===created.name,'export bound exact created instance');
 const del=countOf('delete_instance_dir');await click(button('.instance-page button','Delete instance'));await wait(()=>modal(),'delete confirm');await click(button('.modal button','Cancel',modal()));await wait(()=>!modal(),'delete cancelled');check(countOf('delete_instance_dir')===del,'cancel delete no write');await click(button('.instance-page button','Delete instance'));await wait(()=>modal(),'delete confirm');await click(button('.modal button','Delete',modal()));await wait(()=>visible('.lib-frame'),'delete recovery library');await delay(240);check(last('delete_instance_dir').instanceId===created.id&&!snapshot.instances.some(i=>i.id===created.id)&&snapshot.instances.some(i=>i.id==='fixture-a'),'only created target deleted, other fixture preserved');
 stage='Import folder and local mrpack';
 await createMenu();await click(button('.create-opt','Import instance'));await wait(()=>modal()?.querySelectorAll('input.input').length>=2,'folder import form');const inputs=all('.pc-create-panel input.input');input(inputs[0],'C:\\Fixture\\ImportedSource');input(inputs[1],'Fixture Imported');await click(button('.pc-create-panel button','Import'));await wait(()=>text(q('.safety-layer')).includes('Fixture Imported'),'folder preview');await click(button('.safety-layer button','Import'));await wait(()=>text(q('.inst-header h1'))==='Fixture Imported','folder imported');await delay(240);const imported=snapshot.instances.find(i=>i.name==='Fixture Imported');check(last('import_instance_from_dir').sourcePath==='C:\\Fixture\\ImportedSource'&&last('import_instance_from_dir').instanceId===imported?.id,'folder import exact source and new ID');
 await createMenu();const begin=countOf('begin_local_input');await writeFileInput('fixture-denied.mrpack');await wait(()=>visible('.safety-layer'),'third-party warning');await click(button('.safety-layer button','Cancel'));await wait(()=>!visible('.safety-layer'),'warning canceled');check(countOf('begin_local_input')===begin,'warning cancel no native file transfer');await writeFileInput('fixture-local.mrpack');await wait(()=>visible('.safety-layer'),'warning reopened');await click(button('.safety-layer button','Import'));await wait(()=>text(q('.safety-layer')).includes('Fixture Local Pack'),'local pack preview');check(countOf('finish_local_input')===0&&text(q('.safety-layer')).includes('1.20.1'),'review before applying files');await click(button('.safety-layer button','Import'));await wait(()=>text(q('.inst-header h1'))==='Fixture Local Pack','local pack imported');check(countOf('begin_local_input')===begin+1&&last('begin_local_input').meta.size===32&&last('append_local_input').size===32&&imports.size===0,'stream import exact byte count and cleaned transfer');
 stage='Modpack install cancellation';
 await createMenu();await click(button('.create-opt','Start from a mod or modpack'));await wait(()=>visible('.cat-stage:not(.project-stage)'),'pack catalog');await selectHit('Pack Fixture');await click(q('.ws-install-action'));await wait(()=>modal()?.querySelector('.mp-dest-opt'),'modpack destination modal');await click(button('.mp-dest-opt','Create new instance',modal()));await click(await wait(()=>{const b=button('.modal button','Add to instance',modal());return b&&!b.disabled?b:null},'version selected'));await wait(()=>state.packPending,'pending real install');const packId=state.packPending.args.instanceId,taskId=state.packPending.args.taskId;await delay(100);
 check(snapshot.instances.some(i=>i.id===packId&&i.installing)||text(q('.inst-header h1'))==='Pack Fixture','actual pending placeholder');await click(visible('[data-open-tasks]'));await wait(()=>visible('[data-task-operation]'),'task active');await click(need(all('[data-task-operation] button').find(b=>/Cancel/.test(b.getAttribute('aria-label')||b.title||b.textContent)),'cancel transfer button'));await wait(()=>state.packPending===null,'transfer cancellation settlement');await delay(260);
 check(last('control_pack')?.taskId===taskId&&last('control_pack').action==='cancelled'&&!snapshot.instances.some(i=>i.id===packId)&&toast('Modpack download cancelled'),'cancelled task removes only placeholder, no false success');
 }
 stage='Final invariants';check(unknown.length===0,'unexpected IPC: '+unknown.join(','));check(blockedNet.length===0,'unexpected external requests blocked: '+blockedNet.join(','));check(errors.length===0,'Vue errors: '+errors.join(';'));
 d.body.dataset.result=failures.length?'fail':'pass';summary.textContent=count+' assertions; '+(failures.length?failures.join(' | '):'all passed; actual App DOM and mock IPC contract'); 
}catch(e){if(e.message!=='__STARTUP_PERF_DONE__'){d.body.dataset.result='fail';summary.textContent=(e.stack||e.message)+'; assertions='+count+'; failures: '+failures.join(' | ')+'; project-body='+text(q('.project-body')).slice(0,300)+'; tabs='+all('.project-tabs button').map(b=>text(b)+':'+b.getAttribute('aria-pressed')).join(',')+'; modal='+text(modal()).slice(0,150)+'; unexpected='+unknown.join(',')+'; Vue='+errors.join(';')+'; state(depMissing,depOffline,failSlug)='+[state.depMissing,state.depOffline,state.failSlug].join(',')+'; last IPC='+calls.slice(-8).map(x=>x.command+':'+JSON.stringify(Object.fromEntries(Object.entries(x.args||{}).filter(([k])=>['slug','instanceId','folder','spec','fileName'].includes(k))))).join(',');}}
finally{edgeLifetime.abort();app?.unmount()}
