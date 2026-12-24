// Real success notification and catalog-style completion hook. No IPC.
import {createApp,h,nextTick,ref} from 'vue'
import {Notification} from '../src/uiPrimitives.js'
import {warmMotionFonts,revealInteraction,cancelInteraction} from '../src/interactionMotion.js'
import '../src/designTokens.css'
import '../src/interactionMotion.css'
const d=document.documentElement.dataset,root=document.querySelector('#app'),result=document.querySelector('#result')
Object.assign(d,{motion:'full',paused:'false',effectsPaused:'false',pcLightBurstEnabled:'true',pcEffectSpeed:'1',pcEffectIntensity:'1'})
const checks=[],ok=(v,k)=>{if(!v)throw Error(k);checks.push(k)}
const wait=async()=>{await nextTick();await new Promise(r=>setTimeout(r,25))}
let seq=0;const item=ref(null)
const app=createApp({render:()=>item.value?h(Notification,{item:item.value,dismiss:'Dismiss',key:item.value.id}):null})
const paint=()=>root.querySelector('.pc-light-burst-paint')
const set=async(type='success')=>{item.value={id:++seq,type,text:'Operation completed'};await nextTick();return paint()}
try{
 app.mount(root)
 warmMotionFonts(document);await document.fonts.ready;await wait()
 let n=await set()
 ok(n&&n.parentElement.classList.contains('toast'),'real successful Notification event enters optical burst '+JSON.stringify({html:root.innerHTML,flags:{...d},fonts:document.fonts.status}))
 let anim=n.getAnimations()[0];anim.pause()
 ok(anim.effect.getTiming().duration===220&&anim.effect.getKeyframes().some(k=>Math.abs(k.opacity-.32)<.001),'default speed and actual peak strength')
 ok(getComputedStyle(n).backgroundImage.startsWith('radial-gradient')&&getComputedStyle(n).pointerEvents==='none'&&n.getAttribute('aria-hidden')==='true','only decorative radial light and transparent hit target')
 ok(root.querySelector('.pc-notification-copy').getAnimations().length===0,'success does not scale or move text')
 d.pcLightBurstEnabled='false';await wait();ok(!paint(),'switch off cancels in-progress burst')
 ok(!await set(),'success while disabled creates no decoration')
 d.pcLightBurstEnabled='true';d.effectsPaused='true';ok(!await set(),'game-active opt-out')
 d.effectsPaused='false';ok(!await set('error'),'errors never simulate success')
 d.pcEffectSpeed='.5';d.pcEffectIntensity='1.5';n=await set();anim=n?.getAnimations()[0];anim?.pause()
 ok(anim?.effect.getTiming().duration===440&&anim.effect.getKeyframes().some(k=>Math.abs(k.opacity-.48)<.001),'live speed/intensity scale actual keyframes')
 anim.play(); for(let i=0;i<30&&paint();i++)await wait();ok(!paint()&&!!root.querySelector('.toast'),'one shot cleanup retains actual notification '+JSON.stringify({state:anim.playState,html:root.innerHTML}))
 const button=document.createElement('button');button.textContent='Installed';button.style.position='relative';document.body.append(button)
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('width','16');icon.setAttribute('height','16');button.append(icon)
 let clicked=0;button.onclick=()=>clicked++
 revealInteraction(icon,'complete');await nextTick()
 let layer=button.querySelector('.pc-light-burst-paint');ok(layer&&!icon.getAnimations().length,'install completion lights button without moving icon')
 button.click();ok(clicked===1,'existing action remains callable')
 cancelInteraction(icon);ok(!button.querySelector('.pc-light-burst-paint'),'source disposal cleans current overlay')
 revealInteraction(icon,'complete');d.effectsPaused='true';await wait();ok(!button.querySelector('.pc-light-burst-paint'),'Minecraft transition cancels active burst immediately')
 button.remove()
 result.textContent='PASS: '+checks.length+' real success burst assertions'
}catch(e){result.textContent='FAIL: '+(e.stack||e)}
finally{app.unmount()}
