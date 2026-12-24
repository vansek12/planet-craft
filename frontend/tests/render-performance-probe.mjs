// Isolated whole-App DOM -> Tauri contract integration. No native Tauri process,
// real user storage, credentials, Minecraft, or public network are used.
import {build} from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Set CHROME_PATH for the isolated integration test.');
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:path.join(root,'tests/workspace-app-flow-entry.js'),formats:['es'],fileName:'app-flow'}}});
const contents=[].concat(built).flatMap(x=>x.output);
const entry=contents.find(x=>x.type==='chunk'&&x.isEntry)?.fileName;
if(!entry)throw Error('No integration entry');
const ext={'.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.json':'application/json'};
const assets=new Map(contents.map(x=>['/'+x.fileName,[ext[path.extname(x.fileName)]||'application/octet-stream',x.type==='chunk'?x.code:x.source]]));
const css=contents.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel="stylesheet" href="/'+x.fileName+'">').join('');
const html='<!doctype html><meta charset="utf-8">'+css+'<div id="app"></div><pre id="summary"></pre><script type="module" src="/'+entry+'"></script>';
const policy="default-src 'self' data: blob:; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1').pathname;
 if(url==='/'){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':policy});return res.end(html)}
 let item=assets.get(url);
 // Read only the app logo, icon and font assets required by the actual UI.
 if(!item&&/^\/(logo\.png|icons\/3d\/[a-z0-9_-]+\.png|fonts\/[a-zA-Z0-9_.-]+\.woff2)$/.test(url)){
  try{const p=path.resolve(root,'public','.'+url),base=path.resolve(root,'public');if(p.startsWith(base+path.sep))item=[ext[path.extname(p)],await fs.readFile(p)]}catch{}
 }
 if(!item){res.writeHead(404);return res.end()}
 res.writeHead(200,{'Content-Type':item[0]});res.end(item[1]);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-render-perf-fixture-'));

let browserProcess,socket,sequence=0;
const pending=new Map(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function request(method,params={}){
 const id=++sequence;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);
  pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(x.error.message)):resolve(x.result)});
  socket.send(JSON.stringify({id,method,params}));
 })
}
const evaluate=async expression=>(await request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
try{
 const origin='http://127.0.0.1:'+server.address().port;
 browserProcess=spawn(chrome,['--headless=new','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--window-size=840,530','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let port,target;
 for(let i=0;i<100&&!port;i++){try{port=Number((await fs.readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0])}catch{}if(!port)await sleep(50)}
 for(let i=0;i<100&&!target;i++){
  try{target=(await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json()).find(t=>t.type==='page')}catch{}
  if(!target)await sleep(50)
 }
 if(!target)throw Error('Isolated Chromium unavailable');
 socket=new WebSocket(target.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP connection timeout')),5000);socket.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true})});
 socket.addEventListener('message',e=>{const message=JSON.parse(e.data);if(message.id){const callback=pending.get(message.id);pending.delete(message.id);callback?.(message)}});
 await request('Emulation.setDeviceMetricsOverride',{width:840,height:530,mobile:false,deviceScaleFactor:1})
 await request('Emulation.setFocusEmulationEnabled',{enabled:true})
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'reduce'},{name:'forced-colors',value:'none'}]})
 await request('Performance.enable')
 await request('Page.navigate',{url:origin+'/?layout&catalogProbe&performanceProbe'})
 let status
 for(let i=0;i<200&&!status;i++){try{status=await evaluate('document.body?.dataset.result')}catch{};if(!status)await sleep(50)}
 if(status!=='ready')throw Error('Fixture failed: '+await evaluate('document.getElementById("summary")?.textContent'))
 await evaluate("document.activeElement?.blur();document.querySelector('.ws-master').scrollTop=220");await sleep(350)
 // Count exactly the same method families in both runs. These are counts
 // of JavaScript DOM calls, not GPU pixels or claimed native FPS.
 await evaluate(`(()=>{
   const c={style:0,portStyle:0,rootStyle:0,rect:0,portRect:0,chromeQuery:0,popupQuery:0,motionRows:0,edgeAttr:0,overflowAttr:0}
   const proto=Element.prototype,g=window.getComputedStyle,q=proto.querySelectorAll,r=proto.getBoundingClientRect,t=proto.toggleAttribute
   window.getComputedStyle=function(el,...args){c.style++;if(el===document.documentElement)c.rootStyle++;if(el?.matches?.('[data-pc-immersive-scroll],.cc-pane,.cc-side-scroll'))c.portStyle++;return g.call(this,el,...args)}
   proto.getBoundingClientRect=function(...args){c.rect++;if(this.matches?.('[data-pc-immersive-scroll],.cc-pane,.cc-side-scroll'))c.portRect++;return r.apply(this,args)}
   proto.querySelectorAll=function(sel){if(String(sel).includes('data-pc-immersive-top'))c.chromeQuery++;if(String(sel).includes('data-pc-edge-exempt'))c.popupQuery++;if(String(sel).includes('data-motion-key'))c.motionRows++;return q.call(this,sel)}
   proto.toggleAttribute=function(n,...args){if(n==='data-pc-real-overflow')c.overflowAttr++;if(['data-pc-edge-top','data-pc-edge-bottom','data-pc-edge-focus'].includes(n))c.edgeAttr++;return t.call(this,n,...args)}
   window.__renderCounters=c;true
 })()`)
 const metrics=async()=>Object.fromEntries((await request('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
 const start=await metrics()
 const sample=await evaluate(`(async()=>{
  const el=document.querySelector('.ws-master'),max=el.scrollHeight-el.clientHeight
  const frames=[],lower=105,upper=Math.min(max-105,305)
  if(upper<lower+20)throw Error('Fixture too short for saturated blur')
  const before=el.dataset.pcScrollEdges
  let prev=performance.now()
  for(let i=0;i<96;i++){
   await new Promise(resolve=>requestAnimationFrame(t=>{frames.push(t-prev);prev=t;el.scrollTop=lower+(upper-lower)*(.5+.5*Math.sin(i/9));resolve()}))
  }
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
  const frameList=frames.slice(2).sort((a,b)=>a-b)
  return JSON.stringify({c:window.__renderCounters,medianMs:frameList[Math.floor(frameList.length*.5)],p95Ms:frameList[Math.floor(frameList.length*.95)],frames:96,scrollRange:[lower,upper],before,after:el.dataset.pcScrollEdges,filters:[...document.querySelectorAll('[data-pc-edge-band]:not([hidden])')].map(n=>n.querySelectorAll('[data-pc-edge-sample]').length),size:[innerWidth,innerHeight],dpr:devicePixelRatio})
 })()`)
 const end=await metrics(),parsed=JSON.parse(sample)
 const delta=Object.fromEntries(['LayoutCount','RecalcStyleCount','LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration','JSHeapUsedSize'].map(k=>[k,(end[k]||0)-(start[k]||0)]))
 if(parsed.before!=='blur'||parsed.after!=='blur'||!parsed.filters.every(n=>n===8)||parsed.filters.length!==2)throw Error('Optical workload changed: '+sample)
 console.log(JSON.stringify({...parsed,cdp:delta}))

}finally{
 socket?.close();browserProcess?.kill();
 if(browserProcess)await new Promise(r=>{if(browserProcess.exitCode!==null||browserProcess.signalCode!==null)r();else{browserProcess.once('exit',r);setTimeout(r,1000)}});
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-app-flow-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
