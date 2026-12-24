// Isolated real components, synthetic images/instances only. Counts actual
// browser callbacks, GL submissions, Canvas writes/allocations/backing pixels.
// This is not a hardware GPU utilization or native DWM benchmark.
import {createApp,h,ref,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import ShotMorphViewer from '../src/ShotMorphViewer.vue'
import GlassLens from '../src/GlassLens.vue'
import SeasonalScene from '../src/SeasonalScene.vue'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
const stats={},checks=[],metrics={}
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const wait=async(f,label)=>{for(let i=0;i<200;i++){const value=f();if(value)return value;await delay(20)}throw Error('Timeout: '+label)}
const q=s=>document.querySelector(s),count=k=>stats[k]=(stats[k]||0)+1
const read=()=>({...stats}),delta=(before,k)=>(stats[k]||0)-(before[k]||0)
const check=(name,value)=>{if(!value)throw Error(name);checks.push(name)}
const raf=window.requestAnimationFrame.bind(window)
window.requestAnimationFrame=cb=>raf(t=>{count('raf');cb(t)})
function instrument(proto,method,counter){
 const original=proto?.[method];if(typeof original==='function')proto[method]=function(...args){count(counter);return original.apply(this,args)}
}
instrument(WebGL2RenderingContext.prototype,'drawArrays','ditherDraw')
for(const method of ['uniform1f','uniform1i','uniform2f','uniform2i','uniform3fv','uniform4fv'])instrument(WebGL2RenderingContext.prototype,method,'ditherUniform')
instrument(CanvasRenderingContext2D.prototype,'putImageData','writes')
instrument(CanvasRenderingContext2D.prototype,'createImageData','imageAlloc')
instrument(HTMLCanvasElement.prototype,'toDataURL','encodes')
instrument(WebGLRenderingContext.prototype,'createTexture','shotTexCreate')
instrument(WebGLRenderingContext.prototype,'deleteTexture','shotTexDelete')
const root=document.documentElement,host=q('#app')
host.className='pc-shell shell in-command';host.style.cssText='width:840px;height:530px;position:relative'
root.dataset.theme='dark';root.dataset.motion='full';root.dataset.pcDither='on';root.dataset.pcMorphImageEnabled='true';root.dataset.paused='false';root.dataset.effectsPaused='false'
const origin=matchMedia.bind(window),reduced=new EventTarget();reduced.matches=false
window.matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?reduced:origin(query)
function canvasPixels(node){return node.width*node.height}
async function run(){
 const builds=[{id:'perf-sample',name:'Synthetic build',meta:'Fabric · 1.21.4',relative:'5 min',lastPlayed:120,launchPhase:'idle'}]
 const app=createApp({render:()=>h(CommandSurface,{fitReady:true,builds,lookup:async()=>[]})})
 app.mount(host)
 await wait(()=>q('[data-halftone-renderer="gpu"]'),'real GPU Home')
 await delay(700)
 const a=read(),start=performance.now();await delay(2000)
 const seconds=(performance.now()-start)/1000,painted=delta(a,'ditherDraw')/2
 check('actual active Dither produced real frames',painted>15)
 metrics.active={seconds:+seconds.toFixed(3),paints:painted,paintsPerSecond:+(painted/seconds).toFixed(2),raf:delta(a,'raf'),rafPerPaint:+(delta(a,'raf')/painted).toFixed(3),uniforms:delta(a,'ditherUniform'),uniformsPerPaint:+(delta(a,'ditherUniform')/painted).toFixed(3)}
 root.dataset.effectsPaused='true'
 const staticArt=await wait(()=>q('[data-halftone-renderer="static"]'),'game-paused real static Home')
 const still=[...staticArt.querySelectorAll('canvas')].find(x=>getComputedStyle(x).display!=='none')
 const pixelsBefore=still.getContext('2d').getImageData(0,0,still.width,still.height).data
 const b=read()
 for(let i=0;i<10;i++){root.style.setProperty('--pc-perf-unrelated',String(i));await delay(75)}
 const pixelsAfter=still.getContext('2d').getImageData(0,0,still.width,still.height).data
 metrics.static={unrelatedMutations:10,writes:delta(b,'writes'),imageAlloc:delta(b,'imageAlloc'),gpuDraw:delta(b,'ditherDraw'),gpuBackingPixels:canvasPixels(staticArt.querySelector('canvas')),visibleStaticPixels:canvasPixels(still)}
 check('static field unchanged by unrelated style writes',pixelsAfter.every((v,i)=>i%4!==3||v===pixelsBefore[i]))
 root.style.setProperty('--pc-halftone-accent','#ec7439')
 const c=read();await wait(()=>delta(c,'writes')>0,'real accent invalidated static pixels')
 check('legitimate paint change still applies',delta(c,'writes')>0)
 await delay(80);const d=read();await delay(250)
 metrics.static.quietGameRAF=delta(d,'raf')
 check('static/game has no perpetual GPU frames and only visible 2D backing',delta(d,'ditherDraw')===0&&delta(d,'writes')===0&&delta(d,'raf')===0&&metrics.static.gpuBackingPixels===1)
 root.dataset.paused='true';await wait(()=>q('[data-halftone-mode="hidden"]'),'hide')
 await delay(60);const e=read();await delay(200)
 metrics.static.hiddenBackingPixels=[...q('[data-halftone-mode="hidden"]').querySelectorAll('canvas')].map(canvasPixels);metrics.static.quietHiddenRAF=delta(e,'raf')
 check('hidden Dither stops paint and releases both backing stores',delta(e,'ditherDraw')===0&&delta(e,'writes')===0&&delta(e,'raf')===0&&metrics.static.hiddenBackingPixels.every(x=>x===1))
 app.unmount()
 root.dataset.paused='false';root.dataset.effectsPaused='false'
 function make(name,color){
  const c=document.createElement('canvas');c.width=1920;c.height=1080
  const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,c.width,c.height)
  ctx.fillStyle='#eeeeee';ctx.fillRect(80,80,400,280)
  const data_url=c.toDataURL('image/jpeg',.9);c.width=c.height=1;return {name,data_url}
 }
 const shots=[make('A.png','#aa3322'),make('B.png','#3366aa'),make('C.png','#44aa66')],shot=ref(shots[0]),paused=ref(false)
 const viewer=createApp({render:()=>h(ShotMorphViewer,{shot:shot.value,items:shots,paused:paused.value,motion:'full',lang:'en',onSelect:v=>shot.value=v})})
 viewer.mount(host);await wait(()=>q('.shot-morph-image img')?.naturalWidth,'decoded screenshot')
 const sb=read();q('[aria-label="Next screenshot"]').click()
 const sc=await wait(()=>q('.shot-morph-image[data-shot-mode="melt"] canvas'),'actual Next melt')
 const activePixels=canvasPixels(sc)
 await wait(()=>q('.shot-morph-image[data-shot-mode="static"] img')?.getAttribute('src')===shots[1].data_url,'settled actual next screenshot')
 metrics.morph={activeBackingPixels:activePixels,idleBackingPixels:canvasPixels(sc),rgbaIdleBytesMinimum:canvasPixels(sc)*4,createdTextures:delta(sb,'shotTexCreate'),deletedTextures:delta(sb,'shotTexDelete')}
 check('real Next preserves native image, releases hidden backing and stops draw',q('.shot-morph-image[data-shot-mode="static"] img').naturalWidth===1920&&metrics.morph.idleBackingPixels===1)
 q('[aria-label="Next screenshot"]').click();await wait(()=>q('.shot-morph-image[data-shot-mode="melt"]'),'second melt after idle reset')
 root.dataset.effectsPaused='true';await wait(()=>q('.shot-morph-image[data-shot-mode="static"]'),'root game pause settles active image')
 metrics.morph.pausedBackingPixels=canvasPixels(sc)
 await delay(80);const mb=read();await delay(220);metrics.morph.quietGameRAF=delta(mb,'raf')
 check('root pause snaps current requested shot, releases GPU backing and stops frame callbacks',q('.shot-morph-image img').getAttribute('src')===shots[2].data_url&&metrics.morph.pausedBackingPixels===1&&metrics.morph.quietGameRAF===0)
 root.dataset.effectsPaused='false'
 viewer.unmount()
 const glassHost=ref(true)
 const glassApp=createApp({render:()=>glassHost.value?h(GlassLens,{shared:true}):null})
 const g0=read();glassApp.mount(host);await wait(()=>q('svg.glass-defs[data-pc-glass-ready=true]'),'shared optical SVG defs')
 const g1=read();await delay(350)
 metrics.glass={initialMapEncodes:delta(g0,'encodes'),idleFrames:delta(g1,'raf'),idleMapWrites:delta(g1,'writes')}
 glassHost.value=false;await nextTick();glassHost.value=true;await nextTick();await wait(()=>q('svg.glass-defs[data-pc-glass-ready=true]'),'cached maps')
 metrics.glass.remountEncodes=delta(g1,'encodes')
 check('glass cached maps, no idle JS rendering',metrics.glass.initialMapEncodes===3&&metrics.glass.idleMapWrites===0&&metrics.glass.remountEncodes===0)
 glassApp.unmount()
 const seasonal=createApp({render:()=>h(SeasonalScene,{animated:true})})
 seasonal.mount(host);await nextTick();const z=read();await delay(400)
 metrics.seasonal={animations:q('.seasonal-scene').getAnimations({subtree:true}).length,jsFrames:delta(z,'raf'),canvasWrites:delta(z,'writes')}
 check('seasonal effect uses CSS only',metrics.seasonal.jsFrames===0&&metrics.seasonal.canvasWrites===0)
 seasonal.unmount()
 return [...checks,JSON.stringify(metrics)]
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))