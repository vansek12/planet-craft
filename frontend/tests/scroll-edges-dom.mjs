// Isolated browser layout test: loads only the new module/style over localhost;
// no application build, native launcher, game, account or real user profile.
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
const src=fileURLToPath(new URL('../src/',import.meta.url))
const module=await fs.readFile(path.join(src,'scrollEdges.js'),'utf8'),css=await fs.readFile(path.join(src,'scrollEdges.css'),'utf8')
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
const props=(el,pseudo)=>getComputedStyle(el,pseudo)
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
 assert(props(cmd,'::after').pointerEvents==='none','overlay cannot intercept pointer')
 cmd.scrollTop=185;await tick()
 assert(top()&&bottom(),'both bands appear in overflowing middle')
 assert(cmd.scrollHeight===originalHeight&&cmd.scrollTop===185&&localY(cmd.firstElementChild)===firstY,'scroll geometry unchanged in middle')
 const band=Number.parseFloat(cmd.style.getPropertyValue('--pc-edge-depth'))
 assert(Number.parseFloat(props(cmd,'::before').top)===cmd.scrollTop,'top band follows actual scroll viewport')
 assert(Number.parseFloat(props(cmd,'::after').top)===cmd.scrollTop+cmd.clientHeight-band,'bottom band follows actual scroll viewport')
 if(CSS.supports('backdrop-filter','blur(1px)')&&CSS.supports('mask-image','linear-gradient(black,transparent)')){
  assert(cmd.dataset.pcScrollEdges==='blur'&&props(cmd,'::before').backdropFilter.includes('blur')&&props(cmd,'::before').maskImage.includes('linear-gradient'),'actual computed masked backdrop blur: '+JSON.stringify({mode:cmd.dataset.pcScrollEdges,motion:document.documentElement.dataset.motion,hidden:document.hidden,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,contrast:matchMedia('(forced-colors: active)').matches,transparency:matchMedia('(prefers-reduced-transparency: reduce)').matches,dpr:devicePixelRatio,filter:props(cmd,'::before').backdropFilter,mask:props(cmd,'::before').maskImage}))
 }
 const rect=cmd.getBoundingClientRect(),x=rect.left+cmd.clientLeft+20,y=rect.top+cmd.clientTop+7
 assert(cmd.contains(document.elementFromPoint(x,y))&&document.elementFromPoint(x,y).classList.contains('row'),'edge area still targets actual button')
 q.focus();const atTop=[...cmd.children].find(r=>r.getBoundingClientRect().bottom>rect.top+cmd.clientTop+3&&r.getBoundingClientRect().top<rect.top+cmd.clientTop+band)
 assert(!!atTop,'found actual active descendant near top')
 q.setAttribute('aria-activedescendant',atTop.id);await tick()
 assert(!top()&&bottom(),'external combobox active descendant stays crisp')
 q.removeAttribute('aria-activedescendant');q.blur();await tick()
 cmd.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',clientX:x,clientY:y}));await tick()
 assert(!top()&&bottom(),'hover does not obscure actionable edge row')
 cmd.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}));await tick();assert(top(),'hover leave restores edge')
 cmd.scrollTop=cmd.scrollHeight-cmd.clientHeight;await tick()
 assert(top()&&!bottom()&&cmd.scrollHeight===originalHeight,'bottom boundary hides without extending extent')
 owner.inert=true;await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'retained inert surface never decorated')
 owner.inert=false;await tick();assert(top(),'restored real surface decorates again')
 owner.setAttribute('data-pc-quick-masked','');await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'aperture paint-only surface excluded')
 owner.removeAttribute('data-pc-quick-masked');await tick();assert(top(),'aperture cleanup restores effect')
 document.documentElement.dataset.transparency='off';await tick()
 assert(cmd.dataset.pcScrollEdges==='fade'&&props(cmd,'::before').backdropFilter==='none','opaque transparency preference static fallback')
 document.documentElement.dataset.transparency='on';document.documentElement.dataset.effectsPaused='true';await tick()
 assert(cmd.dataset.pcScrollEdges==='fade'&&props(cmd,'::before').backdropFilter==='none','game-active static fallback')
 document.documentElement.dataset.effectsPaused='false';document.documentElement.dataset.motion='reduced';await tick()
 assert(cmd.dataset.pcScrollEdges==='fade'&&props(cmd,'::before').backdropFilter==='none','reduced motion static fallback')
 document.documentElement.dataset.paused='true';await tick();assert(!cmd.hasAttribute('data-pc-scroll-edges'),'native pause removes all overlays')
 document.documentElement.dataset.paused='false';document.documentElement.dataset.motion='full';await tick()
 assert(top(),'resume recalculates boundary')
 cmd.replaceChildren();rows(cmd,1);await tick()
 assert(!cmd.hasAttribute('data-pc-scroll-edges')&&cmd.scrollHeight===cmd.clientHeight,'shortened list has no false overflow or overlay')
 rows(cmd,12);cmd.scrollTop=100;await tick()
 assert(top()&&bottom(),'added rows detected without component rebuild')
 cmd.style.height='220px';await tick()
 assert(Number.parseFloat(props(cmd,'::after').top)===cmd.scrollTop+cmd.clientHeight-Number.parseFloat(cmd.style.getPropertyValue('--pc-edge-depth')),'resize keeps exact band position')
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
const server=createServer((req,res)=>{
 const [type,body]=req.url==='/edges.js'?['text/javascript',module]:req.url==='/edges.css'?['text/css',css]:['text/html',html]
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(body)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-scroll-edge-dom-'))
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let child,ws
try{
 child=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions',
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
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'},{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]})
 await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port})
 let state
 for(let n=0;n<150;n++){
  const r=await send('Runtime.evaluate',{expression:"JSON.stringify({result:document.getElementById('result')?.dataset.result,value:document.getElementById('result')?.textContent})",returnByValue:true})
  state=JSON.parse(r.result.value)
  if(state.result)break
  await sleep(50)
 }
 if(state?.result!=='pass')throw Error(state?.value||'Unfinished browser fixture')
 console.log(state.value)
 await send('Browser.close').catch(()=>{})
}finally{
 ws?.close()
 if(child&&child.exitCode===null&&child.signalCode===null){
  const exited=once(child,'exit');child.kill();await exited.catch(()=>{})
 }
 server.close()
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('pc-scroll-edge-dom-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3})
}
