// Run from frontend/: node tests/animated-list-smoke.mjs (CHROME_PATH optional).
// Actual IntersectionObserver requires compositor frames, not --dump-dom virtual
// time. A local headless browser uses an isolated disposable profile.
import {build} from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const entry=path.join(root,'tests',process.argv.includes('--task-operation')?'task-operation-entry.js':process.argv.includes('--hotkeys')?'hotkeys-entry.js':process.argv.includes('--blur-settings')?'blur-settings-smoke-entry.js':process.argv.includes('--countup')?'countup-smoke-entry.js':'animated-list-smoke-entry.js');
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean);
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Set CHROME_PATH for the isolated component test.');
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry,formats:['es'],fileName:'smoke'}}});
const contents=[].concat(built).flatMap(x=>x.output);
const js=contents.find(x=>x.type==='chunk').code;
const css=contents.filter(x=>x.fileName.endsWith('.css')).map(x=>x.source).join('\n');
const html='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/test.css"><div id="test"></div><pre id="summary"></pre><script type="module" src="/test.js"></script>';
const policy="default-src 'self' data: blob:; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'";
const server=createServer((req,res)=>{
 if(req.url==='/test.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(js)}
 if(req.url==='/test.css'){res.writeHead(200,{'Content-Type':'text/css'});return res.end(css)}
 if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':policy});return res.end(html)}
 res.writeHead(404);res.end()
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-animated-list-smoke-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let processHandle,socket,sequence=0;
const pending=new Map();
async function request(method,params={}){
 const id=++sequence;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('Local DevTools response timed out: '+method))},3000);
  pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(x.error.message)):resolve(x.result)});
  socket.send(JSON.stringify({id,method,params}));
 })
}
try{
 const origin='http://127.0.0.1:'+server.address().port;
 processHandle=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--window-size=1280,920','--user-data-dir='+dir,origin],{windowsHide:true,stdio:'ignore'});
 let port;
 for(let i=0;i<100&&!port;i++){try{port=Number((await fs.readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0])}catch{}if(!port)await sleep(50)}
 if(!port)throw Error('Isolated Chromium did not start DevTools.');
 let target;
 for(let i=0;i<100&&!target;i++){
  try{const items=await (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(1000)})).json();target=items.find(t=>t.type==='page'&&t.url.startsWith(origin))}catch{}
  if(!target)await sleep(50)
 }
 if(!target)throw Error('Isolated fixture page unavailable.');
 socket=new WebSocket(target.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('DevTools connection timed out')),3000);socket.addEventListener('open',()=>{clearTimeout(timeout);resolve()},{once:true});socket.addEventListener('error',()=>{clearTimeout(timeout);reject(Error('DevTools connection failed'))},{once:true})});
 socket.addEventListener('message',e=>{const message=JSON.parse(e.data),done=pending.get(message.id);if(done){pending.delete(message.id);done(message)}});
 let result;
 for(let i=0;i<300;i++){
  const payload=await request('Runtime.evaluate',{expression:'JSON.stringify({result:document.body?.dataset.result||"",summary:document.getElementById("summary")?.textContent||""})',returnByValue:true});
  result=JSON.parse(payload.result.value);
  if(result.result)break;
  await sleep(100)
 }
 if(result?.result!=='pass')throw Error(result?.summary||'Browser did not finish the isolated fixture.');
 console.log(result.summary)
}finally{
 // Close only our disposable browser and reclaim only its verified temp path.
 if(socket?.readyState===WebSocket.OPEN){try{socket.send(JSON.stringify({id:++sequence,method:'Browser.close'}));await sleep(250)}catch{}socket.close()}
 if(processHandle&&processHandle.exitCode===null){processHandle.kill();await sleep(200)}
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-animated-list-smoke-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
