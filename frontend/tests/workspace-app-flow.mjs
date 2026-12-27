// Isolated whole-App DOM -> Tauri contract integration. No native Tauri process,
// real user storage, credentials, Minecraft, or public network are used.
import {build} from 'vite';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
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
try{
 const {stdout}=await promisify(execFile)(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--user-data-dir='+dir,'--dump-dom','--virtual-time-budget='+ (process.argv.includes('--live-pack')?'45000':'22000'),process.argv.includes('--ux-small')?'--window-size=460,300':process.argv.includes('--ux')||process.argv.includes('--installed-only')?'--window-size=840,530':process.argv.includes('--layout-only')?'--window-size=1140,740':'--window-size=1280,920','http://127.0.0.1:'+server.address().port+(process.argv.includes('--ux')||process.argv.includes('--ux-small')?'/?ux':process.argv.includes('--live-mode-only')?'/?liveModeProbe':process.argv.includes('--live-pack')?'/?livePackProbe':process.argv.includes('--performance-settings')?'/?performanceSettings':process.argv.includes('--arc-settings')?'/?arcSettings':process.argv.includes('--launcher-update')?'/?launcherUpdate':process.argv.includes('--startup-baseline')?'/?startupPerf=baseline':process.argv.includes('--startup-perf')?'/?startupPerf=check':process.argv.includes('--installed-only')?'/?installedProbe':process.argv.includes('--layout-only')?'/?layout':'')],{timeout:60000,maxBuffer:3600000,windowsHide:true});
 const summary=stdout.match(/<pre id="summary">([\s\S]*?)<\/pre>/)?.[1];
 if(!stdout.includes('data-result="pass"'))throw Error(summary||'Whole-App fixture did not finish.');
 console.log(summary);
}finally{
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-app-flow-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
