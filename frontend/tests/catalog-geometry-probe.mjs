// Isolated whole-App DOM -> Tauri contract integration. No native Tauri process,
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

let browserProcess,socket,sequence=0;
const pending=new Map(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
function request(method,params={}){
 const id=++sequence;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},5000);
  pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(x.error.message)):resolve(x.result)});
  socket.send(JSON.stringify({id,method,params}));
 })
}
const evaluate=async expression=>(await request('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
try{
 const origin='http://127.0.0.1:'+server.address().port;
 browserProcess=spawn(chrome,['--headless=new','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--window-size=840,530','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:'ignore'});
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
 await request('Emulation.setDeviceMetricsOverride',{width:840,height:530,deviceScaleFactor:1,mobile:false});
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'reduce'}]});
 const large=process.argv.includes('--large-only');
 await request('Page.navigate',{url:origin+(large?'/?largeProbe&performanceProbe':'/?layout&catalogProbe')});
 let status;
 for(let i=0;i<(large?800:180)&&!status;i++){try{status=await evaluate('document.body?.dataset.result')}catch{}if(!status)await sleep(50)}
 if(large){
  if(status!=='pass')throw Error('Large workspace fixture failed: '+await evaluate('document.getElementById("summary")?.textContent'));
  console.log(await evaluate('document.getElementById("summary")?.textContent'));
  console.log(await evaluate('document.body.dataset.performanceStats'));
 }else{
 if(status!=='ready')throw Error('Fixture failed: '+await evaluate('document.getElementById("summary")?.textContent'));
 const geometry=JSON.parse(await evaluate('document.body.dataset.catalogProbe'));
 console.log(JSON.stringify(geometry.slice(0,2)));
 const evalNow=expression=>evaluate(expression);
 const actual=async ()=>JSON.parse(await evaluate("JSON.stringify((()=>{const q=s=>document.querySelector(s),box=e=>e?.getBoundingClientRect()?.toJSON(),m=q('.ws-master'),h=q('.cat-floating-head'),rows=[...m.querySelectorAll('.ws-row')],first=box(rows[0]),last=box(rows.at(-1)),grid=box(q('.ws-gallery-grid')),mid=rows.find(r=>box(r).top<box(h).bottom-8 && box(r).bottom>box(h).bottom-3);return {offset:m.scrollTop,max:m.scrollHeight-m.clientHeight,first:first.top,last:last.bottom,headerEnd:box(h).bottom,underHeader:!!mid,port:[box(m).top,box(m).bottom],grid,firstRow:[first,box(rows[1]),box(rows[2]),box(rows[3])].map(r=>[r.left,r.top,r.width,r.height]),columns:getComputedStyle(q('.ws-gallery-grid')).gridTemplateColumns,theme:document.documentElement.dataset.theme,topBackground:getComputedStyle(h).backgroundImage,paneVisible:!!q('.ws-detail'),edgeModes:[...document.querySelectorAll('[data-pc-edge-paint]')].map(e=>e.dataset.pcEdgeMaterial),edgeDepth:getComputedStyle(m).getPropertyValue('--pc-edge-depth')}})())"));
 const capture=async (name)=>{const screenshot=await request('Page.captureScreenshot',{format:'png'});const screenshotPath=path.join(os.tmpdir(),'planet-catalog-gallery-'+name+'.png');await fs.writeFile(screenshotPath,Buffer.from(screenshot.data,'base64'));console.log('Screenshot: '+screenshotPath)};
 const go=async expr=>{await evaluate("(()=>{const m=document.querySelector('.ws-master');m.scrollTo({top:"+expr+",behavior:'instant'});return true})()");await sleep(220)};
 function assert(v,m){if(!v)throw Error(m)}
 const checkMode=async mode=>{const chosen=await evaluate("window.__workspaceProbe.catalogMode('"+mode+"')");assert(chosen===mode,'catalog mode did not change: '+mode);await sleep(100)};
 const cardMetrics=JSON.parse(await evaluate("JSON.stringify((()=>{const q=s=>document.querySelector(s),row=q('.ws-row'),main=q('.ws-row-main'),desc=q('.ws-card-description'),act=q('.ws-card-action'),r=row.getBoundingClientRect();return {mode:q('.ws-gallery').dataset.pcCatalogView,titles:document.querySelectorAll('.ws-card-title').length,desc:desc.textContent.trim(),name:q('.ws-card-title').textContent.trim(),action:act.textContent.trim(),installed:document.querySelectorAll('.ws-card-installed').length,columns:getComputedStyle(q('.ws-gallery-grid')).gridTemplateColumns,rect:[r.width,r.height],scrollport:[q('.ws-master').clientWidth,q('.ws-master').clientHeight],bodyWidth:document.documentElement.scrollWidth}})())"));
 console.log('default cards',JSON.stringify(cardMetrics));
 assert(cardMetrics.mode==='cards'&&cardMetrics.titles===20&&cardMetrics.desc&&cardMetrics.name&&cardMetrics.action&&cardMetrics.installed>=1,'default informative cards do not expose real content/actions');
 assert(cardMetrics.columns.split(' ').length===2&&cardMetrics.rect[1]<cardMetrics.rect[0]&&cardMetrics.scrollport[1]>350,'default compact two-column cards clipped');
 for(const theme of ['dark','light']){await evaluate("document.documentElement.dataset.theme='"+theme+"'");await capture(theme+'-cards');}
 assert(await evaluate('window.__workspaceProbe.cardAction()'),'article install did not reuse modal with safe cancel');
 const sizeChange=async mode=>{assert(await evaluate("window.__workspaceProbe.catalogSize('"+mode+"')")===mode,'catalog size not applied');return await evaluate("getComputedStyle(document.querySelector('.ws-gallery-grid')).gridTemplateColumns.split(' ').length")};
 assert(await sizeChange('small')===3 && await sizeChange('large')===1 && await sizeChange('medium')===2,'catalog size did not change actual columns');
 await evaluate("document.documentElement.dataset.pcNavigationMode='fixed'");await sleep(150);
 assert(await evaluate("(()=>{const q=s=>document.querySelector(s).getBoundingClientRect();return q('.ws-master').top>=q('.cat-floating-head').bottom-1})()"),'fixed navigation still overlays catalog');
 await evaluate("document.documentElement.dataset.pcNavigationMode='auto'");await sleep(100);
 await checkMode('list');
 assert(await evaluate("getComputedStyle(document.querySelector('.ws-gallery-grid')).gridTemplateColumns.split(' ').length===1&&!!document.querySelector('.ws-card-title')&&!!document.querySelector('.ws-card-action')"),'list mode not informative single column');
 await capture('list');
 await checkMode('split');
 assert(await evaluate("!!document.querySelector('.ws-split.has-info-pane .pc-pane-resize')&&!!document.querySelector('.ws-detail.ws-prompt,.ws-detail .ws-install-action')"),'two-panel mode unavailable');
 await evaluate("document.querySelector('.ws-row-main').click()");await sleep(250);
 assert(await evaluate("!!document.querySelector('.ws-detail .ws-install-action')&&document.querySelector('.ws-master').clientWidth>200"),'split mode lost actual list/inspector');
 const splitBefore=await evaluate("Number(document.querySelector('.ws-split .pc-pane-resize').getAttribute('aria-valuenow'))");
 await evaluate("(()=>{const e=document.querySelector('.ws-split .pc-pane-resize');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));return true})()");
 await sleep(180);
 assert(await evaluate("Number(document.querySelector('.ws-split .pc-pane-resize').getAttribute('aria-valuenow'))")===splitBefore+8,'catalog keyboard width adjustment failed');
 const handlePoint=JSON.parse(await evaluate("JSON.stringify((()=>{const r=document.querySelector('.ws-split .pc-pane-resize').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height*.54}})())"));
 await request('Input.dispatchMouseEvent',{type:'mouseMoved',...handlePoint});
 await request('Input.dispatchMouseEvent',{type:'mousePressed',...handlePoint,button:'left',clickCount:1});
 await request('Input.dispatchMouseEvent',{type:'mouseMoved',x:handlePoint.x-32,y:handlePoint.y,button:'left',buttons:1});
 await sleep(100);
 await request('Input.dispatchMouseEvent',{type:'mouseReleased',x:handlePoint.x-32,y:handlePoint.y,button:'left',clickCount:1});
 await sleep(120);
 const resized=await evaluate("Number(document.querySelector('.ws-split .pc-pane-resize').getAttribute('aria-valuenow'))");
 assert(resized===splitBefore+40,'catalog pointer resize did not commit actual width: '+resized);
 await capture('split');
 await evaluate("window.__workspaceProbe.catalogFlag('Show details pane',false)");
 assert(await evaluate("!document.querySelector('.ws-split.has-info-pane .pc-pane-resize')&&!!document.querySelector('.ws-detail .ws-install-action')&&document.querySelector('.ws-master').clientWidth===0"),'hidden split pane made details unavailable');
 await evaluate("document.querySelector('.ws-detail-back').click()");await sleep(120);
 await evaluate("window.__workspaceProbe.catalogFlag('Show details pane',true)");
 await evaluate("window.__workspaceProbe.catalogFlag('Pin pane',false)");
 assert(await evaluate("!document.querySelector('.ws-detail')"),'unpinned catalog still shows idle pane');
 await evaluate("document.querySelector('.ws-row-main').click()");await sleep(130);
 assert(await evaluate("!!document.querySelector('.ws-split.has-info-pane .ws-install-action')"),'unpinned catalog does not open actual inspector');
 await evaluate("document.querySelector('.ws-detail-back').click()");await sleep(100);
 await evaluate("window.__workspaceProbe.catalogFlag('Pin pane',true)");
 await checkMode('gallery');
 await sleep(350);
 const art=JSON.parse(await evaluate("JSON.stringify((()=>{const rows=[...document.querySelectorAll('.ws-row')];return rows.slice(0,3).map(row=>{const img=row.querySelector('img'),button=row.querySelector('.ws-row-main'),r=row.getBoundingClientRect(),b=img.getBoundingClientRect();return {photo:!!row.querySelector('.ws-tile-photo'),fit:getComputedStyle(img).objectFit,loaded:img.complete&&img.naturalWidth>0,natural:[img.naturalWidth,img.naturalHeight],widthRatio:b.width/r.width,heightRatio:b.height/r.height,labels:row.querySelectorAll('.ws-row-lines,.ws-row-number').length,aria:button.getAttribute('aria-label'),tooltip:button.title}})})())"));
 console.log('image-only tile contract',JSON.stringify(art));
 assert(art[0].photo&&art[0].fit==='cover'&&art[0].natural[0]===640,'featured gallery not used');
 assert(art[1].photo&&art[1].loaded&&art[1].natural[0]===640,'failed featured gallery did not use real next image');
 assert(!art[2].photo&&art[2].fit==='contain'&&art[2].natural[0]===64,'icon fallback does not retain its aspect ratio');
 assert(art.every(x=>x.labels===0&&x.widthRatio>.99&&x.heightRatio>.99&&x.aria&&x.tooltip),'permanent card chrome or inaccessible media remains');
 for(const theme of ['dark','light']){
  await evaluate("document.documentElement.dataset.theme='"+theme+"'");
  await go('0');
  const top=await actual();await capture(theme+'-top');
  assert(!top.paneVisible && top.columns.split(' ').length===3 && top.firstRow[0][1]===top.firstRow[2][1] && top.firstRow[3][1]>top.firstRow[0][1],'gallery does not have three centered columns: '+JSON.stringify(top));
  assert(Math.abs(top.grid.x + top.grid.width - (840-top.grid.x))<=12,'grid is not centered: '+JSON.stringify(top));
  assert(top.grid.width/840>=.61&&top.grid.width/840<=.68,'gallery width not near reference proportions');
  assert(top.offset===0 && top.first>=top.headerEnd+2,'first gallery tiles clipped');
  assert(top.port[0]<top.headerEnd&&top.port[1]>500,'gallery scroller truncated by chrome');
  await go('95');
  const middle=await actual();await capture(theme+'-scroll');
  assert(middle.underHeader&&middle.edgeModes.includes('blur'),'no actual scroll/blur under head: '+JSON.stringify(middle));
  await go('m.scrollHeight');
  const bottom=await actual();
  assert(Math.abs(bottom.offset-bottom.max)<=1&&bottom.last<=bottom.port[1]-1,'last tile clipped at bottom: '+JSON.stringify(bottom));
  console.log(theme,JSON.stringify({top,middle,bottom}));
 }
 // Real keyboard, details, back, search and overflow, with unchanged data.
 await go('214');
 const before=await actual();
 await evaluate("(()=>{const b=document.querySelectorAll('.ws-row-main')[6];b.focus({preventScroll:true});b.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));return true})()");await sleep(120);
 assert(await evaluate("document.activeElement?.closest('.ws-row')?.getAttribute('data-motion-key') === document.querySelectorAll('.ws-row')[7].getAttribute('data-motion-key')"),'right arrow did not move to next real tile');
 const selected=await evaluate("document.activeElement.closest('.ws-row').getAttribute('data-motion-key')");
 const position=(await actual()).offset;
 await evaluate("document.activeElement.click()");await sleep(300);
 assert(await evaluate("!!document.querySelector('.ws-detail .ws-install-action')&&!document.querySelector('.ws-detail .ws-install-action').disabled&&getComputedStyle(document.querySelector('.ws-master')).display==='none'"),'actual installer/detail hidden or unavailable');
 const detailMetric=JSON.parse(await evaluate("JSON.stringify((()=>{const q=s=>document.querySelector(s),r=s=>q(s)?.getBoundingClientRect()?.toJSON();return {detail:r('.ws-detail'),heading:r('.ws-detail-header'),description:r('.ws-description'),scroll:q('.ws-detail').scrollTop,padding:getComputedStyle(q('.ws-detail')).paddingTop,sticky:getComputedStyle(q('.ws-detail-header')).top,position:getComputedStyle(q('.ws-detail-header')).position,install:r('.ws-install-action')}})())"));
 console.log('detail geometry',JSON.stringify(detailMetric));
 await capture('detail');
 assert(detailMetric.heading.bottom<=detailMetric.description.top+1,'detail title overlaps content');
 await evaluate("document.querySelector('.ws-detail-back').click()");await sleep(180);
 assert(await evaluate("document.activeElement.closest('.ws-row')?.getAttribute('data-motion-key')")===selected,'detail back lost exact originating card');
 assert(Math.abs((await actual()).offset-position)<=2,'back lost scroll position');
 await evaluate("document.querySelector('.cat-gallery-icon[aria-label*=Search]').click()");await sleep(120);
 assert(await evaluate("document.activeElement===document.querySelector('.cat-query')"),'search did not gain focus');
 await evaluate("document.querySelector('.cat-query').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));true");await sleep(90);
 await evaluate("document.querySelector('[aria-label=\"Catalog options\"]').click()");await sleep(120);
 assert(await evaluate("!!document.querySelector('.cat-gallery-pop #ws-target')&&!!document.querySelector('.cat-gallery-pop .cat-kind')&&!!document.querySelector('.cat-gallery-pop .cat-limit')"),'existing filters/type/limit unavailable in overflow');
 await capture('options');
 await evaluate('window.__workspaceProbe.library()');await sleep(180);
 const libraryMode=async mode=>{assert(await evaluate("window.__workspaceProbe.libraryMode('"+mode+"')")===mode,'library mode did not change: '+mode);await sleep(100)};
 assert(await evaluate("document.querySelector('.lib-frame').dataset.pcLibraryView==='list'&&!!document.querySelector('.lib-panes.has-info-pane .lib-detail')"),'default library list/inspector changed');
 await libraryMode('grid');
 assert(await evaluate("getComputedStyle(document.querySelector('.lib-items')).gridTemplateColumns.split(' ').length>=2"),'library grid did not use real columns');
 await capture('library-grid');
 const beforeWidth=await evaluate("Number(document.querySelector('.lib-panes .pc-pane-resize').getAttribute('aria-valuenow'))");
 await evaluate("(()=>{const e=document.querySelector('.lib-panes .pc-pane-resize');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));return true})()");
 await sleep(100);
 assert(await evaluate("Number(document.querySelector('.lib-panes .pc-pane-resize').getAttribute('aria-valuenow'))")===beforeWidth+8,'library keyboard pane resize failed');
 await evaluate("window.__workspaceProbe.libraryFlag('Show details pane',false)");
 assert(await evaluate("!document.querySelector('.lib-panes.has-info-pane')&&!document.querySelector('.lib-detail')"),'library hide pane did not affect layout');
 await evaluate("document.querySelector('[data-lib-row]').click()");await sleep(130);
 assert(await evaluate("!!document.querySelector('.lib-detail .lib-manage')&&getComputedStyle(document.querySelector('.lib-master')).display==='none'"),'hidden pane deprived user of full details');
 await evaluate("document.querySelector('.lib-detail-head button[aria-label=\"Close details\"]').click()");await sleep(100);
 await evaluate("window.__workspaceProbe.libraryFlag('Show details pane',true)");
 await evaluate("window.__workspaceProbe.libraryFlag('Pin pane',false)");
 assert(await evaluate("!document.querySelector('.lib-detail')"),'unpinned library pane still displayed without selection');
 await evaluate("document.querySelector('[data-lib-row]').click()");await sleep(130);
 assert(await evaluate("!!document.querySelector('.lib-panes.has-info-pane .lib-manage')"),'unpinned pane not available on selection');
 await evaluate("document.querySelector('.lib-detail-head button[aria-label=\"Close details\"]').click()");await sleep(100);
 await libraryMode('compact');
 assert(await evaluate("!!document.querySelector('.lib-master.dense')"),'compact library mode not applied');
 await libraryMode('list');
 await evaluate("window.__workspaceProbe.libraryFlag('Pin pane',true)");
 await evaluate("document.documentElement.dataset.pcNavigationMode='fixed'");await sleep(200);
 assert(await evaluate("(()=>{const q=s=>document.querySelector(s).getBoundingClientRect(),m=q('.lib-master');return m.top>=q('.lib-top').bottom-1&&m.bottom<=q('.lib-foot').top+1})()"),'fixed navigation still overlays library viewport');
 await capture('library-fixed');
 const persisted=await evaluate('window.__workspaceProbe.persisted()');
 console.log('persisted workspace modes',JSON.stringify({libraryMode:persisted.libraryViewMode,catalogView:persisted.catalogViewMode,libraryPaneWidth:persisted.libraryPaneWidth,catalogPaneWidth:persisted.catalogPaneWidth}));
 assert(persisted.libraryViewMode==='list'&&persisted.catalogViewMode==='gallery'&&persisted.libraryPaneWidth===beforeWidth+8&&persisted.catalogPaneWidth===splitBefore+40,'workspace choices not persisted through central settings');
 console.log('Gallery: real three columns, both themes, edge blur, scroll endpoint, active tile/keyboard, installer, back, search, overflow verified.');
 }

}finally{
 socket?.close();browserProcess?.kill();
 if(browserProcess)await new Promise(r=>{if(browserProcess.exitCode!==null||browserProcess.signalCode!==null)r();else{browserProcess.once('exit',r);setTimeout(r,1000)}});
 server.close();
 if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-app-flow-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
