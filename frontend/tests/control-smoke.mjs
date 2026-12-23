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
const root=fileURLToPath(new URL('../',import.meta.url)),entry=path.join(root,'tests','control-smoke-entry.js')
const browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('No isolated browser executable available')
const forced=process.argv.includes('--contrast')
const cases=forced?[{width:460,height:380,scale:100,lang:'en',theme:'light',light:true,forced:true}]:[
 {width:460,height:380,scale:130,lang:'ru',theme:'liquid-glass',light:false},
 {width:460,height:380,scale:85,lang:'en',theme:'light',light:true},
 {width:840,height:620,scale:100,lang:'ru',theme:'oled',light:false},
 {width:1420,height:930,scale:130,lang:'en',theme:'seasonal',light:false},
 {width:1420,height:930,scale:115,lang:'ru',theme:'system',light:true}
]
const bundle=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry,formats:['es'],fileName:'settings-smoke'}}})
const files=[].concat(bundle).flatMap(r=>r.output),js=files.find(f=>f.type==='chunk').code,css=files.filter(f=>f.fileName.endsWith('.css')).map(f=>f.source).join('\n')
const testcase='<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/test.css"><div id="test"></div><script type="module" src="/test.js"></script>'
const runner='<!doctype html><meta charset="utf-8"><pre id="summary"></pre><script type="module">const cases='+JSON.stringify(cases)+';const results=[];for(let i=0;i<cases.length;i++){const c=cases[i];const f=document.createElement("iframe");f.width=c.width;f.height=c.height;f.style.border="none";const result=await new Promise(resolve=>{const done=e=>{if(e.origin===location.origin&&e.source===f.contentWindow&&e.data.id===String(i)){removeEventListener("message",done);resolve(e.data)}};addEventListener("message",done);f.src="/case?id="+i+"&case="+encodeURIComponent(JSON.stringify(c));document.body.appendChild(f)});results.push(result);f.remove();if(!result.pass)break}document.getElementById("summary").textContent=JSON.stringify(results);document.body.dataset.result=results.length===cases.length&&results.every(x=>x.pass)?"pass":"fail";</script>'
const font=await fs.readFile(path.join(root,'public/fonts/inter/InterVariable.woff2')) 
const server=createServer((req,res)=>{const pathname=new URL(req.url,'http://127.0.0.1').pathname;if(pathname==='/fonts/inter/InterVariable.woff2'){res.writeHead(200,{'Content-Type':'font/woff2'});res.end(font);return}
 const [type,body]=pathname==='/test.js'?['text/javascript',js]:pathname==='/test.css'?['text/css',css]:pathname==='/case'?['text/html',testcase]:['text/html',runner];res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(body)})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-control-smoke-'))
try{
 const {stdout}=await promisify(execFile)(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--force-device-scale-factor=2',...(forced?['--force-high-contrast','--force-prefers-reduced-motion']:[]),'--window-size=1600,1200','--user-data-dir='+dir,'--dump-dom','--virtual-time-budget=20000','http://127.0.0.1:'+server.address().port],{timeout:50000,maxBuffer:1600000,windowsHide:true})
 const summary=stdout.match(/<pre id="summary">([\s\S]*?)<\/pre>/)?.[1];if(!stdout.includes('data-result="pass"'))throw Error(summary||'Isolated browser did not complete Settings fixture');console.log(summary)
}finally{server.close();const resolved=path.resolve(dir);if(path.dirname(resolved)===path.resolve(os.tmpdir())&&path.basename(resolved).startsWith('planet-control-smoke-'))await fs.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
