// Isolated whole-App DOM -> Tauri contract integration. No native Tauri process,
// real user storage, credentials, Minecraft, or public network are used.
import {build} from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Set CHROME_PATH for the isolated integration test.');
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:path.join(root,'tests/effect-gpu-entry.js'),formats:['es'],fileName:'app-flow'}}});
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
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-effect-gpu-fixture-'));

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
 browserProcess=spawn(chrome,['--headless=new','--enable-gpu','--use-angle=d3d11','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--window-size=840,530','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'});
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
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'no-preference'},{name:'forced-colors',value:'none'}]})
 await request('Performance.enable');await request('Page.navigate',{url:origin})
 for(let i=0;i<100&&!await evaluate('document.body?.dataset.ready');i++)await sleep(50)
 const version=await (await fetch('http://127.0.0.1:'+port+'/json/version')).json()
 const browserSocket=new WebSocket(version.webSocketDebuggerUrl)
 let bseq=0;const bpending=new Map()
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Browser CDP timeout')),4000);browserSocket.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true})})
 browserSocket.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.id){bpending.get(x.id)?.(x);bpending.delete(x.id)}})
 const browserReq=(method,params={})=>new Promise((resolve,reject)=>{const id=++bseq,t=setTimeout(()=>{bpending.delete(id);reject(Error(method+' timeout'))},4500);bpending.set(id,x=>{clearTimeout(t);x.error?reject(Error(x.error.message)):resolve(x.result)});browserSocket.send(JSON.stringify({id,method,params}))})
 const info=await browserReq('SystemInfo.getInfo')
 console.log('GPU',JSON.stringify({devices:info.gpu.devices.map(x=>({vendor:x.vendorString,device:x.deviceString,vendorId:x.vendorId,deviceId:x.deviceId})),features:info.gpu.featureStatus,angle:info.gpu.auxAttributes?.glRenderer}))
 const metrics=async()=>Object.fromEntries((await request('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]))
 async function wddm(ids){
   const ps="$ErrorActionPreference='Stop'; $ids=@("+ids.join(',')+"); $out=@(); for($i=0;$i -lt "+(process.argv.includes('--trim-measure')?3:2)+";$i++){ $x=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { if($_.Name -match '^pid_(\\d+)_.*_engtype_(.+)$') { $ids -contains [int]$Matches[1] } } | ForEach-Object { [pscustomobject]@{name=$_.Name;v=[double]$_.UtilizationPercentage} });$out+=,@($x);if($i -lt "+(process.argv.includes('--trim-measure')?2:1)+"){Start-Sleep -Milliseconds 850}};ConvertTo-Json -InputObject @($out) -Compress -Depth 4"
   try{const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{windowsHide:true,timeout:12000,maxBuffer:64000})
    const snapshots=JSON.parse(stdout);return snapshots.map(sample=>{
      const engines={}
      for(const row of sample){const name=row.name.replace(/^pid_\d+_/,'');engines[name]=(engines[name]||0)+row.v}
      return {busy3d:Math.max(0,...Object.entries(engines).filter(([name])=>name.endsWith('engtype_3D')).map(([,v])=>v)),maxEngine:Math.max(0,...Object.values(engines)),engines:Object.keys(engines).length}
    })
   }catch(error){return {unavailable:String(error.message).slice(0,200)}}
 }
 const finalTrim=process.argv.includes('--trim-measure'),optics=process.argv.includes('--glass-only');
 const modes=finalTrim?['blur-legacy','blur-on']:optics?['glass-off','glass-on']:process.argv.includes('--blur-only')?['blur-off','blur-on']:process.argv.includes('--dither-only')?['dither-off','dither-on']:['dither-off','dither-on','blur-off','blur-on','season-off','season-on','morph-off','morph-on','arc-off','arc-on']
 const results=[]
 for(const mode of modes){
  const configuration=await evaluate("window.__effectProbe.configure("+JSON.stringify(mode)+")")
  if(!configuration)throw Error('Missing configuration '+mode)
  if(finalTrim||optics){await sleep(1250);await evaluate('window.__effectProbe.resetCounters()')}
  const processInfo=await browserReq('SystemInfo.getProcessInfo')
  const ids=processInfo.processInfo.map(x=>x.id).filter(Number.isInteger)
  const before=await metrics(),t=Date.now(),gpu=await wddm(ids)
  await sleep(Math.max(0,2400-(Date.now()-t)))
  const after=await metrics(),result=await evaluate("window.__effectProbe.snapshot()")
  const cpu=await browserReq('SystemInfo.getProcessInfo')
  const processCpu=cpu.processInfo.reduce((sum,p)=>sum+Math.max(0,p.cpuTime-(processInfo.processInfo.find(x=>x.id===p.id)?.cpuTime??p.cpuTime)),0)
  const item={mode,configuration,result,gpu,seconds:(Date.now()-t)/1000,processCpu,cdp:Object.fromEntries(['LayoutCount','RecalcStyleCount','LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration'].map(k=>[k,(after[k]||0)-(before[k]||0)]))}
  results.push(item);console.log(JSON.stringify(item))
 }
 await evaluate('window.__effectProbe.stop()')
 browserSocket.close()
}finally{
 socket?.close();browserProcess?.kill()
 if(browserProcess)await new Promise(r=>{if(browserProcess.exitCode!==null||browserProcess.signalCode!==null)r();else{browserProcess.once('exit',r);setTimeout(r,1200)}})
 server.close()
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-effect-gpu-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
