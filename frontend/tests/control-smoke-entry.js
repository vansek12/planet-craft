// Isolated browser component fixture. Never imports App.vue or Tauri, writes a
// user profile, calls a native command, or contacts a remote service.
import {createApp,h,ref,reactive,computed,watchEffect,nextTick} from 'vue'
import ControlCenter from '/src/ControlCenter.vue'
import ControlFields from '/src/ControlFields.vue'
import {MESSAGES} from '/src/language.js'
import {personalizationPaint,applyPersonalizationPaint} from '/src/personalization.js'
import {searchSettings,focusSetting} from '/src/controlSchema.js'
import {resolveAppearance} from '/src/appearancePolicy.js'
import {normalizeSettings,parseSnapshot,visualPreferences,readVisualPreferences,scales,motions,rpcDefaults,fittedScale,memory,downloadLimit,recommendedMemory,DEFAULT_ACCENT} from '/src/preferences.js'
import '/src/style.css'
import '/src/designTokens.css'
import '/src/shell.css'
import '/src/desktopMaterial.css'
import '/src/workSurfaces.css'
import '/src/interactionMotion.css'
import '/src/compactChrome.css'

const params=new URLSearchParams(location.search),caseId=params.get('id')
const c=JSON.parse(params.get('case')),host=document.getElementById('test')
let count=0,current;const check=(v,m)=>{++count;if(!v)throw Error(m)}
const tick=async()=>{await nextTick();await Promise.resolve();await nextTick()}
const defaults={accentColor:DEFAULT_ACCENT||'#3975dc',theme:'dark',motion:'system',uiScale:100,lang:'ru',username:'QAOnly',memoryMb:4096,javaPath:'',defaultJvmArgs:'',defaultEnvVars:'',
  customAvatar:'',customBg:'preserved fixture',compactMode:true,glassMatte:12,glassReduceTransparency:false,launchOnBoot:false,minimizeOnLaunch:true,focusOnExit:true,hideSidebar:false,compactLibrary:false,showPlaytime:false,sharedData:true,
  discordRpc:true,discordClientId:'123456789012345678',warnThirdParty:true,skipMinorConfirm:false,accountType:'offline',pcLogin:'',friendBio:'',sharePlaying:true,maxConcurrentDownloads:8,...rpcDefaults}
const settings=reactive(normalizeSettings(defaults,{...defaults,theme:c.theme,lang:c.lang,uiScale:c.scale,motion:'reduced'}))
const tab=ref('appearance'),query=ref(''),work=ref(false),auth=reactive({mode:'login',login:'',password:'',loading:false,error:''}),geo=computed(()=>resolveAppearance(settings,{light:c.light,reducedMotion:true,forcedColors:matchMedia('(forced-colors: active)').matches},{desktop:false}))
const lang=computed(()=>settings.lang),scale=computed(()=>fittedScale(settings.uiScale,innerWidth,innerHeight))
const records=[]
const t=(key,p={})=>{let text=MESSAGES[lang.value]?.[key]??MESSAGES.en[key]??key;for(const [k,v] of Object.entries(p))text=text.replaceAll('{'+k+'}',String(v));return text}
const disk=()=>({base_dir:'C:/QA/'+('long-fixture-directory/'.repeat(16)),volume_available_bytes:5368709120,volume_total_bytes:10737418240,chart_instances_bytes:220,total_bytes:1000,instances_bytes:250,saves_bytes:100,versions_bytes:140,assets_bytes:100,libraries_bytes:90,runtime_bytes:100,cache_bytes:70,logs_bytes:30,other_bytes:120,
 downloaded_versions:[{id:'fabric-loader-very-long-version-'+('1234567890'.repeat(12)),size_bytes:140}],instance_folders:[{id:'qa-only',name:'Very long isolated '+('test '.repeat(24)),size_bytes:250,orphaned:true}],loading:false})
const storageStats=ref(disk()),storageError=ref(''),appearanceInput=ref(''),rpcMode=ref('live'),pendingDirectory=ref('')
const ctx=reactive({settings,settingsTab:tab,lang,t,defaults,ACCENT_PRESETS:['#1bd96a','#4f9cff','#c78aff','#ffa347','#ff496e','#22d3ee'],
 appliedScale:scale,scales,motions,appearanceInput,visualPreferences,glassMatte:computed(()=>settings.glassMatte),transparencyAllowed:computed(()=>geo.value.transparencyAllowed),resolvedTheme:computed(()=>geo.value.theme),
 applyAppearance:reset=>Object.assign(settings,reset?visualPreferences(defaults):readVisualPreferences(appearanceInput.value)),
 tauri:true,bootPending:false,toggleLaunchOnBoot:()=>{records.push('boot');settings.launchOnBoot=!settings.launchOnBoot},resetRpc:()=>Object.assign(settings,rpcDefaults),
 rpcDefaults,rpcIndicator:'connected',rpcMode,rpcClock:'00:05:12',rpcPreview:{details:'QA · Minecraft',state:'Fabric 1.21.1',start:1,buttons:true,english:c.lang==='en'},
 openUrl:()=>records.push('url'),hiddenInstances:[{id:'hidden',name:'Hidden '+('long-name '.repeat(14))}],unhideInstance:()=>records.push('unhide'),
 activeUsername:computed(()=>settings.username),elySkinUrl:'',offlineAvatarUrl:'',avatarBusy:work,onCustomAvatarSelected:()=>records.push('avatar'),resetCustomAvatar:()=>{settings.customAvatar='';records.push('avatar-reset')},
 isPcSignedIn:false,showAccountModal:false,refreshProfileAvatar:()=>records.push('avatar-refresh'),pcAuthForm:auth,submitPcAuth:()=>records.push('auth'),logoutPcAccount:()=>records.push('logout'),friendsSend:()=>records.push('bio'),
 copyText:()=>records.push('copy'),pickJava:()=>{settings.javaPath='C:/QA/java.exe';records.push('java')},testJava:()=>records.push('java-check'),javaInfo:'',javaValid:false,
 physicalMb:16384,recommended:recommendedMemory(16384),ramMax:16384,ramMarks:[2048,4096,8192],memLabel:v=>String(v/1024)+' GB',excessive:()=>false,memory,downloadLimit,
 storageStats,storageError,fmtSize:v=>String(v)+' B',loadStorageStats:()=>{storageStats.value=disk();storageError.value='';records.push('storage-refresh')},
 cleanupOptions:[{key:'cache',label:'Cache',bytes:70,hint:''},{key:'runtime',label:'Java runtime',bytes:100,hint:'Long hint about required re-download'}],
 safeCleanupBytes:100,orphanedFolders:computed(()=>storageStats.value.instance_folders||[]),orphanedBytes:250,clearingCache:false,cleaningKey:'',deletingVersionId:'',deletingOrphanId:'',isBusy:false,
 doCleanTargets:()=>records.push('cleanup'),deleteDownloadedVersion:()=>records.push('delete-version'),deleteOrphanedFolders:()=>records.push('delete-orphans'),openFolder:()=>records.push('folder'),changeAppDir:()=>records.push('directory'),
 pendingDirectory,appVersion:'QA',openAppChangelog:()=>records.push('changelog'),checkingAppUpdate:false,checkAppUpdate:()=>records.push('update')})
const materialFixture=ref(c.glass?'acrylic':'opaque')
function apply(){const a=geo.value,r=document.documentElement;r.dataset.theme=a.theme;r.dataset.themeChoice=a.selectedTheme;r.dataset.color=a.dark?'dark':'light';r.dataset.transparency=a.transparencyAllowed?'on':'off';r.dataset.material=materialFixture.value;r.style.setProperty('--glass-matte',String(a.glassOpacity));r.dataset.motion=a.motionMode;r.dataset.motionLevel=a.motionLevel;r.dataset.glass='low';r.dataset.paused='false';r.lang=lang.value;r.style.fontSize=16*scale.value/100+'px';r.style.setProperty('--color-brand',a.accent.color);r.style.setProperty('--color-accent-contrast',a.accent.foreground)}
watchEffect(apply)
if(c.glass)watchEffect(()=>applyPersonalizationPaint(document.documentElement,personalizationPaint(settings)))
const event=(el,key,extra={})=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});el.dispatchEvent(e);return e}
const type=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
const find=s=>host.querySelector(s),choose=async id=>{tab.value=id;query.value='';await tick()}
function horizontal(id){
 const frame=find('.cc-frame'),pane=find('.cc-pane'),side=find('.cc-side-scroll'),flow=find('.cc-flow')
 for(const [name,node] of [['frame',frame],['pane',pane],['sidebar',side],['flow',flow]]){
   check(node&&node.clientWidth>0,name+' missing on '+id)
   check(node.scrollWidth<=node.clientWidth+2,name+' horizontal overflow '+id+' '+node.scrollWidth+'/'+node.clientWidth+(node.scrollWidth>node.clientWidth+2?' '+JSON.stringify([...node.querySelectorAll('*')].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().right>node.getBoundingClientRect().right+3).slice(0,7).map(el=>[String(el.className?.baseVal||el.className).slice(0,120),Math.round(el.getBoundingClientRect().right),Math.round(el.getBoundingClientRect().width)])):''))
 }
 const r=pane.getBoundingClientRect()
 for(const node of pane.querySelectorAll('button,input:not([hidden]),textarea,select,summary')){
   if(node.hidden||node.closest('.cmd-preview,[inert]')||!node.getClientRects().length||getComputedStyle(node).visibility==='hidden')continue
   const b=node.getBoundingClientRect();if(b.width<=1)continue
   check(b.left>=r.left-3&&b.right<=r.right+3,'control clipped '+id+' '+(node.getAttribute('aria-label')||node.textContent||node.id)+' '+Math.round(b.left)+'..'+Math.round(b.right)+' vs '+Math.round(r.left)+'..'+Math.round(r.right))
 }
}
try{
 current=createApp({render:()=>h('main',{class:'shell pc-shell in-control in-stage',style:{position:'relative',width:'100vw',height:'100vh',gridTemplateRows:'0 minmax(0,1fr)'}},[h(ControlCenter,{active:tab.value,query:query.value,results:searchSettings(query.value,settings),lang:lang.value,t,nativeCaption:true,embeddedWindow:true,sidebarWidth:settings.controlSidebarWidth,sidebarCompact:settings.controlSidebarCompact,settings,'onUpdate:sidebarWidth':v=>settings.controlSidebarWidth=v,'onUpdate:sidebarCompact':v=>settings.controlSidebarCompact=v,onClose:()=>records.push('close-settings'),'onUpdate:active':id=>{tab.value=id},'onUpdate:query':q=>{query.value=q},onReveal:async r=>{tab.value=r.tab;query.value='';await tick();focusSetting(r.tab,r.key,t)}},{default:()=>h(ControlFields,{ctx})})])})
 current.mount(host);await document.fonts.ready;await tick()
 check(innerWidth===c.width&&innerHeight===c.height,'viewport mismatch '+innerWidth+'x'+innerHeight)
 check(Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize)-16*fittedScale(c.scale,c.width,c.height)/100)<.1,'actual fitted scale')
 check(devicePixelRatio>=1.9,'browser equivalent DPR not 2')
 check(document.documentElement.dataset.motion==='reduced','effective reduced motion')
 if(c.glass){
  const root=document.documentElement,field=k=>find('[data-setting-key="'+k+'"]'),slider=(k,v)=>type(field(k),String(v)),css=n=>getComputedStyle(root).getPropertyValue('--pc-glass-'+n).trim()
  const paintAlpha=()=>{const probe=document.createElement('span');probe.style.backgroundColor='var(--pc-glass-base)';root.append(probe);const color=getComputedStyle(probe).backgroundColor;probe.remove();const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1;const g=canvas.getContext('2d');g.fillStyle=color;g.fillRect(0,0,1,1);return g.getImageData(0,0,1,1).data[3]}
  check(field('glassMatte').value==='88'&&!field('glassMatte').disabled,'legacy matte represented as tint transparency without changing its stored value')
  check(field('glassRefraction').value==='35','new preferences get calibrated refraction')
  const defaultAlpha=paintAlpha();slider('glassMatte',27);await tick();const tintedAlpha=paintAlpha();check(settings.glassMatte===73,'opacity maps back to persisted matte')
  // CSS follows Windows even in the fixture, whose native material is simulated.
  if(matchMedia('(prefers-reduced-transparency:reduce),(prefers-contrast:more),(forced-colors:active)').matches)
   check(tintedAlpha===255&&defaultAlpha===255,'OS transparency restrictions keep both tint settings opaque')
  else check(tintedAlpha>defaultAlpha,'tint visibly changes native paint')
  materialFixture.value='opaque';await tick();check(field('glassMatte').disabled&&settings.glassMatte===73&&paintAlpha()===255,'unavailable Acrylic exposes a genuine opaque fallback and retains the chosen tint');
  materialFixture.value='acrylic';await tick();check(!field('glassMatte').disabled&&paintAlpha()===tintedAlpha,'native acknowledgement enables the slider and restores its actual paint')
  for(const [key,name,value] of [['glassIntensity','intensity',76],['glassRefraction','refraction',42],['glassHighlights','highlights',19]]){
   check(focusSetting('appearance',key,t)&&document.activeElement===field(key),'search focus '+key);slider(key,value);await tick();check(settings[key]===value&&Number(css(name))===value/100,'live root paint '+name)
  }
  check(searchSettings('преломления',settings).some(x=>x.key==='glassRefraction')&&searchSettings('refraction',settings).some(x=>x.key==='glassRefraction'),'bilingual search')
  field('glassAnimationsEnabled').click();await tick();check(root.dataset.pcGlassAnimations==='false'&&field('glassAnimationsEnabled').getAttribute('aria-checked')==='false','animation setting reaches paint')
  const persisted=readVisualPreferences(JSON.stringify(visualPreferences(settings)));check(persisted.glassRefraction===42&&persisted.glassAnimationsEnabled===false,'reloaded profile')
  settings.glassGlintsEnabled=false;await tick();check(css('highlights')==='0'&&field('glassHighlights').disabled&&settings.glassHighlights===19,'global highlights preserve stored intensity')
  settings.glassGlintsEnabled=true;settings.glassReduceTransparency=true;await tick();check(field('glassMatte').disabled&&field('glassRefraction').disabled,'reduce transparency respected');settings.glassReduceTransparency=false;await tick()
  const color=settings.accentColor;field('glassMatte').closest('.cc-band').previousElementSibling.querySelector('.cc-group-reset').click();await tick()
  check(settings.theme==='liquid-glass'&&settings.accentColor===color&&settings.glassMatte===12&&css('intensity')==='0.55'&&css('refraction')==='0.35'&&css('highlights')==='0.35'&&root.dataset.pcGlassAnimations==='true','theme reset leaves theme/accent intact')
  const thumb=key=>field(key).querySelector('.cc-switch-thumb').getBoundingClientRect(),master=field('liquidGlassEnabled');
  for(const key of ['liquidGlassEnabled','glassAnimationsEnabled','glassGlintsEnabled']){const r=thumb(key);check(r.width>r.height*1.17,'capsule geometry '+key)}
  const radius=find('#pc-window-radius');check(radius.disabled,'native corners locked');master.click();await tick();check(master.getAttribute('aria-checked')==='false'&&field('glassMatte').disabled&&field('glassRefraction').disabled&&!radius.disabled,'master off locks optical inputs, enables custom radius');check(![...find('.cc-flow').querySelectorAll('[role=status]')].some(x=>x.textContent.trim()===t('glassNativeUnavailable')),'disabled by preference is not an unavailable native error');master.click();await tick();check(master.getAttribute('aria-checked')==='true'&&radius.disabled,'master restored');
  horizontal('glass settings');settings.theme='dark';await tick();check(Math.abs(thumb('liquidGlassEnabled').width-thumb('liquidGlassEnabled').height)<1,'other theme keeps original round knob');check(!field('glassMatte')&&!field('glassRefraction')&&!searchSettings('refraction',settings).length,'other themes unchanged')
  window.parent.postMessage({id:caseId,pass:true,count,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio},location.origin);throw Error('__POLISH_DONE__')
 }
 if(c.refinement){
  const pages=['appearance','behavior','language','profile','home','workspace','navigation','effects','hotkeys','profiles','resources'];
  for(const id of pages){await choose(id);horizontal(id);check(find('.cc-flow .cc-band')||id==='language','shared settings group on '+id)}
  await choose('workspace');check(find('[data-setting-key=hiddenInstancesTitle].cc-band .pc-flat-settings-row'),'hidden instances use flat shared rows');const hidden=find('[data-setting-key=hiddenInstancesTitle] .pc-flat-settings-row button');hidden.click();check(records.includes('unhide'),'original unhide handler remains connected');
  await choose('language');const initialLang=settings.lang;find('.lang-row[aria-pressed=false]').click();await tick();check(settings.lang!==initialLang&&find('.cc-language-copy'),'real language selection and readable stacked copy');settings.lang=initialLang;await tick();
  await choose('profile');check(find('[data-setting-key=profileAvatarTitle].cc-band')&&find('[data-setting-key=pcAccountTitle].cc-band')&&find('[data-setting-key=profileBioTitle].cc-band'),'profile sections share group materials');const beforeShare=settings.sharePlaying;find('[data-setting-key=pcAccountTitle] [role=switch]').click();check(settings.sharePlaying!==beforeShare,'existing privacy switch works');
  const bio=find('.pc-profile-bio');bio.value='Fixture biography';bio.dispatchEvent(new Event('input',{bubbles:true}));bio.dispatchEvent(new Event('change',{bubbles:true}));check(settings.friendBio==='Fixture biography'&&records.includes('bio'),'bio preserved and original save handler');
  await choose('workspace');check(find('.pc-settings-subgroup.cw-visual-options')&&!find('.cc-band>.settings-block.cw-visual-options'),'workspace previews are flat subgroups');
  await choose('navigation');check(find('[data-setting-key=navigationMode].cc-form-row'),'navigation uses shared row sizing');
  await choose('profiles');check(find('[data-setting-key=appearanceProfileImport]')&&find('[data-setting-key=appearanceTransfer]')&&find('[data-setting-key=appearanceProfileImport]')!==find('[data-setting-key=appearanceTransfer]'),'named profile import and current settings backup remain separate search targets');
  check(focusSetting('profiles','appearanceProfileImport',t)&&!document.activeElement?.hidden&&document.activeElement?.tagName==='BUTTON','profile import search focuses visible action not hidden file input');
  check(focusSetting('profiles','appearanceTransfer',t)&&find('.appearance-tools').open,'current appearance backup/reset search reveals original controls');
  await choose('resources');check(find('[data-setting-key=storageTitle].cc-band .pc-storage-total')&&find('.storage-bar')&&find('.storage-legend'),'real storage counts/chart use one material group');
  check(find('.cc-group-head [data-help-topic=storage]')&&find('.cc-group-head [data-help-topic=cache]'),'group help anchored in visible headings');
  find('button[aria-label*="Refresh storage"],button[aria-label*="Обновить сведения"]').click();await tick();check(records.includes('storage-refresh'),'refresh remains connected');
  find('.storage-cleanup-row button').click();check(records.includes('cleanup'),'original isolated cleanup action');find('.storage-ver-row button').click();check(records.includes('delete-version'),'original isolated version action');
  find('[data-setting-key=recoveryFolder]').click();await choose('behavior');find('[data-setting-key=appChangelogBtn]').click();find('[data-setting-key=appUpdateCheckBtn]').click();check(['folder','changelog','update'].every(x=>records.includes(x)),'recovery/update/changelog actions preserved');
  await choose('java');await new Promise(r=>setTimeout(r,140));await tick();
  const limit=find('[data-setting-key=maxDlTitle] input[type=number]');limit.value='6';limit.dispatchEvent(new Event('change',{bubbles:true}));await tick();check(settings.maxConcurrentDownloads===6,'numeric downloads control preserved');
  check(focusSetting('java','maxDlTitle',t)&&document.activeElement.type==='range','download settings search focuses actual range');
  horizontal('downloads');
  for(const [key,dest] of Object.entries({liquidGlassEnabled:'appearance',showPlaytimeTitle:'workspace',hideSidebarTitle:'workspace',rememberWindowGeometry:'workspace',sharedDataTitle:'resources',discordRpcTitle:'profile',appUpdateCheckBtn:'behavior',maxDlTitle:'java'})){
   for(const language of ['ru','en']){const title=MESSAGES[language][key];check(title&&searchSettings(title,settings).some(r=>r.key===key&&r.tab===dest),'search '+key+' '+language)}
   await choose(dest);if(dest==='java')await new Promise(r=>setTimeout(r,30));await tick();
   check(focusSetting(dest,key,t),'real focus '+key);check(!!document.activeElement?.getClientRects().length,'visible focus '+key)
  }
  await choose('appearance');const glass=find('[data-setting-key=liquidGlassEnabled]');check(!!glass&&!find('[data-setting-key=glassMatte]'),'master switch reachable in non-glass themes');glass.click();await tick();check(settings.liquidGlassEnabled===false&&settings.effectsPreset==='custom','master keeps canonical preset state');settings.windowCornerRadius=38;settings.theme='liquid-glass';await tick();const radius=find('#pc-window-radius');check(!radius.disabled&&+radius.value===38,'glass off preserves custom radius');glass.click();await tick();check(radius.disabled&&+radius.value===38,'active glass locks, never rewrites radius');
  for(const [key,value] of Object.entries({liquidGlassEnabled:true,windowCornerRadius:38,maxConcurrentDownloads:6}))check(parseSnapshot(JSON.stringify({settings,instances:[],servers:[]}),defaults).settings[key]===value,'snapshot '+key);
  window.parent.postMessage({id:caseId,pass:true,count,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio},location.origin);throw Error('__POLISH_DONE__')
 }
 if(c.polish){
  const search=find('.cc-search'),header=find('.cc-page-head'),frame=find('.cc-frame'),split=find('.cc-sidebar-divider'),sidebar=find('.cc-sidebar')
  const sy=search.getBoundingClientRect(),hy=header.getBoundingClientRect()
  check(Math.abs((sy.top+sy.bottom-hy.top-hy.bottom)/2)<1.5,'search and category header share one baseline')
  check(find('.cc-history').querySelectorAll('button').length===2,'one history pair')
  find('.cc-history button').click();check(records.includes('close-settings'),'first back returns to existing launcher')
  const original=settings.controlSidebarWidth
  const p=(type,x)=>split.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:5,button:0,clientX:x}))
  p('pointerdown',100);p('pointermove',140);p('pointerup',140);await tick()
  const afterDrag=settings.controlSidebarWidth
  check(afterDrag!==original&&afterDrag>=150&&afterDrag<=320,'divider drag commits bounded existing width')
  event(split,'ArrowLeft');await tick();check(settings.controlSidebarWidth===Math.max(150,afterDrag-8),'keyboard adjusts actual persisted width')
  find('.cc-compact-toggle').click();await tick()
  check(settings.controlSidebarCompact&&frame.classList.contains('cc-compact-nav')&&sidebar.getBoundingClientRect().width<=80,'compact mode leaves icon-only categories')
  check(find('.cc-tab').getAttribute('title')===find('.cc-tab').getAttribute('aria-label'),'full category label available on truncation/compact')
  find('.cc-search-icon').click();await tick();const input=find('#cc-find')
  check(document.activeElement===input&&!frame.classList.contains('cc-compact-nav'),'compact sidebar expands for actual search')
  type(input,c.lang==='ru'?'размытие настроек':'settings blur');await tick();check(query.value&&input.getAttribute('aria-activedescendant'),'search produces real matching settings')
  event(input,'Enter');await tick()
  check(tab.value==='effects'&&find('.pc-effects-advanced').open,'search opens actual nested effect group')
  check(!!find('[data-pc-setting-found]')&&document.activeElement?.type==='range','search highlights and focuses actual visible slider')
  const range=document.activeElement;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
  check(range.dataset.pcRangeStyled==='true'&&!!range.style.getPropertyValue('--pc-range-fill'),'actual unified slider fill applied')
  await choose('resources');const side=find('.cc-side-scroll'),selected=find('.cc-tab[aria-selected=true]')
  const sr=side.getBoundingClientRect(),tr=selected.getBoundingClientRect()
  check(tr.top>=sr.top-1&&tr.bottom<=sr.bottom+1,'navigation scrolls selected lower category fully into view')
  horizontal('resources')
  check(!!find('.pc-volume-usage')&&find('.pc-volume-track>div').style.width==='50%','genuine fixture volume stats displayed separately from app usage')
  check(find('[readonly].cc-path-input')?.title===storageStats.value.base_dir,'readonly long path exposes original value without clipping')
  await choose('java');check(!find('.cc-java-expert').open,'advanced Java collapsed by default')
  check(focusSetting('java','jvmArgsGlobalTitle',t)&&find('.cc-java-expert').open,'search opens expert Java without losing focus')
  check(focusSetting('java','allocatedMemoryTitle',t)&&document.activeElement.type==='range','search finds actual memory slider')
  const ram=find('input[type=number]');ram.value='4097';ram.dispatchEvent(new Event('change',{bubbles:true}));await tick()
  check(settings.memoryMb===4097&&+find('.ram-native-input').value===4097,'manual memory and range share single canonical value')
  await choose('behavior');const row=[...host.querySelectorAll('.settings-toggle-row')].find(x=>x.querySelector('[aria-label="'+t('minimizeOnLaunchTitle')+'"]'))
  const prev=settings.minimizeOnLaunch;row.querySelector('.bold').click();await tick();check(settings.minimizeOnLaunch!==prev,'simple switch row toggles whole row')
  const state=parseSnapshot(JSON.stringify({settings,instances:[],servers:[]}),defaults).settings
  check(state.controlSidebarCompact===true&&state.controlSidebarWidth===settings.controlSidebarWidth,'sidebar choices survive full snapshot')
  for(const id of ['appearance','java','resources','behavior','effects']){await choose(id);horizontal(id)}
  window.parent.postMessage({id:caseId,pass:true,count,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio},location.origin)
  throw new Error('__POLISH_DONE__')
 }
 if(c.forced){
  check(matchMedia('(forced-colors: active)').matches,'actual browser forced colors emulation')
  check(matchMedia('(prefers-reduced-motion: reduce)').matches,'actual browser reduced motion emulation')
  check(document.documentElement.dataset.transparency==='off','forced colors resolves actual opaque policy')
  const active=find('.cc-tab[data-tab=appearance]');active.focus();event(active,'ArrowDown');await tick()
  const nextTab=find('.cc-tab[data-tab=home]')
  check(tab.value==='home'&&document.activeElement===nextTab&&nextTab.getAttribute('aria-selected')==='true','native category arrows preserve roving focus')
  const probe=document.createElement('span');probe.style.cssText='color:HighlightText;background-color:Highlight;forced-color-adjust:none';document.body.appendChild(probe)
  check(getComputedStyle(nextTab).color===getComputedStyle(probe).color&&getComputedStyle(nextTab).backgroundColor===getComputedStyle(probe).backgroundColor,'selected category uses actual system Highlight pair')
  probe.remove()
  event(nextTab,'f',{ctrlKey:true});await tick();const search=find('.cc-search input')
  check(document.activeElement===search&&parseFloat(getComputedStyle(search.parentElement).outlineWidth)>=2,'Ctrl+F visible high-contrast field focus')
  type(search,'Discord Application ID');await tick();check(query.value==='Discord Application ID'&&!!search.getAttribute('aria-activedescendant'),'real combobox results activedescendant')
  event(search,'Enter',{isComposing:true});await tick();check(query.value==='Discord Application ID','actual IME composition preserves query')
  event(search,'Enter');await tick();const rpc=find('[data-setting-key=discordClientIdPh]')
  check(query.value===''&&tab.value==='profile'&&rpc.closest('details').open&&document.activeElement===rpc,'search Enter expands and focuses actual nesting')
 }

 for(const id of ['appearance','behavior','language','profile','java','resources']){await choose(id);horizontal(id)}
 await choose('appearance')
 check(find('.cc-field[role=radiogroup]')?.querySelectorAll('input[type=radio]').length===6,'all six themes')
 const hex=find('.accent-hex'),before=settings.accentColor;hex.focus();type(hex,'#12');event(hex,'Enter');await tick()
 check(settings.accentColor===before&&hex.getAttribute('aria-invalid')==='true','invalid HEX never writes')
 event(hex,'Escape');await tick();check(hex.value===before&&hex.getAttribute('aria-invalid')==='false','Escape restores HEX')
 type(hex,'#3579bd');await tick();check(settings.accentColor==='#3579bd','actual valid HEX preview/owner')
 const opener=find('.accent-custom');opener.click();await tick()
 const panel=document.querySelector('.cc-color-pop:not([inert])'),hue=panel?.querySelector('[data-channel=h]'),applyBtn=panel?.querySelector('[data-color-apply]')
 check(!!panel&&document.activeElement===hue,'picker focuses hue')
 const box=panel.getBoundingClientRect();check(box.left>=0&&box.right<=innerWidth+1&&box.top>=0&&box.bottom<=innerHeight+1,'anchored popup in viewport')
 applyBtn.focus();const cycle=event(applyBtn,'Tab');check(cycle.defaultPrevented&&document.activeElement===hue,'picker Tab from last cycles')
 const back=event(hue,'Tab',{shiftKey:true});check(back.defaultPrevented&&document.activeElement===applyBtn,'picker Shift+Tab cycles')
 event(applyBtn,'Escape');await tick();check(!document.querySelector('.cc-color-pop')&&document.activeElement===opener,'reduced popup Esc removes and restores focus')
 await choose('profile');check(focusSetting('profile','discordClientIdPh',t),'nested search reveal')
 const rpcId=find('[data-setting-key=discordClientIdPh]');check(rpcId.closest('details').open&&document.activeElement===rpcId,'nested actual focal input')
 const select=find('#cc-rpc-mode');select.focus();event(select,'Enter');await tick();check(!!document.querySelector('.cc-select-menu:not([inert])'),'select opens keyboard')
 event(select,'ArrowDown');event(select,'Enter');await tick();check(ctx.rpcMode==='library','select real string model')
 check(document.activeElement===select&&!document.querySelector('.cc-select-menu'),'reduced select closes immediately restores focus')
 await choose('profile');auth.loading=true;work.value=true;await tick()
 check([...host.querySelectorAll('.auth-seg-btn,input[autocomplete=username],input[type=password]')].every(e=>e.disabled),'auth pending disables controls')
 find('.auth-seg-btn:nth-child(2)').click();check(auth.mode==='login','pending registration cannot replace active login request');check(find('.avatar-editable').getAttribute('aria-busy')==='true','avatar pending state');auth.loading=false;work.value=false;auth.error='Fixture authentication unavailable';await tick()
 check(find('[role=alert]')?.textContent.includes('Fixture'),'profile errors announced');const login=find('input[autocomplete=username]');const authCount=records.filter(x=>x==='auth').length;event(login,'Enter',{isComposing:true});check(records.filter(x=>x==='auth').length===authCount,'IME does not submit auth');event(login,'Enter');check(records.filter(x=>x==='auth').length===authCount+1,'plain Enter submits explicit auth action')
 await choose('java')
 for(let i=0;i<80&&!find('.ram-native-input');i++)await new Promise(r=>setTimeout(r,20))
 check(focusSetting('java','allocatedMemoryTitle',t),'RAM search')
 check(document.activeElement?.type==='range','actual RAM focused range')
 const num=find('.perf-mb');num.value='4097';num.dispatchEvent(new Event('change',{bubbles:true}));await tick()
 check(settings.memoryMb===4097&&find('.ram-native-input').value==='4097','numeric MB and range agree exactly')
 await choose('resources');storageStats.value={base_dir:'',loading:true};storageError.value='';await tick();check(!find('.storage-bar')&&!!find('[role=status]'),'loading not fake byte chart')
 storageStats.value={base_dir:'',loading:false};storageError.value='Fixture read unavailable';await tick()
 check(find('[role=alert]')?.textContent.includes('Fixture')&&!find('.storage-bar'),'error not empty success')
 find('button[aria-label*="Refresh storage"],button[aria-label*="Обновить сведения"]').click();await tick();check(!!find('.storage-bar')&&storageError.value===''&&records.includes('storage-refresh'),'retry recovers without restart')
 await choose('appearance')
 const oldBg=settings.customBg,oldMode=settings.compactMode
 appearanceInput.value=JSON.stringify({...visualPreferences(settings),theme:'system',compactMode:!oldMode});ctx.applyAppearance(false);await tick()
 check(settings.theme==='system'&&settings.compactMode===oldMode&&settings.customBg===oldBg,'legacy appearance import preserves retired fields')
 const snap=parseSnapshot(JSON.stringify({settings,instances:[],servers:[]}),defaults)
 check(snap.settings.memoryMb===4097&&snap.settings.accentColor==='#3579bd'&&snap.settings.theme==='system'&&snap.settings.customBg===oldBg,'synthetic serialize/restore actual UI state')
 window.parent.postMessage({id:caseId,pass:true,count,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio},location.origin)
}catch(e){if(e.message!=='__POLISH_DONE__')window.parent.postMessage({id:caseId,pass:false,error:String(e?.stack||e),count},location.origin)}
finally{current?.unmount()}
