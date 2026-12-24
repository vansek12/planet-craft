// Targeted real browser render regression; no production build or user data.
import {build} from 'vite'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {join,dirname,basename,resolve,extname} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,access,rm} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium'].filter(Boolean)
let exe
for(const p of candidates){try{await access(p);exe=p;break}catch{}}
if(!exe)throw Error('Set CHROME_PATH to a Chromium browser')
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:join(root,'tests/installed-list-render-entry.js'),formats:['es'],fileName:'installed-render'}}})
const assets=new Map([].concat(built).flatMap(x=>x.output).map(x=>['/'+x.fileName,x]))
const main=[...assets.values()].find(x=>x.type==='chunk'&&x.isEntry)
if(!main)throw Error('No component fixture entry')
const css=[...assets.keys()].filter(x=>x.endsWith('.css')).map(x=>'<link rel="stylesheet" href="'+x+'">').join('')
let done,timer;const result=new Promise(r=>done=r)
const server=createServer((req,res)=>{
 if(req.url==='/result'&&req.method==='POST'){let body='';req.on('data',x=>body+=x);req.on('end',()=>{done(JSON.parse(body));res.end('ok')});return}
 if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<!doctype html><meta charset="utf-8">'+css+'<main id="app"></main><script type="module" src="/'+main.fileName+'"></script>')}
 const asset=assets.get(req.url)
 if(!asset){res.writeHead(404);return res.end()}
 res.setHeader('content-type',asset.type==='chunk'?'text/javascript':extname(req.url)==='.css'?'text/css':'application/octet-stream');res.end(asset.code??asset.source)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await mkdtemp(join(tmpdir(),'planet-installed-render-'))
const proc=spawn(exe,['--headless=new','--disable-gpu','--disable-background-networking','--disable-extensions','--window-size=840,570','--no-default-browser-check','--no-first-run','--disable-background-timer-throttling','--user-data-dir='+dir,'http://127.0.0.1:'+server.address().port],{stdio:'ignore',windowsHide:true})
try{
 const out=await Promise.race([result,new Promise((_,j)=>timer=setTimeout(()=>j(Error('No installed-list fixture result after 30 seconds')),30000))])
 if(out.error)throw Error(JSON.stringify(out))
 if(process.argv.includes('--regression'))for(const sample of [...out.selection,...out.loading]){
  if(sample.t>40||sample.size>10||sample.diff>12)throw Error('Unchanged rows rerendered: '+JSON.stringify(sample))
 }
 console.log(JSON.stringify(out))
}finally{
 clearTimeout(timer);server.close()
 const died=new Promise(r=>proc.once('exit',r));proc.kill();await Promise.race([died,new Promise(r=>setTimeout(r,1200))])
 if(dirname(resolve(dir))===resolve(tmpdir())&&basename(dir).startsWith('planet-installed-render-'))await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
