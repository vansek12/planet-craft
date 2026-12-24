// Real Control Center + controls over intentionally worst-case synthetic
// saved wallpaper. No actual user image/profile or native material changes.
import {createApp,h,ref,reactive,nextTick} from 'vue'
import ControlCenter from '../src/ControlCenter.vue'
import ControlEffects from '../src/ControlEffects.vue'
import SavedWallpaper from '../src/SavedWallpaper.vue'
import SeasonalScene from '../src/SeasonalScene.vue'
import {effectPresetPatch} from '../src/effectPresets.js'
import {MESSAGES} from '../src/language.js'
import {installScrollEdges} from '../src/scrollEdges.js'
import '../src/style.css'
import '../src/designTokens.css'
import '../src/shell.css'
import '../src/desktopMaterial.css'
import '../src/compactChrome.css'
import '../src/scrollEdges.css'
const root=document.documentElement,d=root.dataset,q=s=>document.querySelector(s),host=q('#app')
const delay=ms=>new Promise(r=>setTimeout(r,ms)),tick=async()=>{await nextTick();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}
const type=ref('photo'),lang=ref('en'),photo=ref(''),settings=reactive({...effectPresetPatch('balanced'),theme:'dark',glassMatte:12,customBgBlur:0,customBgDim:0,glassReduceTransparency:false})
function image(color){const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,320,240);return c.toDataURL('image/jpeg',.95)}
const white=image('#fff'),black=image('#000'),checker=(()=>{const c=document.createElement('canvas');c.width=320;c.height=240;const x=c.getContext('2d');for(let y=0;y<240;y+=8)for(let i=0;i<320;i+=8){x.fillStyle=(i+y)%16===0?'#fff':'#000';x.fillRect(i,y,8,8)}return c.toDataURL('image/jpeg',.95)})()
const t=(key,p={})=>{let s=MESSAGES[lang.value]?.[key]||MESSAGES.en[key]||key;for(const [k,v] of Object.entries(p))s=s.replaceAll('{'+k+'}',v);return s}
const app=createApp({render:()=>h('main',{class:'shell pc-shell in-control in-stage',style:'position:fixed;inset:0;width:840px;height:530px;display:grid;grid-template-rows:0 minmax(0,1fr);overflow:hidden'},[
 type.value==='photo'?h(SavedWallpaper,{src:photo.value,blur:settings.customBgBlur,dim:settings.customBgDim,motion:'off',paused:true}):type.value==='season'?h(SeasonalScene,{class:'seasonal-wallpaper',animated:false}):null,
 h(ControlCenter,{active:'effects',query:'',settings,sidebarWidth:232,lang:lang.value,t,opaque:settings.glassReduceTransparency,logo:'/logo.png'},{default:()=>h(ControlEffects,{settings,lang:lang.value,t})})
])})
app.mount(host);const life=new AbortController();installScrollEdges(host,{signal:life.signal})
function rgb(style){const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.fillStyle=style;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)}
function point(el,x,y,pseudo){
 if(!el)return null
 const r=el.getBoundingClientRect();return {x:Math.round(x),y:Math.round(y),foreground:rgb(getComputedStyle(el,pseudo).color),rect:[r.left,r.top,r.right,r.bottom]}
}
function sample(){
 const title=q('.cc-page-head h1'),head=q('.cc-page-head').getBoundingClientRect(),groupTitle=q('.cc-group-head .cc-group-label'),group=q('.cc-group-head').getBoundingClientRect()
 const description=q('.cc-help'),band=description.closest('.cc-band'),br=band.getBoundingClientRect(),dr=description.getBoundingClientRect()
 const select=q('.cc-select-trigger'),sr=select.getBoundingClientRect(),search=q('.cc-search input'),searchBox=q('.cc-search').getBoundingClientRect()
 return {header:point(title,head.left+3,head.top+head.height/2),group:point(groupTitle,group.right-10,group.top+group.height/2),description:point(description,br.left+5,dr.top+dr.height/2),select:point(select,sr.left+4,sr.top+sr.height/2),placeholder:point(search,searchBox.right-8,searchBox.top+searchBox.height/2,'::placeholder')}
}
async function configure(c){
 type.value=c.type||'photo';photo.value=c.image==='black'?black:c.image==='checker'?checker:white;lang.value=c.lang||'en'
 Object.assign(settings,{theme:c.theme,glassMatte:c.matte??12,customBgDim:c.dim??0,customBgBlur:c.blur??0,glassReduceTransparency:!!c.reduce})
 Object.assign(d,{theme:c.theme,themeChoice:c.choice||c.theme,color:c.theme==='light'?'light':'dark',material:c.type==='native'?'acrylic':'opaque',transparency:c.reduce?'off':'on',motion:'off',motionLevel:'off',paused:'false',effectsPaused:'false',pcGradualBlurEnabled:'true',pcContentReduceTransparency:String(!!c.reduce),pcImmersiveBlurDepth:'80',pcImmersiveBlurStrength:'28',pcImmersiveBlurSettingsStrength:'28',pcImmersiveBlurSidebarStrength:'28',glass:c.reduce?'low':'full'})
 root.style.fontSize=16*(c.scale||100)/100+'px';root.style.setProperty('--glass-matte',String(settings.glassMatte/100))
 // Use an explicit fixture backdrop; Chromium may ignore CDP's default
 // background override on a dark colour-scheme page. This is measured raw
 // DWM neutral in a test sandbox only, never production content or a wallpaper.
 if(c.type==='native')root.style.setProperty('background-color','rgb(146,146,146)','important')
 else root.style.removeProperty('background-color')
 await tick();const pane=q('.cc-pane');pane.scrollTop=0;await tick()
 if(type.value==='photo')for(let i=0;i<100&&!q('.pc-saved-picture img')?.naturalWidth;i++)await delay(20)
 await delay(120)
 return {sample:sample(),view:{width:innerWidth,height:innerHeight,font:getComputedStyle(root).fontSize},wallpaper:type.value==='photo'?{opacity:getComputedStyle(q('.pc-saved-wallpaper'),'::after').opacity,filter:getComputedStyle(q('.pc-saved-picture')).filter}:null,shell:getComputedStyle(q('.pc-shell')).backgroundColor,detail:getComputedStyle(q('.cc-main')).backgroundColor,frame:getComputedStyle(q('.cc-frame')).backgroundColor,group:getComputedStyle(q('.cc-band')).backgroundColor}
}
async function focusButton(keyboard=false){
 const pane=q('.cc-pane'),buttons=[...pane.querySelectorAll('button.toggle:not(:disabled)')],b=buttons[Math.min(4,buttons.length-1)]
 if(!b)throw Error('No real settings switch')
 const pr=pane.getBoundingClientRect(),r=b.getBoundingClientRect();pane.scrollTop+=r.top-pr.top-12;await tick()
 if(keyboard)document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}))
 else document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))
 b.focus({preventScroll:true});await tick();await delay(120)
 const band=[...document.querySelectorAll('[data-pc-edge-band][data-pc-edge-focus]:not([hidden])')].find(x=>x.closest('.cc-main'))
 const rect=b.getBoundingClientRect(),center=[Math.round(rect.left+rect.width/2),Math.round(rect.top+rect.height/2)]
 return {focused:document.activeElement===b,hit:b.contains(document.elementFromPoint(...center)),band:!!band,passes:band?.querySelectorAll('[data-pc-edge-sample]').length||0,center,scroll:pane.scrollTop,focusVisible:b.matches(':focus-visible')}
}
async function popup(){
 const pane=q('.cc-pane');pane.scrollTop=0;await tick()
 const select=q('.cc-select-trigger');select.focus();select.click();await tick();await delay(80)
 const menu=q('body>.cc-select-menu');const r=menu?.getBoundingClientRect()
 if(!r)throw Error('Missing actual select portal')
 const first=menu.querySelector('li'),fr=first.getBoundingClientRect(),hit=first.contains(document.elementFromPoint(fr.left+fr.width/2,fr.top+fr.height/2))
 const result={hit,z:Number(getComputedStyle(menu).zIndex),background:getComputedStyle(menu).backgroundColor,rect:[r.left,r.top,r.right,r.bottom]}
 select.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await tick()
 return result
}
async function configureEdges(){
 await configure({type:'native',theme:'liquid-glass',matte:0})
 // WebView2 should leave alpha untouched for the native Acrylic behind it.
 root.style.removeProperty('background-color')
 await tick()
 const detail=q('.cc-pane'),side=q('.cc-side-scroll')
 detail.scrollTop=Math.min(250,(detail.scrollHeight-detail.clientHeight)/2)
 side.scrollTop=Math.min(15,(side.scrollHeight-side.clientHeight)/2)
 await tick();await delay(150)
 return {
  detail:detail.getBoundingClientRect().toJSON(),
  sidebar:side.getBoundingClientRect().toJSON(),
  pane:{top:detail.scrollTop,max:detail.scrollHeight-detail.clientHeight,mode:detail.dataset.pcScrollEdges},
  nav:{top:side.scrollTop,max:side.scrollHeight-side.clientHeight,mode:side.dataset.pcScrollEdges},
  bands:[...document.querySelectorAll('[data-pc-edge-band]:not([hidden])')].map(e=>({side:e.dataset.pcEdgeBand,scope:e.parentElement.dataset.pcEdgeScope,rect:e.getBoundingClientRect().toJSON(),passes:e.querySelectorAll('[data-pc-edge-sample]').length}))
 }
}
window.__materialProbe={configure,configureEdges,focusButton,popup,setBlur:async on=>{d.pcGradualBlurEnabled=String(on);await tick();await delay(60)},stop:()=>{life.abort();app.unmount()}}
document.body.dataset.ready='true'
