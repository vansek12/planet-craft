import {ref,reactive,computed,watch} from 'vue'
import {createControlClient} from './controlTransport.js'
import {validPatch} from './controlSchema.js'
import {MESSAGES} from './language.js'
import {scales,motions,rpcDefaults,memory,downloadLimit,visualPreferences} from './preferences.js'

export function createControlModel(tauri,tab,report,appliedScale,previewColor){
 const state=ref(null),editing=reactive({}),changes=new Map(),sequence=new Map()
 const appearanceInput=ref(''),auth=reactive({mode:'login',login:'',password:'',error:'',loading:false})
 const unconfirmed=new Set(), pendingImages=new Set();
 const now=ref(0)
 let writing=null,dead=false
 const client=createControlClient(tauri,{onSnapshot(s){if(dead)return;state.value=s
  if(s.auth){auth.loading=!!s.auth.loading;auth.error=s.auth.error||'';if(s.isPcSignedIn)auth.password=''}
 },onError:e=>{if(!dead)report(e)}})
 const settings=new Proxy({},{
  get(_t,k){return Object.hasOwn(editing,k)?editing[k]:state.value?.settings?.[k]},
  set(_t,k,value){if(!validPatch(k,value))return true
   const n=(sequence.get(k)||0)+1;sequence.set(k,n);editing[k]=value;changes.set(k,{n,value});void drain();return true}
 })
 async function flush(){
  while(changes.size&&!dead){const [k,v]=changes.entries().next().value;changes.delete(k)
   try{await client.patch(k,v.value);if(sequence.get(k)===v.n){if(state.value?.settings)state.value.settings[k]=v.value;unconfirmed.delete(k);delete editing[k]}}
   catch(e){if(!dead&&sequence.get(k)===v.n){unconfirmed.add(k);report(e)}}
  }
 }
 function drain(){if(!writing)writing=Promise.resolve().then(flush).finally(()=>{writing=null;if(changes.size&&!dead)void drain()});return writing}
 async function settle(){while(writing||changes.size){await drain();if(dead)break}}
 async function settleForClose(){
  do{await Promise.allSettled([...pendingImages]);await settle()}while(!dead&&(pendingImages.size||changes.size||writing));
  return unconfirmed.size===0;
 }
 function imageInput(event){const work=chooseImage(event);pendingImages.add(work);return work.finally(()=>pendingImages.delete(work));}
 async function action(name,args=[]){try{await settle();return await client.action(name,args)}catch(e){if(!dead)report(e)}}
 const lang=computed(()=>settings.lang==='en'?'en':'ru')
 function t(key,vars={}){let value=MESSAGES[lang.value]?.[key]??MESSAGES.ru[key]??key;for(const [k,v]of Object.entries(vars))value=value.replaceAll('{'+k+'}',String(v));return value}
 const get=(k,fallback)=>computed(()=>state.value?.[k]??fallback)
 const rpcMode=computed({get:()=>state.value?.rpcMode||'live',set:v=>{void action('rpcMode',[v])}})
 const rpcClock=computed(()=>{const sec=Math.max(0,now.value-(state.value?.rpcPreview?.start||now.value));return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':')})
 const clock=watch(()=>tab.value==='behavior'&&!!state.value?.rpcPreview?.start,(active,_,clean)=>{if(!active)return;const tick=()=>now.value=Math.floor(Date.now()/1000);tick();const id=setInterval(tick,1000);clean(()=>clearInterval(id))},{immediate:true})
 const stateBindings={}
 for(const [k,fb]of Object.entries({activeUsername:'',appVersion:'',bootPending:false,checkingAppUpdate:false,cleaningKey:'',cleanupOptions:[],clearingCache:false,deletingOrphanId:'',deletingVersionId:'',elySkinUrl:'',hiddenInstances:[],isBusy:false,isPcSignedIn:false,javaValid:false,offlineAvatarUrl:'',orphanedBytes:0,orphanedFolders:[],pendingDirectory:'',physicalMb:null,ramMarks:[],ramMax:65536,recommended:null,rpcIndicator:'off',rpcPreview:null,safeCleanupBytes:0,storageError:'',storageStats:{}}))stateBindings[k]=get(k,fb)
 async function chooseImage(event){const file=event.target.files?.[0];event.target.value='';if(!file)return
  let src;try{if(file.size>12*1024**2||!/^image\/(png|jpeg|webp|gif|bmp|avif)$/i.test(file.type))throw Error()
   src=URL.createObjectURL(file);const img=new Image();img.src=src;await img.decode()
   if(!img.naturalWidth||img.naturalWidth*img.naturalHeight>40000000)throw Error()
   const cv=document.createElement('canvas');cv.width=128;cv.height=128
   const cx=cv.getContext('2d');if(!cx)throw Error()
   const m=Math.min(img.width,img.height);cx.drawImage(img,(img.width-m)/2,(img.height-m)/2,m,m,0,0,128,128)
   const v=cv.toDataURL('image/jpeg',.92);if(!validPatch('customAvatar',v))throw Error();settings.customAvatar=v
  }catch{report(t('customBgInvalid'))}finally{if(src)URL.revokeObjectURL(src)}
 }
 const ctx=reactive({...stateBindings,settings,settingsTab:tab,tauri:true,t,lang,appliedScale,scales,motions,memory,downloadLimit,visualPreferences,rpcDefaults,rpcClock,rpcMode,pcAuthForm:auth,appearanceInput,
  defaults:computed(()=>({accentColor:state.value?.defaultAccent||'#68a9ef'})),ACCENT_PRESETS:['#1bd96a','#4f9cff','#c78aff','#ffa347','#ff496e','#22d3ee'],
  glassMatte:computed(()=>settings.glassMatte??12),
  memLabel:mb=>String(Number((mb/1024).toFixed(1)))+' '+(lang.value==='ru'?'ГБ':'GB'),excessive:v=>state.value?.physicalMb&&v>Math.max(512,state.value.physicalMb-Math.max(2048,state.value.physicalMb*.2)),
  fmtSize:b=>{const ru=lang.value==='ru';return b>=1073741824?(b/1073741824).toFixed(2)+(ru?' ГБ':' GB'):b>=1048576?(b/1048576).toFixed(1)+(ru?' МБ':' MB'):Math.max(b>0?1:0,Math.round((b||0)/1024))+(ru?' КБ':' KB')},
  previewAccent:e=>previewColor(e.target.value),commitAccent:e=>settings.accentColor=e.target.value,setAccent:e=>{const v=e.target.value.trim();if(validPatch('accentColor',v))settings.accentColor=v.toLowerCase();e.target.value=settings.accentColor},
  onCustomAvatarSelected:imageInput,
  applyAppearance:reset=>action('appearance',[reset===true,appearanceInput.value]),copyText:async(text,msg)=>{try{await navigator.clipboard.writeText(text);if(msg)report(msg,'success')}catch(e){report(e)}},
  resetRpc:()=>action('resetRpc'),openUrl:u=>action('site',[u]),unhideInstance:id=>action('unhide',[id]),toggleLaunchOnBoot:()=>action('toggleLaunchOnBoot'),
  showAccountModal:computed({get:()=>false,set:v=>{if(v)void action('account')}}),refreshProfileAvatar:()=>action('refreshProfileAvatar'),logoutPcAccount:()=>action('logoutPcAccount'),
  submitPcAuth:()=>action('auth',[auth.mode,auth.login,auth.password]),friendsSend:()=>action('bio'),
  pickJava:()=>action('pickJava'),testJava:()=>action('testJava'),javaInfo:computed({get:()=>state.value?.javaInfo||'',set:()=>{void action('clearJavaInfo')}}),
  loadStorageStats:()=>action('loadStorageStats'),doCleanTargets:(keys,id)=>action('clean',[keys,id]),deleteDownloadedVersion:id=>action('version',[id]),deleteOrphanedFolders:ids=>action('orphans',[ids]),
  openFolder:dir=>action('folder',[dir]),changeAppDir:()=>action('directory'),openAppChangelog:()=>action('changelog'),checkAppUpdate:()=>action('checkAppUpdate')
 })
 return {state,ctx,action,settle,settleForClose,start:()=>client.start(),dispose(){dead=true;changes.clear();clock();client.dispose()}}
}

// Intercept both system/chrome close and the in-app button. Tauri's high-level
// callback calls destroy() unless prevented; detach it before ordinary native close.
export function createSettingsCloseGuard(win, settle, discard, report) {
 let off=null, arming=null, inFlight=null, disposed=false;
 function start(){
  if(disposed||off)return Promise.resolve();
  if(!arming)arming=Promise.resolve().then(()=>win.onCloseRequested(event=>{
    event.preventDefault();void close();
  })).then(unlisten=>{if(disposed)return unlisten();off=unlisten;}).finally(()=>{arming=null;});
  return arming;
 }
 function close(){
  if(disposed||inFlight)return inFlight;
  inFlight=Promise.resolve().then(async()=>{
   if(!await settle()&&!await discard())return;
   if(disposed)return;
   await start();
   if(disposed)return;
   if(off){const remove=off;await remove();off=null;}
   await win.close();
  }).catch(async error=>{
   if(disposed)return;report(error);
   if(!off)try{await start();}catch(e){report(e);}
  }).finally(()=>{inFlight=null;});
  return inFlight;
 }
 function dispose(){disposed=true;if(off){const remove=off;off=null;Promise.resolve(remove()).catch(()=>{});}}
 return {start,close,dispose};
}
