// Isolated browser component test; only an in-memory library bundle, ephemeral
// loopback server and explicit fresh temp browser profile. No App/IPC/user data.
import {build} from 'vite'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url)),benchmark=process.argv.includes('--benchmark'),entry=path.join(root,'tests',benchmark?'benchmark-control-smoke-entry.js':'control-smoke-entry.js')
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('No isolated browser executable available')
const forced=process.argv.includes('--contrast')
const polish=process.argv.includes('--polish')
const refinement=process.argv.includes('--refinement')||process.argv.includes('--refinement-narrow')
const cases=process.argv.includes('--glass-settings')?[{width:840,height:530,scale:100,lang:'ru',theme:'liquid-glass',light:false,glass:true}]:process.argv.includes('--refinement-narrow')?[{width:460,height:380,scale:115,lang:'en',theme:'light',light:true,refinement:true}]:refinement?[{width:840,height:530,scale:100,lang:'ru',theme:'dark',light:false,refinement:true},{width:460,height:380,scale:115,lang:'en',theme:'light',light:true,refinement:true}]:benchmark?[{width:840,height:530,scale:100,lang:'ru',theme:'dark',light:false},{width:460,height:380,scale:115,lang:'en',theme:'light',light:true}]:polish?[{width:840,height:530,scale:100,lang:'ru',theme:'dark',light:false,polish:true},{width:460,height:380,scale:115,lang:'en',theme:'light',light:true,polish:true}]:forced?[{width:460,height:380,scale:100,lang:'en',theme:'light',light:true,forced:true}]:[
 {width:460,height:380,scale:130,lang:'ru',theme:'liquid-glass',light:false},
 {width:460,height:380,scale:85,lang:'en',theme:'light',light:true},
 {width:840,height:620,scale:100,lang:'ru',theme:'oled',light:false},
 {width:1420,height:930,scale:130,lang:'en',theme:'seasonal',light:false},
 {width:1420,height:930,scale:115,lang:'ru',theme:'system',light:true}
]
const bundle=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry,formats:['es'],fileName:'settings-smoke'}}})
const files=[].concat(bundle).flatMap(r=>r.output),entryChunk=files.find(f=>f.type==='chunk'&&f.isEntry),css=files.filter(f=>f.fileName.endsWith('.css')).map(f=>f.source).join('\n')
if(!entryChunk)throw Error('Missing isolated settings entry')
const assets=new Map(files.map(f=>['/'+f.fileName,[f.type==='chunk'?'text/javascript':f.fileName.endsWith('.css')?'text/css':'application/octet-stream',f.type==='chunk'?f.code:f.source]]))
const testcase='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/test.css"><div id="test"></div>'+(
 benchmark?'<script>window.addEventListener("error",e=>parent.postMessage({id:new URLSearchParams(location.search).get("id"),pass:false,error:e.message},location.origin))</script>':'')+'<script type="module" src="/'+entryChunk.fileName+'"></script>'
const runnerBase='<!doctype html><meta charset="utf-8"><pre id="summary"></pre><script type="module">const cases='+JSON.stringify(cases)+';const results=[];for(let i=0;i<cases.length;i++){const c=cases[i];const f=document.createElement("iframe");f.width=c.width;f.height=c.height;f.style.border="none";const result=await new Promise(resolve=>{const done=e=>{if(e.origin===location.origin&&e.source===f.contentWindow&&e.data.id===String(i)){removeEventListener("message",done);resolve(e.data)}};addEventListener("message",done);f.src="/case?id="+i+"&case="+encodeURIComponent(JSON.stringify(c));document.body.appendChild(f)});results.push(result);f.remove();if(!result.pass)break}document.getElementById("summary").textContent=JSON.stringify(results);document.body.dataset.result=results.length===cases.length&&results.every(x=>x.pass)?"pass":"fail";</script>'
const runner=benchmark?runnerBase.replace('const done=e=>{if(e.origin===location.origin&&e.source===f.contentWindow&&e.data.id===String(i)){removeEventListener("message",done);resolve(e.data)}};addEventListener("message",done);','let stage="iframe initial";const cleanup=()=>{clearTimeout(timer);removeEventListener("message",done)};const timer=setTimeout(()=>{cleanup();resolve({id:String(i),pass:false,error:"Benchmark fixture timeout at "+stage})},8000);const done=e=>{if(e.origin===location.origin&&e.source===f.contentWindow&&e.data.id===String(i)){if(e.data.stage){stage=e.data.stage;return}cleanup();resolve(e.data)}};addEventListener("message",done);'):runnerBase
const font=await fs.readFile(path.join(root,'public/fonts/inter/InterVariable.woff2')) 
const server=createServer((req,res)=>{const pathname=new URL(req.url,'http://127.0.0.1').pathname;if(pathname==='/fonts/inter/InterVariable.woff2'){res.writeHead(200,{'Content-Type':'font/woff2'});res.end(font);return}
 const asset=assets.get(pathname);if(asset){res.writeHead(200,{'Content-Type':asset[0]});res.end(asset[1]);return}
 const [type,body]=pathname==='/test.css'?['text/css',css]:pathname==='/case'?['text/html',testcase]:pathname==='/'?['text/html',runner]:['text/plain','Not found'];res.writeHead(pathname==='/'||pathname==='/case'||pathname==='/test.css'?200:404,{'Content-Type':type+'; charset=utf-8'});res.end(body)})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-control-smoke-'))
try{
 const {stdout}=await promisify(execFile)(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--force-device-scale-factor=2',...(forced?['--force-high-contrast','--force-prefers-reduced-motion']:[]),'--window-size=1600,1200','--user-data-dir='+dir,'--dump-dom','--virtual-time-budget=20000','http://127.0.0.1:'+server.address().port],{timeout:50000,maxBuffer:1600000,windowsHide:true})
 const summary=stdout.match(/<pre id="summary">([\s\S]*?)<\/pre>/)?.[1];if(!stdout.includes('data-result="pass"'))throw Error(summary||'Isolated browser did not complete Settings fixture');console.log(summary)
}finally{server.close();const resolved=path.resolve(dir);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('planet-control-smoke-'))await fs.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
