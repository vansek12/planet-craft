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
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},6000);pending.set(id,x=>{clearTimeout(timer);x.error?reject(Error(JSON.stringify(x.error))):resolve(x.result)});socket.send(JSON.stringify({id,method,params}))})
 const js=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result.value
 const state=()=>js('window.arcHit?.state()'),wait=async(fn,label)=>{for(let i=0;i<150;i++){const value=await state();if(value&&fn(value))return value;await delay(25)}throw Error(label+': '+JSON.stringify(await state()))}
 const click=async(x,y)=>{await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1})},center=r=>[r.x+r.width/2,r.y+r.height/2]
 const escape=async()=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})}
 const sameRect=(a,b)=>['left','top','width','height'].every(k=>Math.abs(a[k]-b[k])<.3),overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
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
 shown=await open();assert.ok(shown.fan&&shown.closeButton);assert.ok(shown.fan.width<shown.boundary.width*.4&&shown.fan.height<shown.boundary.height*.5);assert.ok(!overlap(shown.fan,shown.resume));assert.ok(shown.circles.every(c=>!overlap(c.rect,shown.closeButton)))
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
