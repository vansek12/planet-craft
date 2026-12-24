// Compile only this fixture in memory; no app build, native launch or real profile.
import { build } from 'vite'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import {once} from 'node:events'
import {readFile} from 'node:fs/promises'
import { access,mkdtemp,rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const output=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry:path.join(root,'tests/light-burst-smoke-entry.js'),formats:['es'],fileName:'light-burst-test'}}})
const assets=[].concat(output).flatMap(x=>x.output),entry=assets.find(x=>x.isEntry)
const html='<!doctype html><meta charset=utf-8>'+assets.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel=stylesheet href="/'+x.fileName+'">').join('')+'<style>#portal{position:relative;height:430px}.cmd-action-panel{min-width:250px;min-height:180px}</style><div id=app></div><div id=portal class="pc-shell shell"></div><pre id=result></pre><script type=module src="/'+entry.fileName+'"></script>'
const server=createServer((req,res)=>{const a=assets.find(x=>'/'+x.fileName===req.url);if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(html)}else if(a){res.writeHead(200,{'Content-Type':a.fileName.endsWith('.css')?'text/css':'text/javascript'});res.end(a.code||a.source)}else{res.writeHead(404);res.end()}})
const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let exe;for(const p of candidates){try{await access(p);exe=p;break}catch{}}
if(!exe)throw Error('Set CHROME_PATH for the isolated Actions test.')
const dir=await mkdtemp(path.join(os.tmpdir(),'planet-light-burst-fixture-'))
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let child,socket
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 child=spawn(exe,['--headless=new','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--window-size=800,600','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'})
 let port,target
 for(let i=0;i<100&&!port;i++){try{port=Number((await readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0])}catch{}if(!port)await sleep(50)}
 for(let i=0;i<100&&!target;i++){try{target=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page')}catch{};if(!target)await sleep(50)}
 if(!target)throw Error('Isolated Chromium unavailable')
 socket=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})})
 const pending=new Map();let sequence=0
 socket.addEventListener('message',e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)})
 const request=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timeout'))},5000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}))})
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'forced-colors',value:'none'}]})
 await request('Page.navigate',{url:'http://127.0.0.1:'+server.address().port})
 let msg
 for(let i=0;i<120;i++){msg=(await request('Runtime.evaluate',{expression:"document.getElementById('result')?.textContent",returnByValue:true})).result.value;if(msg)break;await sleep(50)}
 if(!msg?.startsWith('PASS:'))throw Error(msg||'Fixture did not finish')
 console.log(msg)
 await request('Browser.close').catch(()=>{})
}finally{
 socket?.close();if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited.catch(()=>{})}
 server.close();if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-light-burst-fixture-'))await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200})
}
