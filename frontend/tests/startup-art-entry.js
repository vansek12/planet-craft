// Real CommandSurface Dither startup gate. All builds/images are synthetic.
// The optional baseline runner substitutes only the frozen previous SFC.
import {createApp,h,ref,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
const delay=ms=>new Promise(r=>setTimeout(r,ms)),checks=[],metrics={},root=document.documentElement,host=document.querySelector('#app')
host.style.cssText='position:fixed;inset:20px;width:840px;height:530px'
Object.assign(root.dataset,{theme:'dark',motion:'full',motionLevel:'max',paused:'false',effectsPaused:'false',pcInactive:'false',pcDither:'on',pcStartupArtPending:'true'})
const originalMatch=matchMedia.bind(window),reduced=new EventTarget();reduced.matches=false
window.matchMedia=query=>query==='(prefers-reduced-motion: reduce)'?reduced:originalMatch(query)
const q=s=>document.querySelector(s),wait=async(f,label)=>{for(let i=0;i<200;i++){const x=f();if(x)return x;await delay(20)}throw Error('Missing '+label)}
const check=(n,ok)=>{if(!ok)throw Error(n);checks.push(n)}
const stat={context:0,contextMs:0,compile:0,compileMs:0,link:0,linkMs:0,queries:0,queryMs:0,staticWrites:0}
const original=HTMLCanvasElement.prototype.getContext
HTMLCanvasElement.prototype.getContext=function(type,...args){
 const measured=type==='webgl2'&&this.classList.contains('pc-halftone-gpu'),t=performance.now()
 if(measured)stat.context++
 try{return original.call(this,type,...args)}finally{if(measured)stat.contextMs+=performance.now()-t}
}
for(const [method,count,time] of [['compileShader','compile','compileMs'],['linkProgram','link','linkMs'],['getProgramParameter','queries','queryMs'],['getShaderParameter','queries','queryMs']]){
 const old=WebGL2RenderingContext.prototype[method]
 WebGL2RenderingContext.prototype[method]=function(...args){const measured=this.canvas?.classList.contains('pc-halftone-gpu'),t=performance.now();if(measured)stat[count]++;try{return old.apply(this,args)}finally{if(measured)stat[time]+=performance.now()-t}}
}
const put=CanvasRenderingContext2D.prototype.putImageData
CanvasRenderingContext2D.prototype.putImageData=function(...args){if(this.canvas?.classList.contains('pc-halftone-still'))stat.staticWrites++;return put.apply(this,args)}
// Hold a single requested idle callback to test its real cancellation path;
// other browser work still uses its native requestIdleCallback.
let hold=false,serial=0;const queued=new Map(),idle=window.requestIdleCallback?.bind(window),cancel=window.cancelIdleCallback?.bind(window)
window.requestIdleCallback=(cb,opts)=>{if(!hold&&idle)return idle(cb,opts);const id=--serial;queued.set(id,cb);return id}
window.cancelIdleCallback=id=>id<0?queued.delete(id):cancel?.(id)
const builds=[{id:'perf-sample',name:'Synthetic build',meta:'Fabric · 1.21.4',relative:'5 min',lastPlayed:120,launchPhase:'idle'}]
function mount(ready){const app=createApp({render:()=>h(CommandSurface,{fitReady:ready.value,builds,lookup:async()=>[]})});app.mount(host);return app}
async function run(){
 const ready=ref(false),app=mount(ready);await nextTick();await delay(80)
 const begin=performance.now();ready.value=true;await nextTick()
 metrics.fitReadyMs=performance.now()-begin;metrics.atFunctional={...stat}
 if(location.hash==='#startup-art-baseline'){
  check('previous fitReady watcher synchronously created and linked real GL programs before usable frame',stat.context>0&&stat.compile>=4&&stat.link>=2)
  app.unmount();return [...checks,JSON.stringify(metrics)]
 }
 check('functional fitReady transition allocated neither GPU nor CPU artwork before native presentation',stat.context===0&&stat.compile===0&&stat.staticWrites===0)
 await delay(100)
 check('pending native marker remains cold, actual card content remains usable',stat.context===0&&stat.staticWrites===0&&q('.resume-play')&&q('[data-halftone-mode=hidden]'))
 root.dataset.pcInactive='true';root.dataset.pcStartupArtPending='false'
 const still=await wait(()=>q('[data-halftone-renderer=static]'),'real inactive static art')
 check('presented nonforeground retains actual static artwork, no GL initialization',stat.context===0&&stat.staticWrites>=1&&still.querySelector('.pc-halftone-gpu').width===1)
 hold=true;root.dataset.pcInactive='false'
 await wait(()=>queued.size===1,'one deferred real warmup')
 check('becoming active requests one idle warmup but no synchronous GPU context or program',stat.context===0&&queued.size===1&&q('[data-halftone-renderer=static]'))
 const stale=[...queued.values()][0]
 root.dataset.pcInactive='true';await wait(()=>queued.size===0,'inactive cancellation')
 stale();await delay(40)
 check('canceled obsolete callback cannot initialize GPU while inactive',stat.context===0&&stat.compile===0&&q('[data-halftone-renderer=static]'))
 hold=false;root.dataset.pcInactive='false'
 const gpu=await wait(()=>q('[data-halftone-renderer=gpu]'),'idle actual GPU frame')
 check('real active idle initializes shader programs, displays original animated canvas',stat.context===1&&stat.compile>=4&&stat.link===2&&gpu.querySelector('.pc-halftone-gpu').width>1)
 metrics.afterPresented={...stat}
 app.unmount();await nextTick()
 // A never-presented/new card can unmount or disable before the warmup.
 root.dataset.pcStartupArtPending='true';root.dataset.pcInactive='false';hold=true
 const secondReady=ref(true),second=mount(secondReady);await nextTick();await delay(30);const before=stat.compile
 root.dataset.pcStartupArtPending='false';await wait(()=>queued.size===1,'new active first warmup')
 check('active cold ready waits with neutral material, no fake static flash or extra compile',stat.compile===before&&q('[data-halftone-renderer=none]'))
 const orphan=[...queued.values()][0]
 root.dataset.pcDither='off';await wait(()=>queued.size===0,'effect off cancellation');orphan();await delay(30)
 check('disabling during deferred initialization releases pending work',stat.compile===before&&q('[data-halftone-mode=hidden]'))
 root.dataset.pcDither='on';await wait(()=>queued.size===1,'rescheduled once')
 const removed=[...queued.values()][0];second.unmount();await nextTick();removed();await delay(40)
 check('unmount cancels warmup and stale callback cannot create GPU resources',queued.size===0&&stat.compile===before)
 return [...checks,JSON.stringify(metrics)]
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack,checks,metrics})}))
