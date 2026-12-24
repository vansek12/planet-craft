// Isolated production Vue components, synthetic content only. WDDM/CDP
// sampling is in the runner; no user account, launcher, game or network.
import {createApp,h,ref,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import TasksSurface from '../src/TasksSurface.vue'
import ShotMorphViewer from '../src/ShotMorphViewer.vue'
import SeasonalScene from '../src/SeasonalScene.vue'
import GlassLens from '../src/GlassLens.vue'
import {installScrollEdges} from '../src/scrollEdges.js'
import '../src/designTokens.css'
import '../src/style.css'
import '../src/compactChrome.css'
import '../src/desktopMaterial.css'
import '../src/commandRefinement.css'
import '../src/scrollEdges.css'
import '../src/chromaticPlay.css'
const root=document.documentElement,d=root.dataset,host=document.querySelector('#app')
Object.assign(d,{theme:'dark',motion:'full',motionLevel:'max',paused:'false',effectsPaused:'false',pcInactive:'false',pcDither:'on',pcNavigationMode:'floating',transparency:'on',pcContentReduceTransparency:'false',pcGradualBlurEnabled:'true',pcStaggeredMenuEnabled:'true',pcMorphImageEnabled:'true',glass:'full'})
root.style.setProperty('--pc-immersive-blur-depth','80px')
root.style.setProperty('--pc-immersive-blur-strength','28px')
const origin=matchMedia.bind(window),mock=new EventTarget();mock.matches=false;window.matchMedia=q=>q==='(prefers-reduced-motion: reduce)'?mock:origin(q)
const builds=[{id:'perf-sample',name:'Synthetic build',meta:'Fabric · 1.21.4',relative:'5 min',lastPlayed:120,launchPhase:'idle'}]
const commands=['library','catalog','create','settings','friends','operations'].map(id=>({id,title:id,meta:'Fixture command'}))
const tasks=Array.from({length:34},(_,i)=>({id:i,title:'Synthetic task '+i,status:'active',onCancel:true,progress:i*2}))
const which=ref('home'),season=ref(false),animateSeason=ref(false),shot=ref(null),arc=ref(false)
const delay=ms=>new Promise(r=>setTimeout(r,ms)),q=s=>document.querySelector(s)
const wait=async(f,label)=>{for(let i=0;i<100;i++){const x=f();if(x)return x;await delay(20)}throw Error('Missing '+label)}
function make(name,color){const c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,c.width,c.height);for(let i=0;i<30;i++){x.fillStyle='hsl('+i*23+' 35% 48%)';x.fillRect(i*43,80+(i%7)*60,42,320)}return {name,data_url:c.toDataURL('image/jpeg',.9)}}
const shots=[make('a.png','#789abc'),make('b.png','#cba987')];shot.value=shots[0]
const app=createApp({render:()=>h('section',{class:'pc-shell shell '+(which.value==='home'?'in-command':'in-utility'),style:'position:fixed;inset:0;width:840px;height:530px;display:grid;grid-template-rows:minmax(0,1fr);overflow:hidden'},[
 h(GlassLens,{shared:true}),
 season.value?h(SeasonalScene,{class:'seasonal-wallpaper',animated:animateSeason.value}):null,
 which.value==='home'?h(CommandSurface,{fitReady:true,builds,commands,lookup:async()=>[],lang:'en',style:'width:100%;height:100%;margin:0'}):
 which.value==='tasks'?h(TasksSurface,{tasks,sessions:[],lang:'en',formatBytes:String,formatSpeed:String}):
 h(ShotMorphViewer,{shot:shot.value,items:shots,lang:'en',motion:'full',onSelect:v=>shot.value=v})])})
app.mount(host);const life=new AbortController();installScrollEdges(host,{signal:life.signal})
let frame=0,timer=0,mode='',fps=[],draws=0,renderer='unavailable'
const glDraw=WebGL2RenderingContext.prototype.drawArrays,glDraw1=WebGLRenderingContext.prototype.drawArrays
WebGL2RenderingContext.prototype.drawArrays=function(...args){draws++;if(renderer==='unavailable'){const ext=this.getExtension('WEBGL_debug_renderer_info');if(ext)renderer=this.getParameter(ext.UNMASKED_RENDERER_WEBGL)}return glDraw.apply(this,args)}
WebGLRenderingContext.prototype.drawArrays=function(...args){draws++;return glDraw1.apply(this,args)}
function stop(){if(frame)cancelAnimationFrame(frame);frame=0;if(timer)clearInterval(timer);timer=0;fps=[];draws=0}
async function configure(name){
 stop();mode=name;season.value=name.startsWith('season');animateSeason.value=name==='season-on'
 q('#pc-old-blur-fixture')?.remove()
 if(name==='blur-legacy'){
  const legacy=document.createElement('style');legacy.id='pc-old-blur-fixture'
  legacy.textContent='[data-pc-edge-sample]{inset:0!important;--pc-edge-sample-top:0px!important;--pc-edge-mask:linear-gradient(var(--pc-edge-dir),transparent calc(var(--pc-edge-stop-a) * var(--pc-edge-ramp,1)),#000 calc(var(--pc-edge-stop-b) * var(--pc-edge-ramp,1)))!important}'
  document.head.append(legacy)
 }
 d.pcDither=name==='dither-on'?'on':'off';d.pcGradualBlurEnabled=name==='blur-on'||name==='blur-legacy'?'true':'false';d.pcMorphImageEnabled=name==='morph-on'?'true':'false';d.pcStaggeredMenuEnabled=name==='arc-on'||name.startsWith('glass')?'true':'false';d.pcLiquidGlassEnabled=name==='glass-off'?'false':'true';d.glass=name==='glass-off'?'off':'full';d.theme=name.startsWith('arc')||name.startsWith('glass')?'liquid-glass':'dark'
 which.value=name.startsWith('blur')?'tasks':name.startsWith('morph')?'morph':'home';await nextTick();await delay(250)
 let meta={}
 if(name==='dither-on'){const art=await wait(()=>q('[data-halftone-renderer=gpu]'),'GPU Dither');meta.canvas=[...art.querySelectorAll('canvas')].map(e=>[e.width,e.height])}
 if(name.startsWith('blur')){
  const sc=await wait(()=>q('.ts-body'),'actual tasks scrollport');sc.scrollTop=270;await delay(180)
  const bands=[...document.querySelectorAll('[data-pc-edge-band]:not([hidden])')]
  meta={bands:bands.map(n=>n.querySelectorAll('[data-pc-edge-sample]').length),extent:sc.scrollHeight,
   filterPixels:bands.flatMap(n=>[...n.querySelectorAll('[data-pc-edge-sample]')]).reduce((sum,n)=>{const r=n.getBoundingClientRect();return sum+r.width*r.height},0)}
 }
 if(name.startsWith('morph'))await wait(()=>q('.shot-morph-image img')?.naturalWidth,'decoded shot')
 if(name.startsWith('arc')||name.startsWith('glass')){
  const a=q('.cmd-footer .cmd-action');if(!a)throw Error('No actual Actions button')
  if(a.getAttribute('aria-expanded')==='true'){a.click();await delay(400)}
  a.click();await wait(()=>q('.pc-arc-menu[data-arc-open=true]'),'real Arc open');await delay(400)
  meta={arc:q('.pc-arc-menu')?.dataset.arcOpen,realLenses:[...document.querySelectorAll('.pc-arc-menu [data-pc-arc-optical] .pc-wxperia-warp')].filter(el=>getComputedStyle(el).filter.includes('pc-wxperia-bead')&&getComputedStyle(el.parentElement).display!=='none').length}
  a.click();await delay(400)
 }
 let prev=performance.now(),i=0
 const tick=t=>{
  fps.push(t-prev);prev=t
  if(name.startsWith('blur')){const sc=q('.ts-body');if(sc)sc.scrollTop=270+100*Math.sin(i++/11)}
  frame=requestAnimationFrame(tick)
 }
 frame=requestAnimationFrame(tick)
 if(name.startsWith('morph'))timer=setInterval(()=>q('[aria-label="Next screenshot"]')?.click(),1250)
 if(name.startsWith('arc')||name.startsWith('glass'))timer=setInterval(()=>q('.cmd-footer .cmd-action')?.click(),650)
 return {...meta,renderer}
}
window.__effectProbe={configure,resetCounters:()=>{fps=[];draws=0},snapshot:()=>{const f=fps.slice(2).sort((a,b)=>a-b);return {mode,frames:f.length,p50:f[Math.floor(f.length*.5)],p95:f[Math.floor(f.length*.95)],draws,renderer,seasonAnimations:q('.seasonal-scene')?.getAnimations({subtree:true}).length||0,blurPasses:document.querySelectorAll('[data-pc-edge-band]:not([hidden]) [data-pc-edge-sample]').length}},stop}
document.body.dataset.ready='true'
