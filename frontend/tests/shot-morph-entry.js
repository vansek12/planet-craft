import {createApp,h,ref,nextTick} from 'vue'
import Viewer from '../src/ShotMorphViewer.vue'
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
 ok('exact timeline endpoints',shotProgress(-1)===0&&shotProgress(SHOT_DURATION/2)===.5&&shotProgress(SHOT_DURATION*2)===1)
 ok('all motion/performance policy gates',['reduce','contrast','hidden','paused'].every(k=>!canMeltShot({motion:'full',[k]:true}))&&!canMeltShot({motion:'minimal'})&&canMeltShot({motion:'full'}))
 const canvas=document.createElement('canvas'),renderer=createShotRenderer(canvas)
 ok('real WebGL shader compiles and starts',renderer&&renderer.begin(a.img,b.img,96,96,1,1))
 const gl=canvas.getContext('webgl'),pixel=(x,y)=>{const v=new Uint8Array(4);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,v);return v}
 ok('first screenshot and alpha letterbox',pixel(48,48)[0]>250&&pixel(48,4)[3]===0)
 renderer.draw(.5); const mid=pixel(48,48),l=pixel(8,48),r=pixel(88,48)
 ok('directional melt, not uniform fade',l[2]>245&&r[0]>245)
 ok('interrupt without jumping',renderer.begin(a.img,c.img,96,96,1,-1)&&Array.from(pixel(48,48)).every((v,i)=>Math.abs(v-mid[i])<3))
 renderer.draw(1); ok('exact destination screenshot',pixel(48,48)[1]>250&&pixel(48,48)[0]<3)
 renderer.reset();ok('no rendering after settle',renderer.draw(.9)===false);renderer.dispose()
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
 await wait(()=>mode()==='static');ok('game/hidden pause settles immediately',document.querySelector('.shot-morph-image img').getAttribute('src')===b.item.data_url)
 pause.value=false;motion.value='minimal';next();await nextTick();await nextTick()
 ok('reduced mode static',mode()==='static'&&document.querySelector('.shot-morph-image img').getAttribute('src')===c.item.data_url)
 key('Escape');await nextTick();ok('close returns focus',!open.value&&document.activeElement.id==='trigger')
 app.unmount()
 return assertions
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))
