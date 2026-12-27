// Real renderer component and style/optics fixture, no Tauri or user data.
// Chromium CDP supplies actual mouse/keyboard input and viewport changes.
import {createApp,h,ref,reactive,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import GlassLens from '../src/GlassLens.vue'
import '../src/style.css'
import '../src/designTokens.css'
import '../src/compactChrome.css'
import '../src/commandRefinement.css'
import '../src/liquidGlassControls.css'
import '../src/desktopMaterial.css'
const q=s=>document.querySelector(s),root=document.documentElement,report=q('#summary')
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(f,m){for(let i=0;i<200;i++){if(f())return;await delay(20)}throw Error(m)}
async function settle(){await nextTick();await delay(190)}
const ok=(v,m)=>{if(!v)throw Error(m);checks.push(m)},checks=[]
const r=el=>el.getBoundingClientRect()
const host=q('#app'),ru=ref(false),enabled=ref(true),maximized=ref(false),pending=ref(false),preview=ref(false),overlay=ref(false)
const events=[],settings=reactive({homeActionMenuMode:'classic',homeShowShortcuts:true})
const commands=['library','catalog','create','settings'].map(id=>({id,title:'Fixture '+id}))
const callback=kind=>{events.push(kind);if(kind==='maximize')maximized.value=!maximized.value}
const app=createApp({render:()=>[h(GlassLens,{shared:true,refraction:35}),h(CommandSurface,{fitReady:true,ru:ru.value,homeSettings:settings,commands,preview:preview.value,overlay:overlay.value,windowControls:enabled.value,windowMaximized:maximized.value,windowActionPending:pending.value,onMinimizeWindow:()=>callback('minimize'),onToggleMaximize:()=>callback('maximize'),onCloseWindow:()=>callback('close')})]})
const control=key=>q('[data-pc-caption="'+key+'"]'),input=()=>q('.cmd-head input'),head=()=>q('.cmd-head')
const rgb=color=>{const c=document.createElement('canvas'),ctx=c.getContext('2d',{willReadFrequently:true});c.width=c.height=1;ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3)}
const lum=color=>rgb(color).reduce((s,c,i)=>{const x=c/255;return s+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)},0)
async function resize(width){window.__pcCaptionResize=width;await wait(()=>window.__pcCaptionResize==='done','CDP width not set');await settle()}
async function trusted(action,point){window.__pcCaptionInput={action,...point};await wait(()=>window.__pcCaptionInput==='done','CDP input not received');await settle()}
async function run(){
 Object.assign(root.dataset,{theme:'dark',color:'dark',motion:'full',pcDither:'off',paused:'false',effectsPaused:'false',glass:'full',material:'opaque',transparency:'on',pcLiquidGlassEnabled:'true',pcInactive:'false',pcContentReduceTransparency:'false'})
 host.className='pc-shell shell in-command';host.style.cssText='position:relative;width:100vw;height:100dvh;display:block'
 app.mount(host);await settle();await resize(840)
 ok(!!control('minimize')&&!!control('maximize')&&!!control('close'),'three actual native-caption event targets')
 const original=r(input()),height=r(head()).height
 enabled.value=false;await settle();const wide=r(input());ok(wide.width>original.width+80&&Math.abs(wide.left-original.left)<1,'only search shrinks horizontally, logo/input origin unchanged')
 enabled.value=true;await settle();ok(Math.abs(r(head()).height-height)<1,'header height unchanged')
 const labels=['minimize','maximize','close']
 function geometry(width){
  const h=head(),b=r(h),group=q('.cmd-caption'),g=r(group),field=r(input()),btns=labels.map(control),sizes=btns.map(r)
  ok(h.scrollWidth<=h.clientWidth+1&&g.right<=b.right+1&&field.right<=g.left&&field.width>90,'no overflow/usable search at '+width+' '+(ru.value?'RU':'EN')+' width '+field.width)
  ok(sizes.every(z=>Math.abs(z.width-sizes[0].width)<.3&&Math.abs(z.height-sizes[0].height)<.3&&z.width>=34),'equal stable caption hit zones')
  ok(btns.every((el,i)=>document.elementFromPoint(sizes[i].x+sizes[i].width/2,sizes[i].y+sizes[i].height/2)?.closest('button')===el),'actual hit testing reaches every button '+JSON.stringify({head:[b.x,b.y,b.width,b.height],btns:sizes.map(z=>[z.x,z.y,z.width,z.height]),hit:sizes.map(z=>document.elementFromPoint(z.x+z.width/2,z.y+z.height/2)?.outerHTML?.slice(0,100)),vp:[innerWidth,innerHeight]}))
  ok(btns.every(el=>el.tagName==='BUTTON'&&el.tabIndex===0&&!el.hasAttribute('data-tauri-drag-region')&&!el.querySelector('[data-tauri-drag-region]'))&&!!h.querySelector('.cmd-drag[data-tauri-drag-region]')&&!input().hasAttribute('data-tauri-drag-region'),'keyboard and exact drag-region boundaries')
 }
 geometry(840);await resize(460);geometry(460);ru.value=true;await settle();geometry(460)
 ok(control('minimize').getAttribute('aria-label')==='Свернуть'&&control('maximize').getAttribute('aria-label')==='Развернуть окно'&&control('close').getAttribute('aria-label')==='Закрыть лаунчер','real RU caption labels')
 ru.value=false;await settle()
 const m=r(control('minimize'));await trusted('click',{x:m.x+m.width/2,y:m.y+m.height/2});ok(events.join(',')==='minimize','trusted mouse click emits minimize')
 control('minimize').focus();await trusted('tab');ok(document.activeElement===control('maximize'),'trusted Tab navigates to maximize')
 await trusted('enter');ok(events.join(',')==='minimize,maximize'&&control('maximize').getAttribute('aria-label')==='Restore window'&&control('maximize').querySelector('.lucide-copy'),'trusted Enter activates maximize and reactive restore label/icon '+JSON.stringify({events,active:document.activeElement?.outerHTML?.slice(0,200),label:control('maximize').getAttribute('aria-label'),html:control('maximize').innerHTML.slice(0,300)}))
 pending.value=true;await settle();control('maximize').click();ok(events.length===2&&control('maximize').disabled,'pending native maximize blocks repeated activation')
 pending.value=false;await settle();control('maximize').click();await settle();ok(events.at(-1)==='maximize'&&control('maximize').getAttribute('aria-label')==='Maximize window','restoring uses the same event and updates label')
 control('close').click();ok(events.at(-1)==='close','close delegates its own event')
 await resize(840);root.dataset.transparency='off';root.dataset.glass='solid'
 for(const theme of ['dark','light','oled','seasonal','liquid-glass']){
  root.dataset.theme=theme;root.dataset.color=theme==='light'?'light':'dark'
  control('minimize').focus();await settle()
  const passive=getComputedStyle(input(),'::placeholder').color,typed=getComputedStyle(input()).color
  input().focus();await settle()
  const active=getComputedStyle(input(),'::placeholder').color,style=getComputedStyle(head(),'::after')
  const base=getComputedStyle(root).getPropertyValue('--pc-solid-base').trim(),b=lum(base),p=lum(passive),a=lum(active)
  ok(passive!==active&&Math.abs(p-b)<Math.abs(a-b)&&getComputedStyle(input()).color===typed,'placeholder subdues only while inactive, typed text unchanged '+theme+' '+passive+' / '+active)
  ok(style.boxShadow==='none'&&style.borderTopWidth==='0px'&&getComputedStyle(input()).outlineStyle==='none','search focus stays visible without a contour '+theme)
 }
 root.dataset.theme='liquid-glass';root.dataset.glass='full';root.dataset.transparency='on';root.dataset.material='acrylic';await settle()
 const plane=head().querySelector(':scope > .pc-wxperia-plane'),warp=plane.firstElementChild
 ok(getComputedStyle(plane).display==='block'&&getComputedStyle(plane).borderTopWidth==='0px'&&getComputedStyle(plane).boxShadow==='none'&&getComputedStyle(warp).filter.includes('pc-wxperia-field'),'real optical search plane remains active and borderless')
 ok(r(plane).right<r(q('.cmd-caption')).left+1,'real optical search plane stops before caption')
 root.dataset.motion='off';await settle();ok(getComputedStyle(control('minimize')).transitionDuration==='0s'&&getComputedStyle(control('minimize').querySelector('svg')).transform==='none','no-motion disables decorative caption transitions')
 preview.value=true;await settle();ok(!q('.cmd-caption')&&q('.cmd-surface').inert,'preview remains noninteractive and does not gain caption')
 preview.value=false;overlay.value=true;await settle();ok(!q('.cmd-caption')&&!!q('.cmd-overlay .cmd-head-action'),'global palette has its original close action, no native caption')
 app.unmount();report.dataset.result='pass';report.textContent='PASS '+checks.length+' real Home caption/placeholder assertions'
}
if(location.search.includes('caption-ready'))run().catch(e=>{report.dataset.result='fail';report.textContent=e.stack||String(e)})
