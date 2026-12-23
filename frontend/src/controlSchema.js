import {themes,motions,scales,rpcDefaults} from './preferences.js'
import {MESSAGES} from './language.js'
export const groups={
 appearance:'uiScaleTitle appearanceTransfer motionTitle themeTitle accentColorLabel glassReduceTransparency glassMatte',
 behavior:'launchOnBootTitle minimizeOnLaunchTitle focusOnExitTitle hideSidebarTitle compactLibraryTitle showPlaytimeTitle sharedDataTitle discordRpcTitle warnThirdPartyTitle skipMinorConfirmTitle hiddenInstancesTitle discordClientIdPh rpcDemo '+Object.keys(rpcDefaults).join(' '),
 language:'languageTitle',profile:'profileAvatarTitle pcAccountTitle sharePlayingTitle profileBioTitle',
 java:'javaLocationTitle allocatedMemoryTitle jvmArgsGlobalTitle envVarsTitle',
 resources:'storageTitle cleanupTitle downloadedVersionsTitle appDirTitle appChangelogBtn recoveryFolder appUpdateCheckBtn maxDlTitle'
}
export const isTab=tab=>Object.hasOwn(groups,tab)
// Localized labels and the actual explanatory copy are indexed together. Keep
// aliases small and intentional; they must never resurrect retired settings.
const metadata={
 uiScaleTitle:['uiScaleDesc'],appearanceTransfer:['appearanceHelp','appearanceReset','pasteAppearance'],
 motionTitle:['motionHelp',...motions.map(mode=>'motion_'+mode)],themeTitle:['themeSystem','themeLight','themeDark','themeOled','themeLiquidGlass','themeSeasonal'],
 accentColorLabel:['accentReset'],glassReduceTransparency:['glassReduceDesc'],glassMatte:['glassClear','glassFrosted'],
 launchOnBootTitle:['launchOnBootDesc'],minimizeOnLaunchTitle:['minimizeOnLaunchDesc'],focusOnExitTitle:['focusOnExitDesc'],
 hideSidebarTitle:['hideSidebarDesc'],compactLibraryTitle:['compactLibraryDesc'],showPlaytimeTitle:['showPlaytimeDesc'],sharedDataTitle:['sharedDataDesc'],
 discordRpcTitle:['discordRpcDesc'],discordClientIdPh:['rpcHint'],rpcDemo:['rpcMode_live','rpcMode_library','rpcMode_game'],
 warnThirdPartyTitle:['warnThirdPartyDesc'],skipMinorConfirmTitle:['skipMinorConfirmDesc'],hiddenInstancesTitle:['hiddenInstancesDesc'],
 languageTitle:['langStdTitle'],profileAvatarTitle:['nicknamePlaceholder','uploadAvatarBtn','resetAvatarBtn','profileRefreshSkinBtn'],
 pcAccountTitle:['pcAccountLoginTab','pcAccountRegisterTab','pcAccountLogout'],sharePlayingTitle:['sharePlayingDesc'],profileBioTitle:['profileBioHint','profileBioPh'],
 javaLocationTitle:['javaPathLabel','javaAutoNote','javaAutoPlaceholder','pickJava','javaResetAuto'],
 allocatedMemoryTitle:['allocatedMemoryDesc','memoryExpert','useRecommended'],jvmArgsGlobalTitle:['jvmArgsGlobalDesc','jvmArgsGlobalPh'],envVarsTitle:['envVarsDesc','envVarsPh'],
 storageTitle:['storageDesc','instanceFoldersTitle'],cleanupTitle:['cleanupDesc','cleanSafeBtn','cleanOrphanedBtn'],
 downloadedVersionsTitle:['downloadedVersionsDesc'],appDirTitle:['appDirDesc'],recoveryFolder:['recoveryHelp'],maxDlTitle:['maxDlDesc']
}
const aliases={allocatedMemoryTitle:'ram озу оперативная память',sharedDataTitle:'saves миры worlds',accentColorLabel:'hex custom color цвет',languageTitle:'русский английский russian english',glassReduceTransparency:'понижение прозрачности opacity',appChangelogBtn:'changelog история изменений release notes',appUpdateCheckBtn:'updates обновления',recoveryFolder:'recovery восстановление'}
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ').trim()
const translations=keys=>keys.flatMap(key=>[MESSAGES.ru[key],MESSAGES.en[key]]).filter(Boolean).map(normalize)
const conditionalRpc=new Set(['discordClientIdPh','rpcDemo',...Object.keys(rpcDefaults)])
const searchKeys=new Set(Object.values(groups).flatMap(keys=>keys.split(' ')))
export function settingSearchTerms(key,settings){
 if(!searchKeys.has(key)||(key==='glassMatte'&&settings?.theme!=='liquid-glass')||(conditionalRpc.has(key)&&settings?.discordRpc!==true))return null
 return [...translations([key,...(metadata[key]||[])]),normalize(key),normalize(aliases[key])].join(' ')
}
export function searchSettings(query,settings){
 const q=normalize(query);if(!q)return []
 const words=q.split(' ')
 const results=[]
 for(const [tab,keys] of Object.entries(groups))for(const key of keys.split(' ')){
   const text=settingSearchTerms(key,settings);if(text===null)continue
   const labels=translations([key]),titleText=[...labels,normalize(key),normalize(aliases[key])].join(' ')
   if(!words.every(word=>text.includes(word)))continue
   const score=labels.some(label=>label===q)?5:labels.some(label=>label.startsWith(q))?4:words.every(word=>titleText.includes(word))?3:2
   results.push({key,tab,score})
 }
 return results.sort((a,b)=>b.score-a.score).map(({key,tab})=>({key,tab}))
}
// Search targets belong to the actually mounted category. Prefer a semantic
// marker (labels can change with language), never a hidden or disabled control.
export function focusSetting(tab,key,t){
 if(!isTab(tab)||!groups[tab].split(' ').includes(key))return false
 const page=document.querySelector('.cc-frame .cc-pane .cc-flow.cc-page-'+tab);if(!page||page.closest('[inert],[hidden]'))return false
 const pane=page.closest('.settings-pane');if(!pane)return false
 const name=t(key),direct=page.querySelector('[data-setting-key="'+key+'"]')
 const label=direct||[...page.querySelectorAll('.settings-sec-title,.bold,label')].find(el=>el.textContent.trim()===name)
 if(!label)return false
 const group=direct||label.closest('.settings-block,.settings-toggle-row')||label
 group.closest('details')?.setAttribute('open','')
 const enabled='input:not([type=hidden]):not(:disabled),button:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary'
 const selected=key==='themeTitle'?'input[type=radio]:checked:not(:disabled)':key==='languageTitle'?'button[aria-pressed=true]:not(:disabled)':key==='allocatedMemoryTitle'?'input[type=range]:not(:disabled)':null
 const fallback=direct?.matches(':disabled')?(direct.closest('.settings-block,.settings-toggle-row')||direct.parentElement||label):label
 const target=(selected&&group.querySelector(selected))||(group.matches(enabled)?group:group.querySelector(enabled))||fallback
 if(!target.matches(enabled))target.tabIndex=-1
 // A collapsed extra theme becomes visible before focus; ordinary selected
 // radios remain in the native group. No focus/scroll if the route changed.
 target.closest('details')?.setAttribute('open','')
 if(!page.contains(target)||page.closest('[inert],[hidden]'))return false
 const reveal=target===fallback&&target!==group?target:group
 reveal.scrollIntoView({block:'center'});target.focus({preventScroll:true})
 return true
}
const booleans='glassReduceTransparency minimizeOnLaunch focusOnExit hideSidebar compactLibrary showPlaytime sharedData discordRpc warnThirdParty skipMinorConfirm sharePlaying'.split(' ').concat(Object.keys(rpcDefaults))
const textLimits={javaPath:4096,defaultJvmArgs:32768,defaultEnvVars:32768,username:16,friendBio:160,discordClientId:20}
const enums={theme:themes,motion:motions,lang:['ru','en'],uiScale:scales}
const numbers={memoryMb:[512,65536],glassMatte:[0,100],maxConcurrentDownloads:[1,10]}
export function validPatch(key,v){
 if(typeof key!=='string')return false
 if(booleans.includes(key))return typeof v==='boolean'
 if(Object.hasOwn(textLimits,key))return typeof v==='string'&&v.length<=textLimits[key]
 if(Object.hasOwn(enums,key))return enums[key].includes(v)
 if(Object.hasOwn(numbers,key)){const [lo,hi]=numbers[key];return Number.isInteger(v)&&v>=lo&&v<=hi}
 if(key==='accentColor')return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)
 if(key==='customAvatar')return v===''||(typeof v==='string'&&v.length<=224000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(v))
 return false
}
// An explicit projection, not a settings spread: authentication credentials and unrelated
// workspace state are never serialized. Paths/JVM environment are sent only to Java.
const visible={appearance:'',behavior:'launchOnBoot minimizeOnLaunch focusOnExit hideSidebar compactLibrary showPlaytime sharedData discordRpc discordClientId warnThirdParty skipMinorConfirm '+Object.keys(rpcDefaults).join(' '),language:'',profile:'username customAvatar accountType pcLogin friendBio sharePlaying',java:'javaPath memoryMb defaultJvmArgs defaultEnvVars',resources:'maxConcurrentDownloads'}
export function pickControlSettings(settings,tab){
 const result={};for(const k of ('theme motion uiScale lang accentColor glassReduceTransparency glassMatte '+(visible[tab]||'')).trim().split(/\s+/))result[k]=settings[k]??(k==='friendBio'?'':settings[k])
 return result
}
