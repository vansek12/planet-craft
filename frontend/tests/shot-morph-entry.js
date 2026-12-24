import {createApp,h,ref,nextTick} from 'vue'
import Viewer from '../src/ShotMorphViewer.vue'
import Wallpaper from '../src/SavedWallpaper.vue'
import {savedWallpaper,wallpaperGrade} from '../src/savedWallpaper.js'
import {createShotRenderer,shotNeighbor,shotProgress,SHOT_DURATION,imageBudget,canMeltShot} from '../src/shotMorph.js'
const assertions=[]
const ok=(name,yes)=>{if(!yes)throw Error(name);assertions.push(name)}
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const wait=async(f)=>{for(let i=0;i<100;i++){if(f())return;await delay(20)}throw Error('Timed out waiting for fixture state')}
const make=async(name,color)=>{
  const c=document.createElement('canvas');c.width=80;c.height=40
  const d=c.getContext('2d');d.fillStyle=color;d.fillRect(0,0,80,40)
  const data_url=c.toDataURL(),img=new Image();img.src=data_url;await img.decode()
  return {img,item:{data_url,name}}
}
async function run(){
 const a=await make('First.png','#ff0000'),b=await make('Second.png','#0000ff'),c=await make('Third.png','#00ff00')
 const list=[a.item,b.item,c.item],sz=imageBudget(3840,2160,3)
 ok('bounded DPI and memory',sz[0]<=1280&&sz[0]*sz[1]<=800000&&imageBudget(0,50,2)===null)
 ok('wrap and no singleton navigation',shotNeighbor(list,a.item,-1)===c.item&&shotNeighbor([a.item],a.item,1)===null)
 ok('original 1.1 second cubic in/out',SHOT_DURATION===1100&&shotProgress(275)===.0625);
 ok('exact timeline endpoints',shotProgress(-1)===0&&shotProgress(SHOT_DURATION/2)===.5&&shotProgress(SHOT_DURATION*2)===1)
 ok('all motion/performance policy gates',['reduce','contrast','hidden','paused'].every(k=>!canMeltShot({motion:'full',[k]:true}))&&!canMeltShot({motion:'minimal'})&&canMeltShot({motion:'full'}))
 const canvas=document.createElement('canvas'),renderer=createShotRenderer(canvas)
 ok('real WebGL shader compiles and starts',renderer&&renderer.begin(a.img,b.img,96,96,1,'contain'))
 const gl=canvas.getContext('webgl'),pixel=(x,y)=>{const v=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);return v}
 ok('first screenshot and alpha letterbox',pixel(48,48)[0]>250&&pixel(48,4)[3]===0)
 // Independent CPU reconstruction of the supplied shader at t=0. Check
 // many interior pixels: both a uniform crossfade and the old sine wipe fail.
 const fl=Math.fround,fract=x=>fl(x-Math.floor(x)),mix=(a,b,t)=>a+(b-a)*t
 function hash(x,y){
   const X=fract(fl(x*fl(.1031))),Y=fract(fl(y*fl(.1031)))
   const q=fl(fl(fl(X*fl(Y+fl(33.33)))+fl(Y*fl(X+fl(33.33))))+fl(X*fl(X+fl(33.33))))
   return fract(fl(fl(fl(X+q)+fl(Y+q))*fl(X+q)))
 }
 const smooth=t=>(t=Math.min(1,Math.max(0,t)),t*t*(3-2*t))
 function fbm(x,y){let v=0,amp=.5;for(let i=0;i<5;i++){
   const ix=Math.floor(x),iy=Math.floor(y),u=smooth(x-ix),w=smooth(y-iy)
   v+=amp*mix(mix(hash(ix,iy),hash(ix+1,iy),u),mix(hash(ix,iy+1),hash(ix+1,iy+1),u),w)
   x*=2;y*=2;amp/=2
 }return v}
 renderer.draw(.5,0);const mid=pixel(48,48),errors=[],samples=[]
 for(let y=33;y<=60;y+=3)for(let x=10;x<=86;x+=4){
   const u=(x+.5)/96,v=(y+.5)/96,nn=fbm((u+Math.sin(v*4)*.0032)*2.4,(v+Math.cos(u*4)*.0032)*2.4)
   const want=smooth((.5-nn+.15)/.30),actual=pixel(x,y)[2]/255
   errors.push(Math.abs(want-actual));samples.push(actual)
 }
 ok('original five-octave fBm pixel field at midpoint (200 samples)',errors.reduce((a,b)=>a+b)/errors.length<.05&&Math.max(...samples)-Math.min(...samples)>.65)
 ok('interrupt without jumping',renderer.begin(a.img,c.img,96,96,1,'contain')&&Array.from(pixel(48,48)).every((v,i)=>Math.abs(v-mid[i])<3))
 renderer.draw(1); ok('exact destination screenshot',pixel(48,48)[1]>250&&pixel(48,48)[0]<3)
 renderer.reset();renderer.begin(a.img,b.img,96,96,1,'cover');ok('wallpaper cover fills viewport at both endpoints',pixel(48,4)[3]===255&&renderer.draw(1)&&pixel(48,4)[2]>250);
 renderer.reset();ok('no rendering or large hidden backing after settle',renderer.draw(.9)===false&&canvas.width===1&&canvas.height===1);renderer.dispose()
 const select=ref(a.item),pause=ref(false),motion=ref('full'),open=ref(true)
 const app=createApp({setup:()=>()=>open.value?h(Viewer,{shot:select.value,items:list,paused:pause.value,motion:motion.value,lang:'en',onSelect:item=>{select.value=item},onClose:()=>open.value=false}):null})
 document.querySelector('#trigger').focus();app.mount('#app');await nextTick()
 const mode=()=>document.querySelector('[data-shot-mode]')?.dataset.shotMode
 const next=()=>document.querySelector('[aria-label="Next screenshot"]').click()
 await wait(()=>document.querySelector('.shot-morph-image img')?.naturalWidth)
 next();await wait(()=>mode()==='melt');ok('real Next control starts native GPU melt',select.value===b.item||select.value.name===b.item.name)
 const key=k=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}))
 key('ArrowRight');await wait(()=>select.value.name==='Third.png')
 await wait(()=>mode()==='static'&&document.querySelector('.shot-morph-image img').getAttribute('src')===c.item.data_url)
 ok('rapid navigation settles on latest image',true)
 key('ArrowLeft');await wait(()=>mode()==='melt');pause.value=true
 await wait(()=>mode()==='static');ok('game/hidden pause settles immediately and releases hidden GPU backing',document.querySelector('.shot-morph-image img').getAttribute('src')===b.item.data_url&&document.querySelector('.shot-morph-image canvas').width===1)
 pause.value=false;motion.value='minimal';next();await nextTick();await nextTick()
 ok('reduced mode static',mode()==='static'&&document.querySelector('.shot-morph-image img').getAttribute('src')===c.item.data_url)
 // Real Next controls with intentionally held async decode: obsolete Image
 // must lose its source, then only the latest native decoded image commits.
 motion.value='full';await nextTick()
 const originalDecode=HTMLImageElement.prototype.decode,held=[]
 HTMLImageElement.prototype.decode=function(){
  if(this.isConnected)return originalDecode.call(this)
  const image=this;return new Promise((resolve,reject)=>held.push({image,finish:()=>originalDecode.call(image).then(resolve,reject)}))
 }
 try{
  next();await wait(()=>held.length===1)
  next();await wait(()=>held.length===2)
  ok('obsolete incoming image decode is cancelled by removing its source',held[0].image.getAttribute('src')===null&&held[1].image.getAttribute('src')===b.item.data_url)
  held[0].finish();held[1].finish()
  await wait(()=>mode()==='static'&&document.querySelector('.shot-morph-image img').getAttribute('src')===b.item.data_url)
  ok('latest actual Next commits after cancelled decode',true)
 }finally{HTMLImageElement.prototype.decode=originalDecode}
 key('Escape');await nextTick();ok('close returns focus',!open.value&&document.activeElement.id==='trigger')
 app.unmount()
 const jpeg=img=>{const n=document.createElement('canvas');n.width=img.width;n.height=img.height;n.getContext('2d').drawImage(img,0,0);return n.toDataURL('image/jpeg',.85)}
 const ja=jpeg(a.img),jb=jpeg(b.img)
 ok('only explicitly selected historical JPEGs accepted',savedWallpaper(ja)===ja&&['',null,'https://example.invalid/a.jpg','file:///a.jpg','data:image/svg+xml,test','data:image/jpeg;base64,/9j/AAAA',a.item.data_url].every(x=>!savedWallpaper(x)))
 ok('preserves zero dim/blur and clamps corrupt settings',wallpaperGrade(0,0).dim===0&&wallpaperGrade(-8,200).dim===.85&&wallpaperGrade(84,'x').blur===24&&wallpaperGrade(84,'x').dim===.35)
 const active=ref(ja),wallMotion=ref('full')
 const wp=createApp({setup:()=>()=>h('div',{class:'pc-shell',style:{position:'relative',width:'300px',height:'120px'}},savedWallpaper(active.value)?[h(Wallpaper,{src:active.value,blur:2,dim:35,motion:wallMotion.value})]:[])})
 wp.mount('#app');await wait(()=>document.querySelector('.pc-saved-picture img')?.naturalWidth)
 const wallMode=()=>document.querySelector('.pc-saved-picture')?.dataset.shotMode
 const layer=document.querySelector('.pc-saved-wallpaper')
 ok('actual saved wallpaper: static at restore, is cover and click-through',wallMode()==='static'&&getComputedStyle(layer).pointerEvents==='none'&&getComputedStyle(layer.parentElement).isolation==='isolate'&&getComputedStyle(layer.querySelector('img')).objectFit==='cover'&&getComputedStyle(layer.querySelector('.pc-saved-picture')).filter==='blur(2px)')
 active.value=jb;await wait(()=>wallMode()==='melt')
 const surface=layer.querySelector('canvas'),ext=surface.getContext('webgl').getExtension('WEBGL_lose_context')
 ok('real wallpaper changes use the same GPU melt',surface.width>1&&surface.height>1)
 ext.loseContext();await wait(()=>wallMode()==='static');ok('context loss keeps selected picture visible',layer.querySelector('img').getAttribute('src')===jb)
 let restored=false;surface.addEventListener('webglcontextrestored',()=>restored=true,{once:true});await delay(160);ext.restoreContext();await wait(()=>restored)
 active.value=ja;await wait(()=>wallMode()==='melt');ok('restored context resumes GPU on next request',true)
 active.value='';await nextTick();ok('cleared preference unmounts renderer',!document.querySelector('.pc-saved-wallpaper'))
 wp.unmount()
 return assertions
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))
