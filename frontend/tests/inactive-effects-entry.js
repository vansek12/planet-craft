// Real renderer components, synthetic source art only, no user game process.
import {createApp,h,ref,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import ShotMorphViewer from '../src/ShotMorphViewer.vue'
import SeasonalScene from '../src/SeasonalScene.vue'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
const delay=ms=>new Promise(r=>setTimeout(r,ms)),checks=[],metrics={},root=document.documentElement,host=document.querySelector('#app')
host.style.cssText='position:fixed;inset:20px;width:840px;height:530px'
root.dataset.theme='dark';root.dataset.motion='full';root.dataset.motionLevel='max';root.dataset.paused='false';root.dataset.effectsPaused='false';root.dataset.pcInactive='false'
const origin=matchMedia.bind(window),reduced=new EventTarget();reduced.matches=false
window.matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?reduced:origin(query)
const q=s=>document.querySelector(s),wait=async(f,label)=>{for(let i=0;i<200;i++){const x=f();if(x)return x;await delay(20)}throw Error('Missing '+label)}
const check=(n,ok)=>{if(!ok)throw Error(n);checks.push(n)}
let rafCount=0,drawCount=0;const raf=window.requestAnimationFrame.bind(window),draw=WebGL2RenderingContext.prototype.drawArrays
window.requestAnimationFrame=cb=>raf(t=>{rafCount++;cb(t)})
WebGL2RenderingContext.prototype.drawArrays=function(...args){drawCount++;return draw.apply(this,args)}
const pixels=c=>c.width*c.height
async function run(){
 const builds=[{id:'perf-sample',name:'Synthetic build',meta:'Fabric · 1.21.4',relative:'5 min',lastPlayed:120,launchPhase:'idle'}]
 const app=createApp({render:()=>h(CommandSurface,{fitReady:true,builds,lookup:async()=>[]})})
 app.mount(host);const art=await wait(()=>q('[data-halftone-renderer=gpu]'),'GPU card');await delay(500)
 const start=drawCount;await delay(300);check('active actual Dither draws',drawCount>start)
 root.dataset.pcInactive='true';const still=await wait(()=>q('[data-halftone-renderer=static]'),'inactive static art');await delay(100)
 const before=[rafCount,drawCount];await delay(280)
 const visible=[...still.querySelectorAll('canvas')].find(x=>getComputedStyle(x).display!=='none')
 metrics.dither={raf:rafCount-before[0],draw:drawCount-before[1],gpuBacking:pixels(still.querySelector('canvas')),staticBacking:pixels(visible)}
 check('inactive Dither remains visible static with zero background RAF/draw, GPU backing released',metrics.dither.raf===0&&metrics.dither.draw===0&&metrics.dither.gpuBacking===1&&metrics.dither.staticBacking>100)
 root.dataset.pcInactive='false';await wait(()=>q('[data-halftone-renderer=gpu]'),'refocus GPU');const resumed=drawCount;await delay(300)
 check('refocus resumes one real renderer',drawCount>resumed);app.unmount()
 const make=(name,color)=>{const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,640,480);return {name,data_url:c.toDataURL('image/png')}}
 const shots=[make('a.png','#789abc'),make('b.png','#cba987')],shot=ref(shots[0])
 const viewer=createApp({render:()=>h(ShotMorphViewer,{shot:shot.value,items:shots,lang:'en',motion:'full',onSelect:v=>shot.value=v})})
 viewer.mount(host);await wait(()=>q('.shot-morph-image img')?.naturalWidth,'decoded shot');q('[aria-label="Next screenshot"]').click()
 const canvas=await wait(()=>q('.shot-morph-image[data-shot-mode=melt] canvas'),'animated morph')
 root.dataset.pcInactive='true';await wait(()=>q('.shot-morph-image[data-shot-mode=static] img')?.getAttribute('src')===shots[1].data_url,'inactive snap')
 await delay(120);const a=rafCount;await delay(250)
 check('inactive morph settles to requested native image and releases backing',pixels(canvas)===1&&rafCount-a===0)
 viewer.unmount()
 root.dataset.pcInactive='false';const seasonal=createApp({render:()=>h(SeasonalScene,{animated:true})});seasonal.mount(host);await nextTick()
 check('active Seasonal animations remain present',q('.seasonal-scene').getAnimations({subtree:true}).length===14)
 root.dataset.pcInactive='true';await delay(80)
 check('inactive Seasonal cancels decorative CSS animations, static particles remain',q('.seasonal-scene').getAnimations({subtree:true}).length===0&&q('.scene-particle').getClientRects().length>0)
 root.dataset.pcInactive='false';await delay(80)
 check('refocused Seasonal resumes original appearance',q('.seasonal-scene').getAnimations({subtree:true}).length===14)
 seasonal.unmount();return [...checks,JSON.stringify(metrics)]
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))
