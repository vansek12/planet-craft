// Real CommandSurface with synthetic account/update state. No auth, update,
// network, relaunch or user profile. The App owners separately test menus.
import {createApp,h,ref,reactive,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import TaskIndicator from '../src/TaskIndicator.vue'
import {normalizeHomeLayout} from '../src/homeLayout.js'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
import '../src/ux.css'
const checks=[],ok=(name,yes)=>{if(!yes)throw Error(name);checks.push(name)}
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const box=el=>el.getBoundingClientRect(),same=(a,b)=>['left','top','width','height'].every(k=>Math.abs(a[k]-b[k])<.2)
const delay=t=>new Promise(r=>setTimeout(r,t));const settle=async()=>{await nextTick();await delay(220)}
async function wait(f,label){for(let i=0;i<120;i++){if(f())return;await delay(25)}throw Error(label)}
const root=document.documentElement;root.dataset.theme='dark';root.dataset.motion='full';root.dataset.pcDither='off'
const host=q('#app');host.className='pc-shell shell in-command';host.style.cssText='position:relative;width:840px;height:530px'
const settings=reactive(normalizeHomeLayout({homeActionMenuMode:'classic'})),ru=ref(false),account=ref({key:'fixture:offline',name:'Offline fixture',avatar:''}),update=ref(null)
const logoOpen=ref(false),accountOpen=ref(false),updateOpen=ref(false),events=[]
const make=(width,height,base)=>{const c=document.createElement('canvas');c.width=width;c.height=height;const d=c.getContext('2d');d.fillStyle=base;d.fillRect(0,0,width,height);d.fillStyle='#22cc88';d.fillRect(8,8,8,8);return c.toDataURL()}
const logo=make(32,32,'#155b4c'),avatar1=make(32,32,'#2064b3'),skin=make(64,32,'#bd5932')
const commands=['library','catalog','create','settings','friends','operations'].map(id=>({id,title:id}))
const builds=[{id:'perf-sample',name:'Synthetic build',meta:'Fabric',relative:'5 min',lastPlayed:120,launchPhase:'idle'}]
const summary={operations:0,sessions:0,count:0,issues:0,percent:null}
const slot=()=>h(TaskIndicator,{summary,lang:ru.value?'ru':'en'})
const base=()=>({fitReady:true,builds,commands,lookup:async()=>[],homeSettings:settings,ru:ru.value,logo,account:account.value,update:update.value,logoMenuOpen:logoOpen.value,accountMenuOpen:accountOpen.value,updateMenuOpen:updateOpen.value})
const open=(key,anchor)=>{events.push([key,anchor]);if(key==='logo')logoOpen.value=!logoOpen.value;if(key==='account')accountOpen.value=!accountOpen.value;if(key==='update')updateOpen.value=!updateOpen.value}
const app=createApp({render:()=>h(CommandSurface,{...base(),onLogoMenu:e=>open('logo',e),onAccountMenu:e=>open('account',e),onUpdateMenu:e=>open('update',e)},{tasks:slot})})
const group=()=>q('#app .cmd-footer-right'),pill=()=>q('#app .home-update-pill'),avatar=()=>q('#app .home-account-trigger'),brand=()=>q('#app .cmd-logo-trigger')
const colorProbe=document.createElement('canvas');colorProbe.width=colorProbe.height=1
const colorContext=colorProbe.getContext('2d',{willReadFrequently:true})
const luminance=color=>{
 colorContext.clearRect(0,0,1,1);colorContext.fillStyle=color;colorContext.fillRect(0,0,1,1)
 const [r,g,b]=Array.from(colorContext.getImageData(0,0,1,1).data).slice(0,3).map(n=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4})
 return .2126*r+.7152*g+.0722*b
}
async function run(){
 app.mount(host);await settle()
 const friends=()=>q('#app .pc-friend-count')
 account.value={...account.value,friendCount:17,friendsHere:3};await nextTick()
 ok('personal presence shows online and total',friends().textContent.trim()==='3/17')
 account.value={...account.value,friendsHere:null};await nextTick()
 ok('offline presence never invents zero online',friends().textContent.trim()==='17'&&!friends().querySelector('i'))
 const relativeBox=el=>{const r=box(el),frame=box(host);return {left:r.left-frame.left,top:r.top-frame.top,width:r.width,height:r.height}}
 const initialGroup=relativeBox(group()),initialFoot=relativeBox(q('#app .cmd-footer'))
 const actualBrand=box(brand().querySelector('img')),actualSearch=box(q('#app .cmd-head input'))
 const trigger=brand(),legacy=trigger.querySelector('img').cloneNode(true)
 // Recreate only the old approved logo slot as a measurement in this
 // isolated DOM; restore immediately. Same source, same responsive CSS.
 trigger.before(legacy);trigger.style.display='none'
 const formerBrand=box(legacy),formerSearch=box(q('#app .cmd-head input'))
 legacy.remove();trigger.style.removeProperty('display')
 ok('top button reuses exact prior logo pixels and search x/size',same(actualBrand,formerBrand)&&same(actualSearch,formerSearch))
 ok('no duplicate footer logo and initial update is absent',all('#app .cmd-brand').length===1&&!pill()&&!!avatar().querySelector('.home-avatar-placeholder'))
 ok('logo and avatar are real accessible buttons',brand().tabIndex===0&&avatar().tabIndex===0&&brand().getAttribute('aria-controls')==='pc-main-nav'&&avatar().getAttribute('aria-controls')==='pc-account-menu')
 brand().focus();brand().click();await nextTick();ok('actual logo event carries exact top anchor',events.at(-1)[0]==='logo'&&events.at(-1)[1]===brand()&&brand().getAttribute('aria-expanded')==='true')
 avatar().click();await nextTick();ok('actual account action carries exact circular anchor without fake auth',events.at(-1)[0]==='account'&&events.at(-1)[1]===avatar()&&avatar().getAttribute('aria-expanded')==='true')
 account.value={key:'fixture:avatar',name:'Custom fixture',avatar:avatar1,avatarKind:'image'};await wait(()=>avatar().querySelector('.home-avatar-ready'),'custom avatar loaded')
 ok('real image replaces neutral fallback with actual source',avatar().querySelector('.home-avatar-ready').naturalWidth===32&&avatar().getAttribute('aria-label').includes('Custom fixture'))
 const firstImage=avatar().querySelector('.home-avatar-ready')
 account.value={key:'fixture:skin',name:'Skin fixture',avatar:skin,avatarKind:'skin'};await wait(()=>avatar().querySelector('.is-skin.home-avatar-ready'),'skin atlas ready');await settle()
 await wait(()=>!firstImage.isConnected,'old keyed avatar removed')
 const face=avatar().querySelector('.is-skin'),ar=box(avatar()),fr=box(face)
 ok('actual keyed skin face crop and no stale account image ['+JSON.stringify({old:firstImage.isConnected,frame:[fr.left,fr.top,fr.width,fr.height],avatar:[ar.left,ar.top,ar.width,ar.height],client:[avatar().clientWidth,avatar().clientHeight,avatar().clientLeft],style:[getComputedStyle(face).width,getComputedStyle(face).height,getComputedStyle(face).left,getComputedStyle(face).top],natural:[face.naturalWidth,face.naturalHeight]})+']',!firstImage.isConnected&&Math.abs(fr.width-avatar().clientWidth*8)<1&&Math.abs(fr.height-avatar().clientWidth*4)<1&&Math.abs(fr.left-(ar.left+avatar().clientLeft-avatar().clientWidth))<1)
 account.value={key:'fixture:broken',name:'Missing fixture',avatar:'data:image/png;base64,invalid',avatarKind:'image'};await wait(()=>!avatar().querySelector('.home-avatar-img'),'broken avatar fallback')
 ok('missing/failed account image displays neutral circle',!!avatar().querySelector('.home-avatar-placeholder'))
 const rightStable=()=>same(initialGroup,relativeBox(group()))&&Math.abs(initialFoot.height-box(q('#app .cmd-footer')).height)<.2
 update.value={phase:'available',version:'9.0.0',progress:null};await settle()
 ok('available update is a compact capsule immediately right of avatar without shifting dock/height',pill().textContent.includes('Update')&&box(pill()).left>=box(avatar()).right&&rightStable()&&getComputedStyle(pill()).borderRadius==='999px')
 pill().click();await nextTick();ok('pill opens update controls only (no install or restart)',events.at(-1)[0]==='update'&&events.at(-1)[1]===pill()&&pill().getAttribute('aria-expanded')==='true')
 update.value={phase:'downloading',version:'9.0.0',progress:53};await settle()
 ok('real passed download status shows 53% and stays on same right dock axis',pill().textContent.includes('53%')&&pill().getAttribute('aria-busy')==='true'&&rightStable())
 update.value={phase:'downloading',version:'9.0.0',progress:100,verifying:true};await settle()
 ok('verification is not declared ready prematurely',pill().textContent.includes('Verifying')&&!pill().textContent.includes('100%')&&rightStable())
 update.value={phase:'ready',version:'9.0.0'};await settle()
 ok('ready capsule uses install label without reflow',pill().textContent.includes('Install')&&rightStable())
 update.value={phase:'installing',version:'9.0.0'};await settle()
 ok('installation feedback remains compact and dock stable',pill().textContent.includes('Installing')&&rightStable())
 for(const theme of ['dark','light','oled']){
  root.dataset.theme=theme;await settle()
  const css=getComputedStyle(pill()),x=luminance(css.backgroundColor),y=luminance(css.color)
  const ratio=(Math.max(x,y)+.05)/(Math.min(x,y)+.05)
  ok('neutral update capsule text contrast in '+theme+' ('+css.backgroundColor+' / '+css.color+'; '+ratio.toFixed(2)+':1)',ratio>=4.5)
 }
 pill().focus({preventScroll:true});update.value=null;await wait(()=>!pill(),'update leave transition removed pill');await nextTick()
 ok('current version removes capsule, right dock stays put, focus returns to avatar ['+JSON.stringify({hasPill:!!pill(),stable:rightStable(),focus:document.activeElement?.className,group:[relativeBox(group()).left,relativeBox(group()).top,relativeBox(group()).width,relativeBox(group()).height],original:[initialGroup.left,initialGroup.top,initialGroup.width,initialGroup.height]})+']',!pill()&&rightStable()&&document.activeElement===avatar())
 // At the existing smaller geometry and Russian text, update presentation
 // must not steal width from the right group.
 host.style.width='640px';ru.value=true;await settle()
 const narrowGroup=relativeBox(group()),narrowFooter=relativeBox(q('#app .cmd-footer'))
 update.value={phase:'downloading',version:'9.0.0',progress:100};await settle()
 ok('compact RU footer avoids overlap and keeps right position/height',same(narrowGroup,relativeBox(group()))&&Math.abs(narrowFooter.height-box(q('#app .cmd-footer')).height)<.2&&box(pill()).right<=box(group()).left&&pill().getAttribute('aria-label').includes('100%'))
 settings.homeFooterOrder=['tasks','actions','friends'];settings.homeHiddenFooter=['actions'];await settle()
 ok('existing footer personalization changes only the right group','tasks,friends'===all('#app .cmd-footer-right button').map(el=>el.classList.contains('task-indicator')?'tasks':'friends').join(',')&&!!avatar()&&!!pill())
 settings.homeHiddenFooter=['friends','tasks','actions'];await settle()
 ok('hiding all personalized right controls retains account/update without empty dock',!group()&&!!avatar()&&!!pill())
 root.dataset.motion='off';await settle();ok('reduced/no motion keeps direct non-transformed button',getComputedStyle(pill()).transform==='none')
 const previewHost=document.createElement('div');previewHost.id='preview-host';previewHost.className='pc-shell shell in-control';previewHost.style.cssText='width:410px;position:relative';document.body.appendChild(previewHost)
 const previewEvents=[]
 const preview=createApp({render:()=>h(CommandSurface,{...base(),preview:true,onLogoMenu:e=>previewEvents.push(e),onAccountMenu:e=>previewEvents.push(e),onUpdateMenu:e=>previewEvents.push(e)},{tasks:slot})})
 settings.homeHiddenFooter=[];preview.mount(previewHost);await settle()
 const p=q('#preview-host .cmd-preview'),pf=p.querySelector('.cmd-footer'),pp=p.querySelector('.home-update-pill')
 for(const e of p.querySelectorAll('.cmd-logo-trigger,.home-account-trigger,.home-update-pill'))e.click()
 ok('real Home preview stays inert and shows chrome without emitting actions '+JSON.stringify([pf.scrollWidth,pf.clientWidth,box(pp).right,box(p.querySelector('.cmd-footer-right')).left]),p.inert&&previewEvents.length===0&&!!pp&&pf.scrollWidth<=pf.clientWidth+1&&box(pp).right<=box(p.querySelector('.cmd-footer-right')).left+1)
 preview.unmount();previewHost.remove()
 app.unmount()
 const overlay=createApp({render:()=>h(CommandSurface,{...base(),overlay:true})});overlay.mount(host);await settle()
 ok('global search overlay retains original actions and never duplicates app chrome',!!q('#app .cmd-overlay .cmd-action-dock')&&!q('#app .cmd-logo-trigger,.home-account-trigger,.home-update-pill'))
 overlay.unmount();return checks
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))