// Synthetic launcher data only. Run from frontend: node tests/dither-smoke.mjs.
// Tests the actual GLSL output and mounted Vue Command Center card. No launcher, private
// screenshot folder or user browser profile is used.
import {build} from 'vite'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {join,dirname,basename,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,access,rm,readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const candidates=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe')].filter(Boolean)
let exe
for(const p of candidates){try{await access(p);exe=p;break}catch{}}
if(!exe)throw Error('Set CHROME_PATH to a Chromium browser')
const startupBaseline=process.argv.includes('--startup-art-baseline'),startupArt=startupBaseline||process.argv.includes('--startup-art-only')
const frozen=startupBaseline?await readFile(process.env.PC_DITHER_BASELINE_PATH||(()=>{throw Error('Provide PC_DITHER_BASELINE_PATH for the isolated frozen SFC')})(),'utf8'):null
const overrideId=join(root,'src','DynamicHalftone.vue').split('\\').join('/')
const baselinePlugin=frozen?[{name:'frozen-art-startup-baseline',enforce:'pre',load(id){if(id.split('\\').join('/')===overrideId)return frozen}}]:[]
const built=await build({root,plugins:baselinePlugin,logLevel:"error",define:{"process.env.NODE_ENV":JSON.stringify("production")},build:{write:false,lib:{entry:join(root,startupArt?"tests/startup-art-entry.js":process.argv.includes("--inactive-only")?"tests/inactive-effects-entry.js":(process.argv.includes("--graphics-perf")?"tests/graphics-perf-entry.js":"tests/dither-entry.js")),formats:["es"],fileName:"test"}}})
const assets=new Map([].concat(built).flatMap(x=>x.output).map(x=>['/'+x.fileName,x]))
const script=[...assets].find(([,x])=>x.type==='chunk'&&x.isEntry)[0]
const css=[...assets.keys()].filter(x=>x.endsWith('.css')).map(x=>'<link rel="stylesheet" href="'+x+'">').join('')
let done,timer;const result=new Promise(r=>done=r)
const server=createServer((req,res)=>{
 if(req.url==='/result'&&req.method==='POST'){let body='';req.on('data',x=>body+=x);req.on('end',()=>{done(JSON.parse(body));res.end('ok')});return}
 if(req.url==='/'){res.setHeader('content-type','text/html');return res.end('<html><meta charset="utf-8">'+css+'<button id="trigger">Open</button><main id="app"></main><script type="module" src="'+script+'"></script></html>')}
 const asset=assets.get(req.url)
 if(!asset){res.writeHead(404);return res.end()}
 res.setHeader('content-type',asset.type==='chunk'?'text/javascript':'text/css');res.end(asset.code??asset.source)
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const dir=await mkdtemp(join(tmpdir(),'planet-dither-'))
const proc=spawn(exe,['--headless=new',...(startupArt?['--enable-gpu','--use-angle=d3d11']:['--enable-unsafe-swiftshader','--use-angle=swiftshader']),'--disable-background-networking','--disable-extensions','--no-default-browser-check','--no-first-run','--disable-background-timer-throttling','--user-data-dir='+dir,'http://127.0.0.1:'+server.address().port+(startupBaseline?'#startup-art-baseline':process.argv.includes('--retained-only')?'#retained-only':'')],{stdio:'ignore',windowsHide:true})
try{
 const out=await Promise.race([result,new Promise((_,j)=>timer=setTimeout(()=>j(Error('No GPU fixture result after 30 seconds')),30000))])
 if(out.error)throw Error(out.error)
 console.log('PASS '+out.result.length+' checks: '+out.result.join('; '))
}finally{
 clearTimeout(timer);server.close()
 const died=new Promise(r=>proc.once('exit',r));proc.kill();await Promise.race([died,new Promise(r=>setTimeout(r,1200))])
 if(dirname(resolve(dir))===resolve(tmpdir())&&basename(dir).startsWith('planet-dither-'))await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}

