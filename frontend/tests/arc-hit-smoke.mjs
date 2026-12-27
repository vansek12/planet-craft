// Actual Chromium pointer input, not element.click(). The fixture runs only
// synthetic actions inside a temporary browser profile on loopback.
import {build} from 'vite'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createServer} from 'node:http'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url)),browsers=[process.env.CHROME_PATH,process.env.PROGRAMFILES&&path.join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),process.env['ProgramFiles(x86)']&&path.join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),'/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean)
let chrome;for(const exe of browsers){try{await fs.access(exe);chrome=exe;break}catch{}}
if(!chrome)throw Error('Set CHROME_PATH')
const built=await build({root,logLevel:'error',define:{'process.env.NODE_ENV':JSON.stringify('production')},build:{write:false,lib:{entry:path.join(root,'tests/arc-hit-entry.js'),formats:['es'],fileName:'arc-hit'}}})
const contents=[].concat(built).flatMap(x=>x.output),entry=contents.find(x=>x.type==='chunk'&&x.isEntry).fileName,ext={'.js':'text/javascript','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.json':'application/json'}
const assets=new Map(contents.map(x=>['/'+x.fileName,[ext[path.extname(x.fileName)]||'application/octet-stream',x.type==='chunk'?x.code:x.source]])),css=contents.filter(x=>x.fileName.endsWith('.css')).map(x=>'<link rel="stylesheet" href="/'+x.fileName+'">').join('')
const html='<!doctype html><meta charset="utf-8">'+css+'<div id="app"></div><script type="module" src="/'+entry+'"></script>',policy="default-src 'self' data: blob:; connect-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const server=createServer(async(req,res)=>{const url=new URL(req.url,'http://127.0.0.1').pathname;if(url==='/'){res.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':policy});return res.end(html)}let item=assets.get(url);if(!item&&/^\/(logo\.png|icons\/3d\/[a-z0-9_-]+\.png|fonts\/[a-zA-Z0-9_.-]+\.woff2)$/.test(url)){try{const p=path.resolve(root,'public','.'+url),base=path.resolve(root,'public');if(p.startsWith(base+path.sep))item=[ext[path.extname(p)],await fs.readFile(p)]}catch{}}if(!item){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Type':item[0]});res.end(item[1])})
await new Promise(r=>server.listen(0,'127.0.0.1',r));const dir=await fs.mkdtemp(path.join(os.tmpdir(),'planet-arc-hit-fixture-')),delay=ms=>new Promise(r=>setTimeout(r,ms))
const child=spawn(chrome,['--headless=new','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-extensions','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+dir,'--window-size=980,720','http://127.0.0.1:'+server.address().port],{stdio:'ignore',windowsHide:true})
let socket,port
try{
 for(let i=0;i<200;i++){try{port=Number((await fs.readFile(path.join(dir,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0]);if(port)break}catch{}await delay(50)}if(!port)throw Error('DevTools unavailable')
 let page;for(let i=0;i<100;i++){try{page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:'+server.address().port));if(page)break}catch{}await delay(100)}if(!page)throw Error('Fixture page unavailable')
 socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=no});let seq=0;const pending=new Map();socket.onmessage=e=>{const x=JSON.parse(e.data);if(x.id&&pending.has(x.id)){pending.get(x.id)(x);pending.delete(x.id)}}
 const cdp=(method,params={},timeout=6000)=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},timeout);pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(JSON.stringify(x.error))):resolve(x.result)});socket.send(JSON.stringify({id,method,params}))})
 const js=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result.value
 const state=()=>js('window.arcHit?.state()'),wait=async(fn,label)=>{for(let i=0;i<150;i++){const value=await state();if(value&&fn(value))return value;await delay(25)}throw Error(label+': '+JSON.stringify(await state()))}
 const click=async(x,y)=>{await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1})},center=r=>[r.x+r.width/2,r.y+r.height/2]
 const escape=async()=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})}
 const sameRect=(a,b)=>['left','top','width','height'].every(k=>Math.abs(a[k]-b[k])<.3),overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
 // Isolated fixture only: make optical support deterministic without
 // changing the owner's OS motion/contrast/transparency preferences.
 await cdp('Emulation.setEmulatedMedia',{features:['prefers-reduced-transparency','prefers-reduced-motion','prefers-contrast'].map(name=>({name,value:'no-preference'}))})
 const initial=await wait(s=>s.ready,'actual Actions trigger');assert.deepEqual(initial.settings,{size:46,radius:156,revision:2})
 const open=async()=>{const s=await state();await click(...center(s.anchor));return wait(s=>s.open&&s.settled,'Arc physically settled')}
 let shown=await open(),keys=shown.circles.map(a=>a.key);assert.ok(keys.length>=4&&keys[0]==='friends'&&keys[1]==='operations'&&keys.at(-1)==='__all-actions__',JSON.stringify(shown))
 const first=shown.circles[0].rect,last=shown.circles.at(-1).rect;assert.ok(Math.abs(center(first)[1]-center(shown.anchor)[1])<12);assert.ok(shown.boundary.right-last.right<22)
 for(const a of shown.circles){assert.ok(Math.abs(a.rect.width-46)<3&&Math.abs(a.rect.height-46)<3);assert.ok(!overlap(a.rect,shown.resume)&&!overlap(a.rect,shown.play)&&!overlap(a.rect,shown.anchor));assert.ok(a.rect.right<=shown.boundary.right&&a.rect.bottom<=shown.boundary.bottom)}
 // Reproduce the old transparent elevated footer hit interception on a
 // lower-rim point, then remove the test-only inline override.
 const lower=[center(first)[0],center(first)[1]+first.height*.44];await js('window.arcHit.oldFooter(true)');const former=await js('window.arcHit.hit('+lower.join(',')+')');await js('window.arcHit.oldFooter(false)');const fixed=await js('window.arcHit.hit('+lower.join(',')+')');assert.equal(fixed.key,keys[0]);assert.ok(former.key!==keys[0]&&former.footer,JSON.stringify({former,fixed,lower,footer:shown.footer}))
 let verified=0,glassReady=0;const dispatch={friends:['command','friends'],operations:['command','operations'],primary:['play','arc-hit-fixture'],manage:['inspect','arc-hit-fixture'],fav:['favorite','arc-hit-fixture'],folder:['folder','arc-hit-fixture'],library:['command','library'],settings:['command','settings']}
 for(const id of keys){for(const [dx,dy] of [[-.43,0],[.43,0],[0,-.43],[0,.43]]){
  if(!shown?.open)shown=await open();const current=shown.circles.find(x=>x.key===id);assert.ok(current&&!current.disabled,'missing rim test '+id);assert.ok(current.rect.width>=43)
  const [x0,y0]=center(current.rect),x=x0+dx*current.rect.width,y=y0+dy*current.rect.height;
  const hit=await js('window.arcHit.hit('+x+','+y+')');assert.equal(hit.key,id,'near-rim hit: '+JSON.stringify({id,dx,dy,hit}));const n=shown.events.length,c=shown.clicks.length
  if(current.glass)glassReady++
  await click(x,y)
  const after=await wait(s=>id==='__all-actions__'?s.classic&&!s.open:!s.leaving,'exact menu action '+id)
  assert.deepEqual(after.clicks.slice(c),[id],'actual pointer target must be circle once');assert.deepEqual(after.events.slice(n),id==='__all-actions__'?[]:[dispatch[id]],'no underlying row or duplicate dispatch')
  if(id==='__all-actions__'){await escape();await wait(s=>!s.classic,'classic closed')}
  shown=null;verified++
  // Exercise actual optical layer as well as solid style in the same run.
  if(verified===1)await js('window.arcHit.glass()')
 }}
 // Local painted path, real theme color, no invisible rectangular hit area.
 shown=await open();assert.ok(shown.fanGlass&&shown.circles.every(c=>c.glass),'settled native-marked sector and circles use upstream planes');assert.equal(glassReady,verified-1);assert.ok(shown.fan&&shown.closeButton);assert.ok(shown.fan.width<shown.boundary.width*.4&&shown.fan.height<shown.boundary.height*.5);assert.ok(!overlap(shown.fan,shown.resume));assert.ok(shown.circles.every(c=>!overlap(c.rect,shown.closeButton)))
 const frames=()=>cdp('Runtime.evaluate',{expression:'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))',awaitPromise:true})
 const capture=async()=>{await frames();return (await cdp('Page.captureScreenshot',{format:'png'})).data}
 const officialScales=()=>js("[...document.querySelectorAll('#pc-wxperia-sector feDisplacementMap,#pc-wxperia-bead feDisplacementMap')].map(e=>Number(e.getAttribute('scale')))")
 await js('arcHit.calibration(true);arcHit.refraction(0)');const zero=await capture(),scales0=await officialScales()
 await js('arcHit.refraction(35)');const medium=await capture(),scales35=await officialScales()
 await js('arcHit.refraction(100)');const full=await capture(),scales100=await officialScales()
 assert.ok(scales0.length>0&&scales0.every(n=>n===0)&&scales35.every((n,i)=>Math.abs(n)>0&&Math.abs(n)<Math.abs(scales100[i])),JSON.stringify({scales0,scales35,scales100}))
 const legacySector=async(on)=>js("(()=>{const s=document.querySelector('.pc-arc-sector-seat'),p=s.firstElementChild,w=p.firstElementChild;for(const [e,k,v] of [[s,'--pc-wxperia-role','url(#pc-wxperia-floating)'],[s,'--pc-wxperia-radius','50%'],[s,'--pc-wxperia-inset','0 auto auto 0'],[p,'width','200%'],[p,'height','200%']]){if("+on+")e.style.setProperty(k,v);else e.style.removeProperty(k)}const r=w.getBoundingClientRect();return {w:r.width,h:r.height,role:getComputedStyle(w).filter}})()")
 const cropped=await legacySector(false),legacy=await legacySector(true),prior=await capture()
 assert.match(cropped.role,/pc-wxperia-sector/);assert.match(legacy.role,/pc-wxperia-floating/)
 assert.ok(Math.abs(legacy.w/cropped.w-2)<.01&&Math.abs(legacy.h/cropped.h-2)<.01,JSON.stringify({cropped,legacy}))
 // Same test-only animated backdrop and filter scales. Measure actual RAF
 // delivery, not a declared number of filters. No speed threshold here:
 // native WebView2 GPU performance is measured by a separate final run.
 const timed=async()=>{const result=await cdp('Runtime.evaluate',{expression:"new Promise(resolve=>{const b=document.querySelector('.qa-optic-calibration');let last=0,n=0,d=[];function f(t){if(last&&n>5)d.push(t-last);last=t;b.style.backgroundPosition=(n%12)+'px 0';if(++n<30)requestAnimationFrame(f);else{b.style.backgroundPosition='';d.sort((a,b)=>a-b);resolve({frames:d.length,median:d[Math.floor(d.length*.5)],p95:d[Math.floor(d.length*.95)]})}}requestAnimationFrame(f)})",awaitPromise:true,returnByValue:true},25000);return result.result.value}
 const oldTiming=process.env.PC_ARC_PERF_PROBE==='1'?await timed():null;await legacySector(false);const cropTiming=process.env.PC_ARC_PERF_PROBE==='1'?await timed():null
 console.log('Sector composited footprint and identical moving calibration benchmark (isolated Chromium):',JSON.stringify({cropped,legacy,areaReduction:1-(cropped.w*cropped.h)/(legacy.w*legacy.h),oldTiming,cropTiming}))
 await js('arcHit.identityBeads()');const withoutBeads=await capture()
 const lensGeometry=await js("({sector:document.querySelector('.pc-arc-sector-seat').getBoundingClientRect().toJSON(),beads:[...document.querySelectorAll('.pc-arc-position button:not(:disabled)')].map(e=>e.getBoundingClientRect().toJSON())})")
 const measurePixels=async(z,f,m,g)=>{
  const decode=async s=>{const img=new Image();img.src='data:image/png;base64,'+s;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);return {p:ctx.getImageData(0,0,c.width,c.height).data,w:c.width}}
  const [a,b,c]=await Promise.all([z,f,m].map(decode)),r=g.sector,beads=g.beads,sector={changed:0,peak:0},individual=beads.map(()=>({changed:0,peak:0}))
  const add=(stat,p,q,k)=>{const d=Math.max(Math.abs(p[k]-q[k]),Math.abs(p[k+1]-q[k+1]),Math.abs(p[k+2]-q[k+2]));if(d>=12)stat.changed++;stat.peak=Math.max(stat.peak,d)}
  for(let y=Math.ceil(r.top);y<r.bottom;y++)for(let x=Math.ceil(r.left);x<r.right;x++){
   const scale=b.w/window.innerWidth,k=(Math.floor((y+.5)*scale)*b.w+Math.floor((x+.5)*scale))*4,d=Math.hypot(r.right-x,r.bottom-y),distances=beads.map(o=>Math.hypot(x-o.left-o.width/2,y-o.top-o.height/2))
   if(d<r.width-3&&d>r.width-20&&distances.every((v,i)=>v>beads[i].width/2+6))add(sector,b.p,a.p,k)
   for(let i=0;i<beads.length;i++){const radius=beads[i].width/2;if(distances[i]>radius*.52&&distances[i]<radius-2)add(individual[i],b.p,c.p,k)}
  }
  return {sector,individual}
 }
 const compare=async(z,f,m)=>(await cdp('Runtime.evaluate',{expression:'('+measurePixels.toString()+')('+[z,f,m,lensGeometry].map(JSON.stringify).join(',')+')',awaitPromise:true,returnByValue:true})).result.value
 const metrics=await compare(zero,full,withoutBeads),intermediate=await compare(zero,medium,zero),equivalence=await compare(prior,full,prior)
 assert.ok(equivalence.sector.changed<=metrics.sector.changed*.35,'preserve prior full-disk optical signal: '+JSON.stringify({equivalence,metrics}))
 console.log('Prior full disk vs cropped quarter: ΔRGB≥12 changes (must be far smaller than actual min/max displacement):',JSON.stringify(equivalence))
 assert.ok(intermediate.sector.changed>=80&&intermediate.individual.every(m=>m.changed>=12),'visible optics at 35%: '+JSON.stringify(intermediate))
 assert.ok(metrics&&metrics.sector.changed>=100&&metrics.individual.every(m=>m.changed>=12),'real optical displacement in sector and each bead: '+JSON.stringify(metrics))
 console.log('Same-scene native-marked Chromium (not a WebView2 result), sector and isolated per-bead pixels >=12:',JSON.stringify(metrics))
 console.log('35% strength pixel change:',JSON.stringify(intermediate))
 await js('arcHit.calibration(false);arcHit.refraction(35)')
 // Check the actual Command Center without the test-only calibration art.
 // Slot geometry and labels remain those of the running component.
 const styleFor=async()=>js("(()=>{const e=document.querySelector('[data-menu-action=__close-actions__]'),c=getComputedStyle(e),w=getComputedStyle(e.querySelector('.pc-wxperia-warp'));return {hover:e.matches(':hover'),active:e.matches(':active'),focus:e.matches(':focus-visible'),outline:c.outlineWidth,offset:c.outlineOffset,borders:[c.borderTopColor,c.borderRightColor,c.borderBottomColor,c.borderLeftColor],transform:new DOMMatrix(c.transform).a,shadow:c.boxShadow,warp:w.filter,bg:c.backgroundColor,light:c.getPropertyValue('--pc-optic-light').trim(),feedback:c.getPropertyValue('--pc-optic-feedback').trim()}})()")
 const waitStyle=async(fn,label)=>{let value;for(let i=0;i<8;i++){await frames();value=await styleFor();if(fn(value))return value}throw Error(label+': '+JSON.stringify(value))}
 const evidence=async(name)=>{if(process.env.PC_ARC_QA_CAPTURE){const png=await capture();await fs.writeFile(path.join(process.env.PC_ARC_QA_CAPTURE,name+'.png'),Buffer.from(png,'base64'))}}
 await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:30,y:28});await delay(185)
 const neutral=await waitStyle(s=>!s.hover&&!s.active&&Math.abs(s.transform-1)<.01,'neutral restored');assert.match(neutral.warp,/pc-wxperia-bead/);assert.equal(neutral.light,'none');await evidence('normal')
 const [cx,cy]=center((await state()).closeButton);await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:cx,y:cy})
 const hover=await waitStyle(s=>s.hover&&s.transform>=1.035&&s.transform<1.10&&s.borders[0]!==neutral.borders[0]&&s.shadow!==neutral.shadow,'hover rendered');assert.equal(hover.warp,neutral.warp);assert.equal(hover.light,'none');assert.notEqual(hover.feedback,neutral.feedback);await evidence('hover')
 await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:cx,y:cy,button:'left',buttons:1,clickCount:1});
 const pressed=await waitStyle(s=>s.active&&s.transform<.97&&s.transform>.88&&s.shadow!==hover.shadow,'press rendered');assert.equal(pressed.warp,neutral.warp);assert.equal(pressed.light,'none');assert.notEqual(pressed.feedback,hover.feedback);await evidence('press')
 await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:cx,y:cy,button:'left',buttons:0,clickCount:1});await wait(s=>!s.leaving,'close bead released')
 shown=await open();await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:30,y:28})
 await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});await delay(185)
 const focused=await waitStyle(s=>s.focus&&parseFloat(s.outline)>=2&&s.offset==='-1px'&&s.borders.every(b=>b==='rgba(0, 0, 0, 0)'),'one keyboard ring');assert.equal(focused.warp,neutral.warp);await evidence('keyboard-focus')
 await escape();await wait(s=>!s.leaving,'polish checks completed')
 shown=await open();await js('arcHit.refraction(94)')
 console.log('Normal UI: hover/press and single keyboard ring retain lens:',JSON.stringify({neutral,hover,pressed,focused}))
 const corner=shown.circles[0].rect,xy=[corner.left+1,corner.bottom-1],hit=await js('window.arcHit.hit('+xy.join(',')+')');assert.notEqual(hit.key,keys[0],'outside circular visual target stays outside')
 await js('window.arcHit.theme("oled")');assert.equal((await state()).fanFill,'rgb(0, 0, 0)');await js('window.arcHit.theme("light")');assert.equal((await state()).fanFill,'rgb(250, 251, 252)')
 const inside=await js('window.arcHit.fanPoint(true)'),outside=await js('window.arcHit.fanPoint(false)');assert.ok(inside&&outside,'painted inside and uncovered outside points exist');assert.equal((await js('window.arcHit.hit('+inside.join(',')+')')).fan,true);assert.equal((await js('window.arcHit.hit('+outside.join(',')+')')).fan,false)
 let n=shown.events.length;await click(...inside);let after=await wait(s=>!s.leaving,'inside painted fan closes safely');assert.equal(after.events.length,n,'covered row did not dispatch')
 shown=await open();n=shown.events.length;const close=shown.closeButton,cc=center(close);const rim=[cc[0]+close.width*.42,cc[1]];assert.equal((await js('window.arcHit.hit('+rim.join(',')+')')).key,'__close-actions__');await click(...rim);after=await wait(s=>!s.leaving,'X closes by full circular target');assert.equal(after.events.length,n)
 shown=await open();await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End',windowsVirtualKeyCode:35});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35});assert.equal((await state()).active,'__close-actions__');await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await wait(s=>!s.leaving,'keyboard X closes');assert.equal((await state()).events.length,n)
 // Reversible fan paint uses the same sampled spring as the real circles.
 await click(...center((await state()).anchor));await wait(s=>s.fanAnimations>0,'fan expansion animation');const mid=await js('window.arcHit.poseFan(80)');assert.ok(mid>0&&mid<1,JSON.stringify(mid));await click(...center((await state()).anchor));const reverse=await wait(s=>s.leaving&&!s.open&&s.fanAnimations>0,'fan reverse');assert.ok(Math.abs(reverse.fanScale-mid)<.45,'fan reversed from current position');await wait(s=>!s.leaving,'fan gathered')
 await js('window.arcHit.reduced()');shown=await open();assert.equal(shown.fanAnimations,0);assert.equal(shown.fanScale,1);await escape();const end=await wait(s=>!s.leaving,'escape closed reduced');assert.ok(sameRect(initial.boundary,end.boundary)&&sameRect(initial.anchor,end.anchor)&&sameRect(initial.resume,end.resume));assert.equal(end.events.length,n)
 console.log('PASS '+verified+' actual CDP near-rim clicks + painted fan/theme/X/keyboard/reversal/reduced, '+glassReady+' with ready glass optical layer. Previous footer intercept: '+former.name+' → '+fixed.key+'. '+JSON.stringify({size:first.width,first:center(first),last:center(last),rightGap:shown.boundary.right-last.right,bounds:shown.boundary.width+'×'+shown.boundary.height}))
 await cdp('Browser.close').catch(()=>{})
}finally{socket?.close();if(child.exitCode===null){child.kill();await new Promise(r=>{const timer=setTimeout(r,1500);child.once('exit',()=>{clearTimeout(timer);r()})})}server.close();if(path.dirname(path.resolve(dir))===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('planet-arc-hit-fixture-'))await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
