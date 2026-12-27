// Isolated actual renderer hover/tooltip integration. No native Tauri process,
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
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:path.join(root,'tests',process.argv.includes('--caption-only')?'home-caption-entry.js':process.argv.includes('--glass-local')?'local-glass-entry.js':process.argv.includes('--glass-base')?'liquid-glass-base-entry.js':process.argv.includes('--visual')?'quick-aperture-visual-entry.js':process.argv.includes('--home-chrome')?'home-chrome-app-entry.js':(process.argv.includes('--profile-dialog')||process.argv.includes('--notifications'))?'profile-dialog-entry.js':process.argv.includes('--start-screen')?'start-screen-entry.js':'quick-aperture-entry.js'),formats:['es'],fileName:'app-flow'}}});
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
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-aperture-fixture-'));
const child=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,process.argv.includes('--visual')?'--window-size=840,600':'--window-size=1280,920','http://127.0.0.1:'+server.address().port+(process.argv.includes('--notifications')?'/?notifications':process.argv.includes('--glass')?'/?glass=1':'')],{stdio:'ignore',windowsHide:true});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let socket,port;
try{
 for(let i=0;i<200;i++){try{port=Number((await fs.readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);if(port)break}catch{}await delay(50)}
 if(!port)throw Error('Isolated Chromium did not expose DevTools');
 let page;
 for(let i=0;i<100;i++){try{page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:'+server.address().port));if(page)break}catch{}await delay(100)}
 if(!page)throw Error('Isolated fixture page unavailable');
 socket=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no});
 let seq=0;const pending=new Map();
 socket.onmessage=e=>{const x=JSON.parse(e.data);if(x.id&&pending.has(x.id)){pending.get(x.id)(x);pending.delete(x.id)}};
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},6000);pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(JSON.stringify(x.error))):resolve(x.result)});socket.send(JSON.stringify({id,method,params}))});
 if(process.argv.includes('--glass-local')){
  await cdp('Emulation.setDeviceMetricsOverride',{width:920,height:580,deviceScaleFactor:1,mobile:false})
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'none'},{name:'prefers-contrast',value:'no-preference'},{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'reduce'}]})
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?glass-local'})
 }
 if(process.argv.includes('--glass-base')){await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'none'},{name:'prefers-contrast',value:'no-preference'},{name:'prefers-reduced-transparency',value:'no-preference'}]});await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?glass-base=ready'})}
 if(process.argv.includes('--caption-only')){
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'none'},{name:'prefers-contrast',value:'no-preference'},{name:'prefers-reduced-transparency',value:'no-preference'},{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?caption-ready'})
 }
 if(process.argv.includes('--home-visual')){
  await cdp('Emulation.setDeviceMetricsOverride',{width:process.argv.includes('--home-small')?460:920,height:process.argv.includes('--home-small')?300:580,deviceScaleFactor:1,mobile:false})
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'}]})
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?home-visual'+(process.argv.includes('--home-ru')?'&home-ru':'')})
 }
 let result,summary;const captured=new Set();
 if(process.argv.includes('--caption-only')){
  for(let i=0;i<500;i++){
   const out=await cdp('Runtime.evaluate',{expression:"(()=>{const e=document.getElementById('summary');return {result:e?.dataset.result,summary:e?.textContent,resize:window.__pcCaptionResize,input:window.__pcCaptionInput}})()",returnByValue:true});
   const state=out.result.value;if(state?.result){if(state.result!=='pass')throw Error(state.summary);console.log(state.summary);await cdp('Browser.close').catch(()=>{});process.exitCode=0;break}
   if(typeof state?.resize==='number'){
    await cdp('Emulation.setDeviceMetricsOverride',{width:state.resize,height:530,deviceScaleFactor:1,mobile:false});
    await cdp('Runtime.evaluate',{expression:"window.__pcCaptionResize='done'"})
   }
   if(state?.input?.action){
    const v=state.input;
    if(v.action==='click'){await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:v.x,y:v.y,button:'left',clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:v.x,y:v.y,button:'left',clickCount:1})}
    else {const key=v.action==='tab'?'Tab':'Enter',code=key,windowsVirtualKeyCode=key==='Tab'?9:13;const data={key,code,windowsVirtualKeyCode,nativeVirtualKeyCode:windowsVirtualKeyCode};await cdp('Input.dispatchKeyEvent',{type:'keyDown',...data,...(key==='Enter'?{text:'\r',unmodifiedText:'\r'}:{})});await cdp('Input.dispatchKeyEvent',{type:'keyUp',...data})}
    await cdp('Runtime.evaluate',{expression:"window.__pcCaptionInput='done'"})
   }
   if(i===499)throw Error('Home caption fixture did not finish');await delay(100)
  }
 }else{
 // Use real compositor time: virtual time does not dispatch native rAF.
 for(let i=0;i<900;i++){const out=await cdp('Runtime.evaluate',{expression:"(()=>{const e=document.getElementById('summary');return {result:e?.dataset.result,summary:e?.textContent,visual:window.__pcVisual}})()",returnByValue:true});result=out.result.value?.result;summary=out.result.value?.summary;const v=out.result.value?.visual;if((process.argv.includes('--visual')||process.argv.includes('--home-visual')||process.argv.includes('--glass-local'))&&v&&v!=='continue'&&!captured.has(v)){captured.add(v);const shot=await cdp('Page.captureScreenshot',{format:'png'});const name=path.join(os.tmpdir(),'pc-aperture-visual-'+v+'.png');await fs.writeFile(name,Buffer.from(shot.data,'base64'));console.log(name);await cdp('Runtime.evaluate',{expression:'window.__pcVisual="continue"'})}if(result)break;await delay(100)}
 if(result!=='pass')throw Error(summary||'Quick morph fixture did not finish');
 console.log(summary);
 await cdp('Browser.close').catch(()=>{});
 }
}finally{
 socket?.close();if(child.exitCode===null){child.kill();await new Promise(r=>{const timer=setTimeout(r,1500);child.once('exit',()=>{clearTimeout(timer);r()})})}
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-aperture-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
