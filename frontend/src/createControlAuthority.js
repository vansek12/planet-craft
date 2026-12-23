import {watch,ref,onMounted,onBeforeUnmount} from 'vue'
import {createControlHost} from './controlTransport.js'
import {isTab,pickControlSettings,validPatch} from './controlSchema.js'

export function useControlAuthority(tauri,c,ready,focusMain,notifyError){
 if(!tauri)return {opening(){},refresh(){}}
 const tab=ref('appearance')
 const fields={behavior:'bootPending hiddenInstances rpcIndicator rpcPreview rpcMode',profile:'activeUsername isPcSignedIn elySkinUrl offlineAvatarUrl',java:'javaInfo javaValid ramMax ramMarks recommended physicalMb',resources:'storageStats storageError pendingDirectory isBusy clearingCache cleaningKey cleanupOptions safeCleanupBytes orphanedBytes orphanedFolders deletingOrphanId deletingVersionId checkingAppUpdate'}
 function snapshot(){
  const o={category:tab.value,settings:pickControlSettings(c.settings,tab.value),defaultAccent:c.defaults.accentColor,appVersion:c.appVersion,effectsPaused:!!c.effectsPaused,ready:ready()}
  for(const key of (fields[tab.value]||'').split(' ').filter(Boolean)){
   if(key==='hiddenInstances'){o[key]=c.hiddenInstances.map(({id,name})=>({id,name}));continue}
   if(key==='rpcPreview'){let r=c.rpcPreview;o[key]=r?{details:r.details,state:r.state,start:r.start,buttons:!!r.buttons,english:!!r.english}:null;continue}
   o[key]=c[key]
  }
  if(tab.value==='profile')o.auth={loading:c.pcAuthForm.loading,error:c.pcAuthForm.error}
  return o
 }
 function writable(){if(!ready())throw Error('Launcher data is not ready')}
 const plain={loadStorageStats:()=>c.loadStorageStats(),toggleLaunchOnBoot:()=>c.toggleLaunchOnBoot(),resetRpc:()=>c.resetRpc(),refreshProfileAvatar:()=>c.refreshProfileAvatar(),logoutPcAccount:()=>c.logoutPcAccount(),testJava:()=>c.testJava(c.settings.javaPath),pickJava:()=>c.pickJava(c.settings),clearJavaInfo:()=>{c.javaInfo=''},bio:()=>c.friendsSend({t:'profile',bio:c.settings.friendBio||''}),checkAppUpdate:()=>c.checkAppUpdate(true)}
 let stopReturn
 const front=async fn=>{
  stopReturn?.()
  const restore=await focusMain()
  try{return await fn()}finally{
   const release=()=>{stopReturn?.();stopReturn=null;if(!disposed)Promise.resolve(restore?.()).catch(notifyError)}
   if(c.ownerModalOpen&&!disposed){stopReturn=watch(()=>c.ownerModalOpen,open=>{if(!open)release()},{flush:'post'})}
   else release()
  }
 }
 const actions={
  ...plain,
  pickJava:()=>front(()=>c.pickJava(c.settings)),checkAppUpdate:()=>front(()=>c.checkAppUpdate(true)),
  category:([id])=>{if(!isTab(id))throw Error('Unknown category');tab.value=id;if(id==='behavior')c.syncLaunchOnBoot();if(id==='resources')c.loadStorageStats()},
  unhide:([id])=>{c.unhideInstance(id)},
  rpcMode:([v])=>{if(['live','library','game'].includes(v))c.rpcMode=v},
  account:()=>front(()=>{c.showAccountModal=true}),
  changelog:()=>front(()=>c.openAppChangelog(c.appVersion)),
  directory:()=>front(()=>c.changeAppDir()),
  appearance:([reset,text])=>front(async()=>{if(typeof reset!=='boolean'||typeof text!=='string'||text.length>1024)throw Error('Invalid appearance');c.appearanceInput=text;await c.applyAppearance(reset)}),
  clean:([keys,id])=>{if(!Array.isArray(keys)||!keys.length||keys.length>5||!keys.every(k=>c.cleanupOptions.some(x=>x.key===k)))throw Error('Unknown cleanup target');return front(()=>c.doCleanTargets(keys,id==='safe'?'safe':keys[0]))},
  version:([id])=>{if(!c.storageStats.downloaded_versions?.some(x=>x.id===id))throw Error('Unknown version');return front(()=>c.deleteDownloadedVersion(id))},
  orphans:([ids])=>{if(!Array.isArray(ids)||!ids.length||!ids.every(id=>c.orphanedFolders.some(f=>f.id===id)))throw Error('Unknown recovery target');return front(()=>c.deleteOrphanedFolders(ids))},
  folder:([dir])=>{if(dir===''||dir==='recovery')return c.openFolder(dir);throw Error('Unknown folder')},
  site:([url])=>{if(!['https://vansek12.github.io/planet-craft/','https://vansek12.github.io/planet-craft/en/','https://github.com/vansek12/planet-craft/releases/latest'].includes(url))throw Error('Unknown link');return c.openUrl(url)},
  auth:([mode,login,password])=>{if(!['login','register'].includes(mode)||typeof login!=='string'||login.length>24||typeof password!=='string'||password.length>64)throw Error('Invalid account form');if(c.pcAuthForm.loading)return;Object.assign(c.pcAuthForm,{mode,login,password});c.submitPcAuth()}
 }
 let unwatch,disposed=false
 const host=createControlHost(tauri,{snapshot,patch:(key,v)=>{writable();if(!validPatch(key,v))throw Error('Invalid preference');c.settings[key]=v},action:(name,args)=>{writable();if(!Object.hasOwn(actions,name)||!Array.isArray(args))throw Error('Unknown control operation');return actions[name](args)},onActive:active=>{unwatch?.();unwatch=null;if(active&&!disposed)unwatch=watch(snapshot,()=>host.publish()?.catch?.(notifyError),{deep:true,flush:'post'})}})
 onMounted(()=>{host.start().catch(notifyError)})
 onBeforeUnmount(()=>{disposed=true;unwatch?.();stopReturn?.();host.dispose()})
 return {refresh(){host.publish().catch(notifyError)},opening(id){tab.value=isTab(id)?id:'appearance'}}
}
