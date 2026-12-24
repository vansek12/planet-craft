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
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-app-flow-fixture-'));

let browserProcess,socket,sequence=0;
const pending=new Map(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function request(method,params={}){
 const id=++sequence;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},5000);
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
 await request('Emulation.setDeviceMetricsOverride',{width:840,height:530,deviceScaleFactor:1,mobile:false});
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'reduce'}]});
 await request('Page.navigate',{url:origin+'/?layout&catalogProbe'});
 let status;
 for(let i=0;i<180&&!status;i++){try{status=await evaluate('document.body?.dataset.result')}catch{}if(!status)await sleep(50)}
 if(status!=='ready')throw Error('Fixture failed: '+await evaluate('document.getElementById("summary")?.textContent'));
 await request('Emulation.setFocusEmulationEnabled',{enabled:true});
 await sleep(220)
 const sc=async()=>JSON.parse(await evaluate("JSON.stringify((()=>{const p=document.querySelector('.ws-master'),h=document.querySelector('.cat-floating-head'),d=document.documentElement.dataset;return {offset:p.scrollTop,port:p.getBoundingClientRect().toJSON(),header:h.getBoundingClientRect().toJSON(),pref:d.pcContentReduceTransparency,effect:d.pcGradualBlurEnabled,motion:d.motion,paused:d.effectsPaused,material:d.material,dpr:devicePixelRatio,mode:p.dataset.pcScrollEdges,top:p.hasAttribute('data-pc-edge-top'),bottom:p.hasAttribute('data-pc-edge-bottom'),bands:[...document.querySelectorAll('[data-pc-edge-band]')].map(n=>({edge:n.dataset.pcEdgeBand,rect:n.getBoundingClientRect().toJSON(),samples:[...n.querySelectorAll('[data-pc-edge-sample]')].map(e=>getComputedStyle(e).backdropFilter)}))}})())"));
 const grab=async name=>{const frame=await request('Page.captureScreenshot',{format:'png'});const p=path.join(os.tmpdir(),'planet-edge-repro-'+name+'.png');await fs.writeFile(p,Buffer.from(frame.data,'base64'));const state=await sc();console.log(name,JSON.stringify(state),p);return state}
 const optical=(state,label)=>{if(state.mode!=='blur'||!state.top||!state.bottom||state.bands.length!==2||state.bands.some(b=>b.samples.length!==8))throw Error(label+' actual filters missing: '+JSON.stringify(state))};
 await evaluate("document.activeElement?.blur();document.querySelector('.ws-master').scrollTo({top:200,behavior:'instant'})");await sleep(250);optical(await grab('normal-fixed'),'normal')
 const z=(await sc()).port
 await request('Input.dispatchMouseEvent',{type:'mouseMoved',x:Math.round(z.left+z.width*.55),y:Math.round(z.bottom-14)});await sleep(180);optical(await grab('hover-fixed'),'hover')
 await request('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});await sleep(120)
 await evaluate("document.documentElement.dataset.pcContentReduceTransparency='true'");await sleep(150);optical(await grab('reduced-surface-fixed'),'independent content blur')
 await evaluate("document.documentElement.dataset.pcContentReduceTransparency='false';document.documentElement.dataset.pcImmersiveBlurDepth='100';document.documentElement.dataset.pcImmersiveBlurStrength='32'")
 await request('Emulation.setDeviceMetricsOverride',{width:840,height:530,mobile:false,deviceScaleFactor:3});await sleep(250);optical(await grab('dpi3-fixed'),'compact DPR3 max strength')
 await evaluate("document.documentElement.dataset.pcGradualBlurEnabled='false'");await sleep(100)
 const off=await sc();if(off.mode||off.bands.length)throw Error('disabled effect still paints '+JSON.stringify(off))
 await evaluate("document.documentElement.dataset.pcGradualBlurEnabled='true'");await sleep(130)
 optical(await sc(),'enabled restored after live change')

}finally{
 socket?.close();browserProcess?.kill();
 if(browserProcess)await new Promise(r=>{if(browserProcess.exitCode!==null||browserProcess.signalCode!==null)r();else{browserProcess.once('exit',r);setTimeout(r,1000)}});
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-app-flow-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
