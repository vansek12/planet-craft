// Isolated browser component fixture. Never imports App.vue or Tauri, writes a
// user profile, calls a native command, or contacts a remote service.
import {createApp,h,ref,reactive,computed,watchEffect,nextTick} from 'vue'
import ControlCenter from '/src/ControlCenter.vue'
import ControlFields from '/src/ControlFields.vue'
import {MESSAGES} from '/src/language.js'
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
const disk=()=>({base_dir:'C:/QA/'+('long-fixture-directory/'.repeat(16)),total_bytes:1000,instances_bytes:250,saves_bytes:100,versions_bytes:140,assets_bytes:100,libraries_bytes:90,runtime_bytes:100,cache_bytes:70,logs_bytes:30,other_bytes:120,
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
function apply(){const a=geo.value,r=document.documentElement;r.dataset.theme=a.theme;r.dataset.themeChoice=a.selectedTheme;r.dataset.color=a.dark?'dark':'light';r.dataset.transparency=a.transparencyAllowed?'on':'off';r.dataset.material='opaque';r.dataset.motion=a.motionMode;r.dataset.motionLevel=a.motionLevel;r.dataset.glass='low';r.dataset.paused='false';r.lang=lang.value;r.style.fontSize=16*scale.value/100+'px';r.style.setProperty('--color-brand',a.accent.color);r.style.setProperty('--color-accent-contrast',a.accent.foreground)}
watchEffect(apply)
const event=(el,key,extra={})=>{const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra});el.dispatchEvent(e);return e}
const type=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
const find=s=>host.querySelector(s),choose=async id=>{tab.value=id;query.value='';await tick()}
function horizontal(id){
 const frame=find('.cc-frame'),pane=find('.cc-pane'),side=find('.cc-side-scroll'),flow=find('.cc-flow')
 for(const [name,node] of [['frame',frame],['pane',pane],['sidebar',side],['flow',flow]]){
   check(node&&node.clientWidth>0,name+' missing on '+id)
   check(node.scrollWidth<=node.clientWidth+2,name+' horizontal overflow '+id+' '+node.scrollWidth+'/'+node.clientWidth)
 }
 const r=pane.getBoundingClientRect()
 for(const node of pane.querySelectorAll('button,input:not([hidden]),textarea,select,summary')){
   if(node.hidden||!node.getClientRects().length||getComputedStyle(node).visibility==='hidden')continue
   const b=node.getBoundingClientRect();if(b.width<=1)continue
   check(b.left>=r.left-3&&b.right<=r.right+3,'control clipped '+id+' '+(node.getAttribute('aria-label')||node.textContent||node.id)+' '+Math.round(b.left)+'..'+Math.round(b.right)+' vs '+Math.round(r.left)+'..'+Math.round(r.right))
 }
}
try{
 current=createApp({render:()=>h('main',{class:'shell pc-shell in-control in-stage',style:{position:'relative',width:'100vw',height:'100vh',gridTemplateRows:'0 minmax(0,1fr)'}},[h(ControlCenter,{active:tab.value,query:query.value,results:searchSettings(query.value,settings),lang:lang.value,t,nativeCaption:true,embeddedWindow:true,'onUpdate:active':id=>{tab.value=id},'onUpdate:query':q=>{query.value=q},onReveal:async r=>{tab.value=r.tab;query.value='';await tick();focusSetting(r.tab,r.key,t)}},{default:()=>h(ControlFields,{ctx})})])})
 current.mount(host);await document.fonts.ready;await tick()
 check(innerWidth===c.width&&innerHeight===c.height,'viewport mismatch '+innerWidth+'x'+innerHeight)
 check(Math.abs(parseFloat(getComputedStyle(document.documentElement).fontSize)-16*fittedScale(c.scale,c.width,c.height)/100)<.1,'actual fitted scale')
 check(devicePixelRatio>=1.9,'browser equivalent DPR not 2')
 check(document.documentElement.dataset.motion==='reduced','effective reduced motion')
 if(c.forced){
  check(matchMedia('(forced-colors: active)').matches,'actual browser forced colors emulation')
  check(matchMedia('(prefers-reduced-motion: reduce)').matches,'actual browser reduced motion emulation')
  check(document.documentElement.dataset.transparency==='off','forced colors resolves actual opaque policy')
  const active=find('.cc-tab[data-tab=appearance]');active.focus();event(active,'ArrowDown');await tick()
  const behavior=find('.cc-tab[data-tab=behavior]')
  check(tab.value==='behavior'&&document.activeElement===behavior&&behavior.getAttribute('aria-selected')==='true','native category arrows preserve roving focus')
  const probe=document.createElement('span');probe.style.cssText='color:HighlightText;background-color:Highlight;forced-color-adjust:none';document.body.appendChild(probe)
  check(getComputedStyle(behavior).color===getComputedStyle(probe).color&&getComputedStyle(behavior).backgroundColor===getComputedStyle(probe).backgroundColor,'selected category uses actual system Highlight pair')
  probe.remove()
  event(behavior,'f',{ctrlKey:true});await tick();const search=find('.cc-search input')
  check(document.activeElement===search&&parseFloat(getComputedStyle(search.parentElement).outlineWidth)>=2,'Ctrl+F visible high-contrast field focus')
  type(search,'Discord Application ID');await tick();check(query.value==='Discord Application ID'&&!!search.getAttribute('aria-activedescendant'),'real combobox results activedescendant')
  event(search,'Enter',{isComposing:true});await tick();check(query.value==='Discord Application ID','actual IME composition preserves query')
  event(search,'Enter');await tick();const rpc=find('[data-setting-key=discordClientIdPh]')
  check(query.value===''&&tab.value==='behavior'&&rpc.closest('details').open&&document.activeElement===rpc,'search Enter expands and focuses actual nesting')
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
 await choose('behavior');check(focusSetting('behavior','discordClientIdPh',t),'nested search reveal')
 const rpcId=find('[data-setting-key=discordClientIdPh]');check(rpcId.closest('details').open&&document.activeElement===rpcId,'nested actual focal input')
 const select=find('#cc-rpc-mode');select.focus();event(select,'Enter');await tick();check(!!document.querySelector('.cc-select-menu:not([inert])'),'select opens keyboard')
 event(select,'ArrowDown');event(select,'Enter');await tick();check(ctx.rpcMode==='library','select real string model')
 check(document.activeElement===select&&!document.querySelector('.cc-select-menu'),'reduced select closes immediately restores focus')
 await choose('profile');auth.loading=true;work.value=true;await tick()
 check([...host.querySelectorAll('.auth-seg-btn,input[autocomplete=username],input[type=password]')].every(e=>e.disabled),'auth pending disables controls')
 find('.auth-seg-btn:nth-child(2)').click();check(auth.mode==='login','pending registration cannot replace active login request');check(find('.avatar-editable').getAttribute('aria-busy')==='true','avatar pending state');auth.loading=false;work.value=false;auth.error='Fixture authentication unavailable';await tick()
 check(find('[role=alert]')?.textContent.includes('Fixture'),'profile errors announced');const login=find('input[autocomplete=username]');const authCount=records.filter(x=>x==='auth').length;event(login,'Enter',{isComposing:true});check(records.filter(x=>x==='auth').length===authCount,'IME does not submit auth');event(login,'Enter');check(records.filter(x=>x==='auth').length===authCount+1,'plain Enter submits explicit auth action')
 await choose('java');check(focusSetting('java','allocatedMemoryTitle',t),'RAM search')
 check(document.activeElement?.type==='range','actual RAM focused range')
 const num=find('input[type=number]');num.value='4097';num.dispatchEvent(new Event('change',{bubbles:true}));await tick()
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
}catch(e){window.parent.postMessage({id:caseId,pass:false,error:String(e?.stack||e),count},location.origin)}
finally{current?.unmount()}
