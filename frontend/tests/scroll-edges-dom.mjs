// Isolated browser layout test: loads only the new module/style over localhost;
// no application build, native launcher, game, account or real user profile.
import {build} from 'vite'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {inflateSync} from 'node:zlib'
// A compositor screenshot, not just computed styles. Separate filter from
// opacity shading by measuring alternating bright/dark stripe contrast.
function pixels(base64){
 const png=Buffer.from(base64,'base64'),chunks=[];let w,h,bpp
 for(let i=8;i<png.length;){const n=png.readUInt32BE(i),tag=png.toString('ascii',i+4,i+8),d=png.subarray(i+8,i+8+n)
  if(tag==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);bpp=d[9]===6?4:d[9]===2?3:0;if(d[8]!==8||d[12]!==0||!bpp)throw Error('PNG fixture format')}
  if(tag==='IDAT')chunks.push(d)
  i+=n+12
 }
 const raw=inflateSync(Buffer.concat(chunks)),stride=w*bpp,out=Buffer.alloc(h*stride)
 for(let y=0;y<h;y++){const f=raw[y*(stride+1)],at=y*stride;for(let x=0;x<stride;x++){
  const a=x>=bpp?out[at+x-bpp]:0,b=y?out[at+x-stride]:0,c=y&&x>=bpp?out[at+x-stride-bpp]:0,p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c)
  const v=f===0?0:f===1?a:f===2?b:f===3?Math.floor((a+b)/2):pa<=pb&&pa<=pc?a:pb<=pc?b:c
  out[at+x]=(raw[y*(stride+1)+1+x]+v)&255
 }}
 function rgb(x,y){const i=(y*w+x)*bpp;return [...out.subarray(i,i+3)]}
 function contrast(y,left=170,right=970){let sum=0,squares=0,count=0;for(let x=left;x<right;x++){const [r,g,b]=rgb(x,y),v=(r+g+b)/3;sum+=v;squares+=v*v;count++}return Math.sqrt(Math.max(0,squares/count-(sum/count)**2))}
 return {rgb,contrast,out,w,h,bpp}
}
const src=fileURLToPath(new URL('../src/',import.meta.url))
const module=await fs.readFile(path.join(src,'scrollEdges.js'),'utf8'),css=await fs.readFile(path.join(src,'scrollEdges.css'),'utf8')
const modules=new Map(await Promise.all(['scrollEdgeLayers.js','immersiveFrames.js'].map(async name=>['/'+name,await fs.readFile(path.join(src,name),'utf8')])))
const rootPath=path.dirname(src.replace(/[\\/]$/,''))
const output=await build({root:rootPath,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry:path.join(rootPath,'tests/scroll-edge-surfaces.js'),formats:['es'],fileName:'edge-surfaces-fixture'}}})
const assets=[].concat(output).flatMap(x=>x.output),entry=assets.find(x=>x.isEntry)
const surfaces='<!doctype html><meta charset=utf-8>'+assets.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel="stylesheet" href="/fixture/'+x.fileName+'">').join('')+'<div id="app"></div><pre id="surface-result"></pre><script type=module src="/fixture/'+entry.fileName+'"></script>'
const choices=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),
 process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),
 '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let chrome
for(const exe of choices){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Installed headless Chrome/Edge required')
const html=`<!doctype html><meta charset="utf-8"><html data-motion="full" data-paused="false" data-effects-paused="false" data-transparency="on">
<link rel="stylesheet" href="/edges.css"><style>
 :root {--pc-solid-base:#25252a;--pc-solid-stage:#25252a;--pc-solid-work-base:#25252a;--pc-solid-settings:#25252a;--pc-solid-sidebar:#25252a;--pc-solid-panel:#2a2a30;font-size:16px}
 body {margin:8px;background:#25252a;color:white;font:14px sans-serif}
 #panes {display:flex;flex-wrap:wrap;gap:12px}
 .pane {width:250px;height:137px;padding:6px;overflow:auto;scrollbar-width:thin;border:1px solid #888;box-sizing:border-box}
 .row {display:block;width:100%;height:34px;background:#424249;color:white;border:1px solid #777;box-sizing:border-box}
 #test {max-width:950px}
</style><body><main id="test"><input id="q" role="combobox"><div id="panes"><div id="owner"><div class="cmd-results pane" id="cmd"></div></div><div class="other-scroll pane" id="other"></div></div></main><pre id="result">pending</pre>
<script>window.addEventListener("error",e=>{const r=document.getElementById("result");r.textContent=String(e.message);r.dataset.result="fail"});window.addEventListener("unhandledrejection",e=>{const r=document.getElementById("result");r.textContent=String(e.reason);r.dataset.result="fail"});</script>
<script type="module">
import {installScrollEdges} from '/edges.js'
const root=document.querySelector('#test'),owner=document.querySelector('#owner'),cmd=document.querySelector('#cmd'),other=document.querySelector('#other'),q=document.querySelector('#q')
const result=document.querySelector('#result'),checks=[]
const assert=(ok,label)=>{if(!ok)throw Error(label);checks.push(label)}
const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
function rows(el,n){for(let i=0;i<n;i++){const b=document.createElement('button');b.type='button';b.className='row';b.id=el.id+'-'+i;b.textContent='Row '+i;el.append(b)}}
const top=()=>cmd.hasAttribute('data-pc-edge-top'),bottom=()=>cmd.hasAttribute('data-pc-edge-bottom')
const props=(el,pseudo)=>getComputedStyle(el,pseudo),edge=which=>owner.querySelector('[data-pc-edge-band="'+which+'"]')
const noLayers=()=>!owner.querySelector('[data-pc-edge-sample]')
const localY=el=>el.getBoundingClientRect().top-cmd.getBoundingClientRect().top+cmd.scrollTop
let dispose
try{
 rows(cmd,18);rows(other,18)
 const originalHeight=cmd.scrollHeight,originalWidth=cmd.clientWidth,firstY=localY(cmd.firstElementChild),count=cmd.children.length
 const controller=new AbortController()
 dispose=installScrollEdges(root,{signal:controller.signal})
 await tick()
 assert(!top()&&bottom(),'top boundary hides only the top effect')
 assert(cmd.scrollHeight===originalHeight&&cmd.clientWidth===originalWidth&&cmd.children.length===count&&localY(cmd.firstElementChild)===firstY,'initial geometry, rows and scrollbar unchanged')
 assert(!other.hasAttribute('data-pc-scroll-edges'),'unregistered scroller never decorated')
 assert(props(edge('bottom')).pointerEvents==='none','overlay cannot intercept pointer')
 cmd.scrollTop=185;await tick()
 assert(top()&&bottom(),'both bands appear in overflowing middle')
 assert(cmd.scrollHeight===originalHeight&&cmd.scrollTop===185&&localY(cmd.firstElementChild)===firstY,'scroll geometry unchanged in middle')
 const band=Number.parseFloat(cmd.style.getPropertyValue('--pc-edge-depth'))
 assert(Math.abs(edge('top').getBoundingClientRect().top-cmd.getBoundingClientRect().top-cmd.clientTop)<1,'top band follows actual scroll viewport')
 assert(Math.abs(edge('bottom').getBoundingClientRect().bottom-cmd.getBoundingClientRect().top-cmd.clientTop-cmd.clientHeight)<1,'bottom band follows actual scroll viewport')
 if(CSS.supports('backdrop-filter','blur(1px)')&&CSS.supports('mask-image','linear-gradient(black,transparent)')){
  const steps=[...edge('top').querySelectorAll('[data-pc-edge-sample]')],radii=steps.map(n=>parseFloat(props(n).backdropFilter.match(/blur\\(([^p]+)/)?.[1]))
  assert(cmd.dataset.pcScrollEdges==='blur'&&steps.length===8&&edge('bottom').querySelectorAll('[data-pc-edge-sample]').length===8,'eight live backdrop samples per active edge')
  assert(radii.every((v,i)=>isFinite(v)&&v>0&&(!i||v>radii[i-1]))&&Math.abs(Math.hypot(...radii)-28)<.02,'computed radii grow to 28px combined sigma')
  assert(steps.every((n,i)=>props(n).maskImage.includes('linear-gradient')&&n.style.getPropertyValue('--pc-edge-stop-b')===((i+1)*12.5)+'%'),'eight distinct cumulative spatial masks')
  assert(props(steps[0]).pointerEvents==='none'&&props(edge('top'),'::after').maskImage.includes('gradient'),'wash and filters do not own hit targets')
 }
 const rect=cmd.getBoundingClientRect(),x=rect.left+cmd.clientLeft+20,y=rect.top+cmd.clientTop+7
 assert(cmd.contains(document.elementFromPoint(x,y))&&document.elementFromPoint(x,y).classList.contains('row'),'edge area still targets actual button')
 q.focus();const atTop=[...cmd.children].find(r=>r.getBoundingClientRect().bottom>rect.top+cmd.clientTop+3&&r.getBoundingClientRect().top<rect.top+cmd.clientTop+band)
 assert(!!atTop,'found actual active descendant near top')
 q.setAttribute('aria-activedescendant',atTop.id);await tick()
 const focused=atTop.getBoundingClientRect(),clearTop=edge('top')?.getBoundingClientRect().bottom??rect.top
 assert((!top()||focused.top>=clearTop-4||edge('top').hasAttribute('data-pc-edge-focus'))&&bottom(),'keyboard active descendant is scrolled clear or gets local sharp focus rescue')
 q.removeAttribute('aria-activedescendant');q.blur();await tick()
 cmd.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',clientX:x,clientY:y}));await tick()
 assert(top()&&bottom(),'hover leaves both optical edges intact')
 cmd.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}));await tick();assert(top(),'hover leave preserves edge')
 // The actual independently configured optical sigma is read from the root,
 // including explicit zero. This uses the same scheduler as production.
 document.documentElement.dataset.pcImmersiveBlurSidebarStrength='12';cmd.dataset.pcEdgeScope='sidebar';await tick()
 const sigma=which=>Math.hypot(...[...edge(which).querySelectorAll('[data-pc-edge-sample]')].map(n=>parseFloat(props(n).backdropFilter.slice(5))))
 assert(Math.abs(sigma('top')-3)<.02,'sidebar optical radius is gently scaled without changing stored preference')
 assert(Number.parseFloat(cmd.style.getPropertyValue('--pc-edge-depth'))===20,'sidebar matte covers only a short edge')
 document.documentElement.dataset.pcImmersiveBlurSettingsStrength='18';cmd.dataset.pcEdgeScope='settings';await tick()
 assert(Math.abs(sigma('top')-18*.55)<.02,'compact settings receive independently configured strength with size attenuation')
 document.documentElement.dataset.pcImmersiveBlurSettingsStrength='0';await tick()
 assert(!cmd.hasAttribute('data-pc-scroll-edges')&&noLayers(),'a zero per-surface intensity stops painting entirely')
 cmd.dataset.pcEdgeScope='content';await tick()
 assert(Math.abs(sigma('top')-28)<.02,'content retains its original strength')
 // Embedded lower-z popup inside a stacked scrollport: cut only its area
 // out of the optical pass instead of blurring menu text or clearing all.
 const menu=document.createElement('div');menu.setAttribute('data-pc-edge-exempt','');menu.style.cssText='position:absolute;z-index:1;left:8px;top:'+(cmd.scrollTop+6)+'px;width:136px;height:24px;background:#fff';menu.textContent='Menu';cmd.style.position='relative';cmd.append(menu);await tick()
 assert(edge('top').hasAttribute('data-pc-edge-focus')&&props(edge('top').querySelector('[data-pc-edge-sample]')).maskComposite.includes('subtract'),'embedded popup protected by real local exclusion')
 menu.remove();await tick()
 const editing=document.createElement('input');editing.style.cssText='position:absolute;left:8px;top:'+(cmd.scrollTop+5)+'px;width:110px;height:24px';cmd.append(editing)
 editing.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));editing.focus({preventScroll:true});await tick()
 assert(edge('top').hasAttribute('data-pc-edge-focus'),'mouse-focused editor remains sharp')
 editing.remove();await tick()
 const retained=edge('top')
 cmd.scrollTop=0;await tick()
 assert(!top()&&retained.hidden&&retained.getClientRects().length===0,'true beginning removes top paint without tearing down live band')
 cmd.scrollTop=185;await tick()
 assert(top()&&edge('top')===retained&&!retained.hidden,'same band returns without reallocating filter DOM')
 cmd.scrollTop=cmd.scrollHeight-cmd.clientHeight;await tick()
 assert(top()&&!bottom()&&cmd.scrollHeight===originalHeight,'bottom boundary hides without extending extent')
 owner.inert=true;await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'retained inert surface never decorated')
 owner.inert=false;await tick();assert(top(),'restored real surface decorates again')
 owner.setAttribute('data-pc-quick-masked','');await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'aperture paint-only surface excluded')
 owner.removeAttribute('data-pc-quick-masked');await tick();assert(top(),'aperture cleanup restores effect')
 document.documentElement.dataset.transparency='off';await tick()
 assert(cmd.dataset.pcScrollEdges==='blur'&&!noLayers(),'opaque native desktop still allows internal progressive blur')
 document.documentElement.dataset.pcContentReduceTransparency='true';await tick()
 assert(cmd.dataset.pcScrollEdges==='blur'&&!noLayers(),'in-app glass density independent of opted-in optical Gradual Blur')
 document.documentElement.dataset.pcGradualBlurEnabled='false';await tick()
 assert(!cmd.hasAttribute('data-pc-scroll-edges')&&noLayers(),'individual effect off removes dedicated rendering instead of fake fade')
 document.documentElement.dataset.pcGradualBlurEnabled='true';await tick()
 assert(cmd.dataset.pcScrollEdges==='blur'&&!noLayers(),'dedicated effect enabled restores filters')
 document.documentElement.dataset.pcContentReduceTransparency='false';await tick()
 document.documentElement.dataset.transparency='on';document.documentElement.dataset.effectsPaused='true';await tick()
 assert(cmd.dataset.pcScrollEdges==='fade'&&noLayers()&&cmd.dataset.pcEdgeFallback==='game-active','game-active explicit performance fallback')
 document.documentElement.dataset.effectsPaused='false';document.documentElement.dataset.motion='reduced';await tick()
 assert(cmd.dataset.pcScrollEdges==='blur'&&!noLayers(),'reduced motion preserves independent static blur')
 document.documentElement.dataset.paused='true';await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'native pause removes all overlays')
 document.documentElement.dataset.paused='false';document.documentElement.dataset.motion='full';await tick()
 assert(top(),'resume recalculates boundary')
 cmd.replaceChildren();rows(cmd,1);await tick()
 assert(!cmd.hasAttribute('data-pc-scroll-edges')&&cmd.scrollHeight===cmd.clientHeight,'shortened list has no false overflow or overlay')
 rows(cmd,12);cmd.scrollTop=100;await tick()
 assert(top()&&bottom(),'added rows detected without component rebuild')
 cmd.style.height='220px';await tick()
 assert(Math.abs(edge('bottom').getBoundingClientRect().bottom-cmd.getBoundingClientRect().top-cmd.clientTop-cmd.clientHeight)<1,'resize keeps exact band position')
 const panes=document.querySelector('#panes')
 for(const [id,cls] of [['library','lib-master'],['friends','friends-list'],['tasks','ts-body']]){
  const el=document.createElement('div');el.className=cls+' pane';el.id=id;rows(el,12);panes.append(el);el.scrollTop=70
 }
 await tick()
 assert(root.querySelectorAll('[data-pc-scroll-edges="blur"]').length<=2,'global blur layer budget bounded')
 assert(document.querySelector('#library').hasAttribute('data-pc-scroll-edges'),'new route surface auto-discovered')
 controller.abort();await tick()
 assert(root.querySelectorAll('[data-pc-scroll-edges]').length===0,'abort removes data/styles on every scroller')
 cmd.scrollTop=150;await tick()
 assert(!cmd.hasAttribute('data-pc-scroll-edges')&&!cmd.style.getPropertyValue('--pc-edge-depth'),'disposed listeners cannot recreate effect')
 result.textContent=JSON.stringify({result:'PASS',checks:checks.length,measurements:{scrollHeight:originalHeight,clientWidth:originalWidth,clientHeight:cmd.clientHeight}})
 result.dataset.result='pass'
}catch(e){result.textContent=JSON.stringify({result:'FAIL',checks,e:String(e.stack||e)});result.dataset.result='fail';dispose?.()}
</script></body></html>`
const pixelFixture=`<!doctype html><meta charset=utf-8><html data-transparency="off" data-pc-content-reduce-transparency="false" data-motion="off" data-theme="dark" data-pc-immersive-blur-depth="80" data-pc-immersive-blur-strength="28"><link rel="stylesheet" href="/edges.css"><style>
html,body{margin:0;background:#111;--pc-solid-base:#111}
#frame{position:absolute;inset:10px;width:1120px;height:720px}
#port{position:absolute;inset:0;overflow:auto;scrollbar-width:none}
#stripes{height:1600px;background:repeating-linear-gradient(90deg, #fff 0px, #fff 4px, #080808 4px, #080808 8px)}
#menu{position:absolute;z-index:1;top:302px;left:30px;width:80px;height:24px;background:repeating-linear-gradient(90deg,#fff 0px,#fff 4px,#080808 4px,#080808 8px)}
header,footer{position:absolute;inset-inline:0;z-index:7;color:white;pointer-events:none}
header{height:100px;top:0}footer{height:44px;bottom:0}
button{pointer-events:auto;border:0;background:rgb(16,221,122);position:absolute;left:8px;top:12px;width:40px;height:24px;padding:0}
</style><main id="frame" data-pc-immersive-frame><div id="port" data-pc-immersive-scroll><div id="stripes"></div><div id="menu" data-pc-edge-exempt role="menu" aria-label="Sample menu"></div></div><header data-pc-immersive-top><button aria-label="Real action"></button></header><footer data-pc-immersive-bottom></footer></main><script type=module>
import {installScrollEdges} from '/edges.js';installScrollEdges(document.querySelector('#frame'));const p=document.querySelector('#port');p.scrollTop=270;
requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{window.ready=true})))
</script>`
const onlyViews=process.argv.includes('--surfaces-only'),trimOnly=process.argv.includes('--trim-only')
const server=createServer((req,res)=>{
 const asset=assets.find(x=>'/fixture/'+x.fileName===req.url)
 const [type,body]=asset?[asset.fileName.endsWith('.css')?'text/css':'text/javascript',asset.code||asset.source]:req.url==='/surfaces'?['text/html',surfaces]:req.url==='/pixels'?['text/html',pixelFixture]:modules.has(req.url)?['text/javascript',modules.get(req.url)]:req.url==='/edges.js'?['text/javascript',module]:req.url==='/edges.css'?['text/css',css]:['text/html',html]
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(body)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-scroll-edge-dom-'))
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let child,ws
try{
 child=spawn(chrome,['--headless=new',...(trimOnly?['--enable-gpu','--use-angle=d3d11']:[]),'--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions',
   '--user-data-dir='+dir,'--window-size=1000,800','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','about:blank'],{stdio:'ignore',windowsHide:true})
 let port
 for(let n=0;n<100;n++){try{port=Number((await fs.readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);if(port)break}catch{}await sleep(50)}
 if(!port)throw Error('Isolated Chromium did not become ready')
 let target
 for(let n=0;n<60;n++){try{target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page'&&x.url==='about:blank');if(target?.webSocketDebuggerUrl)break}catch{}await sleep(50)}
 if(!target)throw Error('Fixture page not available')
 ws=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})})
 let id=0;const pending=new Map()
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)})
 const send=(method,params={})=>new Promise((resolve,reject)=>{const current=++id,timer=setTimeout(()=>{pending.delete(current);reject(Error('CDP timeout'))},5000);pending.set(current,{resolve,reject,timer});ws.send(JSON.stringify({id:current,method,params}))})
 // Test the GPU-capable branch in this isolated page only; the actual
 // workstation prefers reduced transparency. Never change OS preferences.
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'},{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]})
 // A foreground test target is necessary for real keyboard focusin events.
 await send('Emulation.setFocusEmulationEnabled',{enabled:true})
 // Use the same browser, but make each view the active top-level document.
 // A background/nested test iframe does not model a focused native window.
 for(const [route,resultId] of trimOnly?[]:[...(onlyViews?[]:[['/','result']]),...(process.argv.includes('--layers-only')?[]:[['/surfaces','surface-result']])]){
  await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+route})
  let state
  for(let n=0;n<200;n++){
   const r=await send('Runtime.evaluate',{expression:"JSON.stringify({result:document.getElementById('"+resultId+"')?.dataset.result,value:document.getElementById('"+resultId+"')?.textContent})",returnByValue:true})
   state=JSON.parse(r.result.value)
   if(state.result)break
   await sleep(50)
  }
  if(state?.result!=='pass')throw Error(state?.value||'Unfinished browser fixture')
  console.log(resultId==='surface-result'?'PASS: '+JSON.parse(state.value).length+' real Command/Tasks assertions':state.value)
 }
 if(!onlyViews){
  await send('Emulation.setDeviceMetricsOverride',{width:1140,height:740,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/pixels'})
  let ready=false
  for(let n=0;n<100;n++){ready=(await send('Runtime.evaluate',{expression:'window.ready===true',returnByValue:true})).result.value;if(ready)break;await sleep(50)}
  if(!ready)throw Error('pixel fixture not ready')
  const measure=async()=>JSON.parse((await send('Runtime.evaluate',{expression:"JSON.stringify({top:document.querySelector('[data-pc-edge-band=top]').getBoundingClientRect().height,bottom:document.querySelector('[data-pc-edge-band=bottom]').getBoundingClientRect().height,radii:[...document.querySelectorAll('[data-pc-edge-band=top] i')].map(e=>parseFloat(getComputedStyle(e).backdropFilter.slice(5)))})",returnByValue:true})).result.value)
  const geometry=await measure()
  if(geometry.top!==180||geometry.bottom!==124||geometry.radii.length!==8||Math.abs(Math.hypot(...geometry.radii)-28)>.02)throw Error('pixel fixture geometry: '+JSON.stringify(geometry))
  const pic=pixels((await send('Page.captureScreenshot',{format:'png',fromSurface:true})).data)
  const samples={near:pic.contrast(50),strong:pic.contrast(100),soft:pic.contrast(152),center:pic.contrast(350),bottom:pic.contrast(706),control:pic.rgb(30,34),menu:pic.contrast(54,50,106)}
  if(samples.near>samples.center*.25||samples.strong>samples.center*.5||samples.soft<=samples.near+4||samples.center<90||samples.bottom>samples.center*.25||samples.control.join()!=='16,221,122'||samples.menu<90)throw Error('pixel blur/contrast: '+JSON.stringify(samples))
  // Changing the actual root preference changes both geometry and sigma.
  await send('Runtime.evaluate',{expression:"document.documentElement.dataset.pcImmersiveBlurDepth='100';document.documentElement.dataset.pcImmersiveBlurStrength='32';new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",awaitPromise:true})
  const changed=await measure()
  if(changed.top!==200||changed.bottom!==144||Math.abs(Math.hypot(...changed.radii)-32)>.02)throw Error('live parameter update: '+JSON.stringify(changed))
  console.log('PASS: actual 1140x740 progressive pixels under sharp controls '+JSON.stringify({samples,geometry,changed}))
  // Compare the same live compositor frame with the original full-band
  // filters and the cropped filters. High-frequency horizontal/vertical
  // checkerboards expose differences near the new sampling boundaries.
  const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value
  const settle="new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))"
  const legacyCSS='[data-pc-edge-sample]{inset:0!important;--pc-edge-sample-top:0px!important;--pc-edge-mask:linear-gradient(var(--pc-edge-dir),transparent calc(var(--pc-edge-stop-a) * var(--pc-edge-ramp,1)),#000 calc(var(--pc-edge-stop-b) * var(--pc-edge-ramp,1)))!important}'
  const compare=async (name,setup)=>{
   await evaluate(setup+';'+settle)
   await sleep(120)
   const area=await evaluate("(()=>{const a=[...document.querySelectorAll('[data-pc-edge-band]:not([hidden])')];let full=0,actual=0;for(const b of a){const r=b.getBoundingClientRect(),steps=[...b.querySelectorAll('i')];full+=r.width*r.height*steps.length;for(const i of steps){const z=i.getBoundingClientRect();actual+=z.width*z.height}}return {full,actual}})()")
   const optimized=pixels((await send('Page.captureScreenshot',{format:'png',fromSurface:true})).data)
   await evaluate("(()=>{const s=document.createElement('style');s.id='old-full-band';s.textContent="+JSON.stringify(legacyCSS)+";document.head.append(s)})();"+settle)
   const old=pixels((await send('Page.captureScreenshot',{format:'png',fromSurface:true})).data)
   await evaluate("document.getElementById('old-full-band').remove();"+settle)
   if(optimized.w!==old.w||optimized.h!==old.h)throw Error('Pixel frame mismatch')
   const hist=new Uint32Array(256);let sum=0,square=0,max=0,n=0
   for(let i=0;i<old.out.length;i++)if(i%old.bpp<3){const delta=Math.abs(optimized.out[i]-old.out[i]);hist[delta]++;sum+=delta;square+=delta*delta;max=Math.max(max,delta);n++}
   const percentile=p=>{let count=0;for(let i=0;i<256;i++){count+=hist[i];if(count>=n*p)return i}return 255}
   const result={name,areaReduction:Math.round((1-area.actual/area.full)*1000)/10,mean:sum/n,rmse:Math.sqrt(square/n),p99:percentile(.99),p999:percentile(.999),max,over2:1-(hist[0]+hist[1]+hist[2])/n}
   console.log('Full vs trimmed optical frame '+JSON.stringify(result))
   if(result.areaReduction<5||result.mean>.26||result.p99>2||result.p999>5||result.over2>.008)throw Error('Trim changes optical pixels: '+JSON.stringify(result))
  }
  await compare('dark 28px both edge cutouts',`document.documentElement.dataset.pcImmersiveBlurDepth='80';document.documentElement.dataset.pcImmersiveBlurStrength='28';document.querySelector('#port').scrollTop=270;document.querySelector('#stripes').style.background='repeating-conic-gradient(#fff 0 25%,#080808 0 50%) 0 0/14px 14px';(()=>{const m=document.querySelector('#menu').cloneNode();m.id='bottom-menu';m.style.top='944px';document.querySelector('#port').append(m)})()`)
  await compare('light 32px deeper both edges',`document.documentElement.dataset.theme='light';document.documentElement.dataset.pcImmersiveBlurDepth='100';document.documentElement.dataset.pcImmersiveBlurStrength='32';document.documentElement.style.setProperty('--pc-solid-base','#eee');document.querySelector('#stripes').style.background='repeating-conic-gradient(#fff 0 25%,#444 0 50%) 0 0/22px 22px';document.querySelector('#port').scrollTop=300;document.querySelector('#menu').style.top='332px';document.querySelector('#bottom-menu').style.top='974px'`)
  await compare('partial reveal preserves focus hole and mask',`document.documentElement.dataset.pcImmersiveBlurDepth='64';document.documentElement.dataset.pcImmersiveBlurStrength='24';document.querySelector('#port').scrollTop=32;document.querySelector('#menu').style.top='64px';document.querySelector('#bottom-menu').style.top='706px';document.querySelector('#stripes').style.background='repeating-conic-gradient(#eee 0 25%,#111 0 50%) 0 0/10px 10px'`)

 }
 await send('Browser.close').catch(()=>{})
}finally{
 ws?.close()
 if(child&&child.exitCode===null&&child.signalCode===null){
  const exited=once(child,'exit');child.kill();await exited.catch(()=>{})
 }
 server.close()
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('pc-scroll-edge-dom-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
}
