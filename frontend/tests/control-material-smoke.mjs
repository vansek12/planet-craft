// Isolated whole-App DOM -> Tauri contract integration. No native Tauri process,
// real user storage, credentials, Minecraft, or public network are used.
import {build} from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process'
import {inflateSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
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

const floating=process.argv.includes('--floating');
const root=fileURLToPath(new URL('../',import.meta.url));
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Set CHROME_PATH for the isolated integration test.');
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:path.join(root,floating?'tests/floating-glass-entry.js':'tests/control-material-entry.js'),formats:['es'],fileName:'app-flow'}}});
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
 if(!item&&/^\/(logo\.png|icons\/3d\/[a-z0-9_-]+\.png|fonts\/(?:inter\/)?[a-zA-Z0-9_.-]+\.woff2)$/.test(url)){
  try{const p=path.resolve(root,'public','.'+url),base=path.resolve(root,'public');if(p.startsWith(base+path.sep))item=[ext[path.extname(p)],await fs.readFile(p)]}catch{}
 }
 if(!item){res.writeHead(404);return res.end()}
 res.writeHead(200,{'Content-Type':item[0]});res.end(item[1]);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-control-material-fixture-'));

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
 await request('Emulation.setDefaultBackgroundColorOverride',{color:{r:255,g:255,b:255,a:1}})
 await request('Page.navigate',{url:origin})
 for(let i=0;i<100&&!await evaluate('document.body?.dataset.ready');i++)await sleep(50)
 const luminance=c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)
 const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05)
 const capture=async()=>pixels((await request('Page.captureScreenshot',{format:'png',fromSurface:true})).data)
 if(process.argv.includes('--edge-alpha')){
   const {checkEdgeAlpha}=await import('./control-edge-alpha.mjs')
   await checkEdgeAlpha({evaluate,capture,request})
 }else if(floating){
   const {checkFloatingGlass}=await import('./floating-glass-check.mjs')
   await checkFloatingGlass({evaluate,capture,request})
 }else{
 const cases=[
  {id:'dark-bright-wallpaper',theme:'dark',dim:0,image:'white'},
  {id:'dark-dim-wallpaper',theme:'dark',dim:85,image:'white',blur:24},
  {id:'light-black-wallpaper-130',theme:'light',choice:'system',dim:0,image:'black',scale:130,lang:'ru'},
  {id:'light-dim-wallpaper-130',theme:'light',choice:'system',dim:85,image:'black',scale:130,lang:'ru'},
  {id:'oled-bright-wallpaper',theme:'oled',dim:0,image:'white'},
  {id:'seasonal-scene',theme:'seasonal',type:'season'},
  {id:'glass-low-matte-native-css',theme:'liquid-glass',type:'native',matte:0},
  {id:'glass-high-matte-native-css',theme:'liquid-glass',type:'native',matte:100},
  {id:'opaque-user-preference',theme:'dark',dim:0,image:'white',reduce:true}
 ]
 const results=[]
 for(const c of cases){
  // Synthetic white here models a real native white Acrylic substrate, whose
  // raw DWM pixel was verified at [146,146,146]. Other fixtures still use
  // their original challenging white/black in-app image.
  const neutral=c.type==='native'?146:255;
  await request('Emulation.setDefaultBackgroundColorOverride',{color:{r:neutral,g:neutral,b:neutral,a:1}});
  const cfg=await evaluate("window.__materialProbe.configure("+JSON.stringify(c)+")")
  if(!cfg)throw Error('Missing actual settings case '+c.id)
  const frame=await capture(),scores={}
  for(const [name,p] of Object.entries(cfg.sample)){
   if(!p||p.x<0||p.x>=frame.w||p.y<0||p.y>=frame.h)throw Error('Missing visible sample: '+c.id+' '+name+' '+JSON.stringify(p))
   const bg=frame.rgb(p.x,p.y),ratio=contrast(p.foreground,bg)
   scores[name]={foreground:p.foreground,background:bg,ratio:+ratio.toFixed(2)}
  }
  const item={id:c.id,font:cfg.view.font,wallpaper:cfg.wallpaper,shell:cfg.shell,detail:cfg.detail,frame:cfg.frame,group:cfg.group,scores}
  results.push(item);console.log(JSON.stringify(item))
  if(Object.values(scores).some(x=>x.ratio<4.5))throw Error('Actual rendered contrast below 4.5: '+JSON.stringify(item))
 }
 const dark=results[0],darkDim=results[1],light=results[2],lightDim=results[3]
 if(dark.wallpaper.opacity===darkDim.wallpaper.opacity||darkDim.wallpaper.filter!=='blur(24px)'||dark.scores.header.background.join()===darkDim.scores.header.background.join()||light.scores.header.background.join()===lightDim.scores.header.background.join())throw Error('Wallpaper dim/blur appearance no longer responsive')
 if(results[6].scores.header.background[0]<93||results[6].scores.header.background[0]>98)throw Error('Native fixture substrate was hidden or unpainted: '+JSON.stringify(results[6]));
 if(results[6].shell===results[7].shell||results[6].detail!=='rgba(0, 0, 0, 0)'||results[7].detail!=='rgba(0, 0, 0, 0)'||results[8].frame==='rgba(0, 0, 0, 0)')throw Error('Matte or explicit reduced transparency no longer responsive')
 await evaluate("window.__materialProbe.configure("+JSON.stringify(cases[0])+")")
 const f=await evaluate('window.__materialProbe.focusButton(false)')
 if(!f?.focused||!f.hit||!f.band||f.passes!==8)throw Error('Pointer-focused active settings button is not protected: '+JSON.stringify(f))
 const active=await capture(),activeColor=active.rgb(...f.center)
 await evaluate('window.__materialProbe.setBlur(false)')
 const noBlur=await capture(),plainColor=noBlur.rgb(...f.center)
 if(activeColor.some((x,i)=>Math.abs(x-plainColor[i])>3))throw Error('Visible active button blur difference '+JSON.stringify({activeColor,plainColor,f}))
 await evaluate('window.__materialProbe.setBlur(true)')
 const keyboard=await evaluate('window.__materialProbe.focusButton(true)')
 if(!keyboard?.focused||!keyboard.hit)throw Error('Keyboard focus not retained: '+JSON.stringify(keyboard))
 const popup=await evaluate('window.__materialProbe.popup()')
 if(!popup?.hit||popup.z<=10||popup.rect[0]<0||popup.rect[1]<0||popup.rect[2]>840||popup.rect[3]>530)throw Error('Portal menu clipped/blurred: '+JSON.stringify(popup))
 console.log('PASS actual control material '+JSON.stringify({cases:results.length,activeColor,plainColor,pointer:f,keyboard,popup}))
 await evaluate('window.__materialProbe.stop()')
 }
}finally{
 socket?.close();browserProcess?.kill()
 if(browserProcess)await new Promise(r=>{if(browserProcess.exitCode!==null||browserProcess.signalCode!==null)r();else{browserProcess.once('exit',r);setTimeout(r,1200)}})
 server.close()
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-control-material-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
