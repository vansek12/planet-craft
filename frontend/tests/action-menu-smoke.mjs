// Compile only this fixture in memory; no app build, native launch or real profile.
import { build } from 'vite'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access,mkdtemp,rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const output=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry:path.join(root,process.argv.includes('--arc')?'tests/arc-menu-entry.js':'tests/action-menu-entry.js'),formats:['es'],fileName:'action-menu-test'}}})
const assets=[].concat(output).flatMap(x=>x.output),entry=assets.find(x=>x.isEntry)
const html='<!doctype html><meta charset=utf-8>'+assets.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel=stylesheet href="/'+x.fileName+'">').join('')+'<style>#portal{position:relative;height:430px}.cmd-action-panel{min-width:250px;min-height:180px}</style><div id=app></div><div id=portal class="pc-shell shell"></div><pre id=result></pre><script type=module src="/'+entry.fileName+'"></script>'
const server=createServer((req,res)=>{const a=assets.find(x=>'/'+x.fileName===req.url);if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end(html)}else if(a){res.writeHead(200,{'Content-Type':a.fileName.endsWith('.css')?'text/css':'text/javascript'});res.end(a.code||a.source)}else{res.writeHead(404);res.end()}})
const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google/Chrome/Application/chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let exe;for(const p of candidates){try{await access(p);exe=p;break}catch{}}
if(!exe)throw Error('Set CHROME_PATH for the isolated Actions test.')
const dir=await mkdtemp(path.join(os.tmpdir(),'planet-actions-fixture-'))
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const {stdout}=await promisify(execFile)(exe,['--headless=new',...(process.argv.includes('--arc')?['--window-size=980,720']:[]),'--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--user-data-dir='+dir,'--dump-dom','--virtual-time-budget='+ (process.argv.includes('--arc')?'15000':'5000'),'http://127.0.0.1:'+server.address().port],{windowsHide:true,maxBuffer:1600000,timeout:40000})
 const msg=stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];if(!msg?.startsWith('PASS:'))throw Error(msg||'Fixture did not finish');console.log(msg)
}finally{
 server.close()
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-actions-fixture-'))await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200})
}
