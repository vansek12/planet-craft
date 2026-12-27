import {createApp,h,ref,nextTick,Transition} from 'vue'
import {prepareQuickSource} from '../src/interactionMotion.js'
import CommandSurface from '../src/CommandSurface.vue'
import DynamicHalftone from '../src/DynamicHalftone.vue'
import {createGLHalftone,createStaticHalftone} from '../src/halftoneRenderer.js'
import {halftoneBudget} from '../src/halftoneField.js'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
const checks=[],ok=(name,pass)=>{if(!pass)throw Error(name);checks.push(name)}
const delay=t=>new Promise(r=>setTimeout(r,t))
async function wait(f,label){for(let i=0;i<150;i++){if(f())return;await delay(25)}throw Error('Timed out: '+label)}
async function run(){
 const c=document.createElement('canvas'),sCanvas=document.createElement('canvas'),glr=createGLHalftone(c),cpu=createStaticHalftone(sCanvas)
 const b=halftoneBudget(256,72,1),s={time:1.75,neutral:[.75,.76,.78],accent:[.2,.9,.4],light:0,shields:[],intro:1,trailCount:0,trail:new Float32Array(48),rippleCount:0,ripples:new Float32Array(16)}
 ok('real WebGL2 two-pass programs compile',!!glr)
 const gl=c.getContext('webgl2'),pixels=()=>{glr.draw(b,s);const p=new Uint8Array(c.width*c.height*4);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,p);return p}
 const first=pixels(),alpha=(p,x,y)=>p[(y*b.pixelWidth+x)*4+3]
 const tones=new Set();let pairs=true
 for(let y=0;y<b.pixelHeight;y+=2)for(let x=0;x<b.pixelWidth;x+=2){
  const a=alpha(first,x,y);tones.add(a);pairs&&=a===alpha(first,x+1,y)&&a===alpha(first,x,y+1)
 }
 ok('exactly four ordered shades; 2x2 square cells rather than dots',tones.size===4&&pairs)
 ok('dark default high tone capped for quieter relief',Math.max(...tones)>=110&&Math.max(...tones)<=119)
 cpu.draw(b,s);const sp=sCanvas.getContext('2d').getImageData(0,0,c.width,c.height).data
 let same=0,total=0
 for(let y=0;y<c.height;y+=2)for(let x=0;x<c.width;x+=2){same+=Math.abs(alpha(first,x,y)-alpha(sp,x,c.height-1-y))<=1;total++}
 ok('static CPU fallback matches GPU Bayer wave in >=97% of sample cells ('+(100*same/total).toFixed(2)+'%)',same/total>=.97)
 s.trailCount=1;s.trail.set([0,0,1]);const erased=pixels()
 let near=0,far=0
 for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const dif=alpha(first,x,y)-alpha(erased,x,y);if(dif>0){if(Math.hypot(x-c.width/2,y-c.height/2)<25)near++;else far++}}
 ok('supplied cursor eraser is local',near>30&&far===0)
 s.trailCount=0;s.shields=[[30,20,90,54]];const shielded=pixels()
 let bright=0,dim=0;for(let y=24;y<50;y++)for(let x=35;x<85;x++){bright+=alpha(first,x,y);dim+=alpha(shielded,x,y)}
 ok('real foreground protection on GPU',bright>1000&&dim<bright*.13)
 s.shields=[];s.time+=4;const later=pixels();ok('organic field morphs without translating its lattice',first.some((n,i)=>i%4===3&&n!==later[i]))
 s.intensity=.5;const low=pixels();s.intensity=1.5;const high=pixels()
 const peak=p=>{let v=0;for(let i=3;i<p.length;i+=4)v=Math.max(v,p[i]);return v}
 ok('effect intensity meaningfully controls actual GPU ink contrast',peak(low)<=62&&peak(high)>=150&&peak(high)<=177)
 cpu.draw(b,s);const intensified=sCanvas.getContext('2d').getImageData(0,0,c.width,c.height).data
 let matched=0,checked=0;for(let y=0;y<c.height;y+=2)for(let x=0;x<c.width;x+=2){matched+=Math.abs(alpha(high,x,y)-alpha(intensified,x,c.height-1-y))<=1;checked++}
 ok('intensity-adjusted wave retains CPU/GPU parity',matched/checked>=.97)
 s.intensity=1
 s.neutral=[.15,.18,.22];s.light=1;const light=pixels();ok('light/dark/accent uniforms affect the actual pixels',later.some((n,i)=>i%4===0&&n>light[i]+20))
 ok('light theme keeps softer dark-ink peak',peak(light)<=73&&peak(light)>=68)
 ok('no GL error after rendering',gl.getError()===gl.NO_ERROR);glr.dispose();cpu.dispose();gl.getExtension('WEBGL_lose_context')?.loseContext()
 const root=document.documentElement;root.dataset.motion='full';root.dataset.theme='dark'
 const origin=window.matchMedia.bind(window)
 const reduced=new EventTarget();reduced.matches=false
 window.matchMedia=q=>q==='(prefers-reduced-motion: reduce)'?reduced:origin(q)
 const builds=ref([]),plays=[],card=()=>document.querySelector('.home-resume'),art=()=>card()?.querySelector('[data-pc-artwork]')
 const m=document.getElementById('app');m.className='pc-shell shell in-command';m.style.cssText='width:640px;height:340px;position:relative'
 const app=createApp({render:()=>h(CommandSurface,{fitReady:true,builds:builds.value,lookup:async()=>[],onPlay:id=>plays.push(id)})});app.mount(m);await nextTick()
 ok('real home skips the card when never played',!card())
 builds.value=[{id:'sample',name:'Real fixture',meta:'Fabric',relative:'5 min',lastPlayed:1000,launchPhase:'idle'}];await nextTick()
 await wait(()=>art()?.dataset.halftoneRenderer==='gpu','real card WebGL2')
 ok('actual launcher Continue card has only one visible artwork behind text and glow',getComputedStyle(art()).pointerEvents==='none'&&[...art().querySelectorAll('canvas')].filter(el=>getComputedStyle(el).display!=='none').length===1&&card().querySelector('button.pc-chromatic-play')&&card().querySelector('.resume-copy').textContent.includes('Real fixture'))
 card().querySelector('button').click();ok('actual Play action remains live',plays.length===1)
 const play=card().querySelector('.resume-play'),shine=()=>getComputedStyle(play,'::after'),rim=()=>getComputedStyle(play,'::before');const baseOpacity=Number(shine().opacity),baseRim=Number(rim().opacity)
 ok('idle black Play capsule and restrained spectral diffusion',getComputedStyle(play).backgroundColor==='rgb(16, 16, 18)'&&getComputedStyle(play).color==='rgb(255, 255, 255)'&&shine().filter==='blur(5.5px)'&&baseOpacity>.35&&baseOpacity<.7&&baseRim>.5&&rim().maskImage.includes('radial-gradient'))
 root.style.setProperty('--pc-effect-intensity','1.5');root.style.setProperty('--pc-effect-speed','1.5');root.dataset.pcEffectIntensity='1.5';root.dataset.pcEffectSpeed='1.5';void shine().opacity;void rim().opacity;await delay(600)
 ok('central effect intensity drives actual spectral layers ('+baseOpacity+'/'+baseRim+' → '+shine().opacity+'/'+rim().opacity+' root='+root.style.getPropertyValue('--pc-effect-intensity')+' button='+getComputedStyle(play).getPropertyValue('--pc-effect-intensity')+' pseudo='+shine().getPropertyValue('--pc-effect-intensity')+' power='+shine().getPropertyValue('--cg-haze-power')+' connected='+play.isConnected+')',Number(shine().opacity)>baseOpacity&&Number(rim().opacity)>baseRim)
 if(window.matchMedia('(prefers-reduced-motion:no-preference)').matches)ok('central effect speed changes drift duration',Number.parseFloat(shine().animationDuration)<20)
 root.dataset.pcPlayGlow='off';await delay(60);ok('independent spectral toggle disables both decoration layers and animation',shine().display==='none'&&rim().display==='none'&&shine().animationName==='none');play.click();ok('Play still works with glow off',plays.length===2)
 root.dataset.pcPlayGlow='on';root.style.setProperty('--pc-effect-intensity','1');root.style.setProperty('--pc-effect-speed','1');root.dataset.pcEffectIntensity='1';root.dataset.pcEffectSpeed='1';root.dataset.theme='light';await delay(380)
 ok('light theme Play remains black/white and soft',getComputedStyle(play).backgroundColor==='rgb(16, 16, 18)'&&getComputedStyle(play).color==='rgb(255, 255, 255)'&&Number(shine().opacity)<baseOpacity)
 root.dataset.pcDither='off';await wait(()=>art().dataset.halftoneRenderer==='none','independent Dither off');ok('Dither toggled off releases paint and retains Play',art().dataset.halftoneMode==='hidden'&&!play.disabled)
 root.dataset.pcDither='on';root.dataset.theme='dark';await wait(()=>art().dataset.halftoneRenderer==='gpu','Dither re-enabled');ok('same Dither remount works without duplicating layers',[...art().querySelectorAll('canvas')].filter(el=>getComputedStyle(el).display!=='none').length===1)
 const mountedGL=art().querySelector('canvas').getContext('webgl2'),ext=mountedGL.getExtension('WEBGL_lose_context')
 ext.loseContext();await wait(()=>art().dataset.halftoneRenderer==='static','context loss')
 ok('lost context uses real static art without disabling play',art().dataset.halftoneMode==='static'&&getComputedStyle(art().querySelector('canvas')).display==='none'&&!card().querySelector('button').disabled)
 await delay(180);ext.restoreContext();await wait(()=>art().dataset.halftoneRenderer==='gpu','context restoration');ok('recovered WebGL2 resumes once and is actually shown',getComputedStyle(art().querySelector('canvas')).display!=='none')
 root.dataset.effectsPaused='true';await wait(()=>art().dataset.halftoneRenderer==='static','game running');ok('game running suspends GPU drawing and shrinks GPU backing',art().dataset.halftoneMode==='static'&&art().querySelector('canvas').width===1&&art().querySelector('canvas').height===1)
 root.dataset.effectsPaused='false';reduced.matches=true;reduced.dispatchEvent(new Event('change'));await wait(()=>art().dataset.halftoneMode==='static','reduced motion')
 ok('OS reduced motion keeps one static picture',art().dataset.halftoneRenderer==='static')
 root.dataset.paused='true';await wait(()=>art().dataset.halftoneMode==='hidden','window hidden');ok('hidden window removes all artwork and backing from paint',art().dataset.halftoneRenderer==='none'&&[...art().querySelectorAll('canvas')].every(c=>c.width===1&&c.height===1))
 app.unmount()
 reduced.matches=false;reduced.dispatchEvent(new Event('change'))
 await runArcHold()
 await runRetired()
 return checks
}
async function runArcHold(){
 const root=document.documentElement,m=document.getElementById('app'),arc=ref(false)
 root.dataset.paused='false';root.dataset.effectsPaused='false';root.dataset.pcDither='on'
 root.dataset.motion='full';root.dataset.theme='dark';root.dataset.glass='full';root.dataset.transparency='on';root.dataset.pcLiquidGlassEnabled='true'
 m.style.cssText='position:relative;width:640px;height:86px'
 // Real Dither component (same prop that CommandSurface binds to Arc open).
 // Avoid a compact synthetic menu auto-falling back to classic layout.
 const fixture=createApp({render:()=>h(DynamicHalftone,{visible:true,arcOpen:arc.value})});fixture.mount(m)
 const art=()=>m.querySelector('[data-pc-artwork]')
 await wait(()=>art()?.dataset.halftoneRenderer==='gpu','Arc Dither host ready')
 const canvas=art().querySelector('.pc-halftone-gpu'),context=canvas.getContext('webgl2'),nativeDraw=context.drawArrays
 let draws=0;context.drawArrays=function(...args){draws++;return nativeDraw.apply(this,args)}
 try{
  arc.value=true;await delay(180)
  ok('non-glass Arc keeps the established Dither animation',art().dataset.halftoneMode==='animated'&&art().dataset.halftoneRenderer==='gpu')
  arc.value=false;root.dataset.theme='liquid-glass';await delay(90)
  arc.value=true;await wait(()=>art().dataset.halftoneMode==='held','live Arc holds the final rendered frame')
  const frame=art().querySelector('.pc-halftone-still'),w=frame.width,fh=frame.height
  const held=frame.getContext('2d').getImageData(0,0,w,fh).data,drawCount=draws
  ok('held Arc retains the original translucent artwork and only one visible backing',w>20&&fh>20&&held.some((n,i)=>i%4===3&&n>0)&&canvas.width===1&&canvas.height===1&&getComputedStyle(frame).display!=='none'&&getComputedStyle(canvas).display==='none')
  await delay(400)
  const laterHeld=frame.getContext('2d').getImageData(0,0,w,fh).data
  ok('settled Arc schedules zero WebGL draws and keeps every held pixel identical',draws===drawCount&&held.every((n,i)=>n===laterHeld[i]))
  arc.value=false;await wait(()=>art().dataset.halftoneMode==='animated'&&art().dataset.halftoneRenderer==='gpu','closing Arc resumes the live field');await delay(140)
  ok('closing Arc resumes the real GPU and releases the static snapshot',draws>drawCount&&frame.width===1&&frame.height===1)
 }finally{context.drawArrays=nativeDraw;fixture.unmount();root.dataset.theme='dark'}
}
async function runRetired(){
 const root=document.documentElement,m=document.getElementById('app'),origin=window.matchMedia.bind(window),reduced=new EventTarget()
 reduced.matches=false
 window.matchMedia=q=>q==='(prefers-reduced-motion: reduce)'?reduced:origin(q)
 root.dataset.theme='dark';m.className='pc-shell shell in-command';m.style.cssText='width:640px;height:340px;position:relative'
 const builds=ref([{id:'sample',name:'Real fixture',meta:'Fabric',relative:'5 min',lastPlayed:1000,launchPhase:'idle'}]),art=()=>document.querySelector('.home-resume [data-pc-artwork]')
 const peak=p=>{let v=0;for(let i=3;i<p.length;i+=4)v=Math.max(v,p[i]);return v}
 // Actual Vue component unmount happens while prepareQuickSource holds the
 // outgoing DOM. This reproduces the lost-WebGL placeholder from the native
 // Catalog aperture, not a clone or mocked canvas. Test both GPU & static.
 root.dataset.paused='false';root.dataset.effectsPaused='false';root.dataset.pcDither='on'
 reduced.matches=false;reduced.dispatchEvent(new Event('change'))
 for(const mode of ['gpu','static']){
  root.dataset.motion=mode==='gpu'?'full':'reduced'
  const show=ref(true);let retained
  const exitApp=createApp({render:()=>h(Transition,{css:false,onLeave:(el,done)=>{retained=prepareQuickSource(el,done)}},{default:()=>show.value?h(CommandSurface,{fitReady:true,builds:builds.value,lookup:async()=>[]}):null})})
  exitApp.mount(m);await wait(()=>art()?.dataset.halftoneRenderer===mode,'retire '+mode+' ready')
  const outgoing=art(),[g,still]=outgoing.querySelectorAll('canvas'),sourceGL=mode==='gpu'?g.getContext('webgl2'):null
  await delay(80)
  m.setAttribute('data-pc-quick-active','')
  show.value=false;await nextTick()
  await wait(()=>retained&&outgoing.isConnected,'actual outgoing DOM still retained')
  ok(mode+' retiring Vue source cannot paint lost canvas while retained ['+getComputedStyle(g).display+','+getComputedStyle(still).display+','+outgoing.dataset.halftoneRenderer+','+outgoing.dataset.halftoneRetired+']',outgoing.isConnected&&getComputedStyle(g).display==='none'&&getComputedStyle(still).display!=='none'&&outgoing.dataset.halftoneRenderer==='static')
  if(sourceGL){await wait(()=>sourceGL.isContextLost(),'GPU resources actually lost');ok('lost WebGL is hidden while DOM remains connected',getComputedStyle(g).display==='none'&&outgoing.isConnected)}
  const w=still.width,hh=still.height,cp=still.getContext('2d').getImageData(0,0,w,hh).data
  ok(mode+' retained exact field stays translucent without white placeholder',w>20&&hh>20&&peak(cp)>0&&peak(cp)<=119)
  await delay(80)
  const after=still.getContext('2d').getImageData(0,0,w,hh).data
  // Canvas readback can round RGB during premultiplication conversion;
  // alpha lattice and backing dimensions must remain exactly unchanged.
  let alphaChanged=0,rgbDiff=0
  for(let i=0;i<after.length;i++){if(i%4===3){if(after[i]!==cp[i])alphaChanged++}else rgbDiff=Math.max(rgbDiff,Math.abs(after[i]-cp[i]))}
  ok(mode+' retained frame is frozen and backing dimensions survive disposal [size '+w+'x'+hh+' -> '+still.width+'x'+still.height+', alphaDiff '+alphaChanged+', max RGB difference '+rgbDiff+', connected '+outgoing.isConnected+']',still.width===w&&still.height===hh&&alphaChanged===0&&outgoing.isConnected)
  retained.finish();await wait(()=>!outgoing.isConnected,'source removed')
  ok(mode+' removal completes normally',!outgoing.isConnected)
  m.removeAttribute('data-pc-quick-active');exitApp.unmount()
 }
 return checks
}
(location.hash==='#retained-only'?runRetired():run()).then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))
